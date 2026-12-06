/**
 * Join requests from outside a match's Sand Rating range and open-match
 * court holds (docs/product/shared-bookings.md, sections B and C) against
 * an in-memory Postgres with all migrations, the processor faked, and a
 * clock the test controls.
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

const state = vi.hoisted(() => ({
  db: null as unknown,
  stripe: null as unknown,
}));
vi.mock("@duna/db", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getDatabase: () => state.db,
  getTransactionalDatabase: () => state.db,
  isDatabaseConfigured: () => true,
}));
vi.mock("stripe", () => ({
  default: class MockStripe {
    constructor() {
      return new Proxy(
        {},
        {
          get: (_target, property) =>
            (state.stripe as { client: Record<string | symbol, unknown> })
              .client[property],
        },
      );
    }
  },
}));

import {
  academy,
  applyAllMigrations,
  createCatalogTestDatabase,
  seedAcademy,
  testActor,
} from "../../catalog-booking.test-support";
import { evaluatePickupParticipant } from "../../commerce";
import {
  createFakeStripe,
  type FakeStripe,
} from "../../native-checkout.test-support";
import {
  expireJoinRequests,
  listJoinRequests,
  requestToJoinMatch,
  voteOnJoinRequest,
} from "./join-requests";
import { listMySharedNotices } from "./notices";
import {
  attachOpenMatchCourt,
  evaluateOpenMatch,
  openMatchCourtView,
  openPrivateBookingToPublic,
  processOpenMatches,
} from "./open-match";
import { loadMatchStatus } from "./status";
import { saveSharedBookingSettings } from "./terms";

const { pg, db } = createCatalogTestDatabase();
state.db = db;
const { org, players } = academy;
const [host, p1, p2, p3, asker, junior, guardian, stranger] = players as [
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
];
const venue = "70000000-0000-4000-8000-0000000000c1";
const courtA = "70000000-0000-4000-8000-0000000000c2";
const courtB = "70000000-0000-4000-8000-0000000000c3";
const startsAt = new Date("2026-12-12T18:00:00.000Z");
const endsAt = new Date("2026-12-12T19:30:00.000Z");
const before = (hoursBefore: number) =>
  new Date(startsAt.getTime() - hoursBefore * 3_600_000);

let fake: FakeStripe;
let sequence = 0;
const nextId = (prefix: string) => `${prefix}_${(sequence += 1)}`;
async function rows<T>(text: string, parameters: unknown[] = []) {
  return (await pg.query<T>(text, parameters)).rows;
}
async function one<T>(text: string, parameters: unknown[] = []) {
  return (await rows<T>(text, parameters))[0]!;
}

async function match(
  options: {
    readonly format?: string;
    readonly capacity?: number;
    readonly range?: readonly [number, number];
    readonly visibility?: string;
    readonly costMinor?: number;
    readonly players?: readonly string[];
  } = {},
): Promise<string> {
  const id = crypto.randomUUID();
  await pg.query(
    `INSERT INTO pickup_sessions (id, host_person_id, organization_id, venue_id, venue_label, title, format, starts_at, ends_at, capacity, rating_minimum, rating_maximum, visibility, cost_minor)
     VALUES ($1, $2, $3, $4, 'Bay Courts', 'Saturday doubles', $5, $6, $7, $8, $9, $10, $11, $12)`,
    [
      id,
      host,
      org,
      venue,
      options.format ?? "2s",
      startsAt,
      endsAt,
      options.capacity ?? 4,
      options.range?.[0] ?? null,
      options.range?.[1] ?? null,
      options.visibility ?? "public",
      options.costMinor ?? 0,
    ],
  );
  for (const person of [host, ...(options.players ?? [])]) {
    await join(id, person);
  }
  return id;
}

/** A confirmed place; with `paidMinor`, one paid for through an order. */
async function join(pickupSessionId: string, person: string, paidMinor = 0) {
  let orderId: string | null = null;
  if (paidMinor > 0) {
    orderId = crypto.randomUUID();
    const intentId = nextId("pi_place");
    await pg.query(
      `INSERT INTO orders (id, organization_id, buyer_person_id, status, currency, subtotal_minor, total_minor, idempotency_key, stripe_payment_intent_id)
       VALUES ($1, $2, $3, 'paid', 'USD', $4, $4, $5, $6)`,
      [orderId, org, person, paidMinor, nextId("place"), intentId],
    );
    await pg.query(
      `INSERT INTO payments (order_id, method, amount_minor, currency, status, stripe_payment_intent_id, stripe_charge_id)
       VALUES ($1, 'stripe-checkout', $2, 'USD', 'succeeded', $3, $4)`,
      [orderId, paidMinor, intentId, `ch_${intentId}`],
    );
  }
  await pg.query(
    `INSERT INTO pickup_participants (pickup_session_id, person_id, status, order_id, added_by_person_id)
     VALUES ($1, $2, 'confirmed', $3, $2)`,
    [pickupSessionId, person, orderId],
  );
}

