/**
 * Duna Live (LIVE-FINISH) against every real migration in in-memory
 * Postgres, through the procedures:
 *
 * - the schedule is published to players before the event goes live, once,
 *   by the roles that run the day, only for the schedule that was reviewed;
 * - players read their courts and times then, but keep score only once the
 *   event is live;
 * - the club decides whether signed-out visitors see court numbers; players
 *   always do;
 * - a message can be drafted for some teams only, and still sends nothing.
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
  getTransactionalDatabase: () =>
    new Proxy(state.db as object, {
      get(target, property, receiver) {
        if (property === "transaction")
          return (callback: (tx: unknown) => unknown) => callback(state.db);
        return Reflect.get(target, property, receiver);
      },
    }),
}));

import type { PersonRole } from "@duna/core";
import {
  applyAllMigrations,
  createCatalogTestDatabase,
  testActor,
} from "../../catalog-booking.test-support";
import type { ApiActor } from "../../context";
import { createApiContext } from "../../context";
import { directorExtraScopes, scopesForRoles } from "../../role-scopes";
import { createCaller } from "../../router";
import { live, seedTournament } from "./live.test-support";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });

const { pg, db } = createCatalogTestDatabase();
state.db = db;
const { now } = live;
const key = () => crypto.randomUUID();

function staff(personId: string, role: PersonRole | "director"): ApiActor {
  const roles: PersonRole[] = [role === "director" ? "manager" : role];
  return {
    ...testActor(personId, live.org),
    roles,
    scopes:
      role === "director"
        ? [...scopesForRoles(["manager"]), ...directorExtraScopes]
        : [...scopesForRoles(roles)],
  };
}
const person = (personId: string): ApiActor => ({
  ...testActor(personId, undefined, "adult"),
  roles: ["player"],
  scopes: [...scopesForRoles(["player"])],
});
const api = (actor?: ApiActor, at = now) =>
  createCaller(
    createApiContext({ actor, now: at, useDemoActor: actor !== undefined }),
  );
const director = () => api(staff(live.director, "director")).operator.live;
const owner = () => api(staff(live.owner, "owner")).operator.live;
const coach = () => api(staff(live.coach, "coach")).operator.live;
const desk = () => api(staff(live.desk, "front-desk")).operator.live;

async function rows<T>(sql: string, params: unknown[] = []) {
  return (await pg.query<T>(sql, params)).rows;
}

/** The seeded day, wound back to "scheduled, not live yet". */
async function notLiveYet() {
  await pg.query(`update sessions set status = 'published' where id = $1`, [
    live.session,
  ]);
  await pg.query(
    `update brackets set live_at = null,
            structure = jsonb_set(structure, '{lifecycle}',
              '{"drawFinalizedAt":"2026-12-04T17:00:00.000Z"}'::jsonb)
      where division_id in ($1, $2, $3)`,
    [live.open, live.women, live.juniors],
  );
  await pg.query(
    `update matches set scheduled_at = coalesce(scheduled_at, $2)
      where bracket_id in (select id from brackets where division_id in
        (select id from divisions where session_id = $1))`,
    [live.session, live.start],
  );
}

