/**
 * Who may show a video publicly against a match or an event, checked for
 * every kind of person against every real migration in in-memory Postgres.
 *
 * The tournament seed has an adult division and a juniors division, one
 * verified guardian, club staff and bystanders. Storage and streaming are
 * stubbed: nothing here leaves the process.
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
vi.mock("./video-providers", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  isR2VideoConfigured: () => true,
  createR2VideoUpload: async () => ({ uploadId: "upload-1" }),
  presignR2VideoPlayback: async () => ({ url: "https://media.invalid/v.mp4" }),
  isCloudflareStreamConfigured: () => true,
  createCloudflareLiveVideo: async (input: {
    liveVisibility: string;
    recordingVisibility: string;
  }) => ({
    liveInputId: "input-1",
    playbackId: "input-1",
    playbackPolicy:
      input.liveVisibility === "public" &&
      input.recordingVisibility === "public"
        ? "public"
        : "signed",
    playbackHlsUrl: "https://stream.invalid/input-1/manifest/video.m3u8",
    rtmps: { url: "rtmps://stream.invalid/live", streamKey: "key" },
  }),
  disableCloudflareLiveInput: async () => undefined,
}));

import * as schema from "@duna/db/schema";
import { eq } from "drizzle-orm";
import {
  applyAllMigrations,
  createCatalogTestDatabase,
  testActor,
} from "./catalog-booking.test-support";
import type { ApiActor } from "./context";
import { live, seedTournament } from "./services/live/live.test-support";
import { linkedVideoMayBePublic, videoLinkRelations } from "./video-link-gate";
import {
  beginVideoUpload,
  createLiveVideo,
  createVideoShareLink,
  loadMatchVideosForActor,
  loadPublicVideos,
  loadVideoPlayback,
  updateVideoPrivacy,
} from "./video-service";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });

const { pg, db } = createCatalogTestDatabase();
state.db = db;
const { now } = live;

const FAN = "b9000000-0000-4000-8000-000000000001";
const PREMIUM_FAN = "b9000000-0000-4000-8000-000000000002";
const adultPlayer = live.player("open", 1, 0);
const juniorPlayer = live.player("juniors", 1, 0);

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

async function grantPremium(personId: string, endsAt?: Date) {
  await db.insert(schema.dunaPlusGrants).values({
    personId,
    emailNormalized: `${personId}@premium.invalid`,
    startsAt: new Date(now.getTime() - 86_400_000),
    endsAt,
  });
}

/** A finished upload stored as public, as a row from before the rule. */
async function storedPublicVideo(
  ownerPersonId: string,
  link: { matchId?: string; eventId?: string },
  extra: Partial<typeof schema.videos.$inferInsert> = {},
): Promise<string> {
  const id = crypto.randomUUID();
  await db.insert(schema.videos).values({
    id,
    ownerPersonId,
    source: "upload",
    category: link.matchId ? "match" : link.eventId ? "event" : "social",
    title: "Centre court",
    matchId: link.matchId,
    eventId: link.eventId ?? (link.matchId ? live.session : undefined),
    status: "ready",
    liveVisibility: "link-only",
    recordingVisibility: "public",
    r2ObjectKey: `videos/people/${ownerPersonId}/${id}/source.mp4`,
    mimeType: "video/mp4",
    durationSeconds: 60,
    createdAt: now,
    updatedAt: now,
    ...extra,
  });
  return id;
}

async function upload(actor: ApiActor, matchId: string) {
  const { videoId } = await beginVideoUpload({
    actor,
    title: "Centre court",
    category: "match",
    matchId,
    recordingVisibility: "public",
    publishedToProfile: false,
    hasAudio: true,
    visionLearningConsent: false,
    originalFileName: "match.mp4",
    mimeType: "video/mp4",
    bytes: 1_000_000,
    durationSeconds: 60,
    requestId: "test",
    now,
  });
  const [row] = await db
    .select({ visibility: schema.videos.recordingVisibility })
    .from(schema.videos)
    .where(eq(schema.videos.id, videoId));
  return { videoId, visibility: row?.visibility };
}

const relationOf = async (
  ownerPersonId: string,
  link: { matchId?: string; eventId?: string },
) =>
  (await videoLinkRelations([{ key: "v", ownerPersonId, ...link }])).get("v");