const setRating = (person: string, display: number) =>
  pg.query(
    `INSERT INTO ratings (person_id, discipline, display, mu, phi, sigma, confidence, current_52_week_peak)
     VALUES ($1, 'beach-2s', $2, 1500, 200, 0.06, 'Provisional', $2)
     ON CONFLICT (person_id, discipline) DO UPDATE SET display = excluded.display`,
    [person, display],
  );

beforeAll(async () => {
  await applyAllMigrations(pg);
}, 120_000);

beforeEach(async () => {
  process.env.STRIPE_SECRET_KEY = "sk_live_example";
  fake = createFakeStripe();
  state.stripe = fake;
  await seedAcademy(pg);
  await pg.query(
    `INSERT INTO venues (id, organization_id, slug, name, timezone, status)
     VALUES ($1, $2, 'bay-c', 'Bay Courts', 'America/Los_Angeles', 'active') ON CONFLICT DO NOTHING`,
    [venue, org],
  );
  await pg.query(
    `INSERT INTO courts (id, venue_id, name, qr_token) VALUES ($1, $3, 'Court A', 'court-ca'), ($2, $3, 'Court B', 'court-cb') ON CONFLICT DO NOTHING`,
    [courtA, courtB, venue],
  );
  await pg
    .query(
      "delete from court_bookings where venue_id = $1; delete from shared_booking_settings",
      [venue],
    )
    .catch(async () => {
      await pg.query("delete from court_bookings where venue_id = $1", [venue]);
      await pg.query("delete from shared_booking_settings");
    });
  await pg.query("delete from pickup_sessions where venue_id = $1", [venue]);
  for (const person of players) await setRating(person, 3.5);
  await setRating(asker, 2.4);
  await setRating(junior, 2.0);
});

afterAll(async () => {
  await pg.close();
});

