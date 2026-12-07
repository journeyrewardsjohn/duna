/**
 * View as a demo member: the grant HQ starts and duna.coach honours.
 *
 * A grant is the audit row written when it starts (`audit_log`, action
 * `demo.view_as.start`): the row names the real person (`actor_person_id`),
 * the demo club (`organization_id`) and the demo person (`entity_id`), and
 * holds only the SHA-256 of the grant's 32-byte secret (`after_hash`). The
 * token is `<audit id>.<secret>`. HQ and duna.coach are separate deployments
 * that share the database but not a signing secret, so the database is the
 * one place both can check; every request re-checks the live rules below,
 * so a grant also ends when the club is reset, expires or changes hands.
 *
 * A grant is honoured for two hours, and only while: the club is still a demo
 * club owned by the same real person and not past its expiry, and the person
 * is still one of that club's sample people with no sign-in of their own.
 */
import { randomUUID } from "node:crypto";
import { auditLog, getDatabase, organizations, people } from "@duna/db";
import { and, eq } from "drizzle-orm";
import { randomSecret, safeEqual, sha256Hex } from "../connect/tokens";
import { VIEW_AS_SECONDS } from "./cookie";

export const VIEW_AS_AUDIT_ACTION = "demo.view_as.start";

const TOKEN_PATTERN =
  /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([A-Za-z0-9_-]{43})$/;

export class ViewAsError extends Error {
  constructor(
    readonly code: "FORBIDDEN" | "NOT_FOUND",
    message: string,
  ) {
    super(message);
    this.name = "ViewAsError";
  }
}

type PersonRow = typeof people.$inferSelect;

export interface ViewAsGrant {
  readonly grantId: string;
  readonly realPersonId: string;
  readonly organizationId: string;
  readonly person: PersonRow;
  readonly expiresAt: Date;
}

interface DemoClubRow {
  readonly demoKind: string | null;
  readonly demoOwnerPersonId: string | null;
  readonly demoExpiresAt: Date | null;
}

/** The rules a grant needs both when it starts and on every request. */
function grantAllowed(input: {
  readonly realPersonId: string;
  readonly organizationId: string;
  readonly club: DemoClubRow | undefined;
  readonly person: PersonRow | undefined;
  readonly now: Date;
}): boolean {
  const { club, person } = input;
  return Boolean(
    club?.demoKind &&
    club.demoOwnerPersonId === input.realPersonId &&
    (!club.demoExpiresAt || club.demoExpiresAt > input.now) &&
    person &&
    person.demoOrganizationId === input.organizationId &&
    !person.workosUserId,
  );
}

function grantExpiry(startedAt: Date, club: DemoClubRow): Date {
  const twoHours = new Date(startedAt.getTime() + VIEW_AS_SECONDS * 1_000);
  return club.demoExpiresAt && club.demoExpiresAt < twoHours
    ? club.demoExpiresAt
    : twoHours;
}

/**
 * Starts viewing as one of the caller's own demo club's sample people and
 * writes the audit row that is the grant. Refuses a real member, a person
 * with a sign-in, and anyone in a demo club the caller does not own.
 */
export async function startViewAs(input: {
  readonly realPersonId: string;
  readonly targetPersonId: string;
  readonly now: Date;
  readonly requestId?: string;
  readonly ipAddress?: string;
}): Promise<{
  readonly token: string;
  readonly expiresAt: Date;
  readonly organizationId: string;
  readonly displayName: string;
}> {
  const database = getDatabase();
  const person = await database.query.people.findFirst({
    where: eq(people.id, input.targetPersonId),
  });
  const organizationId = person?.demoOrganizationId;
  const club = organizationId
    ? await database.query.organizations.findFirst({
        where: eq(organizations.id, organizationId),
        columns: {
          demoKind: true,
          demoOwnerPersonId: true,
          demoExpiresAt: true,
        },
      })
    : undefined;
  if (
    !organizationId ||
    !club ||
    !grantAllowed({
      realPersonId: input.realPersonId,
      organizationId,
      club,
      person,
      now: input.now,
    })
  ) {
    throw new ViewAsError(
      "FORBIDDEN",
      "Only the sample people of your own demo club can be viewed as.",
    );
  }
  const grantId = randomUUID();
  const secret = randomSecret();
  await database.insert(auditLog).values({
    id: grantId,
    organizationId,
    actorPersonId: input.realPersonId,
    actorType: "person",
    action: VIEW_AS_AUDIT_ACTION,
    entityType: "person",
    entityId: input.targetPersonId,
    // The grant's secret, hashed: the token is `<this row's id>.<secret>`.
    afterHash: sha256Hex(secret),
    reason: `Viewing the demo club as ${person!.displayName}.`,
    traceId: input.requestId,
    ipAddress: input.ipAddress,
    createdAt: input.now,
  });
  return {
    token: `${grantId}.${secret}`,
    expiresAt: grantExpiry(input.now, club),
    organizationId,
    displayName: person!.displayName,
  };
}

/**
 * The grant a token names, or undefined when it is malformed, tampered with,
 * expired, or no longer allowed by the rules above.
 */
export async function resolveViewAsGrant(
  token: string,
  now: Date,
): Promise<ViewAsGrant | undefined> {
  const match = TOKEN_PATTERN.exec(token);
  if (!match) return undefined;
  const [, grantId, secret] = match as unknown as [string, string, string];
  const database = getDatabase();
  const [row] = await database
    .select({
      createdAt: auditLog.createdAt,
      secretHash: auditLog.afterHash,
      realPersonId: auditLog.actorPersonId,
      organizationId: auditLog.organizationId,
      personId: auditLog.entityId,
      demoKind: organizations.demoKind,
      demoOwnerPersonId: organizations.demoOwnerPersonId,
      demoExpiresAt: organizations.demoExpiresAt,
    })
    .from(auditLog)
    .innerJoin(organizations, eq(organizations.id, auditLog.organizationId))
    .where(
      and(eq(auditLog.id, grantId), eq(auditLog.action, VIEW_AS_AUDIT_ACTION)),
    )
    .limit(1);
  if (
    !row?.secretHash ||
    !row.realPersonId ||
    !row.organizationId ||
    !safeEqual(sha256Hex(secret), row.secretHash)
  ) {
    return undefined;
  }
  const expiresAt = grantExpiry(row.createdAt, row);
  if (now >= expiresAt || now < row.createdAt) return undefined;
  const person = await database.query.people.findFirst({
    where: eq(people.id, row.personId),
  });
  if (
    !grantAllowed({
      realPersonId: row.realPersonId,
      organizationId: row.organizationId,
      club: row,
      person,
      now,
    })
  ) {
    return undefined;
  }
  return {
    grantId,
    realPersonId: row.realPersonId,
    organizationId: row.organizationId,
    person: person!,
    expiresAt,
  };
}
