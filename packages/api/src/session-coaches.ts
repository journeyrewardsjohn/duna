import { calendarBusyBlocks, calendarConnections, getDatabase } from "@duna/db";
import { and, eq, gt } from "drizzle-orm";
import { lessonCoaches, loadCoachingStaff } from "./coaching-staff";
import { loadBookingAvailability } from "./services/team-availability";
import {
  parseSessionDeliveryConfiguration,
  type SessionCoachAvailability,
  type SessionDeliveryConfiguration,
} from "./session-delivery";

/**
 * The coaches who may deliver an offer, each with what decides whether they
 * are free at a time: schedules, blackouts, time off and calendar busy
 * blocks. Undefined when the offer has no session schedule.
 */
export async function loadSessionCoaches(input: {
  readonly organizationId: string;
  readonly itemConfiguration: Readonly<Record<string, unknown>>;
  readonly now: Date;
  /** The club's time zone, for a lesson saved without set dates. */
  readonly timezone?: string;
}): Promise<
  | {
      readonly configuration: SessionDeliveryConfiguration & {
        readonly sessionSchedule: NonNullable<
          SessionDeliveryConfiguration["sessionSchedule"]
        >;
      };
      readonly coaches: readonly SessionCoachAvailability[];
    }
  | undefined
> {
  const configuration = parseSessionDeliveryConfiguration(
    input.itemConfiguration,
    { timezone: input.timezone },
  );
  if (!configuration?.sessionSchedule) return undefined;
  const database = getDatabase();
  const [staff, busy] = await Promise.all([
    loadCoachingStaff(input.organizationId),
    database
      .select({
        personId: calendarConnections.personId,
        startsAt: calendarBusyBlocks.startsAt,
        endsAt: calendarBusyBlocks.endsAt,
      })
      .from(calendarBusyBlocks)
      .innerJoin(
        calendarConnections,
        eq(calendarBusyBlocks.calendarConnectionId, calendarConnections.id),
      )
      .where(
        and(
          eq(calendarBusyBlocks.organizationId, input.organizationId),
          eq(calendarBusyBlocks.transparency, "busy"),
          eq(calendarConnections.status, "active"),
          gt(calendarBusyBlocks.endsAt, input.now),
        ),
      )
      .limit(10_000),
  ]);
  const assigned = lessonCoaches(staff, configuration);
  const assignedCoachIds = assigned.map((coach) => coach.personId);
  // B3a: schedules, blackouts and approved time off from the new tables.
  const staffAvailability = await loadBookingAvailability({
    organizationId: input.organizationId,
    personIds: assignedCoachIds,
    range: {
      startsAt: input.now,
      endsAt: new Date(input.now.getTime() + 731 * 86_400_000),
    },
  });
  return {
    configuration: {
      ...configuration,
      sessionSchedule: configuration.sessionSchedule,
    },
    coaches: assigned.map((coach) => ({
      personId: coach.personId,
      displayName: coach.displayName,
      availability: coach.availability,
      email: coach.email ?? undefined,
      ...(coach.guest ? { guest: true } : {}),
      staffAvailability: staffAvailability.get(coach.personId),
      busyRanges: busy
        .filter((range) => range.personId === coach.personId)
        .map((range) => ({
          startsAt: range.startsAt.toISOString(),
          endsAt: range.endsAt.toISOString(),
        })),
    })),
  };
}
