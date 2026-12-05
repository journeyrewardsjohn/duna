/**
 * Moments against every real migration in in-memory Postgres, on the Duna
 * Live tournament seed: what becomes a moment from real matches, final
 * results (through the real Live writers), ratings, memberships and staff
 * events; the once-only ledger; the medal shelf; share links (idempotent,
 * revocable, guardian-only for a junior, the snapshot alone in public).
 */
import * as schema from "@duna/db/schema";
import { eq } from "drizzle-orm";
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
  getTransactionalDatabase: () =>
    new Proxy(state.db as object, {
      get(target, property, receiver) {
        if (property === "transaction")
          return (callback: (tx: unknown) => unknown) => callback(state.db);
        return Reflect.get(target, property, receiver);
      },
    }),
}));

import {
  applyAllMigrations,
  createCatalogTestDatabase,
} from "../../catalog-booking.test-support";
import type { ApiActor } from "../../context";
import {
  callerFor,
  key,
  kit,
  personActor,
  staffActor,
  stubPush,
} from "../live/live-event.test-support";
import { live, playerName, seedTournament } from "../live/live.test-support";

vi.setConfig({ testTimeout: 90_000, hookTimeout: 180_000 });

const { pg, db } = createCatalogTestDatabase();
state.db = db;
const { now } = live;
const t = kit(pg);
const later = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);
/** Three hours after the day started: results are in. */
const after = later(180);
const api = (actor?: ApiActor, at = after) => callerFor(actor, at);
const player = (personId: string, minor = false, at = after) =>
  api(personActor(personId, minor), at).player.moments;
const director = (at = now) =>
  api(staffActor(live.director, "director"), at).operator.live;