beforeAll(async () => {
  await applyAllMigrations(pg);
});

beforeEach(async () => {
  await seedTournament(pg, db);
  await db.insert(schema.people).values([
    { id: FAN, displayName: "Fay Fan", handle: "fay-fan", ageBand: "adult" },
    {
      id: PREMIUM_FAN,
      displayName: "Pat Premium",
      handle: "pat-premium",
      ageBand: "adult",
    },
  ]);
  await grantPremium(PREMIUM_FAN);
  adultMatch = await matchOf("open");
  juniorMatch = await matchOf("juniors");
});

afterAll(async () => {
  await pg.close();
});

describe("the rule", () => {
  it("lets the club, players and guardians publish, and others only with Premium", () => {
    const adult = { uploaderIsAdult: true, uploaderHasPremium: false };
    expect(linkedVideoMayBePublic({ relation: "club", ...adult })).toBe(true);
    expect(linkedVideoMayBePublic({ relation: "participant", ...adult })).toBe(
      true,
    );
    expect(linkedVideoMayBePublic({ relation: "guardian", ...adult })).toBe(
      true,
    );
    expect(linkedVideoMayBePublic({ relation: "unrelated", ...adult })).toBe(
      false,
    );
    expect(
      linkedVideoMayBePublic({
        relation: "unrelated",
        uploaderIsAdult: true,
        uploaderHasPremium: true,
      }),
    ).toBe(true);
  });

  it("never lets a person who is not an adult publish a linked video", () => {
    for (const relation of ["club", "participant", "unrelated"] as const) {
      expect(
        linkedVideoMayBePublic({
          relation,
          uploaderIsAdult: false,
          uploaderHasPremium: true,
        }),
      ).toBe(false);
    }
  });

  it("leaves a video that is linked to nothing alone", () => {
    expect(
      linkedVideoMayBePublic({
        relation: "unlinked",
        uploaderIsAdult: true,
        uploaderHasPremium: false,
      }),
    ).toBe(true);
  });
});

describe("how a person stands to a match", () => {
  it("knows club staff, players, verified guardians and everyone else", async () => {
    expect(await relationOf(live.coach, { matchId: juniorMatch })).toBe("club");
    expect(await relationOf(adultPlayer, { matchId: adultMatch })).toBe(
      "participant",
    );
    expect(await relationOf(juniorPlayer, { matchId: juniorMatch })).toBe(
      "participant",
    );
    expect(await relationOf(live.guardian, { matchId: juniorMatch })).toBe(
      "guardian",
    );
    expect(await relationOf(FAN, { matchId: juniorMatch })).toBe("unrelated");
    expect(await relationOf(PREMIUM_FAN, { matchId: adultMatch })).toBe(
      "unrelated",
    );
  });

  it("does not count a guardian who was asked but never verified", async () => {
    // The seed's spectator asked to be guardian of a junior and is pending.
    expect(await relationOf(live.spectator, { matchId: juniorMatch })).toBe(
      "unrelated",
    );
  });

  it("does not count a player from another match, or a guardian of one", async () => {
    expect(await relationOf(adultPlayer, { matchId: juniorMatch })).toBe(
      "unrelated",
    );
    expect(await relationOf(live.guardian, { matchId: adultMatch })).toBe(
      "unrelated",
    );
  });

  it("judges an event-only link against everyone entered in the event", async () => {
    expect(await relationOf(adultPlayer, { eventId: live.session })).toBe(
      "participant",
    );
    expect(await relationOf(live.guardian, { eventId: live.session })).toBe(
      "guardian",
    );
    expect(await relationOf(live.owner, { eventId: live.session })).toBe(
      "club",
    );
    expect(await relationOf(FAN, { eventId: live.session })).toBe("unrelated");
    // Staff of the club are not staff of someone else's event.
    expect(await relationOf(live.owner, { eventId: live.otherSession })).toBe(
      "unrelated",
    );
  });
});

