/**
 * Location-aware arrival against every real migration in in-memory
 * Postgres: a check-in by arrival and its refusals, pay-then-sign ordering,
 * a guardian's phone for a junior, the switches and their junior rules, who
 * may see an ETA (coach, desk, guardian; nobody else, never money), what is
 * kept and deleted, the Lock Screen throttle and the nearby area.
 */
import * as schema from "@duna/db/schema";
import { drizzle } from "drizzle-orm/pglite";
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
  testActor,
} from "../../catalog-booking.test-support";
import { startCatalogCheckout } from "../../catalog-checkout";
import type { ApiActor } from "../../context";
import { createApiContext } from "../../context";
import { roleScopes } from "../../role-scopes";
import { createCaller } from "../../router";
import {
  pushArrivalActivity,
  reportNearbyArea,
  runArrivalRetention,
  type NearbyFinder,
} from ".";

void drizzle;
void schema;
const { pg, db } = createCatalogTestDatabase();
state.db = db;
const { org, coach, owner, players, item, variant, occurrence } = academy;

/** Thirty minutes before the academy's session starts. */
const at = new Date("2026-12-10T16:30:00.000Z");
const venue = "61000000-0000-4000-8000-000000000001";
const court = "62000000-0000-4000-8000-000000000001";
const booking = "63000000-0000-4000-8000-000000000001";
const eventSession = "65000000-0000-4000-8000-000000000002";
const juniorOrder = "66000000-0000-4000-8000-000000000002";
const waiver = "68000000-0000-4000-8000-000000000001";
const junior = "31000000-0000-4000-8000-000000000001";
const stranger = "31000000-0000-4000-8000-000000000002";
const [booked, guardian, courtPlayer] = players as unknown as [
  string,
  string,
  string,
];
const deskPerson = players[6]!;
const scorerPerson = players[7]!;
const otherCoach = players[5]!;
const pier = { latitude: 32.7157, longitude: -117.1611 };

const staff = (
  personId: string,
  role: "front-desk" | "coach" | "scorekeeper" | "manager",
): ApiActor => ({
  ...testActor(personId, org),
  roles: [role],
  scopes: roleScopes[role],
});
const frontDesk = staff(deskPerson, "front-desk");
const coachActor = staff(coach, "coach");
const scorer = staff(scorerPerson, "scorekeeper");
const manager = staff(owner, "manager");

const api = (actor: ApiActor, now = at) =>
  createCaller(createApiContext({ actor, now }));
const key = () => crypto.randomUUID();

const here = (now = at, over: Record<string, unknown> = {}) => ({
  latitude: pier.latitude + 0.0003,
  longitude: pier.longitude,
  accuracyMeters: 10,
  capturedAt: new Date(now.getTime() - 4_000).toISOString(),
  ...over,
});

const self = (actor: ApiActor, extra: Record<string, unknown> = {}, now = at) =>
  api(actor, now).player.checkIn.self({
    organizationId: org,
    at: now.toISOString(),
    idempotencyKey: key(),
    ...extra,
  });

const turn = (
  actor: ApiActor,
  switchKey: "arrivalCheckIn" | "shareEta" | "nearbySuggestions",
  value: boolean,
  personId?: string,
) =>
  api(actor).player.arrival.setPreference({
    key: switchKey,
    value,
    ...(personId ? { personId } : {}),
    idempotencyKey: key(),
  });

function book(personId: string) {
  return startCatalogCheckout({
    actor: testActor(personId),
    catalogItemId: item,
    catalogVariantId: variant,
    paymentMethod: "credit",
    quantity: 1,
    catalogSessionOccurrenceId: occurrence,
    successUrl: "",
    cancelUrl: "",
    idempotencyKey: crypto.randomUUID(),
    requestId: crypto.randomUUID(),
    now: academy.now,
  });
}

async function count(table: string, where = "true") {
  const result = await pg.query<{ count: number }>(
    `select count(*)::int as count from ${table} where ${where}`,
  );
  return result.rows[0]!.count;
}

