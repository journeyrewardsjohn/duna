/**
 * The platform secrets store (VAULT). Server only.
 *
 * - Values are sealed (./crypto.ts) before they reach the database and are
 *   opened only here, for the server-side caller that needs them. Nothing in
 *   this module returns a sensitive value to an API response, a log line, an
 *   audit row or an error.
 * - Reads go to the primary database (`getDatabase()`), never the replica: a
 *   value saved or removed a moment ago must be what the next call sees.
 * - Opened values are cached in this process for `PLATFORM_SECRET_CACHE_MS`
 *   (30 seconds) and no longer; a save or a disconnect here drops the cache
 *   at once, other running instances follow within that time.
 * - Fails closed: if saved values exist but cannot be read (the database
 *   did not answer, the key is missing or not the one that sealed them, a
 *   row was changed), the answer is "unreadable" and the caller treats the
 *   integration as not connected. It never falls back to another credential.
 * - A change and its audit rows are written in one transaction. An audit
 *   row says who, when, which named value and why; never the value.
 *
 * Demo mode (no database) keeps sealed values in memory under a key made
 * for this process, for the page and its tests; nothing is persisted.
 */
import {
  auditLog,
  getDatabase,
  getTransactionalDatabase,
  people,
  platformSecrets,
} from "@duna/db";
import { log } from "@duna/observability";
import { TRPCError } from "@trpc/server";
import { eq, inArray } from "drizzle-orm";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { stableHash } from "../../canonical";
import { usesDemoData } from "../data-source";
import {
  loadPlatformSecretKeyring,
  openPlatformSecret,
  PlatformSecretCryptoError,
  sealPlatformSecret,
  type PlatformSecretKeyring,
  type SealedPlatformSecret,
} from "./crypto";
import {
  platformSecretRegistry,
  secretNamesOf,
  type PlatformIntegration,
  type PlatformSecretName,
} from "./registry";

/** How long an opened value may stay in this process's memory. */
export const PLATFORM_SECRET_CACHE_MS = 30_000;
/** A failed read is retried sooner than a good one is refreshed. */
const FAILED_READ_CACHE_MS = 5_000;

export interface PlatformSecretWriter {
  readonly personId: string;
  readonly displayName: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}

export type PlatformSecretValues = Partial<Record<PlatformSecretName, string>>;

export type PlatformSecretUnreadableReason =
  | "database"
  | "key-not-configured"
  | "key-invalid"
  | "key-unavailable"
  | "tampered"
  | "incomplete";

/** What a server-side reader gets for one integration. */
export type PlatformIntegrationRead =
  | { readonly state: "none" }
  | { readonly state: "saved"; readonly values: PlatformSecretValues }
  | {
      readonly state: "unreadable";
      readonly reason: PlatformSecretUnreadableReason;
    };

interface StoredSecret extends SealedPlatformSecret {
  readonly name: string;
  readonly hint: string | null;
  readonly version: number;
  readonly setByName: string | null;
  readonly setAt: Date;
  readonly createdAt: Date;
  readonly lastVerifiedAt: Date | null;
}

// ------------------------------------------------- one state per process

interface Holder {
  __dunaPlatformSecretCache?: Map<
    string,
    { readonly until: number; readonly read: PlatformIntegrationRead }
  >;
  __dunaDemoPlatformSecrets?: Map<string, StoredSecret>;
  __dunaDemoPlatformSecretKeyring?: PlatformSecretKeyring;
}
const holder = globalThis as typeof globalThis & Holder;
const cache = () => (holder.__dunaPlatformSecretCache ??= new Map());
const demoRows = () => (holder.__dunaDemoPlatformSecrets ??= new Map());

/** Demo mode seals under a key that exists only in this process. */
function demoKeyring(): PlatformSecretKeyring {
  return (holder.__dunaDemoPlatformSecretKeyring ??= {
    currentKeyId: "demo",
    keys: new Map([["demo", randomBytes(32)]]),
  });
}

const keyring = () =>
  usesDemoData() ? demoKeyring() : loadPlatformSecretKeyring();

/** Drops every opened value held in memory (after a change; in tests). */
export function clearPlatformSecretCache() {
  cache().clear();
}

/** Tests only: demo mode starts again with nothing saved. */
export function resetDemoPlatformSecrets() {
  holder.__dunaDemoPlatformSecrets = undefined;
  clearPlatformSecretCache();
}

