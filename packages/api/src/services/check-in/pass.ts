/**
 * The pass behind the code in every wallet (docs/product/check-in.md, "The
 * code"). Issues codes, reads them back to a person, and replaces a pass.
 *
 * A code names a pass and nothing else. Reading one answers a person id and
 * how old the code was; what the person may do is decided by the caller.
 */
import {
  encodePassBase32,
  findPassCode,
  formatPassCode,
  normalizeDunaMemberId,
  parseDunaMemberCredential,
  parsePassCode,
  PASS_CODE_KEY_LENGTH,
  PASS_CODE_SIGNATURE_LENGTH,
  PASS_CODE_STATIC_WINDOW,
  PASS_CODE_WINDOW_SECONDS,
  passCodeSigningInput,
  passCodeWindowAt,
  passCodeWindowStart,
} from "@duna/core";
import { auditLog, getDatabase, memberPasses, people } from "@duna/db";
import { and, eq, sql } from "drizzle-orm";
import { stableHash } from "../../canonical";

type Pass = typeof memberPasses.$inferSelect;

export type PassReadResult =
  | {
      readonly status: "ok";
      readonly personId: string;
      readonly freshness: "fresh" | "stale" | "static" | "legacy";
    }
  | { readonly status: "unknown" }
  | { readonly status: "revoked" };

/** A code is "fresh" for this long after it was drawn (clock drift included). */
const FRESH_SECONDS = 90;

const encoder = new TextEncoder();

function randomBytes(length: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(length));
}

function base64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64url");
}

async function sign(pass: Pass, window: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    Buffer.from(pass.signingSecret, "base64url"),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(passCodeSigningInput(pass.passKey, window)),
  );
  return encodePassBase32(new Uint8Array(mac), PASS_CODE_SIGNATURE_LENGTH);
}

/** Compares without leaking where two strings first differ. */
function sameText(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

/** The person's active pass; made on first use. Safe to call concurrently. */
export async function ensureMemberPass(personId: string): Promise<Pass> {
  const database = getDatabase();
  const active = () =>
    database.query.memberPasses.findFirst({
      where: and(
        eq(memberPasses.personId, personId),
        eq(memberPasses.status, "active"),
      ),
    });
  const existing = await active();
  if (existing) return existing;
  await database
    .insert(memberPasses)
    .values({
      personId,
      passKey: encodePassBase32(randomBytes(17), PASS_CODE_KEY_LENGTH),
      signingSecret: base64Url(randomBytes(32)),
    })
    .onConflictDoNothing();
  const created = await active();
  if (!created) throw new Error("A Duna pass could not be issued.");
  return created;
}

/**
 * The code to draw for a person. `rotating` codes carry the 30-second window
 * they were drawn in (the app asks again to redraw); a `static` code never
 * changes and suits Apple Wallet, Google Wallet and print.
 */
export async function issuePassCode(input: {
  readonly personId: string;
  readonly now: Date;
  readonly mode: "rotating" | "static";
}): Promise<{ readonly code: string; readonly refreshesAt?: string }> {
  const pass = await ensureMemberPass(input.personId);
  const window =
    input.mode === "static"
      ? PASS_CODE_STATIC_WINDOW
      : passCodeWindowAt(input.now);
  const code = formatPassCode({
    key: pass.passKey,
    window,
    signature: await sign(pass, window),
  });
  const started = passCodeWindowStart(window);
  return {
    code,
    refreshesAt: started
      ? new Date(
          started.getTime() + PASS_CODE_WINDOW_SECONDS * 1000,
        ).toISOString()
      : undefined,
  };
}

async function activePersonId(
  where: ReturnType<typeof eq>,
): Promise<string | undefined> {
  const [row] = await getDatabase()
    .select({ id: people.id })
    .from(people)
    .where(and(where, eq(people.status, "active")))
    .limit(1);
  return row?.id;
}

/**
 * Whose pass this is. Accepts whatever a scanner sent (prefixes, suffixes,
 * capitals), the earlier `duna:member:v1:` credential, and a typed
 * six-character member number.
 */
export async function readPassCode(input: {
  readonly code: string;
  readonly now: Date;
}): Promise<PassReadResult> {
  const found = findPassCode(input.code);
  if (found?.format === "pass") {
    const parsed = parsePassCode(found.code);
    if (!parsed) return { status: "unknown" };
    const pass = await getDatabase().query.memberPasses.findFirst({
      where: eq(memberPasses.passKey, parsed.key),
    });
    // An unknown key and a bad signature answer the same thing.
    if (!pass || !sameText(await sign(pass, parsed.window), parsed.signature)) {
      return { status: "unknown" };
    }
    if (pass.status !== "active") return { status: "revoked" };
    const personId = await activePersonId(eq(people.id, pass.personId));
    if (!personId) return { status: "unknown" };
    const drawn = passCodeWindowStart(parsed.window);
    return {
      status: "ok",
      personId,
      freshness: !drawn
        ? "static"
        : Math.abs(input.now.getTime() - drawn.getTime()) <=
            FRESH_SECONDS * 1000
          ? "fresh"
          : "stale",
    };
  }
  const legacy = parseDunaMemberCredential(found?.code ?? input.code);
  const memberId = legacy ? undefined : normalizeDunaMemberId(input.code);
  if (!legacy && !memberId) return { status: "unknown" };
  const personId = await activePersonId(
    legacy
      ? eq(people.membershipQrToken, legacy.token)
      : eq(people.dunaMemberId, memberId!),
  );
  return personId
    ? { status: "ok", personId, freshness: "legacy" }
    : { status: "unknown" };
}

/**
 * Retires a person's pass and issues a new one. Every code of the old pass
 * (and the earlier credential) stops resolving at once.
 */
export async function replaceMemberPass(input: {
  readonly organizationId: string;
  readonly actorPersonId: string;
  readonly personId: string;
  readonly reason: "lost" | "stolen" | "replaced" | "left-club";
  readonly requestId: string;
  readonly now: Date;
}): Promise<{ readonly personId: string; readonly replacedAt: string }> {
  const database = getDatabase();
  await database
    .update(memberPasses)
    .set({
      status: "revoked",
      revokedAt: input.now,
      revokedByPersonId: input.actorPersonId,
      revokeReason: input.reason,
    })
    .where(
      and(
        eq(memberPasses.personId, input.personId),
        eq(memberPasses.status, "active"),
      ),
    );
  // The earlier credential is a second way in to the same person.
  await database
    .update(people)
    .set({
      membershipQrToken: sql`replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')`,
      updatedAt: input.now,
    })
    .where(eq(people.id, input.personId));
  const pass = await ensureMemberPass(input.personId);
  await database.insert(auditLog).values({
    organizationId: input.organizationId,
    actorPersonId: input.actorPersonId,
    actorType: "person",
    action: "check-in.pass_replaced",
    entityType: "member-pass",
    entityId: pass.id,
    afterHash: stableHash({ personId: input.personId, reason: input.reason }),
    reason: `Pass replaced (${input.reason}).`,
    traceId: input.requestId,
    createdAt: input.now,
  });
  return { personId: input.personId, replacedAt: input.now.toISOString() };
}