describe("B: requests to join outside the Sand Rating range", () => {
  const request = (pickupSessionId: string, person = asker, note?: string) =>
    requestToJoinMatch({
      actor: testActor(person),
      pickupSessionId,
      note,
      traceId: "req",
      now: before(48),
    });
  const vote = (
    requestId: string,
    person: string,
    value: "approve" | "decline",
    now = before(47),
  ) =>
    voteOnJoinRequest({
      actor: testActor(person),
      requestId,
      vote: value,
      traceId: "vote",
      now,
    });

  it("offers a request instead of a dead end, and tells the owner and every confirmed player", async () => {
    const id = await match({ range: [3, 4], players: [p1, p2] });
    await expect(
      evaluatePickupParticipant({
        actor: testActor(asker),
        pickupSessionId: id,
        subjectPersonId: asker,
        now: before(48),
      }),
    ).rejects.toMatchObject({
      code: "INELIGIBLE",
      details: { canRequestToJoin: true },
    });
    const created = await request(
      id,
      asker,
      "  Played up all summer, happy to sub in.  ",
    );
    expect(created.status).toBe("requested");
    for (const person of [host, p1, p2]) {
      const [notice] = await listMySharedNotices({
        personId: person,
        now: before(48),
      });
      expect(notice).toMatchObject({
        kind: "join-requested",
        joinRequestId: created.id,
      });
      expect(notice!.body).toContain("2.4 is outside the match's 3.0 to 4.0");
    }
    const [view] = await listJoinRequests({
      personId: p1,
      pickupSessionId: id,
      now: before(48),
    });
    expect(view).toMatchObject({
      note: "Played up all summer, happy to sub in.",
      tally: "0 of 2 approvals",
      mayDecide: true,
      viewerIsOwner: false,
    });
    // It sits in the match's own conversation in Messages, posted by Duna,
    // and the notice opens that conversation.
    expect(view!.conversationId).toBeTruthy();
    const thread = await rows<{ body: string; kind: string; id: string }>(
      "select id, body, kind from conversation_messages where conversation_id = $1 order by sequence",
      [view!.conversationId],
    );
    expect(thread).toHaveLength(1);
    expect(thread[0]).toMatchObject({ kind: "system", id: view!.messageId });
    expect(thread[0]!.body).toContain("asked to join. Sand Rating 2.4");
    expect(
      (
        await rows<{ principal_id: string }>(
          "select principal_id from messaging_conversation_participants where conversation_id = $1 order by principal_id",
          [view!.conversationId],
        )
      ).map((row) => row.principal_id),
    ).toEqual([host, p1, p2].sort());
    const [hostNotice] = await listMySharedNotices({
      personId: host,
      now: before(48),
    });
    expect(hostNotice!.deepLink).toBe(
      `duna://messages/${view!.conversationId}`,
    );
    // The decision is posted there too.
    await voteOnJoinRequest({
      actor: testActor(host),
      requestId: created.id,
      vote: "approve",
      traceId: "vote",
      now: before(47),
    });
    expect(
      (
        await rows<{ body: string }>(
          "select body from conversation_messages where conversation_id = $1 order by sequence",
          [view!.conversationId],
        )
      )[1]!.body,
    ).toMatch(/request was approved by the owner/);
    // A player in the match reads it in Messages like any conversation.
    const { loadConversation } = await import("../../messaging-service");
    const opened = await loadConversation({
      actor: testActor(p1),
      conversationId: view!.conversationId!,
      asPrincipal: "user",
    });
    expect(opened.messages.map((message) => message.kind)).toEqual([
      "system",
      "system",
    ]);
    await expect(
      loadConversation({
        actor: testActor(stranger),
        conversationId: view!.conversationId!,
        asPrincipal: "user",
      }),
    ).rejects.toThrow();
    // Someone who is not in the match sees nothing.
    expect(
      await listJoinRequests({
        personId: stranger,
        pickupSessionId: id,
        now: before(48),
      }),
    ).toEqual([]);
  });

  it("allows one open request per person per match and none from inside the range", async () => {
    const id = await match({ range: [3, 4] });
    const first = await request(id);
    const second = await request(id);
    expect(second.id).toBe(first.id);
    expect(
      await rows(
        "select 1 from match_join_requests where pickup_session_id = $1",
        [id],
      ),
    ).toHaveLength(1);
    await expect(request(id, p3)).rejects.toThrow(/inside this match's range/);
    await expect(request(id, host)).rejects.toThrow(/already in this match/);
  });

  it("is approved by the owner alone, celebrates, and lets the player in past the range", async () => {
    const id = await match({
      range: [3, 4],
      players: [p1],
      visibility: "private",
      costMinor: 2000,
    });
    const created = await request(id);
    const view = await vote(created.id, host, "approve");
    expect(view).toMatchObject({ status: "approved", decidedBy: "owner" });
    const [notice] = await listMySharedNotices({
      personId: asker,
      now: before(47),
    });
    expect(notice).toMatchObject({
      kind: "join-approved",
      title: "You are in. Welcome to the match",
    });
    expect(notice!.body).toContain("pay $20.00");
    // The rating check, and the private match's door, now let them through.
    await expect(
      evaluatePickupParticipant({
        actor: testActor(asker),
        pickupSessionId: id,
        subjectPersonId: asker,
        now: before(46),
      }),
    ).resolves.toMatchObject({ decision: { status: "eligible" } });
    // The requester's own status says what to do next.
    expect(
      (
        await loadMatchStatus({
          personId: asker,
          pickupSessionId: id,
          now: before(46),
        })
      ).nextAction,
    ).toMatchObject({ kind: "confirm-place" });
  });

  it("is approved by any two confirmed players other than the requester", async () => {
    const id = await match({
      range: [3, 4],
      players: [p1, p2, p3],
      capacity: 6,
    });
    const created = await request(id);
    const afterOne = await vote(created.id, p1, "approve");
    expect(afterOne).toMatchObject({
      status: "requested",
      tally: "1 of 2 approvals",
      myVote: "approve",
      mayDecide: false,
    });
    // The same player again changes nothing.
    expect((await vote(created.id, p1, "approve")).approvals).toBe(1);
    const afterTwo = await vote(created.id, p3, "approve");
    expect(afterTwo).toMatchObject({
      status: "approved",
      decidedBy: "players",
    });
    // The first decision reached wins: a later decline is not counted.
    expect((await vote(created.id, host, "decline")).status).toBe("approved");
    expect(
      await rows(
        "select 1 from audit_log where action = 'match.join_approved' and entity_id = $1",
        [created.id],
      ),
    ).toHaveLength(1);
  });

  it("is declined kindly by the owner or by two players, and cannot be asked again", async () => {
    const id = await match({ range: [3, 4], players: [p1, p2] });
    const created = await request(id);
    await vote(created.id, p1, "decline");
    expect((await vote(created.id, p2, "decline")).status).toBe("declined");
    const [notice] = await listMySharedNotices({
      personId: asker,
      now: before(47),
    });
    expect(notice).toMatchObject({ kind: "join-declined" });
    expect(notice!.body).toContain("other games near your level");
    await expect(request(id)).rejects.toThrow(/cannot ask again/);
    await expect(
      evaluatePickupParticipant({
        actor: testActor(asker),
        pickupSessionId: id,
        subjectPersonId: asker,
        now: before(46),
      }),
    ).rejects.toMatchObject({ code: "INELIGIBLE" });
  });

  it("refuses votes from the requester and from people outside the match", async () => {
    const id = await match({ range: [3, 4], players: [p1] });
    const created = await request(id);
    await expect(vote(created.id, asker, "approve")).rejects.toThrow(
      /not found/,
    );
    await expect(vote(created.id, stranger, "approve")).rejects.toThrow(
      /not found/,
    );
    expect(
      await rows(
        "select 1 from match_join_request_votes where request_id = $1",
        [created.id],
      ),
    ).toHaveLength(0);
  });

  it("expires at the match start, and when the match fills", async () => {
    const id = await match({ range: [3, 4], players: [p1] });
    const created = await request(id);
    expect(await expireJoinRequests({ now: before(1) })).toBe(0);
    expect(await expireJoinRequests({ now: startsAt })).toBe(1);
    expect(
      await one(
        "select status, decided_by from match_join_requests where id = $1",
        [created.id],
      ),
    ).toEqual({ status: "expired", decided_by: "system" });
    const full = await match({ range: [3, 4], players: [p1, p2] });
    const waiting = await request(full);
    await join(full, p3);
    await expect(vote(waiting.id, host, "approve")).rejects.toThrow(/filled/);
    expect(
      await one("select status from match_join_requests where id = $1", [
        waiting.id,
      ]),
    ).toEqual({ status: "expired" });
  });

  it("shows a junior by first name and last initial, asked by their guardian", async () => {
    await pg.query(
      "update people set is_minor = true, display_name = 'Maya Alvarez' where id = $1",
      [junior],
    );
    await pg.query(
      `INSERT INTO guardianships (guardian_id, minor_id, relationship, verified, review_status)
       VALUES ($1, $2, 'parent', true, 'verified')`,
      [guardian, junior],
    );
    const id = await match({ range: [3, 4], players: [p1] });
    const created = await requestToJoinMatch({
      actor: testActor(guardian),
      pickupSessionId: id,
      subjectPersonId: junior,
      traceId: "junior",
      now: before(48),
    });
    const [view] = await listJoinRequests({
      personId: host,
      pickupSessionId: id,
      now: before(48),
    });
    expect(view!.requester).toMatchObject({
      displayName: "Maya A.",
      junior: true,
    });
    expect(view!.requester.avatarUrl).toBeUndefined();
    const [notice] = await listMySharedNotices({
      personId: host,
      now: before(48),
    });
    expect(notice!.title).toBe("Maya A. asked to join your match");
    // An unrelated adult cannot ask for the junior.
    await expect(
      requestToJoinMatch({
        actor: testActor(stranger),
        pickupSessionId: id,
        subjectPersonId: junior,
        traceId: "junior",
        now: before(48),
      }),
    ).rejects.toThrow();
    // The guardian who asked cannot also approve.
    await join(id, guardian);
    await expect(
      voteOnJoinRequest({
        actor: testActor(guardian),
        requestId: created.id,
        vote: "approve",
        traceId: "v",
        now: before(47),
      }),
    ).rejects.toThrow(/not found/);
  });
});

describe("C: open matches and their court", () => {
  const attach = (pickupSessionId: string, now: Date) =>
    attachOpenMatchCourt({
      actor: testActor(host),
      pickupSessionId,
      preferredCourtId: courtA,
      traceId: "attach",
      now,
    });
  const courtOf = (pickupSessionId: string) =>
    one<{
      state: string;
      court_booking_id: string | null;
      hold_until: Date | null;
      cancel_reason: string | null;
    }>(
      "select state, court_booking_id, hold_until, cancel_reason from open_match_courts where pickup_session_id = $1",
      [pickupSessionId],
    );
  const liveBookings = () =>
    rows<{ court_id: string; status: string; hold_expires_at: Date | null }>(
      "select court_id, status, hold_expires_at from court_bookings where venue_id = $1 and status in ('held', 'confirmed') order by created_at",
      [venue],
    );
  const kinds = async (person: string, now: Date) =>
    (await listMySharedNotices({ personId: person, now })).map(
      (notice) => notice.kind,
    );

  it("does not hold a court for one player", async () => {
    const id = await match();
    expect(await attach(id, before(72))).toMatchObject({
      state: "not-held",
      playersToHold: 1,
    });
    expect(await liveBookings()).toEqual([]);
    expect(
      (await openMatchCourtView({ pickupSessionId: id, now: before(72) }))!
        .line,
    ).toBe("No court held yet. 1 more player to hold one.");
    // Only the host may put a match under the rule.
    await expect(
      attachOpenMatchCourt({
        actor: testActor(p1),
        pickupSessionId: id,
        traceId: "x",
        now: before(72),
      }),
    ).rejects.toThrow(/not found/);
  });

  it("holds the court with half the players until 12 hours before, releases it, and keeps the match listed", async () => {
    const id = await match();
    await attach(id, before(72));
    await join(id, p1);
    expect(
      await evaluateOpenMatch({ pickupSessionId: id, now: before(48) }),
    ).toMatchObject({
      state: "held",
      holdUntil: before(12),
    });
    expect(await liveBookings()).toEqual([
      { court_id: courtA, status: "held", hold_expires_at: before(12) },
    ]);
    expect(await kinds(p1, before(48))).toEqual(["court-held"]);
    // Running it again tells nobody twice and holds no second court.
    await processOpenMatches({ now: before(30) });
    expect(await kinds(p1, before(30))).toEqual(["court-held"]);
    expect(await liveBookings()).toHaveLength(1);

    await processOpenMatches({ now: before(12) });
    expect(await courtOf(id)).toMatchObject({
      state: "released",
      court_booking_id: null,
    });
    expect(await liveBookings()).toEqual([]);
    expect(await kinds(p1, before(12))).toEqual([
      "court-released",
      "court-held",
    ]);
    expect(
      await one("select status from pickup_sessions where id = $1", [id]),
    ).toEqual({ status: "active" });
  });

  it("re-takes a court when a third player joins after a release, until 4 hours before", async () => {
    const id = await match({ players: [p1] });
    await attach(id, before(13));
    await processOpenMatches({ now: before(11) });
    expect((await courtOf(id)).state).toBe("released");
    await join(id, p2);
    await processOpenMatches({ now: before(10) });
    expect(await courtOf(id)).toMatchObject({
      state: "held",
      hold_until: before(4),
    });
    await processOpenMatches({ now: before(4) });
    expect((await courtOf(id)).state).toBe("released");
  });

  it("locks and confirms the court once full, and never frees it again", async () => {
    const id = await match({ players: [p1, p2] });
    await attach(id, before(24));
    await join(id, p3);
    await processOpenMatches({ now: before(23) });
    expect((await courtOf(id)).state).toBe("locked");
    expect(await liveBookings()).toEqual([
      { court_id: courtA, status: "confirmed", hold_expires_at: null },
    ]);
    expect(await kinds(p3, before(23))).toEqual(["court-locked"]);
    // A player drops out later: the court stays.
    await pg.query(
      "update pickup_participants set status = 'cancelled' where pickup_session_id = $1 and person_id = $2",
      [id, p3],
    );
    await processOpenMatches({ now: before(0.5) });
    expect((await courtOf(id)).state).toBe("locked");
    expect(await liveBookings()).toHaveLength(1);
  });

  it("takes another court of the venue when the preferred one is gone", async () => {
    const id = await match({ players: [p1] });
    await pg.query(
      `INSERT INTO court_bookings (organization_id, venue_id, court_id, person_id, starts_at, ends_at, status, idempotency_key)
       VALUES ($1, $2, $3, $4, $5, $6, 'confirmed', 'someone-else-a')`,
      [org, venue, courtA, stranger, startsAt, endsAt],
    );
    await attach(id, before(24));
    const booking = await one<{ court_id: string }>(
      "select court_id from court_bookings where id = $1",
      [(await courtOf(id)).court_booking_id],
    );
    expect(booking.court_id).toBe(courtB);
  });

  it("warns everyone before cancelling, then cancels and refunds everyone in full when it is not full an hour before", async () => {
    const id = await match({ costMinor: 2000 });
    await attach(id, before(48));
    await join(id, p1, 2000);
    await join(id, p2, 2000);
    await processOpenMatches({ now: before(5) });
    expect((await courtOf(id)).state).toBe("held");
    await processOpenMatches({ now: before(3.9) });
    expect(await kinds(p1, before(3.9))).toEqual([
      "court-at-risk",
      "court-released",
      "court-held",
    ]);
    const [risk] = await listMySharedNotices({
      personId: p1,
      now: before(3.9),
    });
    expect(risk!.title).toMatch(
      /^Your match is cancelled at .+ unless it fills$/,
    );
    expect(risk!.body).toContain("needs 1 more player");

    await processOpenMatches({ now: before(1.01) });
    expect(
      await one("select status from pickup_sessions where id = $1", [id]),
    ).toEqual({ status: "active" });
    const run = await processOpenMatches({ now: before(1) });
    expect(run.cancelled).toBe(1);
    expect(await courtOf(id)).toMatchObject({
      state: "cancelled",
      cancel_reason: "not-full",
    });
    expect(
      await one("select status from pickup_sessions where id = $1", [id]),
    ).toEqual({ status: "cancelled" });
    const refunds = fake.callsTo("refunds.create");
    expect(refunds).toHaveLength(2);
    expect(refunds.every((call) => call.params.amount === 2000)).toBe(true);
    expect(await kinds(p2, before(1))).toContain("match-cancelled");
    // Run again (and evaluate directly): no second refund.
    await processOpenMatches({ now: before(0.9) });
    await evaluateOpenMatch({ pickupSessionId: id, now: before(0.9) });
    expect(fake.callsTo("refunds.create")).toHaveLength(2);
    expect(
      await rows(
        "select 1 from pickup_participants where pickup_session_id = $1 and status <> 'cancelled'",
        [id],
      ),
    ).toHaveLength(0);
  });

  it("cancels and refunds when every court for the time is taken by others", async () => {
    const id = await match({ players: [p1], costMinor: 2000 });
    await join(id, p2, 2000);
    await attach(id, before(24));
    await processOpenMatches({ now: before(3) });
    expect((await courtOf(id)).state).toBe("released");
    for (const [index, courtId] of [courtA, courtB].entries()) {
      await pg.query(
        `INSERT INTO court_bookings (organization_id, venue_id, court_id, person_id, starts_at, ends_at, status, idempotency_key)
         VALUES ($1, $2, $3, $4, $5, $6, 'confirmed', $7)`,
        [org, venue, courtId, stranger, startsAt, endsAt, `taken-${index}`],
      );
    }
    await processOpenMatches({ now: before(2.5) });
    expect(await courtOf(id)).toMatchObject({
      state: "cancelled",
      cancel_reason: "no-court",
    });
    expect(fake.callsTo("refunds.create")).toHaveLength(1);
    const [notice] = await listMySharedNotices({
      personId: p2,
      now: before(2.5),
    });
    expect(notice!.body).toContain("every court for that time was taken");
  });

  it("scales to fours (eight players) and follows the club's own settings", async () => {
    const id = await match({ format: "4s", capacity: 8, players: [p1, p2] });
    await attach(id, before(48));
    // Three of eight is under half: no court.
    expect((await courtOf(id)).state).toBe("not-held");
    await join(id, p3);
    await processOpenMatches({ now: before(47) });
    expect(await courtOf(id)).toMatchObject({
      state: "held",
      hold_until: before(12),
    });
    await saveSharedBookingSettings({
      organizationId: org,
      actorPersonId: academy.owner,
      settings: { halfHoldHours: 24, lastSeatHoldHours: 6, autoCancelHours: 2 },
      traceId: "s",
      now: before(46),
    });
    await processOpenMatches({ now: before(45) });
    expect(await courtOf(id)).toMatchObject({
      state: "held",
      hold_until: before(24),
    });
    await processOpenMatches({ now: before(2) });
    expect(await courtOf(id)).toMatchObject({ state: "cancelled" });
  });

  it("never frees the court of a private booking opened to the public", async () => {
    const bookingId = crypto.randomUUID();
    await pg.query(
      `INSERT INTO court_bookings (id, organization_id, venue_id, court_id, person_id, starts_at, ends_at, status, create_match, idempotency_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'confirmed', true, 'private-1')`,
      [bookingId, org, venue, courtA, host, startsAt, endsAt],
    );
    const id = await match({ visibility: "private" });
    await pg.query(
      "update pickup_sessions set court_booking_id = $1 where id = $2",
      [bookingId, id],
    );
    await expect(
      openPrivateBookingToPublic({
        actor: testActor(p1),
        bookingId,
        traceId: "open",
        now: before(48),
      }),
    ).rejects.toThrow(/not found/);
    await openPrivateBookingToPublic({
      actor: testActor(host),
      bookingId,
      traceId: "open",
      now: before(48),
    });
    expect(
      await one("select visibility from pickup_sessions where id = $1", [id]),
    ).toEqual({ visibility: "public" });
    await processOpenMatches({ now: before(0.5) });
    await evaluateOpenMatch({ pickupSessionId: id, now: before(0.5) });
    expect(
      await one("select status from court_bookings where id = $1", [bookingId]),
    ).toEqual({ status: "confirmed" });
    expect(
      await one("select status from pickup_sessions where id = $1", [id]),
    ).toEqual({ status: "active" });
    const view = await openMatchCourtView({
      pickupSessionId: id,
      now: before(0.5),
    });
    expect(view).toMatchObject({
      origin: "private",
      state: "locked",
      playersNeeded: 3,
    });
    expect(view!.line).toContain("stays booked whether or not the match fills");
  });
});