// ------------------------------------------------------------------ reads

async function loadRows(
  integration: PlatformIntegration,
): Promise<StoredSecret[]> {
  const names = secretNamesOf(integration);
  if (usesDemoData()) {
    return names.flatMap((name) => {
      const row = demoRows().get(name);
      return row ? [row] : [];
    });
  }
  return getDatabase()
    .select({
      name: platformSecrets.name,
      ciphertext: platformSecrets.ciphertext,
      nonce: platformSecrets.nonce,
      authTag: platformSecrets.authTag,
      keyId: platformSecrets.keyId,
      hint: platformSecrets.hint,
      version: platformSecrets.version,
      setByName: people.displayName,
      setAt: platformSecrets.setAt,
      createdAt: platformSecrets.createdAt,
      lastVerifiedAt: platformSecrets.lastVerifiedAt,
    })
    .from(platformSecrets)
    .leftJoin(people, eq(people.id, platformSecrets.setByPersonId))
    .where(inArray(platformSecrets.name, names));
}

function unreadableReason(error: unknown): PlatformSecretUnreadableReason {
  if (!(error instanceof PlatformSecretCryptoError)) return "database";
  return error.code === "KEY_NOT_CONFIGURED"
    ? "key-not-configured"
    : error.code === "KEY_INVALID"
      ? "key-invalid"
      : error.code === "KEY_UNAVAILABLE"
        ? "key-unavailable"
        : "tampered";
}

function open(
  integration: PlatformIntegration,
  rows: readonly StoredSecret[],
): PlatformIntegrationRead {
  if (rows.length === 0) return { state: "none" };
  try {
    const keys = keyring();
    const values: PlatformSecretValues = {};
    for (const row of rows) {
      values[row.name as PlatformSecretName] = openPlatformSecret(
        row.name,
        row,
        keys,
      );
    }
    const complete = secretNamesOf(integration).every(
      (name) => !platformSecretRegistry[name].required || values[name],
    );
    return complete
      ? { state: "saved", values }
      : { state: "unreadable", reason: "incomplete" };
  } catch (error) {
    return { state: "unreadable", reason: unreadableReason(error) };
  }
}

/**
 * The saved values of one integration, opened, for server-side use only.
 * Never pass the result to a response, a log or an error.
 */
export async function readPlatformIntegration(
  integration: PlatformIntegration,
  options: {
    /** Skip the memory cache (a connection test reads what is saved now). */
    readonly fresh?: boolean;
    readonly now?: number;
  } = {},
): Promise<PlatformIntegrationRead> {
  const now = options.now ?? Date.now();
  const held = options.fresh ? undefined : cache().get(integration);
  if (held && held.until > now) return held.read;
  let read: PlatformIntegrationRead;
  try {
    read = open(integration, await loadRows(integration));
  } catch {
    read = { state: "unreadable", reason: "database" };
  }
  if (read.state === "unreadable") {
    // Names and a reason code only.
    log.error("platform_secrets.unreadable", {
      integration,
      reason: read.reason,
    });
  }
  cache().set(integration, {
    until:
      now +
      (read.state === "unreadable"
        ? FAILED_READ_CACHE_MS
        : PLATFORM_SECRET_CACHE_MS),
    read,
  });
  return read;
}

/** What may be shown about a saved value: never a sensitive one. */
export interface PlatformSecretDescription {
  readonly name: PlatformSecretName;
  /** The last four characters of a long value; null for a short one. */
  readonly endingIn: string | null;
  /** Only for a value the registry marks as not sensitive. */
  readonly value: string | null;
  readonly version: number;
  readonly setByName: string | null;
  readonly setAt: Date;
  readonly createdAt: Date;
  readonly lastVerifiedAt: Date | null;
}

export interface PlatformIntegrationDescription {
  readonly saved: readonly PlatformSecretDescription[];
  /** Null when the saved values (if any) can be opened. */
  readonly problem: PlatformSecretUnreadableReason | null;
}

