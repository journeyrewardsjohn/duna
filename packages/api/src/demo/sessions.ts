/**
 * Lessons, clinics, open play and the junior academy: sessions created and
 * published through the operator service (each at a moment before it
 * starts, so past sessions really were published ahead of time), with
 * players booked into them. Persona bookings go through the real checkout;
 * the rest of a roster is written as confirmed registrations, which is what
 * checkout leaves behind for them.
 */
import { getDatabase, registrations } from "@duna/db";
import { startEventCheckout } from "../checkout";
import { createProgramSession, publishSession } from "../operator-service";
import type { DemoMoment } from "./clock";
import {
  count,
  type DemoSeedContext,
  demoUrls,
  personActor,
  personId,
  seedRequest,
} from "./context";
import { profileCoachName, profileSession } from "./profile";

interface SessionPlan {
  readonly title: string;
  readonly description: string;
  readonly kind: "clinic" | "open-play" | "private-lesson";
  readonly start: DemoMoment;
  readonly minutes: number;
  readonly capacity: number;
  readonly priceMinor: number;
  readonly court: number;
  /** Booked through checkout (personas). */
  readonly checkout?: readonly string[];
  /** Booked directly. */
  readonly roster: readonly string[];
}

const eligible = { status: "eligible", reasons: [], overrideAllowed: false };

async function seedSession(context: DemoSeedContext, plan: SessionPlan) {
  const actor = context.owner;
  const publishedAt = new Date(
    Math.min(
      plan.start.at.getTime() - 7 * 86_400_000,
      context.clock.now.getTime() - 60_000,
    ),
  );
  const end = new Date(plan.start.at.getTime() + plan.minutes * 60_000);
  const session = await createProgramSession({
    actor,
    title: plan.title,
    description: plan.description,
    kind: plan.kind,
    venueId: context.venueId!,
    courtId: context.courtIds[plan.court % context.courtIds.length],
    localStartsAt: plan.start.local,
    localEndsAt: localEndOf(plan.start, plan.minutes),
    capacity: plan.capacity,
    minimumCapacity: 1,
    priceMinor: plan.priceMinor,
    confirmedPrice: true,
    requestId: seedRequest("session"),
    now: publishedAt,
  });
  await publishSession({
    actor,
    sessionId: session.id,
    confirmed: true,
    requestId: seedRequest("session-publish"),
    now: publishedAt,
  });
  const bookedAt = new Date(publishedAt.getTime() + 3_600_000);
  for (const key of plan.checkout ?? []) {
    await startEventCheckout({
      actor: personActor(context, key),
      sessionId: session.id,
      isDunaPlus: false,
      paymentSurface: "hosted",
      successUrl: demoUrls.success,
      cancelUrl: demoUrls.cancel,
      idempotencyKey: crypto.randomUUID(),
      requestId: seedRequest("session-checkout"),
      now: bookedAt,
    });
  }
  const past = end.getTime() < context.clock.now.getTime();
  if (plan.roster.length > 0) {
    await getDatabase()
      .insert(registrations)
      .values(
        plan.roster.map((key, index) => ({
          sessionId: session.id,
          personId: personId(context, key),
          status: "confirmed" as const,
          eligibilityDecision: eligible,
          eligibilityRuleVersion: 0,
          // Most players checked in to a session that has happened.
          checkedInAt:
            past && index % 5 !== 4
              ? new Date(plan.start.at.getTime() - 10 * 60_000)
              : null,
          createdAt: bookedAt,
          updatedAt: bookedAt,
        })),
      );
  }
  count(context, `sessions:${plan.kind}`);
  count(context, "bookings", plan.roster.length + (plan.checkout?.length ?? 0));
  return session.id;
}