describe("starting an upload marked public", () => {
  it("keeps a bystander's video private on any match", async () => {
    expect((await upload(testActor(FAN), adultMatch)).visibility).toBe(
      "private",
    );
    expect((await upload(testActor(FAN), juniorMatch)).visibility).toBe(
      "private",
    );
  });

  it("lets a Premium adult publish, on an adult match and on a junior match", async () => {
    expect((await upload(testActor(PREMIUM_FAN), adultMatch)).visibility).toBe(
      "public",
    );
    expect((await upload(testActor(PREMIUM_FAN), juniorMatch)).visibility).toBe(
      "public",
    );
  });

  it("keeps a Premium account that is not an adult private", async () => {
    expect(
      (await upload(testActor(PREMIUM_FAN, undefined, "teen"), juniorMatch))
        .visibility,
    ).toBe("private");
    expect(
      (await upload(testActor(PREMIUM_FAN, undefined, "unknown"), juniorMatch))
        .visibility,
    ).toBe("private");
  });

  it("lets a verified guardian, an adult player and club staff publish", async () => {
    expect(
      (await upload(testActor(live.guardian), juniorMatch)).visibility,
    ).toBe("public");
    expect((await upload(testActor(adultPlayer), adultMatch)).visibility).toBe(
      "public",
    );
    expect(
      (await upload(testActor(live.coach, live.org), juniorMatch)).visibility,
    ).toBe("public");
  });

  it("keeps a junior player's own video private", async () => {
    expect(
      (await upload(testActor(juniorPlayer, undefined, "teen"), juniorMatch))
        .visibility,
    ).toBe("private");
  });
});

describe("changing privacy afterwards", () => {
  const makePublic = (actor: ApiActor, videoId: string) =>
    updateVideoPrivacy({
      actor,
      videoId,
      liveVisibility: "public",
      recordingVisibility: "public",
      publishedToProfile: true,
      requestId: "test",
      now,
    });

  it("does not let a bystander switch a linked video to public", async () => {
    const { videoId } = await upload(testActor(FAN), juniorMatch);
    const summary = await makePublic(testActor(FAN), videoId);
    expect(summary.recordingVisibility).toBe("private");
    expect(summary.liveVisibility).toBe("link-only");
    expect(summary.publishedToProfile).toBe(false);
  });

  it("lets them once they hold Premium", async () => {
    const { videoId } = await upload(testActor(FAN), juniorMatch);
    await grantPremium(FAN);
    const summary = await makePublic(testActor(FAN), videoId);
    expect(summary.recordingVisibility).toBe("public");
  });
});

describe("going live", () => {
  const goLive = (actor: ApiActor, matchId: string) =>
    createLiveVideo({
      actor,
      title: "Court 1 live",
      category: "match",
      matchId,
      liveVisibility: "public",
      recordingVisibility: "public",
      hasAudio: true,
      simulcastToDunaYoutube: false,
      youtubeConnectionIds: [],
      visionLearningConsent: false,
      idempotencyKey: crypto.randomUUID(),
      requestId: "test",
      now,
    });

  it("is public for the club running the event", async () => {
    const session = await goLive(testActor(live.coach, live.org), juniorMatch);
    expect(session.video.liveVisibility).toBe("public");
    expect(session.video.recordingVisibility).toBe("public");
  });

  it("is link-only and private for another club's staff with no Premium", async () => {
    await db.insert(schema.organizationMemberships).values({
      organizationId: live.otherOrg,
      personId: FAN,
      role: "coach",
    });
    const session = await goLive(testActor(FAN, live.otherOrg), juniorMatch);
    expect(session.video.liveVisibility).toBe("link-only");
    expect(session.video.recordingVisibility).toBe("private");
  });

  it("is public for a Premium fan", async () => {
    const session = await goLive(testActor(PREMIUM_FAN), juniorMatch);
    expect(session.video.liveVisibility).toBe("public");
  });
});

