/**
 * A live stream's public comment thread exists only while the stream itself
 * may be shown publicly: `requireCommunitySubject` asks the video visibility
 * gate (video-link-gate). Checked per kind of uploader against every real
 * migration in in-memory Postgres, with the tournament seed (an adult and a
 * juniors division, a verified guardian, club staff, bystanders).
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
  getReadOnlyDatabase: () => state.db,
  getTransactionalDatabase: () =>
    new Proxy(state.db as object, {
      get(target, property, receiver) {
        if (property === "transaction")
          return (callback: (tx: unknown) => unknown) => callback(state.db);
        return Reflect.get(target, property, receiver);
      },
    }),
}));

import * as schema from "@duna/db/schema";
import {
  applyAllMigrations,
  createCatalogTestDatabase,
  testActor,
} from "./catalog-booking.test-support";
import {
  createCommunityComment,
  loadCommunityComments,
  MatchSocialError,
} from "./match-social-service";
import { live, seedTournament } from "./services/live/live.test-support";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });

const { pg, db } = createCatalogTestDatabase();
state.db = db;
const { now } = live;

const FAN = "b9100000-0000-4000-8000-000000000001";
const PREMIUM_FAN = "b9100000-0000-4000-8000-000000000002";
const adultPlayer = live.player("open", 1, 0);

let adultMatch = "";
let juniorMatch = "";

async function matchOf(division: "open" | "juniors"): Promise<string> {
  const { rows } = await pg.query<{ id: string }>(
    `select id from matches
      where division_id = $1 and team_b_id is not null
        and (team_a_id = $2 or team_b_id = $2)
      limit 1`,
    [live[division], live.team(division, 1)],
  );
  if (!rows[0]) throw new Error(`No ${division} match for seed 1`);
  return rows[0].id;
}

/** A stream stored as public while live, as a row the gate must still judge. */
async function publicStream(
  ownerPersonId: string,
  link: { matchId?: string; eventId?: string } = {},
  liveVisibility: "public" | "link-only" = "public",
): Promise<string> {
  const id = crypto.randomUUID();
  await db.insert(schema.videos).values({
    id,
    ownerPersonId,
    source: "live",
    category: link.matchId ? "match" : link.eventId ? "event" : "social",
    title: "Centre court, live",
    matchId: link.matchId,
    eventId: link.eventId ?? (link.matchId ? live.session : undefined),
    status: "live",
    liveVisibility,
    recordingVisibility: "private",
    createdAt: now,
    updatedAt: now,
  });
  return id;
}

const thread = (videoId: string) =>
  loadCommunityComments({ subject: { type: "live-stream", id: videoId } });

async function expectNoThread(videoId: string) {
  const error = await thread(videoId).then(
    () => undefined,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(MatchSocialError);
  expect((error as MatchSocialError).code).toBe("SUBJECT_NOT_FOUND");
}

beforeAll(async () => {
  await applyAllMigrations(pg);
});

beforeEach(async () => {
  await seedTournament(pg, db);
  await db.insert(schema.people).values([
    { id: FAN, displayName: "Fay Fan", handle: "fay-fan-2", ageBand: "adult" },
    {
      id: PREMIUM_FAN,
      displayName: "Pat Premium",
      handle: "pat-premium-2",
      ageBand: "adult",
    },
  ]);
  await db.insert(schema.dunaPlusGrants).values({
    personId: PREMIUM_FAN,
    emailNormalized: `${PREMIUM_FAN}@premium.invalid`,
    // Reading a thread asks the gate at the real time, not the seed's.
    startsAt: new Date("2020-01-01T00:00:00Z"),
  });
  adultMatch = await matchOf("open");
  juniorMatch = await matchOf("juniors");
});

afterAll(async () => {
  await pg.close();
});

describe("a public comment thread on a live stream, by who is streaming", () => {
  it("has none for a bystander's stream of a junior match or an adult match", async () => {
    await expectNoThread(await publicStream(FAN, { matchId: juniorMatch }));
    await expectNoThread(await publicStream(FAN, { matchId: adultMatch }));
  });

  it("has none for a bystander's stream linked to the event only", async () => {
    await expectNoThread(await publicStream(FAN, { eventId: live.session }));
  });

  it("has none for a guardian who was asked but never verified", async () => {
    await expectNoThread(
      await publicStream(live.spectator, { matchId: juniorMatch }),
    );
  });

  it("has none for a player or guardian of a different match", async () => {
    await expectNoThread(
      await publicStream(adultPlayer, { matchId: juniorMatch }),
    );
    await expectNoThread(
      await publicStream(live.guardian, { matchId: adultMatch }),
    );
  });

  it("has one for the club, a player in the match and a verified guardian", async () => {
    for (const [owner, matchId] of [
      [live.coach, juniorMatch],
      [live.owner, adultMatch],
      [adultPlayer, adultMatch],
      [live.guardian, juniorMatch],
    ] as const) {
      await expect(
        thread(await publicStream(owner, { matchId })),
      ).resolves.toEqual([]);
    }
  });

  it("has one for an unrelated adult only while they hold Premium", async () => {
    const stream = await publicStream(PREMIUM_FAN, { matchId: juniorMatch });
    await expect(thread(stream)).resolves.toEqual([]);
    await pg.query(`delete from duna_plus_grants where person_id = $1`, [
      PREMIUM_FAN,
    ]);
    await expectNoThread(stream);
  });

  it("leaves a public stream linked to nothing alone", async () => {
    await expect(thread(await publicStream(FAN))).resolves.toEqual([]);
  });

  it("still has none for a stream that is not public, whoever streams it", async () => {
    await expectNoThread(
      await publicStream(live.coach, { matchId: adultMatch }, "link-only"),
    );
    await expectNoThread(await publicStream(FAN, {}, "link-only"));
  });

  it("refuses a new comment on a barred stream", async () => {
    const stream = await publicStream(FAN, { matchId: juniorMatch });
    await expect(
      createCommunityComment({
        actor: testActor(PREMIUM_FAN),
        subject: { type: "live-stream", id: stream },
        body: "Great rally",
        requestId: "test",
        now,
      }),
    ).rejects.toBeInstanceOf(MatchSocialError);
    const { rows } = await pg.query(
      `select id from community_comments where subject_id = $1`,
      [stream],
    );
    expect(rows).toHaveLength(0);
  });
});
