import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const state = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@duna/db", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getDatabase: () => state.db,
  getTransactionalDatabase: () => state.db,
}));

import {
  academy,
  applyAllMigrations,
  createCatalogTestDatabase,
  seedAcademy,
  testActor as actor,
  walletState,
} from "../../catalog-booking.test-support";
import { startCatalogCheckout } from "../../catalog-checkout";
import { loadPlayerCatalogSessionBookings } from "../../catalog-session-bookings";
import {
  loadLessonToSchedule,
  loadUnscheduledLessons,
  scheduleLesson,
} from "./scheduling";

const { pg, db } = createCatalogTestDatabase();
state.db = db;
const { org, coach, players, now } = academy;
const [buyer, other] = [players[0]!, players[1]!];
const lesson = "63000000-0000-4000-8000-000000000001";
const lessonVariant = "63000000-0000-4000-8000-000000000002";
const secondCoach = "20000000-0000-4000-8000-000000000009";
let sequence = 0;

async function buyLesson(personId = buyer) {
  sequence += 1;
  const result = await startCatalogCheckout({
    actor: actor(personId),
    catalogItemId: lesson,
    catalogVariantId: lessonVariant,
    paymentMethod: "credit",
    quantity: 1,
    successUrl: "https://duna.test/ok",
    cancelUrl: "https://duna.test/cancel",
    idempotencyKey: `71000000-0000-4000-8000-${String(sequence).padStart(12, "0")}`,
    requestId: `lesson-${sequence}`,
    now,
  });
  expect(result.orderStatus).toBe("paid");
  return result.orderId;
}

function configure(configuration: Record<string, unknown>) {
  return pg.query("update catalog_items set configuration = $1 where id = $2", [
    JSON.stringify({
      durationMinutes: 60,
      deliveryMode: "online",
      coachAssignmentMode: "all",
      requiredCoachCount: 1,
      sessionSchedule: { mode: "flexible", timezone: "UTC" },
      ...configuration,
    }),
    lesson,
  ]);
}

/** The offer exactly as saved: nothing filled in for it. */
function save(configuration: Record<string, unknown>) {
  return pg.query("update catalog_items set configuration = $1 where id = $2", [
    JSON.stringify(configuration),
    lesson,
  ]);
}

beforeAll(async () => {
  await applyAllMigrations(pg);
}, 120_000);

beforeEach(async () => {
  await seedAcademy(pg);
  await pg.exec(`
    INSERT INTO catalog_items (id, organization_id, type, subtype, slug, title, status, allow_card, allow_credits, configuration)
      VALUES ('${lesson}', '${org}', 'service', 'private-lesson', 'private-lesson', 'Private lesson', 'active', false, true, '{}'::jsonb);
    INSERT INTO catalog_variants (id, organization_id, catalog_item_id, title)
      VALUES ('${lessonVariant}', '${org}', '${lesson}', 'Private lesson');
    INSERT INTO catalog_prices (organization_id, catalog_item_id, catalog_variant_id, payment_kind, credit_amount)
      VALUES ('${org}', '${lesson}', '${lessonVariant}', 'credit', 3);
  `);
  await configure({});
});

afterAll(async () => {
  await pg.close();
});

