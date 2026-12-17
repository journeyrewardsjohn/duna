/**
 * A second phone filming a match: scanning the code, joining as a camera,
 * uploading into the reserved video, and what the club's removal does.
 * Through the procedures, against every real migration in in-memory
 * Postgres. Storage is stubbed: nothing leaves the process.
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
// The suite joins and uploads far faster than one person may; the limits
// themselves are tested with the limiter.
vi.mock("./rate-limit", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  consumeRateLimit: async () => ({
    allowed: true,
    remaining: 1,
    retryAfterSeconds: 0,
  }),
}));
vi.mock("./video-providers", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  isR2VideoConfigured: () => true,
  createR2VideoUpload: async () => ({ uploadId: "upload-1" }),
  isCloudflareStreamConfigured: () => true,
  createCloudflareLiveVideo: async () => ({
    liveInputId: "input-1",
    playbackId: "input-1",
    playbackPolicy: "signed",
    playbackHlsUrl: "https://stream.invalid/input-1/manifest/video.m3u8",
    rtmps: { url: "rtmps://stream.invalid/live", streamKey: "stream-key" },
  }),
  disableCloudflareLiveInput: async () => undefined,
}));

import * as schema from "@duna/db/schema";
import { eq } from "drizzle-orm";
import {
  applyAllMigrations,
  createCatalogTestDatabase,
} from "./catalog-booking.test-support";
import type { ApiActor } from "./context";
import {
  callerFor,
  key,
  kit,
  personActor,
  staffActor,
} from "./services/live/live-event.test-support";
import { live, seedTournament } from "./services/live/live.test-support";
import { loadPublicVideos } from "./video-service";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });

const { pg, db } = createCatalogTestDatabase();
state.db = db;
const { now } = live;
const t = kit(pg);
const later = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
const api = (actor: ApiActor, at = now) => callerFor(actor, at).player;

const FRIEND = "b9000000-0000-4000-8000-000000000011";
const player = personActor(live.player("women", 1, 0));
const friend = personActor(FRIEND);
const owner = staffActor(live.owner, "owner");

const womenOne = async () =>
  (await t.match(live.womenBracket, "women-w-r1-m1")).id;
const womenTwo = async () =>
  (await t.match(live.womenBracket, "women-w-r1-m2")).id;
const juniorSemi = async () =>
  (await t.match(live.juniorsBracket, "juniors-w-r1-m1")).id;

async function code(actor: ApiActor, matchId: string, at = now) {
  const minted = await api(actor, at).live.streams.mintJoinToken({
    matchId,
    confirmed: true,
    idempotencyKey: key(),
  });
  if (!minted.minted || !minted.token) throw new Error("No code was minted");
  return minted.token;
}

const join = (actor: ApiActor, matchId: string, joinToken?: string, at = now) =>
  api(actor, at).joinMatchAsCamera({
    matchId,
    title: "Second camera",
    joinToken,
    deviceLabel: "Sideline",
    idempotencyKey: key(),
  });

const upload = (
  actor: ApiActor,
  matchId: string,
  videoId: string | undefined,
  at = later(40),
) =>
  api(actor, at).beginVideoUpload({
    title: "Second camera",
    category: "match",
    matchId,
    recordingVisibility: "public",
    publishedToProfile: false,
    hasAudio: true,
    visionLearningConsent: false,
    originalFileName: "match.mov",
    mimeType: "video/quicktime",
    bytes: 2_000_000,
    durationSeconds: 1_800,
    videoId,
    idempotencyKey: key(),
  });

const videoRow = async (id: string) =>
  (await db.select().from(schema.videos).where(eq(schema.videos.id, id)))[0];
const streamRow = async (videoId: string) =>
  (
    await db
      .select()
      .from(schema.liveMatchStreams)
      .where(eq(schema.liveMatchStreams.captureRef, videoId))
  )[0];
const videosOf = async (personId: string) =>
  db
    .select({ id: schema.videos.id })
    .from(schema.videos)
    .where(eq(schema.videos.ownerPersonId, personId));

beforeAll(async () => {
  await applyAllMigrations(pg);
});

beforeEach(async () => {
  await seedTournament(pg, db);
  await db.insert(schema.people).values({
    id: FRIEND,
    displayName: "Fay Friend",
    handle: "fay-friend",
    ageBand: "adult",
  });
});

afterAll(async () => {
  await pg.close();
});

describe("joining a match as a camera", () => {
  it("a friend with a player's code joins as that player's second camera", async () => {
    const matchId = await womenOne();
    const joined = await join(friend, matchId, await code(player, matchId));
    if (!joined.joined) throw new Error(joined.message);
    expect(joined.byline).toContain("invited by");

    const video = await videoRow(joined.videoId);
    expect(video).toMatchObject({
      ownerPersonId: FRIEND,
      matchId,
      eventId: live.session,
      source: "upload",
      status: "draft",
      recordingVisibility: "private",
      liveVisibility: "link-only",
    });
    expect(await streamRow(joined.videoId)).toMatchObject({
      id: joined.streamId,
      status: "live",
      addedByPersonId: FRIEND,
      invitedByPersonId: player.personId,
      invitedRelation: "participant",
      deviceLabel: "Sideline",
    });
  });

  it("a player films their own match with no code", async () => {
    const matchId = await womenOne();
    const joined = await join(player, matchId);
    expect(joined.joined).toBe(true);
  });

  it("without a code, a bystander with no Premium is told why and nothing is left behind", async () => {
    const joined = await join(friend, await womenOne());
    expect(joined).toMatchObject({
      joined: false,
      refusal: "premium_required",
    });
    expect(await videosOf(FRIEND)).toEqual([]);
  });

  it("a made-up code, an expired one and one for another match are refused", async () => {
    const matchId = await womenOne();
    expect(
      await join(friend, matchId, "not-a-real-code-not-a-real-code-0000"),
    ).toMatchObject({ joined: false, refusal: "join_token_invalid" });
    const token = await code(player, matchId);
    expect(await join(friend, matchId, token, later(16))).toMatchObject({
      joined: false,
      refusal: "join_token_invalid",
    });
    expect(await join(friend, await womenTwo(), token)).toMatchObject({
      joined: false,
      refusal: "join_token_invalid",
    });
    expect(await videosOf(FRIEND)).toEqual([]);
  });

  it("on a junior match an invited camera must be an adult account", async () => {
    const matchId = await juniorSemi();
    const token = await code(owner, matchId);
    expect(await join(personActor(FRIEND, true), matchId, token)).toMatchObject(
      { joined: false, refusal: "adult_required" },
    );
    expect((await join(friend, matchId, token)).joined).toBe(true);
  });
});

describe("uploading what the camera recorded", () => {
  it("goes into the reserved video, long after the code has expired, and ends the angle", async () => {
    const matchId = await womenOne();
    const joined = await join(friend, matchId, await code(player, matchId));
    if (!joined.joined) throw new Error(joined.message);

    const session = await upload(friend, matchId, joined.videoId);
    expect(session.videoId).toBe(joined.videoId);
    expect(await videosOf(FRIEND)).toHaveLength(1);
    expect(await videoRow(joined.videoId)).toMatchObject({
      status: "uploading",
      r2UploadId: "upload-1",
      bytes: 2_000_000,
      durationSeconds: 1_800,
    });
    expect((await streamRow(joined.videoId))?.status).toBe("ended");
  });

  it("an invited camera may make its video public; a bystander's own upload may not", async () => {
    const matchId = await womenOne();
    const joined = await join(friend, matchId, await code(player, matchId));
    if (!joined.joined) throw new Error(joined.message);
    await upload(friend, matchId, joined.videoId);
    expect((await videoRow(joined.videoId))?.recordingVisibility).toBe(
      "public",
    );

    // The same person, the same match, no invitation.
    const plain = await upload(friend, matchId, undefined);
    expect((await videoRow(plain.videoId))?.recordingVisibility).toBe(
      "private",
    );
  });

  it("is never refused over the reservation: a wrong or missing one makes a new video", async () => {
    const matchId = await womenOne();
    const joined = await join(friend, matchId, await code(player, matchId));
    if (!joined.joined) throw new Error(joined.message);

    // Reserved for one match, uploaded against another.
    const other = await upload(friend, await womenTwo(), joined.videoId);
    expect(other.videoId).not.toBe(joined.videoId);
    // Someone else's reservation.
    const stolen = await upload(player, matchId, joined.videoId);
    expect(stolen.videoId).not.toBe(joined.videoId);
    expect((await videoRow(joined.videoId))?.status).toBe("draft");
  });
});

describe("taking a camera off the match", () => {
  it("when the club removes it, its video is no longer public on the match", async () => {
    const matchId = await womenOne();
    const joined = await join(friend, matchId, await code(player, matchId));
    if (!joined.joined) throw new Error(joined.message);
    await upload(friend, matchId, joined.videoId);
    await db
      .update(schema.videos)
      .set({ status: "ready" })
      .where(eq(schema.videos.id, joined.videoId));
    const listed = async () =>
      (await loadPublicVideos({ matchId, now: later(60) })).map(
        (video) => video.id,
      );
    expect(await listed()).toContain(joined.videoId);

    await callerFor(owner, later(61)).player.live.streams.remove({
      streamId: joined.streamId,
      idempotencyKey: key(),
    });
    expect(await listed()).not.toContain(joined.videoId);

    const summary = await api(friend, later(62)).updateVideoPrivacy({
      videoId: joined.videoId,
      liveVisibility: "public",
      recordingVisibility: "public",
      publishedToProfile: false,
      idempotencyKey: key(),
    });
    expect(summary.recordingVisibility).toBe("private");
  });

  it("leaving before recording takes the angle off and drops the reserved video", async () => {
    const matchId = await womenOne();
    const joined = await join(friend, matchId, await code(player, matchId));
    if (!joined.joined) throw new Error(joined.message);
    expect(
      await api(friend).leaveMatchCamera({ videoId: joined.videoId }),
    ).toEqual({ left: true });
    expect(await videoRow(joined.videoId)).toBeUndefined();
    expect((await streamRow(joined.videoId))?.status).toBe("removed");
  });

  it("leaving does nothing to a video that is already uploading, or to someone else's", async () => {
    const matchId = await womenOne();
    const joined = await join(friend, matchId, await code(player, matchId));
    if (!joined.joined) throw new Error(joined.message);
    expect(
      await api(player).leaveMatchCamera({ videoId: joined.videoId }),
    ).toEqual({ left: false });
    await upload(friend, matchId, joined.videoId);
    expect(
      await api(friend).leaveMatchCamera({ videoId: joined.videoId }),
    ).toEqual({ left: false });
    expect((await videoRow(joined.videoId))?.status).toBe("uploading");
  });
});

describe("a live broadcast as a camera on its match", () => {
  // The club's coach, in the Player app, filming for the club.
  // The club's owner in the Player app, filming for the club.
  const clubCamera: ApiActor = {
    ...owner,
    roles: [...owner.roles, "player"],
    scopes: [...new Set([...owner.scopes, ...personActor(live.owner).scopes])],
  };
  const goLive = (
    actor: ApiActor,
    matchId: string,
    matchCamera?: { joinToken?: string },
  ) =>
    api(actor).createLiveVideo({
      title: "Court 1 live",
      category: "match",
      matchId,
      liveVisibility: "link-only",
      recordingVisibility: "private",
      hasAudio: true,
      visionLearningConsent: false,
      matchCamera,
      idempotencyKey: key(),
    });

  it("joins the match with its live input, and the angle ends when the broadcast does", async () => {
    const matchId = await womenOne();
    const session = await goLive(clubCamera, matchId, {});
    expect(session.matchCamera).toMatchObject({
      joined: true,
      videoId: session.video.id,
    });
    expect(await streamRow(session.video.id)).toMatchObject({
      matchId,
      status: "live",
      relation: "club",
      captureLiveInputRef: "input-1",
    });

    await api(clubCamera, later(30)).finishLiveVideo({
      videoId: session.video.id,
      idempotencyKey: key(),
    });
    expect((await streamRow(session.video.id))?.status).toBe("ended");
  });

  it("is not put on the match unless it asks", async () => {
    const session = await goLive(clubCamera, await womenOne());
    expect(session.matchCamera).toBeUndefined();
    expect(await streamRow(session.video.id)).toBeUndefined();
  });

  it("still goes live when the club has turned streams off; it is told why it is not on the match", async () => {
    await callerFor(
      staffActor(live.director, "director"),
      now,
    ).operator.live.setCommunityStreams({
      sessionId: live.session,
      setting: "off",
      confirmed: true,
      idempotencyKey: key(),
    });
    const session = await goLive(clubCamera, await womenOne(), {});
    expect(session.video.id).toBeTruthy();
    expect(session.streamKey).toBe("stream-key");
    expect(session.matchCamera).toMatchObject({
      joined: false,
      refusal: "streams_off",
    });
    expect(await streamRow(session.video.id)).toBeUndefined();
  });
});

describe("a camera says it is still filming", () => {
  it("stays live while it checks in, comes back after a quiet spell, and is over for good after six quiet hours", async () => {
    const matchId = await womenOne();
    const joined = await join(friend, matchId, await code(player, matchId));
    if (!joined.joined) throw new Error(joined.message);
    const touch = (minutes: number, actor = friend) =>
      api(actor, later(minutes)).touchMatchCamera({ videoId: joined.videoId });
    const shown = async (minutes: number) => {
      const answer = await callerFor(
        undefined,
        later(minutes),
      ).public.live.matchStreams({ matchId });
      if (!answer.changed) throw new Error("No streams were returned");
      return answer.streams.items.find((item) => item.id === joined.streamId)
        ?.status;
    };

    // Once a minute for twenty minutes: still live.
    for (let minute = 1; minute <= 20; minute += 1) {
      expect(await touch(minute)).toEqual({ touched: true, status: "live" });
    }
    expect(await shown(20.5)).toBe("live");
    // Someone else cannot keep it alive, or learn that it exists.
    expect(await touch(21, player)).toEqual({ touched: false, status: "none" });

    // No signal for half an hour: the match shows the camera as lost, and
    // the first check-in that gets through brings it back.
    expect(await shown(50)).toBe("lost");
    expect(await touch(51)).toEqual({ touched: true, status: "live" });
    expect(await shown(52)).toBe("live");

    // Quiet for more than six hours: over for good.
    const muchLater = 51 + 6 * 60 + 1;
    expect(await touch(muchLater)).toEqual({ touched: false, status: "ended" });
    expect(await touch(muchLater + 1)).toEqual({
      touched: false,
      status: "ended",
    });

    // The recording still uploads into its reserved video afterwards.
    const session = await upload(
      friend,
      matchId,
      joined.videoId,
      later(muchLater + 2),
    );
    expect(session.videoId).toBe(joined.videoId);
  });

  it("is told when the club has taken it off the match", async () => {
    const matchId = await womenOne();
    const joined = await join(friend, matchId, await code(player, matchId));
    if (!joined.joined) throw new Error(joined.message);
    await callerFor(owner, later(2)).player.live.streams.remove({
      streamId: joined.streamId,
      idempotencyKey: key(),
    });
    expect(
      await api(friend, later(3)).touchMatchCamera({ videoId: joined.videoId }),
    ).toEqual({ touched: false, status: "removed" });
  });
});

describe("filming a quick match", () => {
  // A match started from the phone or the Watch has no division and so no
  // event. Every upload of one used to be refused as "match not found".
  it("uploads into the match with no event behind it", async () => {
    const teamA = key();
    const teamB = key();
    const matchId = key();
    await db.insert(schema.teams).values([
      { id: teamA, name: "Side A", status: "active" },
      { id: teamB, name: "Side B", status: "active" },
    ]);
    await db.insert(schema.matches).values({
      id: matchId,
      teamAId: teamA,
      teamBId: teamB,
      createdByPersonId: FRIEND,
      status: "live",
      startedAt: now,
      format: {},
      ratingEligible: false,
    });

    const session = await upload(friend, matchId, undefined);
    const video = await videoRow(session.videoId);
    expect(video).toMatchObject({ matchId, status: "uploading" });
    expect(video?.eventId).toBeNull();
  });

  it("still refuses a match that does not exist", async () => {
    await expect(upload(friend, key(), undefined)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });
});
