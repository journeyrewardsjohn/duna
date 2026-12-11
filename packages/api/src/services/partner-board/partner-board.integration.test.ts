/**
 * The Duna-wide partner board, against every real migration in in-memory
 * Postgres: a registered captain posts for a teammate with a Duna Rating
 * range; anyone on Duna finds it; a player who fits joins it directly (the
 * claim checks the division's age rules); a player outside the range or the
 * age rule cannot; a free agent's post sends the joiner to register with
 * them; juniors post and team up through a verified guardian, pair with
 * juniors directly and with an adult only once their guardian approves; a
 * player outside the range asks and the poster decides; posts end when the
 * team fills or registration closes.
 */
import * as schema from "@duna/db/schema";
import { eq } from "drizzle-orm";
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
  getTransactionalDatabase: () =>
    new Proxy(state.db as object, {
      get(target, property, receiver) {
        if (property === "transaction")
          return (callback: (tx: unknown) => unknown) => callback(state.db);
        return Reflect.get(target, property, receiver);
      },
    }),
}));

import { claimTeamEntry, loadTeamClaim } from "../../checkout";
import type { ApiActor } from "../../context";
import {
  applyAllMigrations,
  createCatalogTestDatabase,
} from "../../catalog-booking.test-support";
import {
  closePartnerPost,
  decidePartnerRequest,
  joinPartnerPost,
  listPartnerRequests,
  partnerJuniors,
  partnerPostDeadline,
  postForPartner,
  requestPartnerPost,
  searchPartnerPosts,
  sweepPartnerPosts,
  withdrawPartnerRequest,
} from ".";

vi.setConfig({ testTimeout: 90_000, hookTimeout: 180_000 });

const { pg, db } = createCatalogTestDatabase();
state.db = db;