const session = { kind: "catalog-session" as const, id: occurrence };
const teen = testActor(junior, undefined, "teen");

beforeAll(() => applyAllMigrations(pg), 120_000);
afterAll(() => pg.close());
beforeEach(async () => {
  await seedAcademy(pg);
  await pg.exec(`
    DELETE FROM arrival_etas; DELETE FROM arrival_activity_updates;
    DELETE FROM nearby_areas; DELETE FROM location_preferences;
    INSERT INTO people (id, display_name, handle, is_minor, age_band)
      VALUES ('${junior}', 'Mia Lewis', 'mia-lewis', true, 'teen'),
             ('${stranger}', 'Somebody Else', 'somebody-else', false, 'adult');
    INSERT INTO guardianships (guardian_id, minor_id, relationship, verified, review_status, can_approve_spending)
      VALUES ('${guardian}', '${junior}', 'parent', true, 'verified', true);
    INSERT INTO organization_participants (organization_id, person_id, relationship, status)
      VALUES ('${org}', '${junior}', 'player', 'active');
    INSERT INTO organization_memberships (organization_id, person_id, role)
      VALUES ('${org}', '${deskPerson}', 'front-desk'), ('${org}', '${scorerPerson}', 'scorekeeper');
    INSERT INTO venues (id, organization_id, slug, name, timezone, locality, latitude, longitude)
      VALUES ('${venue}', '${org}', 'pier', 'Pier Courts', 'UTC', 'San Diego', ${pier.latitude}, ${pier.longitude});
    INSERT INTO courts (id, venue_id, name, qr_token) VALUES ('${court}', '${venue}', 'Court 3', 'court-3-token');
    INSERT INTO court_bookings (id, organization_id, venue_id, court_id, person_id, starts_at, ends_at, status, payment_mode, total_amount_minor, idempotency_key)
      VALUES ('${booking}', '${org}', '${venue}', '${court}', '${courtPlayer}', '2026-12-10T17:00:00Z', '2026-12-10T18:00:00Z', 'confirmed', 'split', 4000, 'arrival-booking');
    INSERT INTO court_booking_participants (booking_id, person_id, invite_token, role, status, share_amount_minor)
      VALUES ('${booking}', '${courtPlayer}', 'arrival-token', 'organizer', 'organizer', 2000);
    INSERT INTO sessions (id, program_id, venue_id, title, slug, starts_at, ends_at, timezone, status, capacity)
      VALUES ('${eventSession}', null, '${venue}', 'Winter Doubles', 'winter-doubles', '2026-12-10T17:00:00Z', '2026-12-10T22:00:00Z', 'UTC', 'published', 40);
    INSERT INTO orders (id, organization_id, buyer_person_id, status, currency, subtotal_minor, total_minor, idempotency_key)
      VALUES ('${juniorOrder}', '${org}', '${guardian}', 'paid', 'USD', 3500, 3500, 'arrival-junior-order');
    INSERT INTO registrations (session_id, person_id, status, eligibility_decision, order_id)
      VALUES ('${eventSession}', '${junior}', 'confirmed', '{}'::jsonb, '${juniorOrder}');
  `);
  await book(booked);
  await book(guardian);
});