/** The saved values as the page may show them. Reads the database each time. */
export async function describePlatformIntegration(
  integration: PlatformIntegration,
): Promise<PlatformIntegrationDescription> {
  const rows = await loadRows(integration);
  const read = open(integration, rows);
  return {
    saved: rows.map((row) => {
      const name = row.name as PlatformSecretName;
      return {
        name,
        endingIn: row.hint,
        value:
          read.state === "saved" && !platformSecretRegistry[name].sensitive
            ? (read.values[name] ?? null)
            : null,
        version: row.version,
        setByName: row.setByName,
        setAt: row.setAt,
        createdAt: row.createdAt,
        lastVerifiedAt: row.lastVerifiedAt,
      };
    }),
    problem: read.state === "unreadable" ? read.reason : null,
  };
}

// ----------------------------------------------------------------- writes

function invalid(message: string): never {
  throw new TRPCError({ code: "BAD_REQUEST", message });
}

/** Shown as "ending in": only for a value long enough that four tell little. */
function hintOf(value: string): string | null {
  return value.length >= 16 ? value.slice(-4) : null;
}

function same(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  return left.length === right.length && timingSafeEqual(left, right);
}

function audit(
  writer: PlatformSecretWriter,
  action: "saved" | "replaced" | "removed",
  name: string,
  reason: string,
  before: { version: number; keyId: string } | null,
  after: { version: number; keyId: string } | null,
) {
  // The hashes cover the version and key id only: never the value.
  return {
    actorPersonId: writer.personId,
    actorType: "person",
    action: `platform_secret.${action}`,
    entityType: "platform_secret",
    entityId: name,
    beforeHash: before ? stableHash({ name, ...before }) : null,
    afterHash: after ? stableHash({ name, ...after }) : null,
    reason,
    traceId: writer.requestId,
    ipAddress: writer.ipAddress,
    createdAt: writer.now,
  };
}

export interface PlatformSecretSaveInput {
  readonly integration: PlatformIntegration;
  /** A string saves or replaces the value; null removes an optional one. */
  readonly values: Partial<Record<PlatformSecretName, string | null>>;
  readonly reason: string;
}

/** Trims and checks each pasted value against the registry. Never echoes one. */
function checked(input: PlatformSecretSaveInput) {
  const names = secretNamesOf(input.integration);
  const set = new Map<PlatformSecretName, string>();
  const clear: PlatformSecretName[] = [];
  for (const [key, raw] of Object.entries(input.values)) {
    const name = key as PlatformSecretName;
    if (!names.includes(name)) invalid("That value doesn't belong here.");
    const definition = platformSecretRegistry[name];
    if (raw === undefined) continue;
    if (raw === null) {
      if (definition.required)
        invalid("A required value can't be cleared. Disconnect instead.");
      clear.push(name);
      continue;
    }
    const value = raw.trim();
    if (!definition.pattern.test(value))
      invalid(
        `The ${definition.label} doesn't look right. Copy it again, without spaces or quotes.`,
      );
    set.set(name, value);
  }
  return { names, set, clear };
}

/**
 * Saves or replaces values of one integration, sealed, with one audit row
 * per value that changed. Saving the value already held changes nothing.
 * Returns only the names that changed.
 */
