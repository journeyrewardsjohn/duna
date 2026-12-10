/**
 * Each HQ user's own demo club: open (create or reuse), reset, status, the
 * personas PR 3 presents, and the reaper. The club itself is a real
 * organization (`organizations.demo_kind = 'instance'`); see
 * ../demo-workspaces.ts for what keeps it out of public view, silent and
 * free of real money.
 */
import {
  demoDataRecords,
  demoDataSets,
  getDatabase,
  organizationMemberships,
  organizations,
} from "@duna/db";
import { log } from "@duna/observability";
import { and, asc, eq, isNotNull, like, lte, sql } from "drizzle-orm";
import { organizationSlug } from "../context";
import { clearDemoWorkspaceCache, DEMO_KIND } from "../demo-workspaces";
import { DEMO_TIMEZONE } from "./clock";
import {
  type DemoPersonaKey,
  demoPersonaKeys,
  demoPersonaLabels,
} from "./roster";

export const DEMO_CLUB_NAME = "Harbor Sands Beach Club";
/** The data set row that says whether a demo club is built. */
export const DEMO_DATA_SET_KEY = "demo-club";
/** A demo club nobody has opened for this long is deleted. */
export const DEMO_IDLE_DAYS = 30;
/** A build that has not finished in this long is treated as failed. */
export const DEMO_BUILD_LEASE_MS = 10 * 60_000;
const PERSONA_PREFIX = "persona:";

export type DemoClubState = "building" | "ready" | "failed";

export interface DemoClubSummary {
  readonly organizationId: string;
  readonly slug: string;
  readonly name: string;
  readonly state: DemoClubState;
  readonly expiresAt: string;
  readonly seededAt?: string;
}

export interface DemoClubPersona {
  readonly key: DemoPersonaKey;
  readonly label: string;
  readonly personId: string;
}

function expiry(now: Date): Date {
  return new Date(now.getTime() + DEMO_IDLE_DAYS * 86_400_000);
}

async function findDemoClub(personId: string) {
  const [row] = await getDatabase()
    .select({
      organization: organizations,
      dataSet: demoDataSets,
    })
    .from(organizations)
    .leftJoin(
      demoDataSets,
      and(
        eq(demoDataSets.organizationId, organizations.id),
        eq(demoDataSets.key, DEMO_DATA_SET_KEY),
      ),
    )
    .where(
      and(
        eq(organizations.demoOwnerPersonId, personId),
        eq(organizations.demoKind, DEMO_KIND),
      ),
    )
    .limit(1);
  return row;
}

export function stateOf(
  dataSet: typeof demoDataSets.$inferSelect | null | undefined,
  now: Date,
): DemoClubState {
  if (dataSet?.enabled) return "ready";
  if (!dataSet) return "failed";
  return now.getTime() - dataSet.updatedAt.getTime() > DEMO_BUILD_LEASE_MS
    ? "failed"
    : "building";
}

function summary(
  row: NonNullable<Awaited<ReturnType<typeof findDemoClub>>>,
  now: Date,
): DemoClubSummary {
  return {
    organizationId: row.organization.id,
    slug: row.organization.slug,
    name: row.organization.name,
    state: stateOf(row.dataSet, now),
    expiresAt: (row.organization.demoExpiresAt ?? expiry(now)).toISOString(),
    ...(row.dataSet?.enabledAt
      ? { seededAt: row.dataSet.enabledAt.toISOString() }
      : {}),
  };
}

export async function demoClubStatus(input: {
  readonly personId: string;
  readonly now: Date;
}): Promise<DemoClubSummary | undefined> {
  const row = await findDemoClub(input.personId);
  return row ? summary(row, input.now) : undefined;
}

/**
 * The caller's demo club, created when there is none. Opening makes the
 * caller its active Owner and pushes the idle expiry out again. Returns
 * whether the club still needs building (new, or a build that failed).
 */
export async function ensureDemoClub(input: {
  readonly personId: string;
  readonly now: Date;
  /** Recreate under this id (a rebuild keeps the club's id and address). */
  readonly organizationId?: string;
}): Promise<{ readonly club: DemoClubSummary; readonly needsSeed: boolean }> {
  const database = getDatabase();
  let row = await findDemoClub(input.personId);
  if (!row) {
    const id = input.organizationId ?? crypto.randomUUID();
    await database
      .insert(organizations)
      .values({
        id,
        slug: organizationSlug("Harbor Sands Demo", id),
        name: DEMO_CLUB_NAME,
        legalName: `${DEMO_CLUB_NAME} (demo)`,
        plan: "club",
        timezone: DEMO_TIMEZONE,
        currency: "USD",
        countryCode: "US",
        locality: "Santa Monica",
        administrativeArea: "CA",
        postalCode: "90401",
        latitude: 34.0083,
        longitude: -118.4988,
        marketLaunchEnabled: false,
        demoKind: DEMO_KIND,
        demoOwnerPersonId: input.personId,
        demoExpiresAt: expiry(input.now),
      })
      // One demo club per person (organization_demo_owner_unique): a second
      // tab opening at the same moment reuses the first one's club.
      .onConflictDoNothing();
    row = await findDemoClub(input.personId);
    if (!row) throw new Error("The demo club could not be created.");
  }
  const organizationId = row.organization.id;
  const claimed = await database
    .insert(demoDataSets)
    .values({
      organizationId,
      key: DEMO_DATA_SET_KEY,
      label: DEMO_CLUB_NAME,
      enabled: false,
      createdByPersonId: input.personId,
      createdAt: input.now,
      updatedAt: input.now,
    })
    .onConflictDoNothing()
    .returning({ id: demoDataSets.id });
  await database.batch([
    database
      .insert(organizationMemberships)
      .values({
        organizationId,
        personId: input.personId,
        role: "owner",
        scopes: [],
        active: true,
      })
      .onConflictDoUpdate({
        target: [
          organizationMemberships.organizationId,
          organizationMemberships.personId,
          organizationMemberships.role,
        ],
        set: { active: true, updatedAt: input.now },
      }),
    database
      .update(organizations)
      .set({ demoExpiresAt: expiry(input.now), updatedAt: input.now })
      .where(eq(organizations.id, organizationId)),
  ]);
  row = (await findDemoClub(input.personId))!;
  const club = summary(row, input.now);
  return {
    club,
    // A new club (this call claimed its data set) or a build that stalled.
    needsSeed: claimed.length > 0 || club.state === "failed",
  };
}