function localEndOf(start: DemoMoment, minutes: number): string {
  const [date, time] = start.local.split("T") as [string, string];
  const [hour, minute] = time.split(":").map(Number) as [number, number];
  const total = hour * 60 + minute + minutes;
  return `${date}T${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

export async function seedSessions(context: DemoSeedContext): Promise<void> {
  const { clock } = context;
  const clinicPlayers = [
    ["grace", "owen", "hana", "ivy", "camila", "mei", "theo", "noor"],
    ["luca", "tessa", "andre", "sofia-g", "diego", "ben", "felix"],
  ] as const;
  const plans: SessionPlan[] = [];
  // The intermediate clinic, Tuesdays at 18:00: two held, three ahead.
  for (const week of [-14, -7, 0, 7, 14]) {
    const offset = week + ((9 - weekdayOf(clock.today)) % 7);
    plans.push({
      title: "Intermediate skills clinic",
      description:
        "Serve receive, transition and side-out patterns for 3.5–5.0 players.",
      kind: "clinic",
      start: clock.day(offset, 18),
      minutes: 90,
      capacity: 12,
      priceMinor: 3_500,
      court: 0,
      checkout: week === 7 ? ["jordan"] : undefined,
      roster: clinicPlayers[Math.abs(week / 7) % 2]!.slice(0, week > 7 ? 4 : 7),
    });
  }
  // The junior academy, Saturdays at 9:00.
  for (const week of context.profile.juniors ? [-7, 0, 7, 14] : []) {
    const offset = week + ((13 - weekdayOf(clock.today)) % 7);
    plans.push({
      title: "Junior academy (ages 8–13)",
      description: "Footwork, passing and small-sided games for juniors.",
      kind: "clinic",
      start: clock.day(offset, 9),
      minutes: 90,
      capacity: 12,
      priceMinor: 2_500,
      court: 1,
      roster: ["mateo", "lucia", "tobi", "nora", "dev", "zara"].slice(
        0,
        week > 0 ? 4 : 6,
      ),
    });
  }
  plans.push(
    {
      title: "Friday night open play",
      description: "Mixed-level open play; we rotate you onto a court.",
      kind: "open-play",
      start: clock.day(2, 18, 30),
      minutes: 150,
      capacity: 24,
      priceMinor: 1_500,
      court: 2,
      roster: ["nate", "kai", "hana", "theo", "camila", "ivy", "andre"],
    },
    {
      title: `Private lesson with ${profileCoachName(context.profile, 0)}`,
      description: "One-on-one: serve and serve receive.",
      kind: "private-lesson",
      start: clock.day(-3, 7),
      minutes: context.profile.privateLesson.minutes,
      capacity: 1,
      priceMinor: context.profile.privateLesson.priceMinor,
      court: 3,
      roster: ["noor"],
    },
    {
      title: `Private lesson with ${profileCoachName(context.profile, 1)}`,
      description: "One-on-one: blocking footwork.",
      kind: "private-lesson",
      start: clock.day(1, 7, 30),
      minutes: context.profile.privateLesson.minutes,
      capacity: 1,
      priceMinor: context.profile.privateLesson.priceMinor,
      court: 3,
      roster: ["jordan"],
    },
    {
      title: `Private lesson with ${profileCoachName(context.profile, 0)}`,
      description: "Teen tournament prep: shot selection.",
      kind: "private-lesson",
      start: clock.day(4, 16),
      minutes: context.profile.privateLesson.minutes,
      capacity: 1,
      priceMinor: context.profile.privateLesson.priceMinor,
      court: 4,
      roster: ["ella"],
    },
    {
      title: "Beginner clinic: your first month",
      description: "For new members: passing, setting and the rules.",
      kind: "clinic",
      start: clock.day(3, 17),
      minutes: 75,
      capacity: 10,
      priceMinor: 2_000,
      court: 5,
      checkout: ["lily"],
      roster: ["mei", "ruth"],
    },
  );
  for (const plan of plans) {
    await seedSession(context, profileSession(context.profile, plan));
  }
}

/** 0 = Sunday, for a "YYYY-MM-DD" date. */
function weekdayOf(date: string): number {
  return new Date(`${date}T12:00:00Z`).getUTCDay();
}
