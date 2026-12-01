/**
 * "The club running the event (its admins and staff)": who counts as a
 * club's staff, in one place. An active `organization_memberships` row of
 * that club, whatever the role (owner, director, manager, coach, front
 * desk, scorer, accountant).
 *
 * Both the video visibility gate (./video-link-gate.ts) and streams on a
 * match (./services/live/streams.ts) ask here, so the two cannot drift.
 * What a staff member may CHANGE is a different question, answered by
 * scopes (for streams: `sessions:write`).
 */
import { getDatabase, organizationMemberships } from "@duna/db";
import { and, eq, inArray } from "drizzle-orm";

type Reader = Pick<ReturnType<typeof getDatabase>, "select">;

export const clubStaffKey = (organizationId: string, personId: string) =>
  `${organizationId}:${personId}`;

/** The (club, person) pairs that are active staff, as `clubStaffKey`s. */
export async function activeClubStaff(
  organizationIds: readonly string[],
  personIds: readonly string[],
  database: Reader = getDatabase(),
): Promise<ReadonlySet<string>> {
  if (organizationIds.length === 0 || personIds.length === 0) return new Set();
  const rows = await database
    .select({
      organizationId: organizationMemberships.organizationId,
      personId: organizationMemberships.personId,
    })
    .from(organizationMemberships)
    .where(
      and(
        inArray(organizationMemberships.organizationId, [...organizationIds]),
        inArray(organizationMemberships.personId, [...personIds]),
        eq(organizationMemberships.active, true),
      ),
    );
  return new Set(
    rows.map((row) => clubStaffKey(row.organizationId, row.personId)),
  );
}

/** Whether this person is active staff of this club. */
export async function isClubStaff(
  organizationId: string,
  personId: string,
  database: Reader = getDatabase(),
): Promise<boolean> {
  return (await activeClubStaff([organizationId], [personId], database)).has(
    clubStaffKey(organizationId, personId),
  );
}
