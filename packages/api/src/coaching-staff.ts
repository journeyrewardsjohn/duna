/**
 * Who can run a lesson. One definition for the storefront, checkout, lesson
 * scheduling and the offer editor, so a club cannot save an offer the public
 * page then shows with no coach.
 *
 * A staff profile has one day-to-day role, but a Director or Manager can also
 * coach. Duna records that in two ways:
 *  - an active `coach` membership next to the staff profile (what "add myself
 *    to the working team" writes for an Owner or Director), which makes them
 *    one of the club's coaches everywhere;
 *  - being named on one lesson's "Chosen coaches" list.
 */
import { and, eq } from "drizzle-orm";
import {
  getDatabase,
  organizationMemberships,
  organizationStaffProfiles,
  people,
} from "@duna/db";

/** Staff roles a club can put on a lesson by name. */
const LESSON_ROLES: ReadonlySet<string> = new Set([
  "coach",
  "director",
  "manager",
]);

export type CoachingStaffMember = {
  readonly personId: string;
  readonly displayName: string;
  readonly email: string | null;
  readonly availability: readonly Record<string, unknown>[];
  /** One of the club's coaches: counted by an "every coach" lesson. */
  readonly coaches: boolean;
};

/** Whether an active staff member is one of the club's coaches. */
export function isClubCoach(
  staffRole: string,
  hasActiveCoachMembership: boolean,
): boolean {
  return staffRole === "coach" || hasActiveCoachMembership;
}

/**
 * Active staff who can be on a lesson: the club's coaches, plus Directors and
 * Managers (who run a lesson only when it names them).
 */
export async function loadCoachingStaff(
  organizationId: string,
): Promise<CoachingStaffMember[]> {
  const rows = await getDatabase()
    .select({
      personId: organizationStaffProfiles.personId,
      displayName: people.displayName,
      email: people.email,
      availability: organizationStaffProfiles.availability,
      staffRole: organizationStaffProfiles.staffRole,
      coachMembershipId: organizationMemberships.id,
    })
    .from(organizationStaffProfiles)
    .innerJoin(people, eq(organizationStaffProfiles.personId, people.id))
    .leftJoin(
      organizationMemberships,
      and(
        eq(
          organizationMemberships.organizationId,
          organizationStaffProfiles.organizationId,
        ),
        eq(
          organizationMemberships.personId,
          organizationStaffProfiles.personId,
        ),
        eq(organizationMemberships.role, "coach"),
        eq(organizationMemberships.active, true),
      ),
    )
    .where(
      and(
        eq(organizationStaffProfiles.organizationId, organizationId),
        eq(organizationStaffProfiles.active, true),
      ),
    );
  return rows
    .filter((row) => LESSON_ROLES.has(row.staffRole))
    .map(({ staffRole, coachMembershipId, ...member }) => ({
      ...member,
      coaches: isClubCoach(staffRole, coachMembershipId !== null),
    }));
}

/**
 * The staff who run one lesson: the people it names when it has chosen
 * coaches, otherwise every coach the club has today.
 */
export function lessonCoaches<
  Member extends Pick<CoachingStaffMember, "personId" | "coaches">,
>(
  staff: readonly Member[],
  configuration:
    | {
        readonly coachAssignmentMode: "all" | "selected";
        readonly coachPersonIds: readonly string[];
      }
    | undefined,
): Member[] {
  return configuration?.coachAssignmentMode === "selected" &&
    configuration.coachPersonIds.length > 0
    ? staff.filter((member) =>
        configuration.coachPersonIds.includes(member.personId),
      )
    : staff.filter((member) => member.coaches);
}