const id = (prefix: string, n: number) =>
  `${prefix}-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ids = {
  org: id("a1000000", 1),
  venue: id("a2000000", 1),
  session: id("a3000000", 1),
  open: id("a4000000", 1),
  masters: id("a4000000", 2),
  alex: id("a5000000", 1), // captain, registered, needs a partner
  blake: id("a5000000", 2), // fits
  casey: id("a5000000", 3), // rated below Alex's range
  dee: id("a5000000", 4), // a junior
  eve: id("a5000000", 5), // free agent
  finn: id("a5000000", 6), // 25 years old: too young for Masters 40+
  gia: id("a5000000", 7), // a junior
  hana: id("a5000000", 8), // Dee's verified guardian
  ivan: id("a5000000", 9), // Gia's verified guardian
} as const;

const now = new Date("2026-12-11T17:00:00.000Z");
const startsAt = new Date("2026-12-20T16:00:00.000Z");
const closesAt = new Date("2026-12-18T07:00:00.000Z");

const actor = (personId: string, displayName: string): ApiActor => ({
  personId,
  displayName,
  roles: ["player"],
  scopes: [],
  ageBand: "adult",
  isDemo: false,
});
const alex = actor(ids.alex, "Alex Reed");
const blake = actor(ids.blake, "Blake Shore");
const casey = actor(ids.casey, "Casey Dunn");
const dee: ApiActor = { ...actor(ids.dee, "Dee Park"), ageBand: "teen" };
const hana = actor(ids.hana, "Hana Park");
const ivan = actor(ids.ivan, "Ivan Moss");
const eve = actor(ids.eve, "Eve Lark");
const finn = actor(ids.finn, "Finn Cole");

async function seed() {
  await pg.exec(`TRUNCATE organizations, people CASCADE;`);
  await db.insert(schema.organizations).values({
    id: ids.org,
    slug: "beach-club",
    name: "Beach Club",
    currency: "USD",
    timezone: "America/Denver",
  });
  const person = (
    personId: string,
    displayName: string,
    birthDate: string,
    isMinor = false,
  ) => ({
    id: personId,
    displayName,
    handle: displayName.toLowerCase().replace(/\s+/g, "-"),
    birthDate,
    isMinor,
    ageBand: isMinor ? "teen" : "adult",
    homeMarket: "Utah County",
  });
  await db
    .insert(schema.people)
    .values([
      person(ids.alex, "Alex Reed", "1980-03-01"),
      person(ids.blake, "Blake Shore", "1979-06-15"),
      person(ids.casey, "Casey Dunn", "1978-01-20"),
      person(ids.dee, "Dee Park", "2011-05-05", true),
      person(ids.eve, "Eve Lark", "1984-09-09"),
      person(ids.finn, "Finn Cole", "2001-02-02"),
      person(ids.gia, "Gia Moss", "2010-08-08", true),
      person(ids.hana, "Hana Park", "1982-04-04"),
      person(ids.ivan, "Ivan Moss", "1981-07-07"),
    ]);
  await db.insert(schema.guardianships).values([
    {
      guardianId: ids.hana,
      minorId: ids.dee,
      relationship: "parent",
      verified: true,
    },
    {
      guardianId: ids.ivan,
      minorId: ids.gia,
      relationship: "parent",
      verified: true,
    },
  ] as (typeof schema.guardianships.$inferInsert)[]);
  const rating = (personId: string, display: number) => ({
    personId,
    discipline: "beach-2s" as const,
    mu: 25,
    phi: 2,
    sigma: 0.06,
    display,
    confidence: "Reliable" as const,
    current52WeekPeak: display,
  });
  await db
    .insert(schema.ratings)
    .values([
      rating(ids.alex, 3.6),
      rating(ids.blake, 3.4),
      rating(ids.casey, 2.1),
      rating(ids.eve, 3.0),
      rating(ids.finn, 3.5),
      rating(ids.dee, 2.4),
      rating(ids.gia, 2.6),
    ]);
  await db.insert(schema.venues).values({
    id: ids.venue,
    organizationId: ids.org,
    slug: "sand",
    name: "Sand Courts",
    locality: "Springville",
    administrativeArea: "UT",
    timezone: "America/Denver",
  });
  await db.insert(schema.sessions).values({
    id: ids.session,
    venueId: ids.venue,
    title: "Winter Sand Open",
    slug: "winter-sand-open",
    startsAt,
    endsAt: new Date(startsAt.getTime() + 8 * 3_600_000),
    timezone: "America/Denver",
    status: "registration-open",
    capacity: 64,
  });
  await db.insert(schema.eventBlueprints).values({
    sessionId: ids.session,
    registrationSettings: { registrationClosesAt: closesAt.toISOString() },
  } as typeof schema.eventBlueprints.$inferInsert);
  const division = (
    divisionId: string,
    name: string,
    settings: Record<string, unknown>,
  ) => ({
    id: divisionId,
    sessionId: ids.session,
    name,
    discipline: "beach-2s" as const,
    capacity: 16,
    teamSize: 2,
    entryFeeMinor: 8000,
    currency: "USD",
    settings,
  });
  await db
    .insert(schema.divisions)
    .values([
      division(ids.open, "Open 2s", {}),
      division(ids.masters, "Masters 40+", { ageMinimum: 40 }),
    ]);
  // Alex registered for Masters and paid their own spot; the team waits
  // for a teammate.
  const orderId = id("a6000000", 1);
  await db.insert(schema.orders).values({
    id: orderId,
    organizationId: ids.org,
    buyerPersonId: ids.alex,
    status: "paid",
    currency: "USD",
    subtotalMinor: 8000,
    feeTotalMinor: 400,
    totalMinor: 8400,
    idempotencyKey: "partner-board-order-alex",
  });
  const [registration] = await db
    .insert(schema.registrations)
    .values({
      sessionId: ids.session,
      divisionId: ids.masters,
      personId: ids.alex,
      // A team still assembling holds a pending place until registration
      // closes (the real state after the captain pays).
      status: "pending",
      eligibilityDecision: {},
      orderId,
      holdExpiresAt: closesAt,
    })
    .returning();
  await db.insert(schema.teamEntries).values({
    registrationId: registration!.id,
    payingPersonId: ids.alex,
    expectedTeamSize: 2,
    paymentMode: "self",
    roster: [],
    status: "assembling",
    claimToken: "partner-board-claim-token-alex",
    claimExpiresAt: closesAt,
  });
}

beforeAll(() => applyAllMigrations(pg), 180_000);
afterAll(() => pg.close());
beforeEach(seed);

const origin = "https://duna.example";

describe("partner board", () => {
  it("ends posts when registration closes", () => {
    expect(
      partnerPostDeadline({
        registrationSettings: { registrationClosesAt: closesAt.toISOString() },
        startsAt,
      }),
    ).toEqual(closesAt);
    expect(
      partnerPostDeadline({ registrationSettings: null, startsAt }),
    ).toEqual(startsAt);
  });

  it("lets a registered captain post with a Duna Rating range, Duna-wide", async () => {
    const posted = await postForPartner({
      actor: alex,
      divisionId: ids.masters,
      ratingMinimum: 3,
      ratingMaximum: 4,
      note: "Defender looking for a blocker",
      requestId: "t1",
      now,
    });
    expect(posted.kind).toBe("team");

    const board = await searchPartnerPosts({ actor: blake, limit: 20, now });
    expect(board).toHaveLength(1);
    const [post] = board;
    expect(post).toMatchObject({
      kind: "team",
      own: false,
      openPlaces: 1,
      ratingMinimum: 3,
      ratingMaximum: 4,
      note: "Defender looking for a blocker",
      expiresAt: closesAt.toISOString(),
      event: { title: "Winter Sand Open", place: "Springville, UT" },
      division: { name: "Masters 40+", ageMinimum: 40 },
      poster: { displayName: "Alex Reed", rating: 3.6 },
      fit: { eligible: true, reasons: [] },
    });

    // Outside the range, too young, or a junior: shown why, and filtered
    // out by "fits me".
    const forCasey = await searchPartnerPosts({ actor: casey, limit: 20, now });
    expect(forCasey[0]!.fit.reasons).toContain(
      "Looking for a partner rated 3.0 to 4.0",
    );
    const forFinn = await searchPartnerPosts({ actor: finn, limit: 20, now });
    expect(forFinn[0]!.fit.reasons).toContain("Must be 40 or older");
    expect(
      await searchPartnerPosts({ actor: finn, fitsMe: true, limit: 20, now }),
    ).toHaveLength(0);

    // Posting again updates the one open post.
    await postForPartner({
      actor: alex,
      divisionId: ids.masters,
      ratingMinimum: 3.2,
      requestId: "t2",
      now,
    });
    const again = await searchPartnerPosts({
      actor: alex,
      mine: true,
      limit: 20,
      now,
    });
    expect(again).toHaveLength(1);
    expect(again[0]).toMatchObject({ own: true, ratingMinimum: 3.2 });
    expect(again[0]!.ratingMaximum).toBeUndefined();
  });

  it("lets a player who fits take the open place directly, and fills the post", async () => {
    const { id: postId } = await postForPartner({
      actor: alex,
      divisionId: ids.masters,
      ratingMinimum: 3,
      ratingMaximum: 4,
      requestId: "t3",
      now,
    });
    await expect(
      joinPartnerPost({
        actor: casey,
        postId,
        applicationOrigin: origin,
        requestId: "t4",
        now,
      }),
    ).rejects.toThrow(
      /Ask to team up instead: Looking for a partner rated 3\.0 to 4\.0/,
    );
    await expect(
      joinPartnerPost({
        actor: finn,
        postId,
        applicationOrigin: origin,
        requestId: "t5",
        now,
      }),
    ).rejects.toThrow(/40 or older/);
    await expect(
      joinPartnerPost({
        actor: alex,
        postId,
        applicationOrigin: origin,
        requestId: "t6",
        now,
      }),
    ).rejects.toThrow(/your own post/);

    const joined = await joinPartnerPost({
      actor: blake,
      postId,
      applicationOrigin: origin,
      requestId: "t7",
      now,
    });
    expect(joined).toMatchObject({
      next: "pay-or-done",
      claimToken: "partner-board-claim-token-alex",
      paymentRequired: true,
      teamComplete: false,
    });
    const [entry] = await db.select().from(schema.teamEntries);
    expect(entry!.roster).toEqual([
      expect.objectContaining({ personId: ids.blake, status: "claimed" }),
    ]);
    expect(entry!.partnerPersonId).toBe(ids.blake);

    const [post] = await db
      .select()
      .from(schema.eventPartnerPosts)
      .where(eq(schema.eventPartnerPosts.id, postId));
    expect(post).toMatchObject({
      status: "filled",
      filledByPersonId: ids.blake,
    });
    expect(
      await searchPartnerPosts({ actor: eve, limit: 20, now }),
    ).toHaveLength(0);

    const told = await db
      .select()
      .from(schema.messages)
      .where(eq(schema.messages.recipientPersonId, ids.alex));
    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({ kind: "event-partner-joined" });
    expect(told[0]!.body).toContain("Blake Shore found the partner board post");

    // A second player is too late.
    await expect(
      joinPartnerPost({
        actor: eve,
        postId,
        applicationOrigin: origin,
        requestId: "t8",
        now,
      }),
    ).rejects.toThrow(/already found a partner/);
  });

  it("sends a player who teams up with a free agent to register with them", async () => {
    const { id: postId, kind } = await postForPartner({
      actor: eve,
      divisionId: ids.open,
      requestId: "t9",
      now,
    });
    expect(kind).toBe("player");
    const result = await joinPartnerPost({
      actor: blake,
      postId,
      applicationOrigin: origin,
      requestId: "t10",
      now,
    });
    expect(result).toEqual({
      next: "register",
      eventSlug: "winter-sand-open",
      divisionId: ids.open,
      postId,
    });
    // A free agent who is too young for Masters cannot post there.
    await expect(
      postForPartner({
        actor: finn,
        divisionId: ids.masters,
        requestId: "t11",
        now,
      }),
    ).rejects.toThrow();
  });

  it("invites a free agent to the joiner's own team when it has a place", async () => {
    const { id: postId } = await postForPartner({
      actor: eve,
      divisionId: ids.masters,
      requestId: "t19",
      now,
    });
    const result = await joinPartnerPost({
      actor: alex,
      postId,
      applicationOrigin: origin,
      requestId: "t20",
      now,
    });
    expect(result).toEqual({
      next: "invited",
      claimToken: "partner-board-claim-token-alex",
    });
    const [entry] = await db.select().from(schema.teamEntries);
    expect(entry!.roster).toEqual([
      expect.objectContaining({ personId: ids.eve, status: "selected" }),
    ]);
    // Eve's post stays up until she accepts; once she is on the team the
    // sweep fills it.
    const { claimTeamEntry } = await import("../../checkout");
    await claimTeamEntry({
      actor: eve,
      claimToken: "partner-board-claim-token-alex",
      requestId: "t21",
      now,
    });
    expect(await sweepPartnerPosts({ now })).toEqual({ expired: 0, filled: 1 });
  });

  it("lets a guardian post for a junior, shown by first name and last initial", async () => {
    // A junior's own account cannot post: their guardian does.
    await expect(
      postForPartner({
        actor: dee,
        divisionId: ids.open,
        requestId: "j1",
        now,
      }),
    ).rejects.toThrow(/guardian/);
    expect(await partnerJuniors(hana)).toEqual([
      { id: ids.dee, displayName: "Dee Park" },
    ]);
    // Only a verified guardian can post for a junior.
    await expect(
      postForPartner({
        actor: eve,
        divisionId: ids.open,
        subjectPersonId: ids.dee,
        requestId: "j2",
        now,
      }),
    ).rejects.toThrow(/guardian/);
    const { id: postId } = await postForPartner({
      actor: hana,
      divisionId: ids.open,
      subjectPersonId: ids.dee,
      note: "Looking for a junior partner",
      requestId: "j3",
      now,
    });
    const [stored] = await db.select().from(schema.eventPartnerPosts);
    expect(stored).toMatchObject({
      personId: ids.dee,
      postedByPersonId: ids.hana,
    });

    const [seen] = await searchPartnerPosts({ actor: blake, limit: 20, now });
    expect(seen!.poster).toEqual({
      id: ids.dee,
      junior: true,
      displayName: "Dee P.",
      rating: 2.4,
    });
    // An adult must ask, and the junior's guardian decides.
    expect(seen!.fit).toEqual({
      eligible: false,
      canRequest: true,
      needs: ["guardian"],
      reasons: ["A junior's parent or guardian approves an adult partner"],
    });
    // Searching a junior's surname finds nothing.
    expect(
      await searchPartnerPosts({ actor: blake, query: "Park", limit: 20, now }),
    ).toHaveLength(0);

    // Another junior (through their guardian) fits directly.
    const [forGia] = await searchPartnerPosts({
      actor: ivan,
      forPersonId: ids.gia,
      limit: 20,
      now,
    });
    expect(forGia!.fit).toMatchObject({ eligible: true });
    expect(
      await joinPartnerPost({
        actor: ivan,
        postId,
        subjectPersonId: ids.gia,
        applicationOrigin: origin,
        requestId: "j4",
        now,
      }),
    ).toMatchObject({ next: "register", postId });
    // The guardian looks after their junior's post.
    expect(
      await searchPartnerPosts({ actor: hana, mine: true, limit: 20, now }),
    ).toEqual([expect.objectContaining({ id: postId, own: true })]);
  });

  it("lets an adult team up with a junior only after the junior's guardian approves", async () => {
    const { id: postId } = await postForPartner({
      actor: hana,
      divisionId: ids.open,
      subjectPersonId: ids.dee,
      requestId: "j5",
      now,
    });
    await expect(
      joinPartnerPost({
        actor: blake,
        postId,
        applicationOrigin: origin,
        requestId: "j6",
        now,
      }),
    ).rejects.toThrow(/Ask to team up instead/);
    const request = await requestPartnerPost({
      actor: blake,
      postId,
      note: "Happy to coach as we play",
      requestId: "j7",
      now,
    });
    expect(request.status).toBe("pending");
    await expect(
      requestPartnerPost({ actor: blake, postId, requestId: "j8", now }),
    ).rejects.toThrow(/already asked/);

    // The guardian is told, not the junior.
    const toHana = await db
      .select()
      .from(schema.messages)
      .where(eq(schema.messages.recipientPersonId, ids.hana));
    expect(toHana).toEqual([
      expect.objectContaining({ kind: "event-partner-request" }),
    ]);
    expect(toHana[0]!.body).toContain("a parent or guardian decides");
    expect(
      await db
        .select()
        .from(schema.messages)
        .where(eq(schema.messages.recipientPersonId, ids.dee)),
    ).toHaveLength(0);

    const forHana = await listPartnerRequests({ actor: hana, now });
    expect(forHana.incoming).toEqual([
      expect.objectContaining({
        id: request.id,
        needs: ["guardian"],
        note: "Happy to coach as we play",
        canDecide: true,
        player: expect.objectContaining({ displayName: "Blake Shore" }),
        poster: expect.objectContaining({
          displayName: "Dee P.",
          junior: true,
        }),
      }),
    ]);
    expect((await listPartnerRequests({ actor: blake, now })).outgoing).toEqual(
      [expect.objectContaining({ id: request.id, status: "pending" })],
    );

    // Neither the junior nor a stranger may decide.
    await expect(
      decidePartnerRequest({
        actor: dee,
        requestId: request.id,
        approve: true,
        traceId: "j9",
        now,
      }),
    ).rejects.toThrow(/parent or guardian/);
    await expect(
      decidePartnerRequest({
        actor: eve,
        requestId: request.id,
        approve: true,
        traceId: "j10",
        now,
      }),
    ).rejects.toThrow(/parent or guardian/);

    expect(
      await decidePartnerRequest({
        actor: hana,
        requestId: request.id,
        approve: true,
        traceId: "j11",
        now,
      }),
    ).toEqual({ status: "approved" });
    const [approvedView] = await searchPartnerPosts({
      actor: blake,
      limit: 20,
      now,
    });
    expect(approvedView).toMatchObject({
      fit: { eligible: true },
      request: { id: request.id, status: "approved" },
    });
    expect(
      await joinPartnerPost({
        actor: blake,
        postId,
        applicationOrigin: origin,
        requestId: "j12",
        now,
      }),
    ).toMatchObject({ next: "register", postId });
    const toBlake = await db
      .select()
      .from(schema.messages)
      .where(eq(schema.messages.recipientPersonId, ids.blake));
    expect(toBlake).toEqual([
      expect.objectContaining({ kind: "event-partner-request-decided" }),
    ]);
  });

  it("lets a player outside the range ask, and the poster decide", async () => {
    const { id: postId } = await postForPartner({
      actor: alex,
      divisionId: ids.masters,
      ratingMinimum: 3,
      ratingMaximum: 4,
      requestId: "r1",
      now,
    });
    const [forCasey] = await searchPartnerPosts({
      actor: casey,
      limit: 20,
      now,
    });
    expect(forCasey!.fit).toMatchObject({
      eligible: false,
      canRequest: true,
      needs: ["rating"],
    });
    // A division rule cannot be asked around.
    const [forFinn] = await searchPartnerPosts({ actor: finn, limit: 20, now });
    expect(forFinn!.fit).toMatchObject({ eligible: false, canRequest: false });
    await expect(
      requestPartnerPost({ actor: finn, postId, requestId: "r2", now }),
    ).rejects.toThrow(/40 or older/);
    // A player who fits joins instead of asking.
    await expect(
      requestPartnerPost({ actor: blake, postId, requestId: "r3", now }),
    ).rejects.toThrow(/team up directly/);

    const first = await requestPartnerPost({
      actor: casey,
      postId,
      requestId: "r4",
      now,
    });
    expect(
      await withdrawPartnerRequest({ actor: casey, requestId: first.id, now }),
    ).toEqual({ withdrawn: true });
    // One request per player per post.
    await expect(
      requestPartnerPost({ actor: casey, postId, requestId: "r5", now }),
    ).rejects.toThrow(/already asked/);
    await db
      .update(schema.eventPartnerRequests)
      .set({ status: "pending" })
      .where(eq(schema.eventPartnerRequests.id, first.id));

    await expect(
      decidePartnerRequest({
        actor: casey,
        requestId: first.id,
        approve: true,
        traceId: "r6",
        now,
      }),
    ).rejects.toThrow(/Only the player who posted/);
    await decidePartnerRequest({
      actor: alex,
      requestId: first.id,
      approve: true,
      traceId: "r7",
      now,
    });
    await expect(
      decidePartnerRequest({
        actor: alex,
        requestId: first.id,
        approve: false,
        traceId: "r8",
        now,
      }),
    ).rejects.toThrow(/already been decided/);
    expect(
      await joinPartnerPost({
        actor: casey,
        postId,
        applicationOrigin: origin,
        requestId: "r9",
        now,
      }),
    ).toMatchObject({ next: "pay-or-done", teamComplete: false });
    const [entry] = await db.select().from(schema.teamEntries);
    expect(entry!.roster).toEqual([
      expect.objectContaining({ personId: ids.casey, status: "claimed" }),
    ]);
  });

  it("lets a guardian take the open place on an adult's team for their junior", async () => {
    const orderId = id("a6000000", 2);
    await db.insert(schema.orders).values({
      id: orderId,
      organizationId: ids.org,
      buyerPersonId: ids.eve,
      status: "paid",
      currency: "USD",
      subtotalMinor: 8000,
      feeTotalMinor: 400,
      totalMinor: 8400,
      idempotencyKey: "partner-board-order-eve",
    });
    const [registration] = await db
      .insert(schema.registrations)
      .values({
        sessionId: ids.session,
        divisionId: ids.open,
        personId: ids.eve,
        status: "pending",
        eligibilityDecision: {},
        orderId,
        holdExpiresAt: closesAt,
      })
      .returning();
    await db.insert(schema.teamEntries).values({
      registrationId: registration!.id,
      payingPersonId: ids.eve,
      expectedTeamSize: 2,
      paymentMode: "self",
      roster: [],
      status: "assembling",
      claimToken: "partner-board-claim-token-eve",
      claimExpiresAt: closesAt,
    });
    const { id: postId } = await postForPartner({
      actor: eve,
      divisionId: ids.open,
      requestId: "g1",
      now,
    });
    // The junior's own account cannot team up.
    await expect(
      joinPartnerPost({
        actor: dee,
        postId,
        applicationOrigin: origin,
        requestId: "g2",
        now,
      }),
    ).rejects.toThrow(/guardian/);
    // Their guardian teaming them up is the parent's approval.
    expect(
      await joinPartnerPost({
        actor: hana,
        postId,
        subjectPersonId: ids.dee,
        applicationOrigin: origin,
        requestId: "g3",
        now,
      }),
    ).toMatchObject({ next: "pay-or-done", paymentRequired: true });
    const [entry] = await db
      .select()
      .from(schema.teamEntries)
      .where(
        eq(schema.teamEntries.claimToken, "partner-board-claim-token-eve"),
      );
    expect(entry!.roster).toEqual([
      expect.objectContaining({ personId: ids.dee, status: "claimed" }),
    ]);
    const toEve = await db
      .select()
      .from(schema.messages)
      .where(eq(schema.messages.recipientPersonId, ids.eve));
    expect(toEve[0]!.subject).toBe("Dee P. teamed up for Winter Sand Open");
  });

  it("closes a post on request and expires the rest when registration closes", async () => {
    const team = await postForPartner({
      actor: alex,
      divisionId: ids.masters,
      requestId: "t15",
      now,
    });
    const free = await postForPartner({
      actor: eve,
      divisionId: ids.open,
      requestId: "t16",
      now,
    });
    await expect(
      closePartnerPost({
        actor: blake,
        postId: team.id,
        requestId: "t17",
        now,
      }),
    ).rejects.toThrow(/guardian/);
    expect(
      await closePartnerPost({
        actor: eve,
        postId: free.id,
        requestId: "t18",
        now,
      }),
    ).toEqual({ closed: true });

    expect(await sweepPartnerPosts({ now })).toEqual({ expired: 0, filled: 0 });
    expect(
      await sweepPartnerPosts({ now: new Date(closesAt.getTime() + 1) }),
    ).toEqual({ expired: 1, filled: 0 });
    const statuses = (await db.select().from(schema.eventPartnerPosts))
      .map((row) => row.status)
      .sort();
    expect(statuses).toEqual(["closed", "expired"]);
  });
  // The three gaps the TLA+ model (docs/state-machines/tla/PartnerBoard.tla)
  // found in the as-built code.
  it("ends a post as expired, not filled, when its team is cancelled", async () => {
    const { id: postId } = await postForPartner({
      actor: alex,
      divisionId: ids.masters,
      requestId: "t30",
      now,
    });
    await db
      .update(schema.teamEntries)
      .set({ status: "cancelled" })
      .where(
        eq(schema.teamEntries.claimToken, "partner-board-claim-token-alex"),
      );
    expect(await sweepPartnerPosts({ now })).toEqual({ expired: 1, filled: 0 });
    const [post] = await db
      .select()
      .from(schema.eventPartnerPosts)
      .where(eq(schema.eventPartnerPosts.id, postId));
    expect(post).toMatchObject({ status: "expired", filledByPersonId: null });
  });

  it("keeps a player to one team in a division", async () => {
    // Blake captains a Masters team of their own.
    const [registration] = await db
      .insert(schema.registrations)
      .values({
        sessionId: ids.session,
        divisionId: ids.masters,
        personId: ids.blake,
        status: "confirmed",
        eligibilityDecision: {},
      })
      .returning();
    await db.insert(schema.teamEntries).values({
      registrationId: registration!.id,
      payingPersonId: ids.blake,
      expectedTeamSize: 2,
      paymentMode: "self",
      roster: [],
      status: "assembling",
      claimToken: "partner-board-claim-token-blake",
      claimExpiresAt: closesAt,
    });
    const { id: postId } = await postForPartner({
      actor: alex,
      divisionId: ids.masters,
      requestId: "t31",
      now,
    });
    await expect(
      joinPartnerPost({
        actor: blake,
        postId,
        applicationOrigin: origin,
        requestId: "t32",
        now,
      }),
    ).rejects.toThrow(/already on a team in this division/);
    await expect(
      claimTeamEntry({
        actor: blake,
        claimToken: "partner-board-claim-token-alex",
        requestId: "t33",
        now,
      }),
    ).rejects.toThrow(/already on a team in this division/);
    const [alexEntry] = await db
      .select()
      .from(schema.teamEntries)
      .where(
        eq(schema.teamEntries.claimToken, "partner-board-claim-token-alex"),
      );
    expect(alexEntry!.roster).toEqual([]);
  });

  it("leaves an incomplete team for the refunding sweep when its page is opened after the deadline", async () => {
    const after = new Date(closesAt.getTime() + 60_000);
    const summary = await loadTeamClaim({
      actor: alex,
      claimToken: "partner-board-claim-token-alex",
      now: after,
    });
    expect(summary.status).toBe("expired");
    const [entry] = await db
      .select()
      .from(schema.teamEntries)
      .where(
        eq(schema.teamEntries.claimToken, "partner-board-claim-token-alex"),
      );
    expect(entry!.status).toBe("assembling");
  });
});