describe("checking in by arrival", () => {
  it("is on by default; a tap alone stays off", async () => {
    const settings = await api(frontDesk).operator.checkIn.settings();
    expect(settings).toMatchObject({
      arrivalCheckIn: true,
      selfCheckIn: false,
      arrivalRadiusMeters: 150,
    });
    expect((await self(testActor(booked))).todo[0]?.code).toBe(
      "SELF_CHECK_IN_OFF",
    );
  });

  it("checks a member in when the phone is at the place, and keeps only the fact", async () => {
    const done = await self(testActor(booked), { arrival: here() });
    expect(done).toMatchObject({
      status: "checked-in",
      by: "arrival",
      target: session,
    });
    const rows = await pg.query<Record<string, unknown>>(
      `select * from check_ins where person_id = '${booked}'`,
    );
    expect(rows.rows).toHaveLength(1);
    expect(rows.rows[0]).toMatchObject({
      method: "arrival",
      surface: "self",
      place_id: venue,
    });
    // The position is nowhere: not on the ledger, the audit log or the key.
    const kept = JSON.stringify([
      rows.rows,
      (await pg.query(`select * from audit_log`)).rows,
      (await pg.query(`select * from idempotency_records`)).rows,
    ]);
    expect(kept).not.toContain("32.71");
    expect(kept).not.toContain("117.16");
    expect(await count("audit_log", "action = 'check-in.confirmed'")).toBe(1);
    // Again, with a new key: nothing more is written.
    expect((await self(testActor(booked), { arrival: here() })).status).toBe(
      "already-checked-in",
    );
    expect(await count("check_ins")).toBe(1);
  });

  it("replays the same key and does not write twice", async () => {
    const request = {
      organizationId: org,
      at: at.toISOString(),
      idempotencyKey: key(),
    };
    const first = await api(testActor(booked)).player.checkIn.self({
      ...request,
      arrival: here(),
    });
    // A retry may carry a newer position: still the same request.
    const second = await api(testActor(booked)).player.checkIn.self({
      ...request,
      arrival: here(at, { latitude: pier.latitude }),
    });
    expect(second).toEqual(first);
    expect(await count("check_ins")).toBe(1);
  });

  it("refuses a phone that is elsewhere, a stale position and a vague one", async () => {
    const person = testActor(booked);
    expect(
      (await self(person, { arrival: here(at, { latitude: 32.74 }) })).todo[0]
        ?.code,
    ).toBe("NOT_AT_THE_PLACE");
    expect(
      (
        await self(person, {
          arrival: here(at, {
            capturedAt: new Date(at.getTime() - 10 * 60_000).toISOString(),
          }),
        })
      ).todo[0]?.code,
    ).toBe("LOCATION_NOT_FRESH");
    expect(
      (await self(person, { arrival: here(at, { accuracyMeters: 400 }) }))
        .todo[0]?.code,
    ).toBe("LOCATION_NOT_FRESH");
    expect(await count("check_ins")).toBe(0);
  });

  it("holds the club's window and honours the club's switches and radius", async () => {
    const early = new Date("2026-12-10T15:00:00.000Z");
    expect(
      (await self(testActor(booked), { arrival: here(early) }, early)).todo[0],
    ).toMatchObject({ code: "TOO_EARLY", opensAt: "2026-12-10T16:00:00.000Z" });
    // About 330 m north: outside 150 m, inside 500 m.
    const near = here(at, { latitude: pier.latitude + 0.003 });
    expect(
      (await self(testActor(booked), { arrival: near })).todo[0]?.code,
    ).toBe("NOT_AT_THE_PLACE");
    await api(frontDesk).operator.checkIn.setSettings({
      arrivalRadiusMeters: 500,
      idempotencyKey: key(),
    });
    expect((await self(testActor(booked), { arrival: near })).status).toBe(
      "checked-in",
    );
    await api(frontDesk).operator.checkIn.setSettings({
      arrivalCheckIn: false,
      idempotencyKey: key(),
    });
    expect(
      (await self(testActor(guardian), { arrival: here() })).todo[0]?.code,
    ).toBe("SELF_CHECK_IN_OFF");
    // With a tap allowed, a phone elsewhere still checks in, as "app".
    await api(frontDesk).operator.checkIn.setSettings({
      arrivalCheckIn: true,
      selfCheckIn: true,
      idempotencyKey: key(),
    });
    expect(
      await self(testActor(guardian), {
        arrival: here(at, { latitude: 32.9 }),
      }),
    ).toMatchObject({ status: "checked-in", by: "app" });
    expect(await count("check_ins", "method = 'app'")).toBe(1);
  });

  it("walks through payment, then the waiver, then checks in", async () => {
    await pg.exec(`
      INSERT INTO waiver_documents (id, organization_id, title, slug, status)
        VALUES ('${waiver}', '${org}', 'Club waiver', 'club-waiver', 'active');
      INSERT INTO waiver_assignments (organization_id, waiver_document_id, scope, required)
        VALUES ('${org}', '${waiver}', 'all-members', true);
    `);
    const person = testActor(courtPlayer);
    const first = await self(person, { arrival: here() });
    expect(first.status).toBe("refused");
    expect(first.todo.map((todo) => todo.code)).toEqual([
      "PAYMENT_OWED",
      "WAIVER_NEEDED",
    ]);
    // Their own amount, as the server holds it; where to sign.
    expect(first.todo[0]).toMatchObject({ amountMinor: 2000, currency: "USD" });
    expect(first.todo[1]!.url).toContain("/waivers/complete");
    // The same list from anywhere: paying and signing can happen on the way.
    expect(
      (await self(person, { arrival: here(at, { latitude: 33.2 }) })).todo.map(
        (todo) => todo.code,
      ),
    ).toEqual(["PAYMENT_OWED", "WAIVER_NEEDED"]);
    await pg.exec(
      `update court_booking_participants set status = 'paid', paid_at = now() where booking_id = '${booking}'`,
    );
    expect(
      (await self(person, { arrival: here() })).todo.map((todo) => todo.code),
    ).toEqual(["WAIVER_NEEDED"]);
    await pg.exec(`delete from waiver_assignments`);
    expect(await self(person, { arrival: here() })).toMatchObject({
      status: "checked-in",
      by: "arrival",
      target: { kind: "court-booking", id: booking },
    });
    expect(await count("check_ins")).toBe(1);
  });
});

