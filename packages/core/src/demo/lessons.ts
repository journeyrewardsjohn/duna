/**
 * Demo fixtures: lessons (PAY-FOLLOW). What `player.lessons.toSchedule`
 * returns in demo mode: a paid private lesson at the demo club with two
 * coaches and open times over the next days, derived from the `now` the
 * caller passes in. Illustrative demo data; no real people or clubs. Typed
 * structurally (this package never imports `@duna/api`).
 */
import { demoOrganization, demoPeople } from "../demo";

const theo = demoPeople.find((person) => person.handle === "theopark")!;
const sam = demoPeople.find((person) => person.handle === "samrivera")!;

const DAY = 86_400_000;
/** Wall times offered each demo day, with the coaches free then. */
const OFFERED = [
  { localTime: "08:00", coaches: [theo.id, sam.id] },
  { localTime: "09:30", coaches: [theo.id] },
  { localTime: "16:00", coaches: [sam.id] },
  { localTime: "17:30", coaches: [theo.id, sam.id] },
] as const;

export function demoLessonToSchedule(input: {
  readonly orderId: string;
  readonly now: Date;
}) {
  const times = [1, 2, 4, 5].flatMap((offset, dayIndex) => {
    const localDate = new Date(input.now.getTime() + offset * DAY)
      .toISOString()
      .slice(0, 10);
    return OFFERED.filter((_, index) => (index + dayIndex) % 4 !== 3).map(
      (slot) => {
        const startsAt = new Date(`${localDate}T${slot.localTime}:00.000Z`);
        return {
          startsAt: startsAt.toISOString(),
          endsAt: new Date(startsAt.getTime() + 60 * 60_000).toISOString(),
          localDate,
          localTime: slot.localTime,
          coachPersonIds: [...slot.coaches],
        };
      },
    );
  });
  return {
    orderId: input.orderId,
    catalogItemId: "d01f0000-0000-4000-8000-000000000003",
    title: "Private lesson",
    organizationId: demoOrganization.id,
    organizationSlug: demoOrganization.slug,
    organizationName: demoOrganization.name,
    durationMinutes: 60,
    timezone: "UTC",
    mode: "pick" as const,
    chooseCoach: true,
    coaches: [
      { personId: sam.id, displayName: sam.displayName },
      { personId: theo.id, displayName: theo.displayName },
    ],
    times,
  };
}

/** The booking the demo answers with for any chosen time. */
export function demoLessonBooking(input: {
  readonly startsAt: string;
  readonly coachPersonId?: string;
}) {
  const startsAt = new Date(input.startsAt);
  const coach = [theo, sam].find((person) => person.id === input.coachPersonId);
  return {
    occurrenceId: "d01f0000-0000-4000-8000-000000000901",
    startsAt: startsAt.toISOString(),
    endsAt: new Date(startsAt.getTime() + 60 * 60_000).toISOString(),
    localDate: startsAt.toISOString().slice(0, 10),
    localTime: startsAt.toISOString().slice(11, 16),
    timezone: "UTC",
    coachNames: [(coach ?? theo).displayName],
  };
}
