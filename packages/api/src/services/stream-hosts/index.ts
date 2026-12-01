/**
 * Allowed stream hosts (STREAM-ALLOW): the list Super Admins keep in HQ and
 * the read the stream attach procedure checks a pasted link against.
 *
 * Use from other packages:
 *
 *   const rules = await loadStreamHostRules();
 *   const verdict = isAllowedStreamHost(link, rules); // @duna/core, pure
 *
 * Nothing here fetches a link. Changes are written with their audit row in
 * one transaction. Demo mode (no database) keeps the list in memory,
 * starting from the owner's list, and writes nothing.
 */
import {
  acceptedStreamServices,
  defaultStreamHostRules,
  parseStreamEmbedTemplate,
  parseStreamHostPattern,
  type StreamHostRule,
} from "@duna/core";
import {
  auditLog,
  getDatabase,
  getTransactionalDatabase,
  people,
  streamAllowedHosts,
} from "@duna/db";
import { TRPCError } from "@trpc/server";
import { and, asc, eq, isNull } from "drizzle-orm";
import { stableHash } from "../../canonical";
import type {
  StreamHost,
  StreamHostAddInput,
  StreamHostChange,
  StreamHostList,
} from "../../contracts/stream-hosts";
import { usesDemoData } from "../data-source";

export interface StreamHostWriter {
  readonly personId: string;
  readonly displayName: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}

interface StoredHost extends StreamHost {
  readonly removed: boolean;
}

