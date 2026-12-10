/**
 * Who counts as a coach. One definition for "Every coach" on an offering,
 * session generation, the storefront, checkout, lesson scheduling, the offer
 * editor and the public coach list, so a club cannot save an offer the public
 * page then shows with no coach.
 *
 * A staff profile has one day-to-day role. A Coach is always one of the
 * club's coaches. A Director or Manager is one when "Activate for coaching"
 * is on for them (`organization_staff_profiles.coaching_active`), and can
 * always be named on one lesson's "Chosen coaches" list. Memberships decide
 * what a person may do in Duna; they do not decide who coaches.
 */
import { and, eq, inArray, or } from "drizzle-orm";
import { getDatabase, organizationStaffProfiles, people } from "@duna/db";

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

/** Roles that become a coach with "Activate for coaching". */
export function canActivateForCoaching(staffRole: string): boolean {
  return staffRole === "director" || staffRole === "manager";
}

/** Whether an active staff member is one of the club's coaches. */
export function isClubCoach(
  staffRole: string,
  coachingActive: boolean,
): boolean {
  return (
    staffRole === "coach" ||
    (coachingActive && canActivateForCoaching(staffRole))
  );
}

/** The same rule as a query condition on `organization_staff_profiles`. */
export function clubCoachCondition() {
  return or(
    eq(organizationStaffProfiles.staffRole, "coach"),
    and(
      eq(organizationStaffProfiles.coachingActive, true),
      inArray(organizationStaffProfiles.staffRole, ["director", "manager"]),
    ),
  );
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
      coachingActive: organizationStaffProfiles.coachingActive,
    })
    .from(organizationStaffProfiles)
    .innerJoin(people, eq(organizationStaffProfiles.personId, people.id))
    .where(
      and(
        eq(organizationStaffProfiles.organizationId, organizationId),
        eq(organizationStaffProfiles.active, true),
      ),
    );
  return rows
    .filter((row) => LESSON_ROLES.has(row.staffRole))
    .map(({ staffRole, coachingActive, ...member }) => ({
      ...member,
      coaches: isClubCoach(staffRole, coachingActive),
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
