/**
 * A group offering made from a template starts as a draft on the template's
 * Thursday 6 PM, whoever is free then. The club here is the production case:
 * its one coach (the owner) works Thursday mornings, and the evening hours
 * belong to a manager who is not one of the club's coaches. The draft saves
 * with no sessions; "no session fits your coaches" is said in plain words
 * when it goes on sale or when a live schedule changes, and the calendar
 * follows the schedule.
 */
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
  applyAllMigrations,
  createCatalogTestDatabase,
  testActor,
} from "./catalog-booking.test-support";
import {
  createCatalogItem,
  setCatalogItemStatus,
  updateCatalogItem,
} from "./catalog-service";
import { CatalogSessionFitError } from "./catalog-session-fit";

const { pg, db } = createCatalogTestDatabase();
state.db = db;

const org = "10000000-0000-4000-8000-0000000000f1";
/** Director with the owner and coach memberships: the club's only coach. */
const owner = "20000000-0000-4000-8000-0000000000f1";
/** Manager, not a coach, with the evening hours. */
const manager = "20000000-0000-4000-8000-0000000000f2";
const venue = "60000000-0000-4000-8000-0000000000f1";
/** Wednesday 9 December 2026, 5 PM in New York. */
const now = new Date("2026-12-09T22:00:00.000Z");
const actor = testActor(owner, org);

const hours = (weekdays: readonly number[], startsAt: string, endsAt: string) =>
  JSON.stringify(weekdays.map((weekday) => ({ weekday, startsAt, endsAt })));

/** What HQ's Semi-private template sends, with its schedule under `service` too. */
function template(startsAt = "18:00") {
  const sessionSchedule = {
    mode: "recurring",
    timezone: "America/New_York",
    startsOn: "2026-12-10",
    endsOn: "2027-01-28",
    weekly: [{ weekday: 4, startsAt }],
    blackoutDates: [],
  };
  return {
    capacity: 2,
    durationMinutes: 60,
    sessionSchedule,
    deliveryMode: "venue",
    venueId: venue,
    coachAssignmentMode: "all",
    requiredCoachCount: 1,
    service: {
      durationMinutes: 60,
      capacity: 2,
      bookingLeadHours: 12,
      bookingBufferMinutes: 15,
      schedulingStyle: "coach-availability",
      sessionSchedule,
    },
  };
}

async function createDraft() {
  const saved = await createCatalogItem({
    actor,
    type: "service",
    subtype: "group-lesson",
    title: "Semi-private",
    visibility: "public",
    taxable: false,
    allowCard: false,
    allowCash: true,
    allowCredits: false,
    membershipRequired: false,
    priceMinor: 10_000,
    options: [],
    media: [],
    configuration: template(),
    confirmed: true,
    idempotencyKey: crypto.randomUUID(),
    requestId: "test",
    now,
  });
  return saved.id;
}

const save = (catalogItemId: string, configuration: Record<string, unknown>) =>
  updateCatalogItem({
    actor,
    catalogItemId,
    title: "Semi-private",
    visibility: "public",
    configuration,
    requestId: "test",
    now,
  });

const publish = (catalogItemId: string) =>
  setCatalogItemStatus({
    actor,
    catalogItemId,
    status: "active",
    confirmed: true,
    requestId: "test",
    now,
  });

async function sessions(catalogItemId: string) {
  const result = await pg.query<{ local_time: string; coaches: string[] }>(
    `select local_time, coach_person_ids as coaches
       from catalog_session_occurrences
      where catalog_item_id = $1 order by starts_at`,
    [catalogItemId],
  );
  return result.rows;
}

async function status(catalogItemId: string) {
  const result = await pg.query<{ status: string }>(
    `select status from catalog_items where id = $1`,
    [catalogItemId],
  );
  return result.rows[0]!.status;
}

