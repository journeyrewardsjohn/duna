/**
 * A new club with no coach on its team puts on one clinic: four guest coaches
 * by name, one morning, 48 places. It goes from a template draft to on sale
 * to booked, and the calendar follows every change without touching a booked
 * session.
 */
import {
  afterAll,
  afterEach,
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
} from "../../catalog-booking.test-support";
import { startCatalogCheckout } from "../../catalog-checkout";
import {
  createCatalogItem,
  loadPublicCoaches,
  loadPublicOrganizationStorefront,
  setCatalogItemStatus,
  updateCatalogItem,
} from "../../catalog-service";
import { CatalogSessionFitError } from "../../catalog-session-fit";
import { loadCoachingStaff } from "../../coaching-staff";
import {
  loadOperatorWorkspace,
  updateStaffProfile,
} from "../../operator-service";
import { loadOrganizationStaff, loadStaff } from "../team-availability/shared";
import { loadPayStaff } from "../team-pay/data";
import { assertClubStaff } from "../training-programs/shared";
import {
  addGuestCoach,
  type GuestCoachContext,
  removeGuestCoach,
  renameGuestCoach,
} from ".";

const { pg, db } = createCatalogTestDatabase();
state.db = db;

const org = "10000000-0000-4000-8000-0000000000a1";
const otherOrg = "10000000-0000-4000-8000-0000000000a2";
const owner = "20000000-0000-4000-8000-0000000000a1";
const player = "30000000-0000-4000-8000-0000000000a1";
const venue = "60000000-0000-4000-8000-0000000000a1";
const zone = "Pacific/Honolulu";
const now = new Date("2026-12-24T20:00:00.000Z");
const actor = testActor(owner, org);
const context: GuestCoachContext = {
  actor,
  organizationId: org,
  now,
  requestId: "test",
};

/** What HQ's Clinic template sends: Thursdays at 6 PM, every coach. */
const template = {
  capacity: 12,
  durationMinutes: 60,
  sessionSchedule: {
    mode: "recurring",
    timezone: zone,
    startsOn: "2026-12-31",
    endsOn: "2027-02-18",
    weekly: [{ weekday: 4, startsAt: "18:00" }],
    blackoutDates: [],
  },
  deliveryMode: "venue",
  venueId: venue,
  coachAssignmentMode: "all",
  requiredCoachCount: 1,
  service: { schedulingStyle: "coach-availability" },
};

const oneMorning = (date: string, startsAt = "09:00") => ({
  durationMinutes: 120,
  sessionSchedule: {
    mode: "one-off",
    timezone: zone,
    weekly: [],
    oneOff: [{ date, startsAt }],
    blackoutDates: [],
  },
});

const draftClinic = async () =>
  (
    await createCatalogItem({
      actor,
      type: "service",
      subtype: "group-lesson",
      title: "New Year clinic",
      visibility: "public",
      taxable: false,
      allowCard: false,
      allowCash: true,
      allowCredits: false,
      membershipRequired: false,
      priceMinor: 12_000,
      options: [],
      media: [],
      configuration: template,
      requestId: "test",
      now,
    })
  ).id;

const save = (catalogItemId: string, configuration: Record<string, unknown>) =>
  updateCatalogItem({
    actor,
    catalogItemId,
    title: "New Year clinic",
    visibility: "public",
    configuration,
    requestId: "test",
    now,
  });

const setStatus = (
  catalogItemId: string,
  status: "draft" | "active" | "archived",
) =>
  setCatalogItemStatus({
    actor,
    catalogItemId,
    status,
    confirmed: true,
    requestId: "test",
    now,
  });

async function sessions(catalogItemId: string) {
  const result = await pg.query<{
    id: string;
    starts: string;
    coaches: string[];
    capacity: number;
  }>(
    `select id, to_char(starts_at at time zone '${zone}', 'YYYY-MM-DD HH24:MI') as starts,
            coach_person_ids as coaches, capacity
       from catalog_session_occurrences where catalog_item_id = $1 order by starts_at`,
    [catalogItemId],
  );
  return result.rows;
}

const status = async (id: string) =>
  (
    await pg.query<{ status: string }>(
      `select status from catalog_items where id = $1`,
      [id],
    )
  ).rows[0]!.status;

async function fourGuests() {
  const guests = [];
  for (const displayName of ["Ana Reef", "Ben Shore", "Cy Tide", "Dee Wave"]) {
    guests.push(await addGuestCoach(context, { displayName }));
  }
  return guests.map((guest) => guest.personId);
}

/** The clinic on sale: 2 January, 9 to 11, four guests, 48 places. */
async function liveClinic() {
  const id = await draftClinic();
  const coachPersonIds = await fourGuests();
  await save(id, {
    ...oneMorning("2027-01-02"),
    capacity: 48,
    coachAssignmentMode: "selected",
    coachPersonIds,
    requiredCoachCount: 4,
  });
  await setStatus(id, "active");
  return { id, coachPersonIds };
}

