/**
 * Film of a match that is not on Duna, by someone who need not be in it (a
 * parent, a scout): tagging players and guests, and when it may be public.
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
  personActor,
} from "./services/live/live-event.test-support";
import { live, seedTournament } from "./services/live/live.test-support";
import type { FilmTagsInput } from "./video-film-tags";
import { videoLinksBarredFromPublic } from "./video-link-gate";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });

const { pg, db } = createCatalogTestDatabase();
state.db = db;
const { now } = live;
const api = (actor: ApiActor) => callerFor(actor, now).player;

const scout = personActor(live.spectator);
const parent = personActor(live.guardian);
const adultA = live.player("women", 1, 0);
const adultB = live.player("women", 2, 0);
const junior = live.player("juniors", 1, 0);

const film = (
  actor: ApiActor,
  tags: FilmTagsInput | undefined,
  recordingVisibility: "public" | "private" = "public",
) =>
  api(actor).beginVideoUpload({
    title: "Saturday final",
    category: "match",
    recordingVisibility,
    publishedToProfile: false,
    hasAudio: true,
    visionLearningConsent: false,
    originalFileName: "final.mov",
    mimeType: "video/quicktime",
    bytes: 2_000_000,
    durationSeconds: 1_800,
    tags,
    idempotencyKey: key(),
  });

const videoRow = async (id: string) =>
  (await db.select().from(schema.videos).where(eq(schema.videos.id, id)))[0]!;
const barred = async (videoId: string, ownerPersonId: string) =>
  (
    await videoLinksBarredFromPublic(
      [{ key: videoId, videoId, ownerPersonId }],
      now,
    )
  ).has(videoId);

beforeAll(async () => {
  await applyAllMigrations(pg);
});
beforeEach(async () => {
  await seedTournament(pg, db);
});
afterAll(async () => {
  await pg.close();
});

describe("tagging film of a match that is not on Duna", () => {
  it("a scout who is not in it uploads with Duna players, a guest and a club that is not on Duna", async () => {
    const session = await film(scout, {
      sides: [
        {
          side: "A",
          label: "Smith / Jones",
          personIds: [adultA],
          guests: ["Sam Guest"],
        },
        {
          side: "B",
          label: "Sunset Juniors (not on Duna)",
          personIds: [adultB],
          guests: [],
        },
      ],
    });
    const video = await videoRow(session.videoId);
    expect(video).toMatchObject({
      matchId: null,
      eventId: null,
      category: "match",
    });
    // Asked for public; tagging is not consent, so it starts private.
    expect(video.recordingVisibility).toBe("private");
    const sides = await db
      .select()
      .from(schema.videoSides)
      .where(eq(schema.videoSides.videoId, session.videoId));
    expect(sides.map((side) => side.label).sort()).toEqual([
      "Smith / Jones",
      "Sunset Juniors (not on Duna)",
    ]);
    const guests = await db
      .select()
      .from(schema.videoGuestTags)
      .where(eq(schema.videoGuestTags.videoId, session.videoId));
    expect(guests).toMatchObject([{ side: "A", displayName: "Sam Guest" }]);
    const tagged = await db
      .select()
      .from(schema.videoParticipants)
      .where(eq(schema.videoParticipants.videoId, session.videoId));
    expect(
      tagged.map(({ personId, side, profileStatus }) => ({
        personId,
        side,
        profileStatus,
      })),
    ).toEqual(
      expect.arrayContaining([
        { personId: adultA, side: "A", profileStatus: "pending" },
        { personId: adultB, side: "B", profileStatus: "pending" },
      ]),
    );
    const asked = await db
      .select()
      .from(schema.messages)
      .where(eq(schema.messages.kind, "video-profile-invitation"));
    expect(new Set(asked.map((message) => message.recipientPersonId))).toEqual(
      new Set([adultA, adultB]),
    );
  });

  it("stays out of public view until an adult tagged player says yes, and goes back if they change their mind", async () => {
    const { videoId } = await film(scout, {
      sides: [{ side: "A", personIds: [adultA], guests: [] }],
    });
    expect(await barred(videoId, live.spectator)).toBe(true);
    // The scout cannot make it public, Premium or not.
    const refused = await api(scout).updateVideoPrivacy({
      videoId,
      liveVisibility: "link-only",
      recordingVisibility: "public",
      publishedToProfile: false,
      idempotencyKey: key(),
    });
    expect(refused.recordingVisibility).toBe("private");

    await api(personActor(adultA)).updateVideoParticipantProfile({
      videoId,
      status: "included",
      idempotencyKey: key(),
    });
    const shown = await api(scout).updateVideoPrivacy({
      videoId,
      liveVisibility: "link-only",
      recordingVisibility: "public",
      publishedToProfile: false,
      idempotencyKey: key(),
    });
    expect(shown.recordingVisibility).toBe("public");
    expect(await barred(videoId, live.spectator)).toBe(false);

    await api(personActor(adultA)).updateVideoParticipantProfile({
      videoId,
      status: "hidden",
      idempotencyKey: key(),
    });
    expect(await barred(videoId, live.spectator)).toBe(true);
  });

  it("a junior is not messaged, and a junior's own yes is not consent", async () => {
    const { videoId } = await film(scout, {
      sides: [{ side: "A", personIds: [junior], guests: [] }],
    });
    const asked = await db
      .select()
      .from(schema.messages)
      .where(eq(schema.messages.recipientPersonId, junior));
    expect(asked).toEqual([]);
    await db
      .update(schema.videoParticipants)
      .set({ profileStatus: "included", decidedAt: now })
      .where(eq(schema.videoParticipants.videoId, videoId));
    expect(await barred(videoId, live.spectator)).toBe(true);
  });

  it("the junior's verified guardian filming may show it", async () => {
    const { videoId } = await film(parent, {
      sides: [{ side: "A", personIds: [junior], guests: ["Opponent One"] }],
    });
    expect((await videoRow(videoId)).recordingVisibility).toBe("public");
    expect(await barred(videoId, live.guardian)).toBe(false);
  });

  it("a player who tags themselves may show it", async () => {
    const { videoId } = await film(personActor(adultA), {
      sides: [
        { side: "A", personIds: [adultA], guests: [] },
        { side: "B", personIds: [], guests: ["Guest Two"] },
      ],
    });
    expect((await videoRow(videoId)).recordingVisibility).toBe("public");
  });

  it("guests alone are enough to file it as a match, privately", async () => {
    const { videoId } = await film(scout, {
      sides: [{ side: "A", personIds: [], guests: ["Only Guests"] }],
    });
    expect((await videoRow(videoId)).recordingVisibility).toBe("private");
  });

  it("refuses a match video with nobody tagged and no match", async () => {
    await expect(film(scout, undefined)).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
  });

  it("refuses a tagged player who does not exist", async () => {
    await expect(
      film(scout, { sides: [{ side: "A", personIds: [key()], guests: [] }] }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  // Owner decision, 17 December 2026: Premium fans keep the standing on
  // tagged film that they have on Duna matches.
  it("a Premium fan who is not in it may show it", async () => {
    await db.insert(schema.dunaPlusGrants).values({
      personId: live.spectator,
      emailNormalized: `${live.spectator}@premium.invalid`,
      startsAt: new Date("2020-01-01T00:00:00Z"),
    });
    const { videoId } = await film(scout, {
      sides: [
        { side: "A", personIds: [adultA], guests: [] },
        { side: "B", personIds: [], guests: ["Only Guests"] },
      ],
    });
    expect((await videoRow(videoId)).recordingVisibility).toBe("public");
    expect(await barred(videoId, live.spectator)).toBe(false);
  });
});