describe("a lesson bought without a time", () => {
  it("offers the coaches' open times, without the times a coach is already coaching", async () => {
    const orderId = await buyLesson();
    expect(
      (await loadUnscheduledLessons({ actor: actor(buyer) })).map(
        (entry) => entry.orderId,
      ),
    ).toEqual([orderId]);
    const lessonToSchedule = await loadLessonToSchedule({
      actor: actor(buyer),
      orderId,
      now,
    });
    expect(lessonToSchedule.mode).toBe("pick");
    expect(lessonToSchedule.coaches).toEqual([
      { personId: coach, displayName: "Coach" },
    ]);
    const starts = lessonToSchedule.times.map((time) => time.startsAt);
    // Nothing in the past, and every time carries the coach free then.
    expect(starts.every((start) => Date.parse(start) > now.getTime())).toBe(
      true,
    );
    expect(starts).toContain("2026-12-10T15:00:00.000Z");
    // The coach runs group training 17:00 to 18:00 that day.
    expect(starts).toContain("2026-12-10T16:00:00.000Z");
    expect(starts).not.toContain("2026-12-10T16:30:00.000Z");
    expect(starts).not.toContain("2026-12-10T17:00:00.000Z");
    expect(starts).not.toContain("2026-12-10T17:30:00.000Z");
    expect(starts).toContain("2026-12-10T18:00:00.000Z");
  });

  it("books the chosen coach and time once; the lesson then shows as a booking and takes no more credits", async () => {
    const orderId = await buyLesson();
    const before = (await walletState(pg, buyer))?.cached;
    const booking = await scheduleLesson({
      actor: actor(buyer),
      orderId,
      startsAt: "2026-12-08T09:00:00.000Z",
      coachPersonId: coach,
      requestId: "schedule-1",
      now,
    });
    expect(booking).toMatchObject({
      startsAt: "2026-12-08T09:00:00.000Z",
      endsAt: "2026-12-08T10:00:00.000Z",
      localDate: "2026-12-08",
      localTime: "09:00",
      coachNames: ["Coach"],
    });
    expect((await walletState(pg, buyer))?.cached).toBe(before);
    // The same request again answers with the same booking.
    expect(
      await scheduleLesson({
        actor: actor(buyer),
        orderId,
        startsAt: "2026-12-08T09:00:00.000Z",
        requestId: "schedule-1-again",
        now,
      }),
    ).toEqual(booking);
    await expect(
      scheduleLesson({
        actor: actor(buyer),
        orderId,
        startsAt: "2026-12-09T09:00:00.000Z",
        requestId: "schedule-other",
        now,
      }),
    ).rejects.toThrow(/already has a time/);
    expect(
      await pg.query(
        "select 1 from catalog_session_occurrences where catalog_item_id = $1",
        [lesson],
      ),
    ).toMatchObject({ rows: [{}] });
    expect(
      await loadLessonToSchedule({ actor: actor(buyer), orderId, now }),
    ).toMatchObject({ mode: "scheduled", booking });
    expect(await loadUnscheduledLessons({ actor: actor(buyer) })).toEqual([]);
    const bookings = await loadPlayerCatalogSessionBookings({
      actor: actor(buyer),
      scope: "upcoming",
      includeDependents: false,
      limit: 10,
      now,
    });
    expect(bookings.some((entry) => entry.startsAt === booking.startsAt)).toBe(
      true,
    );
  });

  it("a time one player took is gone for the next; with a second coach it is still open with that coach", async () => {
    const first = await buyLesson(buyer);
    const second = await buyLesson(other);
    await scheduleLesson({
      actor: actor(buyer),
      orderId: first,
      startsAt: "2026-12-08T09:00:00.000Z",
      requestId: "first",
      now,
    });
    const afterFirst = await loadLessonToSchedule({
      actor: actor(other),
      orderId: second,
      now,
    });
    // The only coach is taken 09:00 to 10:00: no start overlaps it.
    for (const taken of ["08:30", "09:00", "09:30"]) {
      expect(afterFirst.times.map((time) => time.startsAt)).not.toContain(
        `2026-12-08T${taken}:00.000Z`,
      );
    }
    await expect(
      scheduleLesson({
        actor: actor(other),
        orderId: second,
        startsAt: "2026-12-08T09:00:00.000Z",
        requestId: "second",
        now,
      }),
    ).rejects.toThrow(/just taken/);
    await pg.exec(`
      INSERT INTO people (id, display_name, handle) VALUES ('${secondCoach}', 'Second Coach', 'second-coach');
      INSERT INTO organization_staff_profiles (organization_id, person_id, staff_role, availability)
        VALUES ('${org}', '${secondCoach}', 'coach', '[{"weekday":2,"startsAt":"08:00","endsAt":"12:00"}]'::jsonb);
    `);
    const withSecond = await loadLessonToSchedule({
      actor: actor(other),
      orderId: second,
      now,
    });
    expect(withSecond.coaches.map((entry) => entry.displayName)).toEqual([
      "Coach",
      "Second Coach",
    ]);
    // 8 December 2026 is a Tuesday: 09:30 is free only with the second coach.
    expect(
      withSecond.times.find(
        (time) => time.startsAt === "2026-12-08T09:30:00.000Z",
      )?.coachPersonIds,
    ).toEqual([secondCoach]);
    // Asking for the coach who is taken is refused; nothing is booked.
    await expect(
      scheduleLesson({
        actor: actor(other),
        orderId: second,
        startsAt: "2026-12-08T09:30:00.000Z",
        coachPersonId: coach,
        requestId: "wrong-coach",
        now,
      }),
    ).rejects.toThrow(/just taken/);
    const booked = await scheduleLesson({
      actor: actor(other),
      orderId: second,
      startsAt: "2026-12-08T09:30:00.000Z",
      coachPersonId: secondCoach,
      requestId: "second-coach",
      now,
    });
    expect(booked.coachNames).toEqual(["Second Coach"]);
  });

  it("only the buyer can see or book it", async () => {
    const orderId = await buyLesson();
    await expect(
      loadLessonToSchedule({ actor: actor(other), orderId, now }),
    ).rejects.toThrow(/not found/);
    await expect(
      scheduleLesson({
        actor: actor(other),
        orderId,
        startsAt: "2026-12-08T09:00:00.000Z",
        requestId: "stranger",
        now,
      }),
    ).rejects.toThrow(/not found/);
  });

  it("a club that confirms times itself, or hides coach choice, is answered as it set things up", async () => {
    const orderId = await buyLesson();
    await configure({ schedulingStyle: "request-to-book" });
    expect(
      await loadLessonToSchedule({ actor: actor(buyer), orderId, now }),
    ).toMatchObject({ mode: "club-arranges", times: [] });
    await expect(
      scheduleLesson({
        actor: actor(buyer),
        orderId,
        startsAt: "2026-12-08T09:00:00.000Z",
        requestId: "request-style",
        now,
      }),
    ).rejects.toThrow(/confirms lesson times/);
    expect(await loadUnscheduledLessons({ actor: actor(buyer) })).toEqual([]);

    await configure({ customerCoachSelection: false });
    const hidden = await loadLessonToSchedule({
      actor: actor(buyer),
      orderId,
      now,
    });
    expect(hidden).toMatchObject({ mode: "pick", chooseCoach: false });
    expect(hidden.coaches).toEqual([]);
    expect(hidden.times[0]?.coachPersonIds).toEqual([]);
    await expect(
      scheduleLesson({
        actor: actor(buyer),
        orderId,
        startsAt: "2026-12-08T09:00:00.000Z",
        coachPersonId: coach,
        requestId: "coach-not-offered",
        now,
      }),
    ).rejects.toThrow(/just taken/);
  });

  it("an offer saved by the offer builder, with its length and booking rules under `service` and no dates, is booked the same way", async () => {
    // The shape of the live club's lessons: no top-level length or schedule.
    await save({
      source: "hq-offerings",
      flowVersion: 4,
      deliveryMode: "online",
      coachAssignmentMode: "all",
      requiredCoachCount: 1,
      customerCoachSelection: true,
      service: {
        capacity: 1,
        durationMinutes: 60,
        schedulingStyle: "coach-availability",
        bookingLeadHours: 12,
        bookingBufferMinutes: 30,
      },
    });
    const orderId = await buyLesson();
    expect(
      (await loadUnscheduledLessons({ actor: actor(buyer) })).map(
        (entry) => entry.orderId,
      ),
    ).toEqual([orderId]);
    const lessonToSchedule = await loadLessonToSchedule({
      actor: actor(buyer),
      orderId,
      now,
    });
    expect(lessonToSchedule).toMatchObject({
      mode: "pick",
      durationMinutes: 60,
    });
    const starts = lessonToSchedule.times.map((time) => time.startsAt);
    expect(starts.length).toBeGreaterThan(0);
    // The club asks for twelve hours' notice.
    expect(
      starts.every(
        (start) => Date.parse(start) >= now.getTime() + 12 * 3_600_000,
      ),
    ).toBe(true);
    // Thirty minutes clear either side of the coach's 17:00 to 18:00 group.
    expect(starts).toContain("2026-12-10T15:30:00.000Z");
    expect(starts).not.toContain("2026-12-10T16:00:00.000Z");
    expect(starts).not.toContain("2026-12-10T18:00:00.000Z");
    expect(starts).toContain("2026-12-10T18:30:00.000Z");
    const booking = await scheduleLesson({
      actor: actor(buyer),
      orderId,
      startsAt: "2026-12-10T15:30:00.000Z",
      requestId: "builder-shape",
      now,
    });
    expect(booking.endsAt).toBe("2026-12-10T16:30:00.000Z");

    // The same shape, with the club confirming times itself.
    const second = await buyLesson(other);
    await save({
      deliveryMode: "online",
      service: { durationMinutes: 30, schedulingStyle: "request-to-book" },
    });
    expect(
      await loadLessonToSchedule({ actor: actor(other), orderId: second, now }),
    ).toMatchObject({ mode: "club-arranges", durationMinutes: 30, times: [] });
    expect(await loadUnscheduledLessons({ actor: actor(other) })).toEqual([]);
  });
});