/** Stable ids for the owner's list in demo mode: 5712ea11-…-0001, -0002, … */
function demoSeed(): StoredHost[] {
  return defaultStreamHostRules.map((rule, index) => ({
    id: `5712ea11-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
    hostPattern: rule.hostPattern,
    service: rule.service,
    mode: rule.mode,
    embedTemplate: rule.embedTemplate,
    active: true,
    addedByName: null,
    addedAt: "2026-11-30T00:00:00.000Z",
    removed: false,
  }));
}
/** One list per process, whichever bundle of this module asks. */
const demoHolder = globalThis as typeof globalThis & {
  __dunaDemoStreamHosts?: StoredHost[];
};
const demoStore = () => (demoHolder.__dunaDemoStreamHosts ??= demoSeed());
/** Tests only: demo mode starts again from the owner's list. */
export function resetDemoStreamHosts() {
  demoHolder.__dunaDemoStreamHosts = undefined;
}

function byServiceThenHost(a: StreamHost, b: StreamHost) {
  return (
    a.service.localeCompare(b.service) ||
    a.hostPattern
      .replace(/^\*\./, "")
      .localeCompare(b.hostPattern.replace(/^\*\./, "")) ||
    a.hostPattern.localeCompare(b.hostPattern)
  );
}

function asRule(host: StreamHost): StreamHostRule {
  return {
    hostPattern: host.hostPattern,
    service: host.service,
    mode: host.mode,
    embedTemplate: host.embedTemplate,
    active: host.active,
  };
}

async function loadHosts(): Promise<StreamHost[]> {
  if (usesDemoData()) {
    return demoStore()
      .filter((host) => !host.removed)
      .map((stored): StreamHost => ({
        id: stored.id,
        hostPattern: stored.hostPattern,
        service: stored.service,
        mode: stored.mode,
        embedTemplate: stored.embedTemplate,
        active: stored.active,
        addedByName: stored.addedByName,
        addedAt: stored.addedAt,
      }))
      .sort(byServiceThenHost);
  }
  const rows = await getDatabase()
    .select({
      id: streamAllowedHosts.id,
      hostPattern: streamAllowedHosts.hostPattern,
      service: streamAllowedHosts.displayName,
      mode: streamAllowedHosts.playMode,
      embedTemplate: streamAllowedHosts.embedTemplate,
      active: streamAllowedHosts.active,
      addedByName: people.displayName,
      addedAt: streamAllowedHosts.addedAt,
    })
    .from(streamAllowedHosts)
    .leftJoin(people, eq(people.id, streamAllowedHosts.addedByPersonId))
    .where(isNull(streamAllowedHosts.removedAt))
    .orderBy(asc(streamAllowedHosts.addedAt));
  return rows
    .map((row) => ({
      ...row,
      mode:
        row.mode === "embed" ? ("embed" as const) : ("open-outside" as const),
      addedByName: row.addedByName ?? null,
      addedAt: row.addedAt.toISOString(),
    }))
    .sort(byServiceThenHost);
}

/** The list as Super Admins see it. */
export async function listStreamHosts(): Promise<StreamHostList> {
  const items = await loadHosts();
  return { items, services: acceptedStreamServices(items.map(asRule)) };
}

/** The rules `isAllowedStreamHost` takes (active and inactive; it skips inactive). */
export async function loadStreamHostRules(): Promise<StreamHostRule[]> {
  return (await loadHosts()).map(asRule);
}

/** Active services' display names: all the public may know of the list. */
export async function loadStreamServiceNames(): Promise<string[]> {
  return acceptedStreamServices(await loadStreamHostRules());
}

function invalid(message: string): never {
  throw new TRPCError({ code: "BAD_REQUEST", message });
}

/** The row to write, or a refusal that says what to change. */
function prepare(input: StreamHostAddInput) {
  const pattern = parseStreamHostPattern(input.hostPattern);
  if (!pattern.ok) invalid(pattern.message);
  let embedTemplate: string | null = null;
  if (input.mode === "embed") {
    const template = parseStreamEmbedTemplate(input.embedTemplate);
    if (!template.ok) invalid(template.message);
    embedTemplate = template.template;
  }
  return {
    hostPattern: pattern.pattern,
    service: input.service.trim().replace(/\s+/g, " "),
    mode: input.mode,
    embedTemplate,
  };
}

function sameRow(
  existing: {
    readonly service: string;
    readonly mode: string;
    readonly embedTemplate: string | null;
  },
  next: ReturnType<typeof prepare>,
) {
  return (
    existing.service === next.service &&
    existing.mode === next.mode &&
    existing.embedTemplate === next.embedTemplate
  );
}

function alreadyListed(hostPattern: string): never {
  throw new TRPCError({
    code: "CONFLICT",
    message: `${hostPattern} is already on the list with a different name or way of playing. Remove it first to change it.`,
  });
}

function change(
  host: Pick<StreamHost, "id" | "hostPattern" | "service" | "active">,
  removed: boolean,
  changed: boolean,
): StreamHostChange {
  return {
    id: host.id,
    hostPattern: host.hostPattern,
    service: host.service,
    active: host.active,
    removed,
    changed,
  };
}

function audit(
  writer: StreamHostWriter,
  action: "added" | "removed" | "activated" | "deactivated",
  hostId: string,
  reason: string,
  before: unknown,
  after: unknown,
) {
  return {
    actorPersonId: writer.personId,
    actorType: "person",
    action: `stream_host.${action}`,
    entityType: "stream_allowed_host",
    entityId: hostId,
    beforeHash: before === null ? null : stableHash(before),
    afterHash: stableHash(after),
    reason,
    traceId: writer.requestId,
    ipAddress: writer.ipAddress,
    createdAt: writer.now,
  };
}

/** Adds a host. Adding the same host the same way again changes nothing. */
export async function addStreamHost(
  writer: StreamHostWriter,
  input: StreamHostAddInput,
): Promise<StreamHostChange> {
  const next = prepare(input);
  if (usesDemoData()) {
    const store = demoStore();
    const existing = store.find(
      (host) => !host.removed && host.hostPattern === next.hostPattern,
    );
    if (existing) {
      if (!sameRow(existing, next)) alreadyListed(next.hostPattern);
      return change(existing, false, false);
    }
    const added: StoredHost = {
      id: crypto.randomUUID(),
      ...next,
      active: true,
      addedByName: writer.displayName,
      addedAt: writer.now.toISOString(),
      removed: false,
    };
    store.push(added);
    return change(added, false, true);
  }
  return getTransactionalDatabase().transaction(async (tx) => {
    const [inserted] = await tx
      .insert(streamAllowedHosts)
      .values({
        hostPattern: next.hostPattern,
        displayName: next.service,
        playMode: next.mode,
        embedTemplate: next.embedTemplate,
        active: true,
        addedByPersonId: writer.personId,
        addedAt: writer.now,
        updatedAt: writer.now,
      })
      .onConflictDoNothing()
      .returning({ id: streamAllowedHosts.id });
    if (!inserted) {
      const [existing] = await tx
        .select({
          id: streamAllowedHosts.id,
          hostPattern: streamAllowedHosts.hostPattern,
          service: streamAllowedHosts.displayName,
          mode: streamAllowedHosts.playMode,
          embedTemplate: streamAllowedHosts.embedTemplate,
          active: streamAllowedHosts.active,
        })
        .from(streamAllowedHosts)
        .where(
          and(
            eq(streamAllowedHosts.hostPattern, next.hostPattern),
            isNull(streamAllowedHosts.removedAt),
          ),
        )
        .limit(1);
      if (!existing || !sameRow(existing, next)) {
        alreadyListed(next.hostPattern);
      }
      return change(existing, false, false);
    }
    await tx.insert(auditLog).values(
      audit(writer, "added", inserted.id, input.reason, null, {
        ...next,
        active: true,
      }),
    );
    return change({ id: inserted.id, ...next, active: true }, false, true);
  });
}

function notFound(): never {
  throw new TRPCError({
    code: "NOT_FOUND",
    message: "That host isn't on the list any more. Reload to see the list.",
  });
}

/**
 * Turns a host off or on (`active`), or removes it from the list
 * (`remove`). Asking for the state it is already in changes nothing.
 */
export async function changeStreamHost(
  writer: StreamHostWriter,
  input: {
    readonly id: string;
    readonly reason: string;
    readonly to: { readonly active: boolean } | "removed";
  },
): Promise<StreamHostChange> {
  const remove = input.to === "removed";
  const active = input.to === "removed" ? false : input.to.active;
  if (usesDemoData()) {
    const store = demoStore();
    const index = store.findIndex((host) => host.id === input.id);
    const existing = store[index];
    if (!existing) notFound();
    if (existing.removed) {
      if (remove) return change(existing, true, false);
      notFound();
    }
    if (!remove && existing.active === active) {
      return change(existing, false, false);
    }
    const next = { ...existing, active, removed: remove };
    store[index] = next;
    return change(next, remove, true);
  }
  return getTransactionalDatabase().transaction(async (tx) => {
    const [existing] = await tx
      .select({
        id: streamAllowedHosts.id,
        hostPattern: streamAllowedHosts.hostPattern,
        service: streamAllowedHosts.displayName,
        active: streamAllowedHosts.active,
        removedAt: streamAllowedHosts.removedAt,
      })
      .from(streamAllowedHosts)
      .where(eq(streamAllowedHosts.id, input.id))
      .for("update")
      .limit(1);
    if (!existing) notFound();
    if (existing.removedAt) {
      if (remove) return change(existing, true, false);
      notFound();
    }
    if (!remove && existing.active === active) {
      return change(existing, false, false);
    }
    await tx
      .update(streamAllowedHosts)
      .set({
        active,
        updatedAt: writer.now,
        ...(remove
          ? { removedAt: writer.now, removedByPersonId: writer.personId }
          : {}),
      })
      .where(eq(streamAllowedHosts.id, input.id));
    await tx
      .insert(auditLog)
      .values(
        audit(
          writer,
          remove ? "removed" : active ? "activated" : "deactivated",
          existing.id,
          input.reason,
          { active: existing.active, removed: false },
          { active, removed: remove },
        ),
      );
    return change({ ...existing, active }, remove, true);
  });
}