async function book(catalogItemId: string, occurrenceId: string, quantity = 1) {
  const variant = await pg.query<{ id: string }>(
    `select id from catalog_variants where catalog_item_id = $1`,
    [catalogItemId],
  );
  return startCatalogCheckout({
    actor: testActor(player),
    catalogItemId,
    catalogVariantId: variant.rows[0]!.id,
    paymentMethod: "cash",
    quantity,
    catalogSessionOccurrenceId: occurrenceId,
    successUrl: "",
    cancelUrl: "",
    idempotencyKey: crypto.randomUUID(),
    requestId: crypto.randomUUID(),
    now,
  });
}

beforeAll(async () => {
  await applyAllMigrations(pg);
}, 120_000);
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now });
  await pg.exec(`
    TRUNCATE organizations, people CASCADE;
    INSERT INTO organizations (id, slug, name, currency, timezone) VALUES
      ('${org}', 'new-club', 'New Club', 'USD', '${zone}'),
      ('${otherOrg}', 'other-club', 'Other Club', 'USD', '${zone}');
    INSERT INTO venues (id, organization_id, slug, name, timezone, status)
      VALUES ('${venue}', '${org}', 'the-beach', 'The Beach', '${zone}', 'active');
    INSERT INTO people (id, display_name, handle) VALUES
      ('${owner}', 'Olivia Owner', 'olivia-owner'), ('${player}', 'Pat Player', 'pat-player');
    INSERT INTO organization_memberships (organization_id, person_id, role)
      VALUES ('${org}', '${owner}', 'owner');
  `);
});
afterEach(() => vi.useRealTimers());
afterAll(() => pg.close());

describe("a clinic run by guest coaches", () => {
  it("saves as a draft with no sessions before anyone can run it", async () => {
    const id = await draftClinic();
    expect(await status(id)).toBe("draft");
    expect(await sessions(id)).toEqual([]);
    const refusal = await setStatus(id, "active").catch((error) => error);
    expect(refusal).toBeInstanceOf(CatalogSessionFitError);
    expect(refusal.message).toContain("no coach to run it");
    expect(await status(id)).toBe("draft");
  });

  it("goes on sale for one morning with all four, and takes a booking", async () => {
    const { id, coachPersonIds } = await liveClinic();
    const [session, ...rest] = await sessions(id);
    expect(rest).toEqual([]);
    expect(session).toMatchObject({ starts: "2027-01-02 09:00", capacity: 48 });
    expect([...session!.coaches].sort()).toEqual([...coachPersonIds].sort());

    const offer = (
      await loadPublicOrganizationStorefront("new-club")
    )?.catalog.find((item) => item.id === id);
    expect(offer?.upcomingOccurrences).toHaveLength(1);
    expect(
      offer?.upcomingOccurrences[0]?.availableCoaches
        .map((coach) => coach.displayName)
        .sort(),
    ).toEqual(["Ana Reef", "Ben Shore", "Cy Tide", "Dee Wave"]);

    await book(id, session!.id, 3);
    const [booked] = await sessions(id);
    expect(booked!.coaches).toHaveLength(4);
  });

  it("follows a change of date, coaches and places until someone books", async () => {
    const { id, coachPersonIds } = await liveClinic();
    await save(id, { ...oneMorning("2027-01-03"), capacity: 40 });
    expect(await sessions(id)).toMatchObject([
      { starts: "2027-01-03 09:00", capacity: 40 },
    ]);
    await save(id, {
      coachPersonIds: coachPersonIds.slice(0, 1),
      requiredCoachCount: 1,
    });
    expect((await sessions(id))[0]!.coaches).toEqual([coachPersonIds[0]]);
  });

  it("keeps a booked session's time and coaches, and never goes below its bookings", async () => {
    const { id, coachPersonIds } = await liveClinic();
    const [first] = await sessions(id);
    await book(id, first!.id, 3);
    await save(id, {
      ...oneMorning("2027-01-03"),
      capacity: 2,
      coachPersonIds: coachPersonIds.slice(0, 1),
      requiredCoachCount: 1,
    });
    const after = await sessions(id);
    expect(after).toMatchObject([
      { id: first!.id, starts: "2027-01-02 09:00", capacity: 48 },
      { starts: "2027-01-03 09:00", capacity: 2 },
    ]);
    expect(after[0]!.coaches).toHaveLength(4);
    await save(id, { capacity: 60 });
    expect((await sessions(id)).map((row) => row.capacity)).toEqual([60, 60]);
  });

  it("leaves a date the club cancelled cancelled", async () => {
    const { id } = await liveClinic();
    await pg.query(
      `update catalog_session_occurrences set status = 'cancelled' where catalog_item_id = $1`,
      [id],
    );
    await save(id, { capacity: 50 });
    const rows = await pg.query<{ status: string }>(
      `select status from catalog_session_occurrences where catalog_item_id = $1`,
      [id],
    );
    expect(rows.rows).toEqual([{ status: "cancelled" }]);
  });

  it("refuses a live change that leaves no session, and keeps the old one", async () => {
    const { id } = await liveClinic();
    await expect(save(id, oneMorning("2026-12-01"))).rejects.toThrow(
      "This offering is on sale, so the change was not saved. This offering has no date ahead.",
    );
    expect(await sessions(id)).toMatchObject([{ starts: "2027-01-02 09:00" }]);
  });

  it("can't sell times picked from a guest, who has no hours", async () => {
    const { id } = await liveClinic();
    await setStatus(id, "draft");
    await save(id, {
      sessionSchedule: { mode: "flexible", timezone: zone },
      requiredCoachCount: 1,
    });
    await expect(setStatus(id, "active")).rejects.toThrow(
      "Ana Reef, Ben Shore and 2 more are guest coaches with no hours in Duna",
    );
  });
});