/** Marks the club built; the personas are recorded with it. */
export async function markDemoClubReady(input: {
  readonly organizationId: string;
  readonly personas: Readonly<Record<DemoPersonaKey, string>>;
  readonly now: Date;
}): Promise<void> {
  const database = getDatabase();
  const [dataSet] = await database
    .update(demoDataSets)
    .set({ enabled: true, enabledAt: input.now, updatedAt: input.now })
    .where(
      and(
        eq(demoDataSets.organizationId, input.organizationId),
        eq(demoDataSets.key, DEMO_DATA_SET_KEY),
      ),
    )
    .returning({ id: demoDataSets.id });
  if (!dataSet) throw new Error("The demo club's data set is missing.");
  await database
    .insert(demoDataRecords)
    .values(
      demoPersonaKeys.map((key) => ({
        dataSetId: dataSet.id,
        entityType: `${PERSONA_PREFIX}${key}`,
        entityId: input.personas[key],
      })),
    )
    .onConflictDoNothing();
}

/** Restarts the build lease (a retry of a failed build). */
export async function touchDemoBuild(organizationId: string, now: Date) {
  await getDatabase()
    .update(demoDataSets)
    .set({ enabled: false, updatedAt: now })
    .where(
      and(
        eq(demoDataSets.organizationId, organizationId),
        eq(demoDataSets.key, DEMO_DATA_SET_KEY),
      ),
    );
}

/**
 * The demo people PR 3 presents ("view as"), by stable persona key. Empty
 * until the club is built, and for any club that is not a demo club.
 */
export async function listDemoPersonas(
  organizationId: string,
): Promise<readonly DemoClubPersona[]> {
  const rows = await getDatabase()
    .select({
      entityType: demoDataRecords.entityType,
      personId: demoDataRecords.entityId,
    })
    .from(demoDataRecords)
    .innerJoin(demoDataSets, eq(demoDataSets.id, demoDataRecords.dataSetId))
    .innerJoin(organizations, eq(organizations.id, demoDataSets.organizationId))
    .where(
      and(
        eq(demoDataSets.organizationId, organizationId),
        eq(demoDataSets.key, DEMO_DATA_SET_KEY),
        isNotNull(organizations.demoKind),
        like(demoDataRecords.entityType, `${PERSONA_PREFIX}%`),
      ),
    )
    .orderBy(asc(demoDataRecords.entityType));
  const byKey = new Map(
    rows.map((row) => [row.entityType.slice(PERSONA_PREFIX.length), row]),
  );
  return demoPersonaKeys.flatMap((key) => {
    const row = byKey.get(key);
    return row
      ? [{ key, label: demoPersonaLabels[key], personId: row.personId }]
      : [];
  });
}

/**
 * Deletes a demo club and everything that depends on it or on its demo
 * people, in one server-side call (migration 0146). Refuses a real club.
 */
export async function deleteDemoClub(organizationId: string): Promise<boolean> {
  const result = await getDatabase().execute(
    sql`SELECT duna_delete_demo_organization(${organizationId}::uuid) AS deleted`,
  );
  clearDemoWorkspaceCache();
  const rows = (
    Array.isArray(result)
      ? result
      : ((result as { rows?: unknown[] }).rows ?? [])
  ) as { deleted?: boolean }[];
  return Boolean(rows[0]?.deleted);
}

/** The reaper: demo clubs nobody opened for {@link DEMO_IDLE_DAYS} days. */
export async function reapExpiredDemoClubs(input: {
  readonly now: Date;
  readonly limit?: number;
}): Promise<{ readonly deleted: number }> {
  const expired = await getDatabase()
    .select({ id: organizations.id })
    .from(organizations)
    .where(
      and(
        isNotNull(organizations.demoKind),
        lte(organizations.demoExpiresAt, input.now),
      ),
    )
    .orderBy(asc(organizations.demoExpiresAt))
    .limit(input.limit ?? 5);
  let deleted = 0;
  for (const { id } of expired) {
    try {
      if (await deleteDemoClub(id)) deleted += 1;
    } catch (error) {
      log.error("demo.reap_failed", {
        organizationId: id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return { deleted };
}
