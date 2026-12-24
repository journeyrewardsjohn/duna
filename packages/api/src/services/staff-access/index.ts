/**
 * Which clubs a person can open in HQ. Duna's roster decides who works at a
 * club; HQ opens a club through the identity provider. A person who accepted
 * an invitation was on the roster but not with the provider, so HQ offered
 * them a new club instead of theirs. `openStaffClubs` closes that gap: after
 * an invitation is accepted, and again whenever HQ lists a person's clubs.
 */
import {
  getDatabase,
  isDatabaseConfigured,
  organizationMemberships,
  organizations,
  people,
} from "@duna/db";
import { log } from "@duna/observability";
import { and, asc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { isWorkOSConfigured } from "../../workos-environment";
import { synchronizeWorkOSMembership } from "./identity-provider";

const STAFF_ROLES = [
  "owner",
  "manager",
  "coach",
  "front-desk",
  "scorekeeper",
  "accountant",
] as const;

export interface StaffClub {
  readonly organizationId: string;
  readonly workosOrganizationId: string;
  readonly name: string;
}

/** The clubs whose active staff this person is on, by Duna's own roster. */
export async function staffClubsOf(
  workosUserId: string,
): Promise<readonly StaffClub[]> {
  if (!isDatabaseConfigured()) return [];
  const rows = await getDatabase()
    .selectDistinct({
      organizationId: organizations.id,
      workosOrganizationId: organizations.workosOrganizationId,
      name: organizations.name,
    })
    .from(organizationMemberships)
    .innerJoin(
      organizations,
      eq(organizations.id, organizationMemberships.organizationId),
    )
    .innerJoin(people, eq(people.id, organizationMemberships.personId))
    .where(
      and(
        eq(people.workosUserId, workosUserId),
        eq(organizationMemberships.active, true),
        inArray(organizationMemberships.role, [...STAFF_ROLES]),
        // The Duna platform workspace is never a club, and a demo club has no
        // organization with the identity provider.
        isNull(organizations.systemKey),
        isNotNull(organizations.workosOrganizationId),
      ),
    )
    .orderBy(asc(organizations.name));
  return rows.flatMap((row) =>
    row.workosOrganizationId
      ? [{ ...row, workosOrganizationId: row.workosOrganizationId }]
      : [],
  );
}

/**
 * Makes sure HQ can open each of the person's clubs, except those in
 * `alreadyOpen` (identity provider organization ids). Safe to repeat. One
 * club failing never hides the others: it is logged and left out.
 */
export async function openStaffClubs(input: {
  readonly workosUserId: string;
  readonly alreadyOpen?: ReadonlySet<string>;
}): Promise<readonly StaffClub[]> {
  if (!isWorkOSConfigured()) return [];
  const clubs = await staffClubsOf(input.workosUserId);
  const opened = await Promise.all(
    clubs.map(async (club) => {
      if (input.alreadyOpen?.has(club.workosOrganizationId)) return club;
      try {
        await synchronizeWorkOSMembership({
          workosOrganizationId: club.workosOrganizationId,
          workosUserId: input.workosUserId,
        });
        return club;
      } catch (error) {
        log.error("staff_access.open_club_failed", {
          organizationId: club.organizationId,
          error,
        });
        return undefined;
      }
    }),
  );
  return opened.filter((club) => club !== undefined);
}

/** After an invitation is accepted. Never fails the acceptance itself. */
export async function openStaffClubsForPerson(personId: string): Promise<void> {
  try {
    const person = await getDatabase().query.people.findFirst({
      where: eq(people.id, personId),
      columns: { workosUserId: true },
    });
    if (person?.workosUserId) {
      await openStaffClubs({ workosUserId: person.workosUserId });
    }
  } catch (error) {
    log.error("staff_access.open_after_accept_failed", { personId, error });
  }
}