describe("who a guest coach is", () => {
  it("is a private name with no contact, access, hours or pay", async () => {
    const guest = await addGuestCoach(context, { displayName: "Ana Reef" });
    const [person] = (
      await pg.query(
        `select email, phone_e164, profile_claim_status, profile_visibility from people where id = $1`,
        [guest.personId],
      )
    ).rows;
    expect(person).toEqual({
      email: null,
      phone_e164: null,
      profile_claim_status: "unclaimed",
      profile_visibility: "private",
    });
    const access = await pg.query(
      `select 1 from organization_memberships where person_id = $1`,
      [guest.personId],
    );
    expect(access.rows).toEqual([]);
    expect(await loadPayStaff(org)).toEqual([]);
    expect(await loadOrganizationStaff(org)).toEqual([]);
    expect(await loadPublicCoaches({ organizationSlug: "new-club" })).toEqual(
      [],
    );
    await expect(assertClubStaff(org, [guest.personId])).rejects.toThrow();
    const [profile] = (
      await pg.query<{ id: string }>(
        `select id from organization_staff_profiles where person_id = $1`,
        [guest.personId],
      )
    ).rows;
    await expect(loadStaff(org, profile!.id)).rejects.toThrow();
    // Chosen by name only: never one of "every coach".
    expect(await loadCoachingStaff(org)).toMatchObject([
      { personId: guest.personId, guest: true, coaches: false },
    ]);
    const workspace = await loadOperatorWorkspace(org);
    expect(workspace.staff).toMatchObject([
      { personId: guest.personId, guest: true, coaches: false },
    ]);
  });

  it("can't be given access through the team editor", async () => {
    const guest = await addGuestCoach(context, { displayName: "Ana Reef" });
    await expect(
      updateStaffProfile({
        actor: { ...actor, roles: ["owner"], scopes: ["*"] },
        personId: guest.personId,
        displayName: "Ana Reef",
        role: "manager",
        workerClassification: "not-set",
        compensationModel: "not-set",
        countryCode: "US",
        availability: [],
        blackoutDates: [],
        active: true,
        confirmed: true,
        requestId: "test",
        now,
      }),
    ).rejects.toThrow("A guest coach has only a name");
  });

  it("is added once per name, and comes back as the same person", async () => {
    const guest = await addGuestCoach(context, { displayName: "Ana Reef" });
    await expect(
      addGuestCoach(context, { displayName: "ana reef" }),
    ).rejects.toThrow("Ana Reef is already a guest coach on your team.");
    const second = await addGuestCoach(context, { displayName: "Ben Shore" });
    await expect(
      renameGuestCoach(context, {
        personId: second.personId,
        displayName: "Ana Reef",
      }),
    ).rejects.toThrow("already a guest coach");
    await removeGuestCoach(context, { personId: guest.personId });
    expect(
      await addGuestCoach(context, { displayName: "Ana Reef" }),
    ).toMatchObject({ personId: guest.personId, active: true });
    // Another club's guest of the same name is another person.
    const elsewhere = { ...context, organizationId: otherOrg };
    expect(
      (await addGuestCoach(elsewhere, { displayName: "Ana Reef" })).personId,
    ).not.toBe(guest.personId);
    await expect(
      removeGuestCoach(elsewhere, { personId: second.personId }),
    ).rejects.toThrow("isn't on your team");
  });

  it("stays while an offering or a booked session needs them", async () => {
    const { id, coachPersonIds } = await liveClinic();
    const [ana, ben] = coachPersonIds as [string, string];
    await expect(removeGuestCoach(context, { personId: ben })).rejects.toThrow(
      "Ben Shore is chosen to run New Year clinic. Choose someone else in its People first.",
    );
    await book(id, (await sessions(id))[0]!.id);
    await save(id, { coachPersonIds: [ana], requiredCoachCount: 1 });
    await expect(removeGuestCoach(context, { personId: ben })).rejects.toThrow(
      "People have booked a session of New Year clinic with Ben Shore.",
    );
    // Once the session has been played they can go; it keeps their name.
    const later = { ...context, now: new Date("2027-01-04T00:00:00.000Z") };
    await removeGuestCoach(later, { personId: ben });
    expect((await sessions(id))[0]!.coaches).toContain(ben);
  });
});