export async function savePlatformSecrets(
  writer: PlatformSecretWriter,
  input: PlatformSecretSaveInput,
): Promise<{ readonly changed: PlatformSecretName[] }> {
  const { names, set, clear } = checked(input);
  let keys: PlatformSecretKeyring;
  try {
    keys = keyring();
  } catch {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Saving isn't available on this server yet. Nothing was saved.",
    });
  }
  const missingRequired = (have: ReadonlySet<string>) =>
    names.some(
      (name) => platformSecretRegistry[name].required && !have.has(name),
    );
  const incomplete = () =>
    invalid("Paste both the token and the workspace id to connect.");
  const opens = (name: PlatformSecretName, row: SealedPlatformSecret) => {
    try {
      return openPlatformSecret(name, row, keys);
    } catch {
      return undefined;
    }
  };

  if (usesDemoData()) {
    const store = demoRows();
    const have = new Set([...store.keys(), ...set.keys()]);
    if (missingRequired(have)) incomplete();
    const changed: PlatformSecretName[] = [];
    for (const [name, value] of set) {
      const existing = store.get(name);
      const held = existing ? opens(name, existing) : undefined;
      if (held !== undefined && same(held, value)) continue;
      store.set(name, {
        name,
        ...sealPlatformSecret(name, value, keys),
        hint: platformSecretRegistry[name].sensitive ? hintOf(value) : null,
        version: (existing?.version ?? 0) + 1,
        setByName: writer.displayName,
        setAt: writer.now,
        createdAt: existing?.createdAt ?? writer.now,
        lastVerifiedAt: null,
      });
      changed.push(name);
    }
    for (const name of clear) if (store.delete(name)) changed.push(name);
    clearPlatformSecretCache();
    return { changed };
  }

  const changed = await getTransactionalDatabase().transaction(async (tx) => {
    const existing = await tx
      .select({
        name: platformSecrets.name,
        ciphertext: platformSecrets.ciphertext,
        nonce: platformSecrets.nonce,
        authTag: platformSecrets.authTag,
        keyId: platformSecrets.keyId,
        version: platformSecrets.version,
      })
      .from(platformSecrets)
      .where(inArray(platformSecrets.name, names))
      .for("update");
    const byName = new Map(existing.map((row) => [row.name, row]));
    if (missingRequired(new Set([...byName.keys(), ...set.keys()])))
      incomplete();
    const done: PlatformSecretName[] = [];
    for (const [name, value] of set) {
      const row = byName.get(name);
      const held = row ? opens(name, row) : undefined;
      if (held !== undefined && same(held, value)) continue;
      const sealed = sealPlatformSecret(name, value, keys);
      const version = (row?.version ?? 0) + 1;
      const columns = {
        ...sealed,
        hint: platformSecretRegistry[name].sensitive ? hintOf(value) : null,
        version,
        setByPersonId: writer.personId,
        setAt: writer.now,
        lastVerifiedAt: null,
        updatedAt: writer.now,
      };
      if (row) {
        await tx
          .update(platformSecrets)
          .set(columns)
          .where(eq(platformSecrets.name, name));
      } else {
        await tx
          .insert(platformSecrets)
          .values({ name, ...columns, createdAt: writer.now });
      }
      await tx
        .insert(auditLog)
        .values(
          audit(
            writer,
            row ? "replaced" : "saved",
            name,
            input.reason,
            row ? { version: row.version, keyId: row.keyId } : null,
            { version, keyId: sealed.keyId },
          ),
        );
      done.push(name);
    }
    for (const name of clear) {
      const row = byName.get(name);
      if (!row) continue;
      await tx.delete(platformSecrets).where(eq(platformSecrets.name, name));
      await tx
        .insert(auditLog)
        .values(
          audit(
            writer,
            "removed",
            name,
            input.reason,
            { version: row.version, keyId: row.keyId },
            null,
          ),
        );
      done.push(name);
    }
    return done;
  });
  clearPlatformSecretCache();
  return { changed };
}

/** Deletes every saved value of one integration, with an audit row each. */
export async function removePlatformIntegration(
  writer: PlatformSecretWriter,
  input: { readonly integration: PlatformIntegration; readonly reason: string },
): Promise<{ readonly removed: PlatformSecretName[] }> {
  const names = secretNamesOf(input.integration);
  if (usesDemoData()) {
    const removed = names.filter((name) => demoRows().delete(name));
    clearPlatformSecretCache();
    return { removed };
  }
  const removed = await getTransactionalDatabase().transaction(async (tx) => {
    const rows = await tx
      .delete(platformSecrets)
      .where(inArray(platformSecrets.name, names))
      .returning({
        name: platformSecrets.name,
        version: platformSecrets.version,
        keyId: platformSecrets.keyId,
      });
    if (rows.length > 0) {
      await tx
        .insert(auditLog)
        .values(
          rows.map((row) =>
            audit(
              writer,
              "removed",
              row.name,
              input.reason,
              { version: row.version, keyId: row.keyId },
              null,
            ),
          ),
        );
    }
    return rows.map((row) => row.name as PlatformSecretName);
  });
  clearPlatformSecretCache();
  return { removed };
}

/** Records that a connection test passed with the values saved right now. */
export async function markPlatformIntegrationVerified(
  integration: PlatformIntegration,
  now: Date,
): Promise<void> {
  const names = secretNamesOf(integration);
  if (usesDemoData()) {
    for (const name of names) {
      const row = demoRows().get(name);
      if (row) demoRows().set(name, { ...row, lastVerifiedAt: now });
    }
    return;
  }
  await getDatabase()
    .update(platformSecrets)
    .set({ lastVerifiedAt: now })
    .where(inArray(platformSecrets.name, names));
}