const uid = (n: number) =>
  `9a000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const mara = live.player("open", 1, 0);
const partner = live.player("open", 1, 1);
const rival = live.player("open", 2, 0);
const junior = live.player("juniors", 1, 0);
const juniorPartner = live.player("juniors", 1, 1);

type Sets = [number, number][];
const COMEBACK: Sets = [
  [18, 21],
  [21, 17],
  [15, 12],
];

/** A played match between two seeded Open teams, entered directly. */
async function played(input: {
  id: string;
  a?: string;
  b?: string;
  winner?: "a" | "b";
  sets?: Sets;
  at: Date;
  status?: "complete" | "verified" | "pending-verification" | "disputed";
  divisionId?: string | null;
  official?: "score" | "void";
}) {
  const a = input.a ?? live.team("open", 1);
  const b = input.b ?? live.team("open", 2);
  const winner = (input.winner ?? "a") === "a" ? a : b;
  const sets = input.sets ?? [
    [21, 18],
    [21, 16],
  ];
  await db.insert(schema.matches).values({
    id: input.id,
    divisionId:
      input.divisionId === null ? undefined : (input.divisionId ?? live.open),
    teamAId: a,
    teamBId: b,
    status: input.status ?? "complete",
    winnerTeamId: winner,
    completedAt: input.at,
    format: input.official
      ? {}
      : { sets: sets.map(([x, y]) => ({ a: x, b: y })) },
    createdAt: input.at,
    updatedAt: input.at,
  });
  if (input.official) {
    await db.insert(schema.liveMatchResults).values({
      organizationId: live.org,
      matchId: input.id,
      revision: 1,
      kind: input.official,
      winnerTeamId: input.official === "void" ? undefined : winner,
      sets,
      createdAt: input.at,
    });
  }
}

async function record(matchId: string, at = now) {
  const result = {
    kind: "score" as const,
    sets: [
      [21, 15],
      [21, 17],
    ] as Sets,
  };
  const preview = await director(at).recordMatchResultPreview({
    matchId,
    result,
  });
  return director(at).recordMatchResult({
    matchId,
    result,
    previewHash: preview.previewHash,
    reason: "Score sheet from the court",
    confirmed: true,
    idempotencyKey: key(),
  });
}

/** Juniors played out through Duna Live: seed 1 beats seed 2 in the final. */
async function playJuniors() {
  const juniors = (logical: string) => t.match(live.juniorsBracket, logical);
  await record((await juniors("juniors-w-r1-m1")).id);
  await record((await juniors("juniors-w-r1-m2")).id);
  await record((await juniors("juniors-w-r2-m1")).id, later(60));
}

async function finishAndConfirm() {
  const finish = await director(later(120)).finishEventPreview({
    sessionId: live.session,
  });
  await director(later(120)).finishEvent({
    sessionId: live.session,
    previewHash: finish.previewHash,
    leaveUndecided: true,
    confirmed: true,
    idempotencyKey: key(),
  });
  const confirm = await director(later(130)).confirmResultsPreview({
    sessionId: live.session,
  });
  await director(later(130)).confirmResults({
    sessionId: live.session,
    previewHash: confirm.previewHash,
    confirmed: true,
    idempotencyKey: key(),
  });
}

async function count(table: string, where = "true") {
  const result = await pg.query<{ count: number }>(
    `select count(*)::int as count from ${table} where ${where}`,
  );
  return result.rows[0]!.count;
}

const pending = async (personId: string, minor = false, at = after) =>
  (await player(personId, minor, at).pending({ surface: "player" })).moments;
const kinds = (moments: readonly { kind: string }[]) =>
  moments.map((moment) => moment.kind);

beforeAll(() => applyAllMigrations(pg), 180_000);
afterAll(() => pg.close());
beforeEach(async () => {
  vi.useFakeTimers({ now, toFake: ["Date"] });
  stubPush(vi, false);
  await seedTournament(pg, db);
  // An old match, so today's is not Mara's (or her rival's) first.
  await played({ id: uid(1), at: daysAgo(40) });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("moments from matches", () => {
  it("bursts for the winner, lifted for a comeback in the decider; quiet for the loser", async () => {
    await played({
      id: uid(2),
      sets: COMEBACK,
      at: later(60),
      official: "score",
    });
    const [won] = await pending(mara);
    expect(won).toMatchObject({
      key: `match-won:${uid(2)}`,
      kind: "match-won",
      size: "burst",
      lift: true,
      reasons: ["comeback", "deciding-set"],
      share: "lead",
      organization: { id: live.org, name: "Golden Hour Beach Club" },
    });
    expect(won!.accessibilityLabel).toBe(
      "You won. Golden Hour Open, Open. 18-21, 21-17, 15-12",
    );
    const lost = await pending(rival);
    expect(lost).toHaveLength(1);
    expect(lost[0]).toMatchObject({
      key: `match-lost:${uid(2)}`,
      size: "none",
      share: "quiet",
      next: { label: "See the draw", href: `/events/${live.slug}` },
    });
    // Someone who did not play has nothing.
    await expect(pending(live.spectator)).resolves.toEqual([]);
  });

  it("makes nothing of an unconfirmed, disputed or voided result", async () => {
    await played({ id: uid(2), at: later(30), status: "pending-verification" });
    await played({ id: uid(3), at: later(40), status: "disputed" });
    await played({ id: uid(4), at: later(50), official: "void" });
    await expect(pending(mara)).resolves.toEqual([]);
    await expect(pending(rival)).resolves.toEqual([]);
    await expect(
      player(mara).share.create({ key: `match-won:${uid(2)}` }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("shows only the last 14 days, and a first match in place of its win", async () => {
    await expect(pending(mara)).resolves.toEqual([]);
    // Team 3 has never played: this is their first.
    await played({
      id: uid(5),
      a: live.team("open", 3),
      b: live.team("open", 4),
      at: later(20),
    });
    const first = await pending(live.player("open", 3, 0));
    expect(first.map((moment) => moment.key)).toEqual([
      `first-match:${uid(5)}`,
    ]);
    expect(first[0]).toMatchObject({
      size: "burst",
      share: "quiet",
      title: "First match, first win",
    });
    expect(kinds(await pending(live.player("open", 4, 1)))).toEqual([
      "first-match",
    ]);
  });

  it("lifts an upset from the rating system's own expectation, and marks a whole number crossed", async () => {
    await played({ id: uid(2), at: later(60) });
    await db.insert(schema.ratingEvents).values([
      {
        personId: mara,
        matchId: uid(2),
        discipline: "beach-2s",
        sequence: 1,
        before: { display: 3.96 },
        after: { display: 4.03 },
        explanation: { expectedWinProbability: 0.31 },
        verificationWeightBps: 10_000,
        createdAt: later(61),
      },
    ]);
    const moments = await pending(mara);
    expect(moments.map((moment) => moment.key)).toEqual([
      "rating-milestone:whole:4",
      `match-won:${uid(2)}`,
    ]);
    expect(moments[0]).toMatchObject({ size: "bloom", share: "lead" });
    expect(moments[1]).toMatchObject({ lift: true, reasons: ["upset"] });

    const link = await player(mara).share.create({
      key: `match-won:${uid(2)}`,
      showRating: true,
    });
    expect(link.card.rating?.value).toBe(4.03);
    expect(link.card.sides![0]!.people[0]).toEqual({
      name: playerName("open", 1, 0).display,
      rating: 4.03,
    });
    // Nobody else's rating is ever on a card.
    expect(link.card.sides![1]!.people.every((p) => !("rating" in p))).toBe(
      true,
    );
  });
});

describe("the once-only ledger", () => {
  it("never shows a seen moment again, and marking twice changes nothing", async () => {
    await played({ id: uid(2), at: later(60) });
    const [moment] = await pending(mara);
    await expect(
      player(mara).markSeen({ keys: [moment!.key], surface: "web" }),
    ).resolves.toEqual({ seen: 1 });
    await expect(pending(mara)).resolves.toEqual([]);
    await expect(
      player(mara).markSeen({ keys: [moment!.key, moment!.key] }),
    ).resolves.toEqual({ seen: 1 });
    expect(await count("moment_views")).toBe(1);
    expect(await count("moment_views", "surface = 'web'")).toBe(1);
    // Her partner has their own ledger.
    expect(kinds(await pending(partner))).toEqual(["match-won"]);
  });

  it("returns at most five, newest first", async () => {
    for (let n = 0; n < 7; n += 1) {
      await played({ id: uid(10 + n), at: later(10 + n) });
    }
    const moments = await pending(mara);
    expect(moments.map((moment) => moment.key)).toEqual(
      [16, 15, 14, 13, 12].map((n) => `match-won:${uid(n)}`),
    );
  });
});

describe("final placings, through Duna Live", () => {
  it("gives no place before results are confirmed, then gold, silver and a shared bronze", async () => {
    await playJuniors();
    expect(kinds(await pending(junior, true))).not.toContain("division-won");
    await finishAndConfirm();

    const champion = (await pending(junior, true)).find(
      (moment) => moment.kind === "division-won",
    );
    expect(champion).toMatchObject({
      key: `division-won:${live.juniors}`,
      size: "bloom",
      share: "lead",
      title: "You won Juniors",
      medal: {
        metal: "gold",
        place: 1,
        shared: false,
        label: "1st",
        fieldSize: 4,
      },
      next: { href: `/events/${live.slug}/results` },
    });
    expect(champion!.prize).toBeUndefined();

    const second = (await pending(live.player("juniors", 2, 0), true)).find(
      (moment) => moment.kind === "placed",
    );
    expect(second).toMatchObject({
      key: `placed:${live.juniors}`,
      size: "burst",
      medal: { metal: "silver", label: "2nd", marks: ["Finalist"] },
    });
    const third = (await pending(live.player("juniors", 3, 1), true)).find(
      (moment) => moment.kind === "placed",
    );
    expect(third).toMatchObject({
      size: "burst",
      title: "You finished 3rd, shared",
      medal: {
        metal: "bronze",
        shared: true,
        label: "3rd, shared",
        marks: ["Semi-finalist"],
      },
    });
  });

  it("fills the shelf, and hides it from others unless the profile is public", async () => {
    await playJuniors();
    await finishAndConfirm();
    const own = await player(junior, true).shelf();
    expect(own).toMatchObject({
      visible: true,
      counts: { gold: 1, silver: 0, bronze: 0 },
    });
    expect(own.medals[0]).toMatchObject({
      key: `division-won:${live.juniors}`,
      metal: "gold",
      event: "Golden Hour Open",
      division: "Juniors",
    });
    const hidden = {
      visible: false,
      medals: [],
      counts: { gold: 0, silver: 0, bronze: 0 },
    };
    // A junior's shelf: nobody else, except the verified guardian.
    await expect(player(mara).shelf({ personId: junior })).resolves.toEqual(
      hidden,
    );
    await expect(
      player(live.spectator).shelf({ personId: juniorPartner }),
    ).resolves.toEqual(hidden);
    expect(
      (await player(live.guardian).shelf({ personId: junior })).counts.gold,
    ).toBe(1);

    // An adult: hidden while private, listed once public.
    await db.insert(schema.liveFinalResults).values({
      organizationId: live.org,
      sessionId: live.session,
      divisionId: live.open,
      version: 1,
      teamId: live.team("open", 1),
      place: 2,
    });
    await expect(player(rival).shelf({ personId: mara })).resolves.toEqual(
      hidden,
    );
    await db
      .update(schema.people)
      .set({ profileVisibility: "public" })
      .where(eq(schema.people.id, mara));
    await expect(
      player(rival).shelf({ personId: mara }),
    ).resolves.toMatchObject({
      visible: true,
      counts: { gold: 0, silver: 1, bronze: 0 },
    });
  });

  it("shows a published prize beside the place in the app, never on the card", async () => {
    await playJuniors();
    await finishAndConfirm();
    await db.insert(schema.liveFinalResults).values({
      organizationId: live.org,
      sessionId: live.session,
      divisionId: live.open,
      version: 1,
      teamId: live.team("open", 1),
      place: 1,
    });
    await db.insert(schema.livePrizeConfigs).values({
      divisionId: live.open,
      organizationId: live.org,
      sessionId: live.session,
      mode: "fixed",
      currency: "USD",
      places: [{ from: 1, to: 1, amountMinor: 40_000 }],
    });
    await db.insert(schema.livePrizeAwards).values({
      organizationId: live.org,
      sessionId: live.session,
      divisionId: live.open,
      resultsVersion: 1,
      teamId: live.team("open", 1),
      place: 1,
      amountMinor: 40_000,
      currency: "USD",
    });
    const won = (await pending(mara)).find((m) => m.kind === "division-won");
    expect(won?.prize).toEqual({ label: "$400" });
    const link = await player(mara).share.create({ key: won!.key });
    expect(JSON.stringify(link.card)).not.toMatch(/\$|400|prize|minor/i);
    expect(link.card.accessibilityLabel).toBe(
      `${playerName("open", 1, 0).display} won. Golden Hour Open, Open, 1st place`,
    );
  });
});

describe("share links", () => {
  const wonKey = `match-won:${uid(2)}`;
  const anonymous = () => api(undefined).public.moments;

  beforeEach(async () => {
    await played({
      id: uid(2),
      sets: COMEBACK,
      at: later(60),
      official: "score",
    });
  });

  it("makes one unguessable link per moment; the public page is the snapshot alone", async () => {
    const link = await player(mara).share.create({ key: wonKey });
    expect(link.token).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(link.path).toBe(`/s/${link.token}`);
    expect(link.card).toMatchObject({
      kind: "match-won",
      headline: `${playerName("open", 1, 0).display} won`,
      event: "Golden Hour Open",
      division: "Open",
      club: { name: "Golden Hour Beach Club", monogram: "GH" },
      seePath: `/events/${live.slug}`,
    });
    expect(link.card.sides![0]).toMatchObject({
      won: true,
      sets: [18, 21, 15],
    });
    expect(link.card.sides![1]!.people.map((p) => p.name)).toEqual([
      playerName("open", 2, 0).display,
      playerName("open", 2, 1).display,
    ]);
    expect(link.card.rating).toBeUndefined();
    await expect(anonymous().share({ token: link.token })).resolves.toEqual({
      state: "active",
      card: link.card,
    });
    // The same request again: the same link, one row.
    await expect(player(mara).share.create({ key: wonKey })).resolves.toEqual(
      link,
    );
    expect(await count("outcome_shares")).toBe(1);
    expect(await count("audit_log", "action = 'moments.share_created'")).toBe(
      1,
    );
  });

  it("keeps the link and replaces the snapshot when the options change", async () => {
    const link = await player(mara).share.create({ key: wonKey });
    const changed = await player(mara).share.create({
      key: wonKey,
      hideOpponents: true,
    });
    expect(changed.token).toBe(link.token);
    expect(changed.card.sides![1]).toEqual({
      name: "Opponents",
      won: false,
      people: [],
      sets: [21, 17, 12],
    });
    const shown = await anonymous().share({ token: link.token });
    expect(shown).toEqual({ state: "active", card: changed.card });
    expect(JSON.stringify(shown)).not.toContain(
      playerName("open", 2, 0).family,
    );
    expect((await player(mara).share.list()).shares).toMatchObject([
      {
        token: link.token,
        key: wonKey,
        options: { showRating: false, hideOpponents: true },
      },
    ]);
  });

  it("can be turned off by its owner only, and a new one made after", async () => {
    const link = await player(mara).share.create({ key: wonKey });
    await expect(
      player(rival).share.revoke({ token: link.token }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      player(mara).share.revoke({ token: link.token }),
    ).resolves.toEqual({ revoked: true });
    await expect(
      player(mara).share.revoke({ token: link.token }),
    ).resolves.toEqual({ revoked: true });
    await expect(anonymous().share({ token: link.token })).resolves.toEqual({
      state: "revoked",
    });
    await expect(anonymous().share({ token: "z".repeat(32) })).resolves.toEqual(
      { state: "not-found" },
    );
    expect((await player(mara).share.list()).shares).toEqual([]);
    const again = await player(mara).share.create({ key: wonKey });
    expect(again.token).not.toBe(link.token);
    expect(await count("outcome_shares", "revoked_at is not null")).toBe(1);
  });

  it("refuses a moment that is not the caller's", async () => {
    // The spectator did not play this match.
    await expect(
      player(live.spectator).share.create({ key: wonKey }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    // The loser has their own moment, not the winner's.
    await expect(
      player(rival).share.create({ key: wonKey }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    // Nor may anyone ask in another adult's name.
    await expect(
      player(rival).share.create({ key: wonKey, personId: mara }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it('leaves out an unnamed partner and calls unnamed opponents "Opponents" away from a public event', async () => {
    // A private match between friends: nobody here has a public profile.
    await played({ id: uid(6), at: later(90), divisionId: null });
    const link = await player(mara).share.create({
      key: `match-won:${uid(6)}`,
    });
    expect(link.card.sides).toEqual([
      {
        won: true,
        people: [{ name: playerName("open", 1, 0).display }],
        sets: [21, 21],
      },
      { name: "Opponents", won: false, people: [], sets: [18, 16] },
    ]);
    expect(link.card.event).toBeUndefined();
    expect(link.card.seePath).toBe("/");
    // Once they are public, they are named.
    await db
      .update(schema.people)
      .set({ profileVisibility: "public" })
      .where(eq(schema.people.isMinor, false));
    await db
      .update(schema.people)
      .set({ profileVisibility: "private" })
      .where(eq(schema.people.id, mara));
    const named = await player(mara).share.create({
      key: `match-won:${uid(6)}`,
      showRating: true,
    });
    expect(named.card.sides![1]!.people).toHaveLength(2);
    expect(named.card.sides![0]!.people).toHaveLength(2);
  });
});

describe("a junior's moments", () => {
  beforeEach(async () => {
    await playJuniors();
    await finishAndConfirm();
    await db.insert(schema.ratingEvents).values({
      personId: junior,
      matchId: (await t.match(live.juniorsBracket, "juniors-w-r2-m1")).id,
      discipline: "beach-2s",
      sequence: 1,
      before: { display: 2.95 },
      after: { display: 3.04 },
      explanation: {},
      verificationWeightBps: 10_000,
      createdAt: later(61),
    });
  });
  const wonKey = `division-won:${live.juniors}`;

  it("are shared by the verified guardian only, as first name and last initial", async () => {
    await expect(
      player(junior, true).share.create({ key: wonKey }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    // Asked, not verified: not a guardian yet.
    await expect(
      player(live.spectator).share.create({
        key: wonKey,
        personId: juniorPartner,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    const guardian = player(live.guardian);
    const link = await guardian.share.create({
      key: wonKey,
      personId: junior,
      showRating: true,
    });
    const name = playerName("juniors", 1, 0);
    expect(link.card.headline).toBe(`${name.given} ${name.family[0]}. won`);
    expect(link.card.accessibilityLabel).toBe(
      `${name.given} ${name.family[0]}. won. Golden Hour Open, Juniors, 1st place`,
    );
    const text = JSON.stringify(link.card);
    expect(text).not.toContain(name.family);
    expect(text).not.toMatch(/rating|3\.04|images\.example|avatar/);
    expect(link.card.team).toBeUndefined();

    expect(
      (await guardian.share.list({ personId: junior })).shares,
    ).toHaveLength(1);
    await expect(guardian.share.revoke({ token: link.token })).resolves.toEqual(
      {
        revoked: true,
      },
    );
    const [row] = await db.select().from(schema.outcomeShares);
    expect(row).toMatchObject({
      ownerPersonId: junior,
      createdByPersonId: live.guardian,
      revokedByPersonId: live.guardian,
    });
  });

  it("names junior opponents by first name and last initial on a match card", async () => {
    const final = await t.match(live.juniorsBracket, "juniors-w-r2-m1");
    const link = await player(live.guardian).share.create({
      key: `match-won:${final.id}`,
      personId: junior,
      showRating: true,
    });
    const short = (seed: number, index: 0 | 1) => {
      const name = playerName("juniors", seed, index);
      return `${name.given} ${name.family[0]}.`;
    };
    expect(link.card.sides![0]!.people).toEqual([
      { name: short(1, 0) },
      { name: short(1, 1) },
    ]);
    expect(link.card.sides![1]!.people).toEqual([
      { name: short(2, 0) },
      { name: short(2, 1) },
    ]);
    expect(link.card.rating).toBeUndefined();
  });

  it("never make a rating moment shareable", async () => {
    const milestone = (await pending(junior, true)).find(
      (moment) => moment.kind === "rating-milestone",
    );
    expect(milestone).toMatchObject({
      key: "rating-milestone:whole:3",
      share: "none",
    });
    await expect(
      player(live.guardian).share.create({
        key: "rating-milestone:whole:3",
        personId: junior,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("membership", () => {
  it("welcomes a new member in the club's colour", async () => {
    await db.insert(schema.organizationThemes).values({
      organizationId: live.org,
      palette: {
        primary: "#1F6F78",
        accent: "#D8A657",
        sand: "#F4EBDD",
        ink: "#102A33",
        canvas: "#FFFDF8",
        success: "#2F7D57",
      },
    });
    await db.insert(schema.membershipTiers).values({
      id: uid(70),
      organizationId: live.org,
      code: "club",
      name: "Club",
      priceMinor: 9900,
      currency: "USD",
      interval: "month",
    });
    await db.insert(schema.memberships).values({
      id: uid(71),
      personId: mara,
      tierId: uid(70),
      status: "active",
      createdAt: later(30),
    });
    const [joined] = await pending(mara);
    expect(joined).toMatchObject({
      key: `membership-joined:${uid(71)}`,
      kind: "membership-joined",
      size: "burst",
      share: "quiet",
      tone: "#1F6F78",
      title: "Welcome to Golden Hour Beach Club",
      detail: "You are a Club member.",
    });
    // The price of the plan is nowhere in it.
    expect(JSON.stringify(joined)).not.toMatch(/99|\$/);
  });
});

describe("staff moments", () => {
  const operator = (actor: ApiActor, at = after) =>
    api(actor, at).operator.moments;
  const owner = staffActor(live.owner, "owner");
  const coach = staffActor(live.coach, "coach");
  const clinic = uid(80);

  beforeEach(async () => {
    await playJuniors();
    await finishAndConfirm();
    await db
      .update(schema.sessions)
      .set({ publishedAt: daysAgo(3) })
      .where(eq(schema.sessions.id, live.session));
    // The coach's clinic: two places, both taken.
    await db.insert(schema.sessions).values({
      id: clinic,
      venueId: live.venue,
      coachPersonId: live.coach,
      title: "Serve Clinic",
      slug: "serve-clinic",
      startsAt: later(600),
      endsAt: later(690),
      timezone: "America/Los_Angeles",
      status: "published",
      capacity: 2,
    });
    await db.insert(schema.registrations).values(
      [mara, rival].map((personId, index) => ({
        sessionId: clinic,
        personId,
        status: "confirmed" as const,
        eligibilityDecision: {},
        createdAt: later(100 + index),
      })),
    );
    await db.insert(schema.orders).values({
      id: uid(81),
      organizationId: live.org,
      buyerPersonId: mara,
      status: "paid",
      currency: "USD",
      subtotalMinor: 2500,
      totalMinor: 2500,
      idempotencyKey: "moments-first-paid",
      createdAt: later(100),
    });
    await db.insert(schema.orderItems).values({
      orderId: uid(81),
      kind: "booking",
      description: "Serve Clinic",
      quantity: 1,
      unitAmountMinor: 2500,
      totalAmountMinor: 2500,
    });
  });

  it("tells the owner about the club: results, the full session, the first paid booking, the published event", async () => {
    const { moments } = await operator(owner).pending();
    expect(kinds(moments)).toEqual([
      "tournament-finished",
      "session-filled",
      "first-paid-booking",
      "event-published",
    ]);
    for (const moment of moments) {
      expect(moment).toMatchObject({
        size: "puff",
        share: "none",
        lift: false,
      });
    }
    expect(moments[1]!.detail).toBe("Serve Clinic is full: 2 of 2.");
    // No amount, for anyone.
    expect(JSON.stringify(moments)).not.toMatch(/\$|25\.00|2500|minor/);
  });

  it("tells a coach only about the sessions they run, and nothing about money", async () => {
    const { moments } = await operator(coach).pending();
    expect(moments.map((moment) => moment.key)).toEqual([
      `session-filled:${clinic}`,
    ]);
    const scorer = await operator(
      staffActor(live.scorer, "scorekeeper"),
    ).pending();
    expect(scorer.moments).toEqual([]);
    const accountant = await operator(
      staffActor(live.accountant, "accountant"),
    ).pending();
    expect(kinds(accountant.moments)).toEqual(["first-paid-booking"]);
  });

  it("is once only per person, and scoped to the club", async () => {
    const first = await operator(owner).pending({ surface: "hq" });
    await operator(owner).markSeen({
      keys: first.moments.map((moment) => moment.key),
    });
    await expect(operator(owner).pending()).resolves.toEqual({ moments: [] });
    expect(await count("moment_views", "surface = 'hq'")).toBe(4);
    // The director has not seen them.
    const director = await operator(
      staffActor(live.director, "director"),
    ).pending();
    expect(director.moments).toHaveLength(4);
    // Another club's owner hears nothing of this one.
    const elsewhere: ApiActor = { ...owner, organizationId: live.otherOrg };
    await expect(operator(elsewhere).pending()).resolves.toEqual({
      moments: [],
    });
    await expect(operator(personActor(mara)).pending()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });
});
