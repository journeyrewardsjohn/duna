/**
 * The Duna-wide partner board, against every real migration in in-memory
 * Postgres: a registered captain posts for a teammate with a Duna Rating
 * range; anyone on Duna finds it; a player who fits joins it directly (the
 * claim checks the division's age rules); a player outside the range or the
 * age rule cannot; a free agent's post sends the joiner to register with
 * them; juniors stay off the public board; posts end when the team fills or
 * registration closes.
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

import type { ApiActor } from "../../context";
import {
  applyAllMigrations,
  createCatalogTestDatabase,
} from "../../catalog-booking.test-support";
import {
  closePartnerPost,
  joinPartnerPost,
  partnerPostDeadline,
  postForPartner,
  searchPartnerPosts,
  sweepPartnerPosts,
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
const dee = actor(ids.dee, "Dee Park");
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
    ]);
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
    ).rejects.toThrow(/rated 3\.0 to 4\.0/);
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
    expect(told[0]!.body).toContain(
      "Blake Shore found your partner board post",
    );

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

  it("keeps juniors off the public board", async () => {
    await expect(
      postForPartner({
        actor: dee,
        divisionId: ids.open,
        requestId: "t12",
        now,
      }),
    ).rejects.toThrow(/through their club/);
    const { id: postId } = await postForPartner({
      actor: eve,
      divisionId: ids.open,
      requestId: "t13",
      now,
    });
    await expect(
      joinPartnerPost({
        actor: dee,
        postId,
        applicationOrigin: origin,
        requestId: "t14",
        now,
      }),
    ).rejects.toThrow(/through their club/);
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
    expect(
      await closePartnerPost({
        actor: blake,
        postId: team.id,
        requestId: "t17",
        now,
      }),
    ).toEqual({ closed: false });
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
});