beforeAll(async () => {
  await applyAllMigrations(pg);
}, 120_000);
beforeEach(async () => {
  await pg.exec(`
    TRUNCATE organizations, people CASCADE;
    INSERT INTO organizations (id, slug, name, currency, timezone)
      VALUES ('${org}', 'fit-test', 'Fit Test Academy', 'USD', 'America/New_York');
    INSERT INTO venues (id, organization_id, slug, name, timezone, status)
      VALUES ('${venue}', '${org}', 'fit-test-courts', 'Fit Test Courts', 'America/New_York', 'active');
    INSERT INTO people (id, display_name, handle) VALUES
      ('${owner}', 'Olivia Owner', 'olivia-owner'),
      ('${manager}', 'Marco Manager', 'marco-manager');
    INSERT INTO organization_memberships (organization_id, person_id, role) VALUES
      ('${org}', '${owner}', 'owner'), ('${org}', '${owner}', 'coach'),
      ('${org}', '${manager}', 'manager');
    INSERT INTO organization_staff_profiles (organization_id, person_id, staff_role, availability, created_at) VALUES
      ('${org}', '${owner}', 'director', '${hours([4], "07:00", "10:00")}'::jsonb, '2026-11-01T00:00:00.000Z'),
      ('${org}', '${manager}', 'manager', '${hours([0, 1, 2, 3, 4, 5, 6], "09:00", "19:00")}'::jsonb, '2026-11-01T00:00:00.000Z');
  `);
});
afterAll(() => pg.close());

describe("a group offering from a template", () => {
  it("saves as a draft with no sessions when no coach is free at the template's time", async () => {
    const id = await createDraft();
    expect(await status(id)).toBe("draft");
    expect(await sessions(id)).toEqual([]);
  });

  it("says what to change when it goes on sale, and stays a draft", async () => {
    const id = await createDraft();
    const refusal = await publish(id).catch((error: unknown) => error);
    expect(refusal).toBeInstanceOf(CatalogSessionFitError);
    expect((refusal as Error).message).toBe(
      "No coach is free for any session in this offering's schedule. The next is Thursday, December 10 at 6:00 PM (60 minutes) and can use Olivia Owner. Change the time in Schedule and sessions, choose who runs it in People, or add those hours in Team › Availability.",
    );
    expect(await status(id)).toBe("draft");
  });

  it("goes on sale once its time fits the coach, with the sessions on the calendar", async () => {
    const id = await createDraft();
    await save(id, template("08:00"));
    const made = await sessions(id);
    expect(made).toHaveLength(8);
    expect(made[0]).toEqual({ local_time: "08:00:00", coaches: [owner] });
    await publish(id);
    expect(await status(id)).toBe("active");
  });

  it("goes on sale when the manager with those hours is chosen to run it", async () => {
    const id = await createDraft();
    await save(id, {
      coachAssignmentMode: "selected",
      coachPersonIds: [manager],
    });
    await publish(id);
    expect(await sessions(id)).toHaveLength(8);
    expect((await sessions(id))[0]).toEqual({
      local_time: "18:00:00",
      coaches: [manager],
    });
  });
});

describe("changing the schedule of an offering on sale", () => {
  it("refuses a time no coach can run and keeps the sessions it had", async () => {
    const id = await createDraft();
    await save(id, template("08:00"));
    await publish(id);
    await expect(save(id, template("18:00"))).rejects.toThrow(
      "This offering is on sale, so the change was not saved. No coach is free for any session",
    );
    expect((await sessions(id)).map((row) => row.local_time)).toEqual(
      Array.from({ length: 8 }, () => "08:00:00"),
    );
  });

  it("moves the sessions nobody has booked to the new time", async () => {
    const id = await createDraft();
    await save(id, template("08:00"));
    await publish(id);
    await save(id, template("09:00"));
    expect((await sessions(id)).map((row) => row.local_time)).toEqual(
      Array.from({ length: 8 }, () => "09:00:00"),
    );
  });
});