describe("juniors", () => {
  it("sends a junior to the desk until arrival check-in is on for them", async () => {
    expect((await self(teen, { arrival: here() })).todo[0]?.code).toBe(
      "ASK_THE_DESK",
    );
    // A tap alone never checks a junior in, whatever the club allows.
    await api(frontDesk).operator.checkIn.setSettings({
      selfCheckIn: true,
      idempotencyKey: key(),
    });
    await turn(teen, "arrivalCheckIn", true);
    expect((await self(teen)).todo[0]?.code).toBe("ASK_THE_DESK");
    expect(await self(teen, { arrival: here() })).toMatchObject({
      status: "checked-in",
      by: "arrival",
      target: { kind: "session", id: eventSession },
    });
  });

  it("lets a verified guardian's phone check the junior in, and nobody else's", async () => {
    await turn(testActor(guardian), "arrivalCheckIn", true, junior);
    await expect(
      self(testActor(stranger), { arrival: here(), forPersonId: junior }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(
      await self(testActor(guardian), {
        arrival: here(),
        forPersonId: junior,
        target: { kind: "session", id: eventSession },
      }),
    ).toMatchObject({ status: "checked-in", by: "arrival" });
    expect(
      await count(
        "check_ins",
        `person_id = '${junior}' and recorded_by_person_id = '${guardian}' and method = 'arrival'`,
      ),
    ).toBe(1);
  });

  it("keeps an under-13's switches off until a guardian turns them on; nearby never", async () => {
    await pg.exec(
      `update people set age_band = 'under-13' where id = '${junior}'`,
    );
    const child = testActor(junior, undefined, "under-13");
    const mine = await api(child).player.arrival.preferences();
    expect(mine.me).toMatchObject({
      under13: true,
      switches: {
        arrivalCheckIn: false,
        shareEta: false,
        nearbySuggestions: false,
      },
      mayTurnOn: {
        arrivalCheckIn: false,
        shareEta: false,
        nearbySuggestions: false,
      },
    });
    await expect(turn(child, "shareEta", true)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    const family = await turn(testActor(guardian), "shareEta", true, junior);
    expect(family.juniors).toHaveLength(1);
    expect(family.juniors[0]).toMatchObject({
      displayName: "Mia L.",
      switches: { shareEta: true },
      mayTurnOn: { shareEta: true, nearbySuggestions: false },
    });
    await expect(
      turn(testActor(guardian), "nearbySuggestions", true, junior),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    // The junior may always turn it off again.
    expect((await turn(child, "shareEta", false)).me.switches.shareEta).toBe(
      false,
    );
    await expect(
      turn(testActor(stranger), "shareEta", true, junior),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(
      await count("audit_log", "action = 'arrival.preference_changed'"),
    ).toBe(2);
  });

  it("lets a teen share an ETA; only a guardian turns nearby suggestions on", async () => {
    expect((await turn(teen, "shareEta", true)).me.switches.shareEta).toBe(
      true,
    );
    await expect(turn(teen, "nearbySuggestions", true)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(
      (await turn(testActor(guardian), "nearbySuggestions", true, junior))
        .juniors[0]!.switches.nearbySuggestions,
    ).toBe(true);
  });
});

describe("F27: two location-switch changes at once", () => {
  it("a guardian turns a junior's nearby suggestions on while the junior turns ETA sharing off: both stick", async () => {
    await turn(teen, "shareEta", true);
    await Promise.all([
      turn(testActor(guardian), "nearbySuggestions", true, junior),
      turn(teen, "shareEta", false),
    ]);
    const { rows } = await pg.query<{
      share_eta: boolean;
      nearby_suggestions: boolean;
    }>(
      `select share_eta, nearby_suggestions from location_preferences where person_id = $1`,
      [junior],
    );
    expect(rows[0]).toEqual({ share_eta: false, nearby_suggestions: true });
  });
});

describe("today's commitments", () => {
  it("lists my own and my junior's, with the club's place to watch for and no money", async () => {
    await turn(testActor(guardian), "shareEta", true);
    const today = await api(testActor(guardian)).player.arrival.today({
      at: at.toISOString(),
    });
    expect(
      today.commitments.map((commitment) => [
        commitment.personName,
        commitment.target.kind,
        commitment.forJunior,
      ]),
    ).toEqual([
      ["Player 2", "catalog-session", false],
      ["Mia L.", "session", true],
    ]);
    const [mine, hers] = today.commitments;
    expect(mine).toMatchObject({
      state: "ready",
      radiusMeters: 150,
      arrivalCheckIn: true,
      tapCheckIn: false,
      shareEta: true,
      opensAt: "2026-12-10T16:00:00.000Z",
      places: [{ id: venue, name: "Pier Courts", ...pier }],
    });
    // A junior: arrival check-in only once it is on for them.
    expect(hers).toMatchObject({ arrivalCheckIn: false, shareEta: false });
    expect(JSON.stringify(today)).not.toMatch(/amount|currency|payment/i);
    // Someone with nothing on gets nothing.
    expect(
      (
        await api(testActor(stranger)).player.arrival.today({
          at: at.toISOString(),
        })
      ).commitments,
    ).toEqual([]);
  });
});

describe("who sees an ETA", () => {
  const report = (
    actor: ApiActor,
    extra: Record<string, unknown> = {},
    now = at,
  ) =>
    api(actor, now).player.arrival.reportEta({
      organizationId: org,
      target: session,
      status: "on-the-way",
      etaMinutes: 10,
      ...extra,
    } as never);
  const board = (actor: ApiActor, now = at) =>
    api(actor, now).operator.arrival.whoIsComing({
      target: session,
      at: now.toISOString(),
    });

  it("keeps nothing until the person turns sharing on, then only the latest value", async () => {
    expect(await report(testActor(booked))).toEqual({ status: "not-shared" });
    expect(await count("arrival_etas")).toBe(0);
    await turn(testActor(booked), "shareEta", true);
    expect(await report(testActor(booked))).toEqual({ status: "saved" });
    await report(testActor(booked), { etaMinutes: 5 });
    await report(testActor(booked), {
      status: "arrived",
      etaMinutes: undefined,
    });
    const rows = await pg.query<Record<string, unknown>>(
      `select * from arrival_etas`,
    );
    expect(rows.rows).toHaveLength(1);
    expect(rows.rows[0]).toMatchObject({
      status: "arrived",
      eta_minutes: null,
    });
    expect(Object.keys(rows.rows[0]!).join(",")).not.toMatch(/lat|lon|coord/);
    // Not an audit trail of movements.
    expect(await count("audit_log", "action like 'arrival.eta%'")).toBe(0);
  });

  it("refuses an ETA for something the person is not on, and outside the hour before", async () => {
    await turn(testActor(stranger), "shareEta", true);
    await expect(report(testActor(stranger))).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await turn(testActor(booked), "shareEta", true);
    const early = new Date("2026-12-10T15:30:00.000Z");
    expect(await report(testActor(booked), {}, early)).toEqual({
      status: "not-shared",
    });
    expect(await count("arrival_etas")).toBe(0);
  });

  it("shows the coach who runs it, the desk and a manager; here, on the way, no signal, not sharing", async () => {
    await book(courtPlayer);
    await book(players[3]!);
    await turn(testActor(booked), "shareEta", true);
    await turn(testActor(courtPlayer), "shareEta", true);
    await report(testActor(booked));
    await self(testActor(players[3]!), { arrival: here() });
    for (const actor of [coachActor, frontDesk, manager]) {
      const answer = await board(actor);
      expect(
        answer.people.map((person) => [
          person.displayName,
          person.state,
          person.etaMinutes,
        ]),
      ).toEqual([
        ["Player 4", "here", undefined],
        ["Player 1", "on-the-way", 10],
        ["Player 3", "no-signal", undefined],
        ["Player 2", "not-sharing", undefined],
      ]);
      expect(answer.summary).toMatchObject({
        total: 4,
        here: 1,
        onTheWay: 1,
        noSignal: 1,
        notSharing: 1,
        nextMinutes: 10,
        line: "1 of 4 here, 1 on the way, next in about 10 min",
        large: false,
      });
      // No money, no health, no position, for any role.
      expect(JSON.stringify(answer)).not.toMatch(
        /amount|currency|owed|payment|latitude|longitude|health/i,
      );
    }
  });

  it("refuses a scorekeeper, a coach who does not run it, and a player", async () => {
    await expect(board(scorer)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(board(staff(otherCoach, "coach"))).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(
      board({ ...testActor(booked, org), roles: ["player"] }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      api(coachActor).operator.arrival.eventDesk({
        sessionId: eventSession,
        at: at.toISOString(),
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      api(scorer).operator.arrival.eventDesk({
        sessionId: eventSession,
        at: at.toISOString(),
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("shows a junior's ETA to the desk by first name and initial, and to their guardian", async () => {
    await turn(teen, "shareEta", true);
    expect(
      await api(teen).player.arrival.reportEta({
        organizationId: org,
        target: { kind: "session", id: eventSession },
        status: "on-the-way",
        etaMinutes: 15,
      }),
    ).toEqual({ status: "saved" });
    const desk = await api(frontDesk).operator.arrival.whoIsComing({
      target: { kind: "session", id: eventSession },
      at: at.toISOString(),
    });
    expect(desk.people).toEqual([
      {
        personId: junior,
        displayName: "Mia L.",
        isJunior: true,
        state: "on-the-way",
        etaMinutes: 15,
        checkedIn: false,
      },
    ]);
    const family = await api(testActor(guardian)).player.arrival.today({
      at: at.toISOString(),
    });
    expect(
      family.commitments.find((commitment) => commitment.forJunior)?.eta,
    ).toMatchObject({ status: "on-the-way", etaMinutes: 15 });
    // A guardian driving them can report it from their own phone too.
    await api(testActor(guardian)).player.arrival.reportEta({
      organizationId: org,
      target: { kind: "session", id: eventSession },
      forPersonId: junior,
      status: "arrived",
    });
    expect(await count("arrival_etas", `person_id = '${junior}'`)).toBe(1);
    // Another parent sees nothing of her.
    const other = await api(testActor(booked)).player.arrival.today({
      at: at.toISOString(),
    });
    expect(JSON.stringify(other)).not.toContain("Mia");
  });
});

describe("what is kept, and for how long", () => {
  it("deletes an ETA when the commitment ends, on the next read or the retention run", async () => {
    await turn(testActor(booked), "shareEta", true);
    await api(testActor(booked)).player.arrival.reportEta({
      organizationId: org,
      target: session,
      status: "on-the-way",
      etaMinutes: 20,
    });
    await pushArrivalActivity({
      organizationId: org,
      target: session,
      now: at,
    });
    expect(await count("arrival_etas")).toBe(1);
    expect(await count("arrival_activity_updates")).toBe(1);
    const during = new Date("2026-12-10T17:30:00.000Z");
    expect(await runArrivalRetention({ now: during })).toMatchObject({
      etas: 0,
      activities: 0,
    });
    const after = new Date("2026-12-10T18:00:00.000Z");
    await api(frontDesk, after).operator.arrival.whoIsComing({
      target: session,
      at: after.toISOString(),
    });
    expect(await count("arrival_etas")).toBe(0);
    expect(await count("arrival_activity_updates")).toBe(0);
  });

  it("deletes what was shared the moment the switch goes off, and on Stop", async () => {
    await turn(testActor(booked), "shareEta", true);
    const send = () =>
      api(testActor(booked)).player.arrival.reportEta({
        organizationId: org,
        target: session,
        status: "on-the-way",
        etaMinutes: 20,
      });
    await send();
    expect(await api(testActor(booked)).player.arrival.stopEta({})).toEqual({
      removed: 1,
    });
    await send();
    await turn(testActor(booked), "shareEta", false);
    expect(await count("arrival_etas")).toBe(0);
    expect(await send()).toEqual({ status: "not-shared" });
  });

  it("updates the coach's Lock Screen on a change, at most once a minute", async () => {
    await turn(testActor(booked), "shareEta", true);
    const push = (now: Date) =>
      pushArrivalActivity({ organizationId: org, target: session, now });
    // No push provider in tests: the first update is recorded all the same.
    expect((await push(at)).status).toBe("not-configured");
    expect((await push(new Date(at.getTime() + 120_000))).status).toBe("held");
    const eta = (now: Date, etaMinutes: 5 | 10) =>
      api(testActor(booked), now).player.arrival.reportEta({
        organizationId: org,
        target: session,
        status: "on-the-way",
        etaMinutes,
      });
    // A change 20 seconds after the last update is held back…
    await pg.exec(
      `update arrival_activity_updates set sent_at = '${new Date(at.getTime() + 100_000).toISOString()}'`,
    );
    await eta(new Date(at.getTime() + 120_000), 10);
    const held = await pg.query<{ next_minutes: number | null }>(
      `select next_minutes from arrival_activity_updates`,
    );
    expect(held.rows[0]!.next_minutes).toBeNull();
    // …and goes out with the next change after the minute.
    await eta(new Date(at.getTime() + 200_000), 5);
    const sent = await pg.query<{ next_minutes: number | null; here: number }>(
      `select next_minutes, here from arrival_activity_updates`,
    );
    expect(sent.rows[0]).toMatchObject({ next_minutes: 5, here: 0 });
  });
});

describe("nearby suggestions", () => {
  const sanDiego = "130:-469";
  const losAngeles = "136:-474";
  const find: NearbyFinder = async () => [
    { kind: "game", title: "Sunset doubles", path: "/matches/1" },
    { kind: "game", title: "Morning fours", path: "/matches/2" },
    { kind: "open-play", title: "Open play", path: "/sessions/3" },
  ];
  const area = (
    actor: ApiActor,
    cell: string,
    now = at,
    finder: NearbyFinder = find,
  ) =>
    reportNearbyArea({
      actor,
      cell,
      source: "background",
      timezone: "America/Los_Angeles",
      now,
      find: finder,
    });

  it("is off until the person turns it on, and keeps nothing while off", async () => {
    expect(await area(testActor(booked), sanDiego)).toMatchObject({
      status: "off",
      items: [],
    });
    expect(await count("nearby_areas")).toBe(0);
  });

  it("keeps only the latest area and tells about a new one once a day", async () => {
    const person = testActor(booked);
    await turn(person, "nearbySuggestions", true);
    const home = await area(person, losAngeles);
    // The first area Duna learns is not "a new place".
    expect(home).toMatchObject({ status: "ok", newArea: false });
    expect(home.notice).toBeUndefined();
    const trip = await area(person, sanDiego);
    expect(trip).toMatchObject({
      status: "ok",
      newArea: true,
      areaName: "San Diego",
      counts: { games: 2, openPlay: 1, events: 0 },
      notice: {
        title: "You're in San Diego",
        body: "2 games, 1 open play session near you. Open Duna to see them.",
      },
    });
    const rows = await pg.query<Record<string, unknown>>(
      `select cell, notified_cell, notified_on::text as notified_on, reported_at from nearby_areas`,
    );
    expect(rows.rows).toHaveLength(1);
    expect(rows.rows[0]).toMatchObject({
      cell: sanDiego,
      notified_cell: sanDiego,
      notified_on: "2026-12-10",
    });
    expect(Object.keys(rows.rows[0]!).join(",")).not.toMatch(/lat|lon/);
    // Still there, and a hop away and back the same day: no second notice.
    expect((await area(person, sanDiego)).notice).toBeUndefined();
    await area(person, losAngeles, at, async () => []);
    expect((await area(person, sanDiego)).notice).toBeUndefined();
    // The next day it is said again.
    const tomorrow = new Date(at.getTime() + 86_400_000);
    await area(person, losAngeles, tomorrow, async () => []);
    expect((await area(person, sanDiego, tomorrow)).notice).toBeDefined();
    expect(await count("audit_log", "action like 'arrival.nearby%'")).toBe(0);
  });

  it("holds the notice in quiet hours and with nothing on", async () => {
    const person = testActor(booked);
    await turn(person, "nearbySuggestions", true);
    await area(person, losAngeles);
    expect(
      (await area(person, sanDiego, at, async () => [])).notice,
    ).toBeUndefined();
    await area(person, losAngeles);
    await pg.exec(
      `insert into person_channel_preferences (person_id, quiet_hours_start, quiet_hours_end, timezone)
       values ('${booked}', '08:00', '09:00', 'America/Los_Angeles')`,
    );
    // 16:30 UTC is 08:30 in Los Angeles.
    expect((await area(person, sanDiego)).notice).toBeUndefined();
  });

  it("is never on for an under-13, and deletes the area when turned off", async () => {
    await turn(testActor(guardian), "nearbySuggestions", true, junior);
    expect((await area(teen, sanDiego)).status).toBe("ok");
    await pg.exec(
      `update people set age_band = 'under-13' where id = '${junior}'`,
    );
    expect((await area(teen, losAngeles)).status).toBe("off");
    await turn(teen, "nearbySuggestions", false);
    expect(await count("nearby_areas")).toBe(0);
    // The router refuses anything that is not a cell: no position gets in.
    await expect(
      api(testActor(booked)).player.arrival.reportArea({
        cell: "32.7157,-117.1611",
        source: "open",
        timezone: "UTC",
      }),
    ).rejects.toBeDefined();
  });
});