describe("reading, for rows stored as public before the rule", () => {
  let fanVideo = "";
  let premiumVideo = "";
  let guardianVideo = "";
  let clubVideo = "";

  beforeEach(async () => {
    fanVideo = await storedPublicVideo(FAN, { matchId: juniorMatch });
    premiumVideo = await storedPublicVideo(PREMIUM_FAN, {
      matchId: juniorMatch,
    });
    guardianVideo = await storedPublicVideo(live.guardian, {
      matchId: juniorMatch,
    });
    clubVideo = await storedPublicVideo(live.coach, { matchId: juniorMatch });
  });

  const ids = (list: readonly { id: string }[]) =>
    list.map((video) => video.id).sort();

  it("a signed-out reader of the match sees all but the bystander's", async () => {
    const listed = await loadPublicVideos({ matchId: juniorMatch, now });
    expect(ids(listed)).toEqual(
      [premiumVideo, guardianVideo, clubVideo].sort(),
    );
    expect(ids(await loadPublicVideos({ eventId: live.session, now }))).toEqual(
      ids(listed),
    );
    expect(ids(await loadPublicVideos({ now }))).not.toContain(fanVideo);
  });

  it("a signed-in reader of the match sees the same, and the bystander still sees their own", async () => {
    const viewer = await loadMatchVideosForActor({
      actor: testActor(adultPlayer),
      matchId: juniorMatch,
      now,
    });
    expect(ids(viewer)).toEqual(
      [premiumVideo, guardianVideo, clubVideo].sort(),
    );
    const own = await loadMatchVideosForActor({
      actor: testActor(FAN),
      matchId: juniorMatch,
      now,
    });
    expect(ids(own)).toContain(fanVideo);
  });

  it("a player tagged in a video still sees it in the match's film", async () => {
    await db.insert(schema.videoParticipants).values({
      videoId: fanVideo,
      personId: juniorPlayer,
      profileStatus: "pending",
    });
    const listed = await loadMatchVideosForActor({
      actor: testActor(juniorPlayer, undefined, "teen"),
      matchId: juniorMatch,
      now,
    });
    expect(ids(listed)).toContain(fanVideo);
  });

  it("the bystander's video does not play without its link; the others do", async () => {
    await expect(
      loadVideoPlayback({ videoId: fanVideo, platform: "web", now }),
    ).rejects.toMatchObject({ code: "PLAYBACK_FORBIDDEN" });
    await expect(
      loadVideoPlayback({
        videoId: fanVideo,
        actor: testActor(adultPlayer),
        platform: "ios",
        now,
      }),
    ).rejects.toMatchObject({ code: "PLAYBACK_FORBIDDEN" });
    const played = await loadVideoPlayback({
      videoId: premiumVideo,
      platform: "web",
      now,
    });
    expect(played.video.id).toBe(premiumVideo);
    const owner = await loadVideoPlayback({
      videoId: fanVideo,
      actor: testActor(FAN),
      platform: "ios",
      now,
    });
    expect(owner.isOwner).toBe(true);
  });

  it("a fan's video leaves public view when their Premium ends", async () => {
    await db
      .update(schema.dunaPlusGrants)
      .set({ endsAt: new Date(now.getTime() - 1_000) })
      .where(eq(schema.dunaPlusGrants.personId, PREMIUM_FAN));
    const listed = await loadPublicVideos({ matchId: juniorMatch, now });
    expect(ids(listed)).toEqual([guardianVideo, clubVideo].sort());
  });

  it("a public video linked to nothing is untouched", async () => {
    const social = await storedPublicVideo(FAN, {});
    expect(ids(await loadPublicVideos({ now }))).toContain(social);
    const played = await loadVideoPlayback({
      videoId: social,
      platform: "web",
      now,
    });
    expect(played.video.id).toBe(social);
  });
});

describe("F19: a camera the club removed still plays through a share link", () => {
  it("the club removes a stranger's camera from a junior match; the link already posted in a group chat stops working, the owner keeps theirs", async () => {
    const videoId = await storedPublicVideo(
      FAN,
      { matchId: juniorMatch },
      { recordingVisibility: "private" },
    );
    const { shareUrl } = await createVideoShareLink({
      actor: testActor(FAN),
      videoId,
      requestId: "test",
      now,
    });
    const accessToken = new URL(shareUrl).searchParams.get("token")!;
    const byLink = () =>
      loadVideoPlayback({ videoId, accessToken, platform: "web", now });
    expect((await byLink()).video.id).toBe(videoId);

    await db.insert(schema.liveMatchStreams).values({
      organizationId: live.org,
      sessionId: live.session,
      matchId: juniorMatch,
      addedByPersonId: FAN,
      relation: "fan",
      sourceKind: "duna_capture",
      captureRef: videoId,
      status: "removed",
      removedAt: now,
      removedByPersonId: live.director,
    });

    await expect(byLink()).rejects.toMatchObject({
      code: "PLAYBACK_FORBIDDEN",
    });
    const owner = await loadVideoPlayback({
      videoId,
      actor: testActor(FAN),
      platform: "ios",
      now,
    });
    expect(owner.isOwner).toBe(true);
  });
});