beforeAll(() => applyAllMigrations(pg), 180_000);
afterAll(() => pg.close());
beforeEach(async () => {
  vi.useFakeTimers({ now, toFake: ["Date"] });
  vi.stubEnv("EXPO_ACCESS_TOKEN", "");
  vi.stubEnv("EXPO_PLAYER_ACCESS_TOKEN", "");
  vi.stubEnv("EXPO_PRO_ACCESS_TOKEN", "");
  await seedTournament(pg, db);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("publishing the schedule before going live", () => {
  it("shows nothing before, the reviewed schedule after, and tells each player once", async () => {
    await notLiveYet();
    const before = await api().public.live.snapshot({ slug: live.slug });
    if (!before.changed) throw new Error("expected a snapshot");
    expect(before.divisions.flatMap((d) => d.matches)).toHaveLength(0);
    expect(before.event.phase).toBe("upcoming");
    expect(before.event.schedulePublishedAt).toBeUndefined();

    const preview = await director().publishSchedulePreview({
      sessionId: live.session,
    });
    expect(preview.blockers).toEqual([]);
    expect(preview.canPublish).toBe(true);
    expect(preview.divisions).toHaveLength(3);
    expect(preview.peopleTold).toBeGreaterThan(0);

    const published = await director().publishSchedule({
      sessionId: live.session,
      previewHash: preview.previewHash,
      confirmed: true,
      idempotencyKey: key(),
    });
    expect(published.alreadyPublished).toBe(false);
    // Push has no production values here: recorded, never sent.
    expect(published.notices.sent).toBe(0);
    expect(published.notices.notConfigured).toBeGreaterThan(0);

    const after = await api().public.live.snapshot({ slug: live.slug });
    if (!after.changed) throw new Error("expected a snapshot");
    expect(after.event.phase).toBe("upcoming");
    expect(after.event.schedulePublishedAt).toBe(published.publishedAt);
    const cards = after.divisions.flatMap((d) => d.matches);
    expect(cards.length).toBeGreaterThan(0);
    expect(cards.some((card) => card.court && card.scheduledAt)).toBe(true);

    // A player reads their own day with its court.
    const day = await api(
      person(live.player("open", 1, 0)),
    ).player.live.eventDay({ sessionId: live.session });
    expect(day.event.schedulePublishedAt).toBe(published.publishedAt);
    expect(JSON.stringify(day)).toContain("Court");

    const told = await rows<{ person_id: string; status: string }>(
      `select person_id, status from live_notifications
        where trigger = 'schedule-published'`,
    );
    expect(told.length).toBeGreaterThan(0);
    expect(new Set(told.map((row) => row.person_id)).size).toBe(told.length);
    expect(
      await rows(
        `select 1 from audit_log where action = 'event.schedule_published'`,
      ),
    ).toHaveLength(1);

    // Again, with a new key: nothing more is written and nobody is told twice.
    const again = await director().publishSchedule({
      sessionId: live.session,
      previewHash: preview.previewHash,
      confirmed: true,
      idempotencyKey: key(),
    });
    expect(again.alreadyPublished).toBe(true);
    expect(again.publishedAt).toBe(published.publishedAt);
    expect(
      await rows(
        `select 1 from live_notifications where trigger = 'schedule-published'`,
      ),
    ).toHaveLength(told.length);
    expect(
      await rows(
        `select 1 from audit_log where action = 'event.schedule_published'`,
      ),
    ).toHaveLength(1);
    const reread = await director().publishSchedulePreview({
      sessionId: live.session,
    });
    expect(reread.canPublish).toBe(false);
    expect(reread.publishedAt).toBe(published.publishedAt);
  });

  it("refuses a schedule that moved since the review, and one that is not ready", async () => {
    await notLiveYet();
    const preview = await director().publishSchedulePreview({
      sessionId: live.session,
    });
    await pg.query(
      `update matches set scheduled_at = scheduled_at + interval '20 minutes'
        where id = (select id from matches where bracket_id = $1 limit 1)`,
      [live.openBracket],
    );
    await expect(
      director().publishSchedule({
        sessionId: live.session,
        previewHash: preview.previewHash,
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: expect.stringContaining("Review it again"),
    });

    await pg.query(
      `update matches set scheduled_at = null
        where id = (select id from matches where bracket_id = $1 limit 1)`,
      [live.womenBracket],
    );
    const blocked = await director().publishSchedulePreview({
      sessionId: live.session,
    });
    expect(blocked.canPublish).toBe(false);
    expect(blocked.blockers.join(" ")).toMatch(/schedule all \d+ matches/);
    await expect(
      director().publishSchedule({
        sessionId: live.session,
        previewHash: blocked.previewHash,
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    expect(
      await rows(
        `select 1 from live_event_state
          where session_id = $1 and schedule_published_at is not null`,
        [live.session],
      ),
    ).toHaveLength(0);
  });

  it("is for the roles that run the day, in their own club", async () => {
    await notLiveYet();
    const preview = await coach().publishSchedulePreview({
      sessionId: live.session,
    });
    // A coach reads the review and cannot publish.
    await expect(
      coach().publishSchedule({
        sessionId: live.session,
        previewHash: preview.previewHash,
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      director().publishSchedulePreview({ sessionId: live.otherSession }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    // No money in the review, for any role. The hash is random hex, which
    // spells "fee" now and then.
    const review = { ...preview, previewHash: "" };
    expect(JSON.stringify(review)).not.toMatch(/minor|amount|price|fee/i);
    const done = await desk().publishSchedule({
      sessionId: live.session,
      previewHash: preview.previewHash,
      confirmed: true,
      idempotencyKey: key(),
    });
    expect(done.alreadyPublished).toBe(false);
  });

  it("lets players keep score only once the event is live", async () => {
    await notLiveYet();
    const preview = await director().publishSchedulePreview({
      sessionId: live.session,
    });
    await director().publishSchedule({
      sessionId: live.session,
      previewHash: preview.previewHash,
      confirmed: true,
      idempotencyKey: key(),
    });
    const [first] = await rows<{ id: string; team_a_id: string }>(
      `select id, team_a_id from matches
        where bracket_id = $1 and team_a_id is not null and team_b_id is not null
          and status = 'scheduled' limit 1`,
      [live.womenBracket],
    );
    const [member] = await rows<{ person_id: string }>(
      `select person_id from team_members where team_id = $1 limit 1`,
      [first!.team_a_id],
    );
    const player = api(person(member!.person_id)).player.live.scoring;
    const sheet = await player.state({ matchId: first!.id });
    if (!sheet.changed) throw new Error("expected the sheet");
    expect(sheet.claim.allowed).toBe(false);
    expect(sheet.claim.message).toContain("the event must be live");
    await expect(
      player.claim({
        matchId: first!.id,
        deviceId: "phone-a",
        surface: "player",
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });
});

describe("court numbers for spectators", () => {
  it("hides courts from signed-out visitors only, once audited, for the roles that run the day", async () => {
    const shown = await api().public.live.snapshot({ slug: live.slug });
    if (!shown.changed) throw new Error("expected a snapshot");
    expect(shown.event.courtsShown).toBe(true);
    expect(shown.courts.length).toBe(16);

    await expect(
      coach().setSpectatorCourts({
        sessionId: live.session,
        visible: false,
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      director().setSpectatorCourts({
        sessionId: live.otherSession,
        visible: false,
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const set = await director().setSpectatorCourts({
        sessionId: live.session,
        visible: false,
        confirmed: true,
        idempotencyKey: key(),
      });
      expect(set.spectatorsSeeCourts).toBe(false);
    }
    expect(
      await rows(
        `select 1 from audit_log where action = 'event.spectator_courts_changed'`,
      ),
    ).toHaveLength(1);

    const hidden = await api().public.live.snapshot({
      slug: live.slug,
      version: shown.version,
    });
    if (!hidden.changed) throw new Error("the version must move");
    expect(hidden.event.courtsShown).toBe(false);
    expect(hidden.event.venueId).toBeUndefined();
    expect(hidden.courts).toEqual([]);
    expect(
      hidden.divisions.flatMap((d) => d.matches).some((card) => card.court),
    ).toBe(false);
    const found = await api().public.live.eventPlayers({
      slug: live.slug,
      query: "Ma",
    });
    expect(JSON.stringify(found)).not.toContain('"court"');

    // A player and the desk still see courts.
    const day = await api(
      person(live.player("open", 1, 0)),
    ).player.live.eventDay({ sessionId: live.session });
    expect(day.event.courtsShown).toBe(true);
    const deskNow = await director().eventDesk({ sessionId: live.session });
    expect(deskNow.courts.length).toBe(16);
    // The desk's copy is the club's setting for spectators.
    expect(deskNow.event.courtsShown).toBe(false);

    await director().setSpectatorCourts({
      sessionId: live.session,
      visible: true,
      confirmed: true,
      idempotencyKey: key(),
    });
    const back = await api().public.live.snapshot({ slug: live.slug });
    if (!back.changed) throw new Error("expected a snapshot");
    expect(back.courts.length).toBe(16);
  });
});

describe("a message to some teams only", () => {
  it("drafts a review for those teams' players and sends nothing", async () => {
    const review = await owner().messageEntrants({
      sessionId: live.session,
      teamIds: [live.team("women", 1), live.team("women", 2)],
      text: "Please check in at the pier tent: your pool starts soon.",
      kind: "operational",
    });
    expect(review.sent).toBe(false);
    expect(review.review!.recipients.length).toBe(4);
    expect(
      await rows(
        `select 1 from conversation_messages where conversation_id = $1`,
        [review.conversationId],
      ),
    ).toHaveLength(0);
    // A team of another division than the one named, or of another event.
    await expect(
      owner().messageEntrants({
        sessionId: live.session,
        divisionId: live.open,
        teamIds: [live.team("women", 1)],
        text: "Hello",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      owner().messageEntrants({
        sessionId: live.otherSession,
        teamIds: [live.team("women", 1)],
        text: "Hello",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      api(staff(live.scorer, "scorekeeper")).operator.live.messageEntrants({
        sessionId: live.session,
        teamIds: [live.team("women", 1)],
        text: "Hello",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
