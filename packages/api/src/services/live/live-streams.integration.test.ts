/**
 * STREAMS: streams on a match, against every real migration in in-memory
 * Postgres, through the procedures.
 *
 * - who may add (the club, players, guardians, Premium members), decided on
 *   the server, by role: owner, front desk, coach, scorer, member, Premium
 *   fan, guardian, player, signed out;
 * - links only through the allow-list, re-checked when shown;
 * - caps, ordering, "Fan video", junior matches;
 * - remove (own, or any for the club), the event's setting, reports;
 * - streams ride on the match read and move its version;
 * - the capture seam and second-camera join tokens.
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

import { defaultStreamHostRules } from "@duna/core";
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
} from "./live-event.test-support";
import { live, seedTournament } from "./live.test-support";
import { STREAM_POLICY } from "./stream-rules";
import { liveNoticeCopy } from "./notice-copy";
import { CAPTURE_PATH, attachStream, touchStream } from "./streams";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });

const { pg, db } = createCatalogTestDatabase();
state.db = db;
const { now } = live;
const t = kit(pg);
const later = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
const api = (actor?: ApiActor, at = now) => callerFor(actor, at);
const streams = (actor: ApiActor, at = now) =>
  api(actor, at).player.live.streams;
const club = (role: Parameters<typeof staffActor>[1], at = now) =>
  api(staffActor(roleId[role] ?? live.owner, role), at).operator.live;
const roleId: Partial<Record<string, string>> = {
  owner: live.owner,
  director: live.director,
  coach: live.coach,
  "front-desk": live.desk,
  scorekeeper: live.scorer,
  accountant: live.accountant,
};
const open = (at = now) => api(undefined, at).public.live;

const womenOne = () => t.match(live.womenBracket, "women-w-r1-m1");
const womenTwo = () => t.match(live.womenBracket, "women-w-r1-m2");
const juniorSemi = () => t.match(live.juniorsBracket, "juniors-w-r1-m1");

const owner = staffActor(live.owner, "owner");
const desk = staffActor(live.desk, "front-desk");
const coach = staffActor(live.coach, "coach");
const scorer = staffActor(live.scorer, "scorekeeper");
const fan = personActor(live.spectator);
const guardian = personActor(live.guardian);
const player = personActor(live.player("women", 1, 0));
const opponent = personActor(live.player("women", 8, 1));
const junior = personActor(live.player("juniors", 1, 0), true);

const video = (n: number) =>
  `https://www.youtube.com/watch?v=DunaTest${String(n).padStart(3, "0")}`;

async function premium(personId: string) {
  await pg.query(
    `insert into duna_plus_grants (person_id, email_normalized, status, starts_at)
     values ($1, $2, 'active', $3)`,
    [personId, `${personId}@example.test`, later(-60)],
  );
}

async function add(
  actor: ApiActor,
  matchId: string,
  url: string,
  extra: { label?: string; at?: Date; idempotencyKey?: string } = {},
) {
  return streams(actor, extra.at ?? now).add({
    matchId,
    source: { kind: "link", url },
    ...(extra.label ? { label: extra.label } : {}),
    confirmed: true,
    idempotencyKey: extra.idempotencyKey ?? key(),
  });
}
async function added(...args: Parameters<typeof add>) {
  const answer = await add(...args);
  if (!answer.added) throw new Error(`refused: ${answer.refusal}`);
  return answer.stream;
}
async function shown(matchId: string, at = now) {
  const answer = await open(at).matchStreams({ matchId });
  if (!answer.changed) throw new Error("unchanged");
  return answer.streams;
}
const stored = () =>
  t.rows<{
    id: string;
    match_id: string;
    added_by_person_id: string;
    relation: string;
    source_kind: string;
    status: string;
    hidden_at: Date | null;
    removed_by_person_id: string | null;
    invited_by_person_id: string | null;
    invited_relation: string | null;
  }>(`select * from live_match_streams order by created_at, id`);

beforeAll(() => applyAllMigrations(pg), 180_000);
afterAll(() => pg.close());
beforeEach(async () => {
  vi.useFakeTimers({ now, toFake: ["Date"] });
  stubPush(vi, false);
  await seedTournament(pg, db);
  // The seed empties every table that points at people: put the owner's
  // list of services back, as migration 0128 seeds it.
  await pg.query(`delete from stream_allowed_hosts`);
  for (const rule of defaultStreamHostRules) {
    await pg.query(
      `insert into stream_allowed_hosts (host_pattern, display_name, play_mode, embed_template)
       values ($1, $2, $3, $4)`,
      [rule.hostPattern, rule.service, rule.mode, rule.embedTemplate],
    );
  }
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("1. who may add a stream, decided on the server", () => {
  it("the club: an owner and the front desk add 'From the club'; staff are not named in public", async () => {
    const match = await womenOne();
    const first = await add(owner, match.id, video(1), { label: "Court 3" });
    expect(first).toMatchObject({
      added: true,
      stream: {
        relation: "club",
        fan: false,
        byline: "From the club",
        service: "YouTube",
        label: "Court 3",
        status: "live",
        play: {
          mode: "embed",
          embedUrl: "https://www.youtube-nocookie.com/embed/DunaTest001",
        },
      },
    });
    const viaDesk = await club("front-desk").addClubStream({
      matchId: match.id,
      url: video(2),
      confirmed: true,
      idempotencyKey: key(),
    });
    expect(viaDesk).toMatchObject({
      added: true,
      stream: { relation: "club" },
    });
    expect(
      (await stored())
        .map((row) => `${row.added_by_person_id} ${row.relation}`)
        .sort(),
    ).toEqual([`${live.owner} club`, `${live.desk} club`].sort());
    expect(await t.audits("stream.added")).toHaveLength(2);
  });

  it("a player in the match and a verified guardian add without Premium", async () => {
    const match = await womenOne();
    const mine = await added(player, match.id, video(1));
    expect(mine).toMatchObject({ relation: "participant", fan: false });
    expect(mine.byline).toMatch(/^From \S+ \S\. \(playing\)$/);

    const semi = await juniorSemi();
    const family = await added(guardian, semi.id, video(2));
    expect(family).toMatchObject({
      relation: "guardian_of_participant",
      fan: false,
      byline: "From Gale G. (family)",
    });
  });

  it("anyone else needs Premium, and their stream is a Fan video", async () => {
    const match = await womenOne();
    const refused = await add(fan, match.id, video(1));
    expect(refused).toMatchObject({
      added: false,
      refusal: "premium_required",
    });
    // An unverified guardianship does not make a guardian.
    const semi = await juniorSemi();
    expect(await add(fan, semi.id, video(1))).toMatchObject({
      added: false,
      refusal: "premium_required",
    });
    await premium(live.spectator);
    const stream = await added(fan, match.id, video(1));
    expect(stream).toMatchObject({
      relation: "fan",
      fan: true,
      byline: "Fan video from Spencer F.",
    });
    expect(await streams(fan).options({ matchId: match.id })).toMatchObject({
      relation: "fan",
      allowed: true,
      mine: [stream.id],
      moderator: false,
    });
  });

  it("any active staff member of the event's club adds as the club; only the event's write scope is uncapped or uses the desk's procedure", async () => {
    const match = await womenOne();
    await pg.query(
      `insert into organization_memberships (organization_id, person_id, role)
       values ($1, $2, 'scorekeeper'), ($1, $3, 'accountant')`,
      [live.org, live.scorer, live.accountant],
    );
    // In the Player a staff member carries no club context: the membership
    // row says they are the club's.
    const staff = [
      personActor(live.coach),
      personActor(live.scorer),
      personActor(live.accountant),
    ];
    for (const [index, actor] of staff.entries()) {
      expect(await streams(actor).options({ matchId: match.id })).toMatchObject(
        { relation: "club", allowed: true, moderator: false },
      );
      const stream = await added(actor, match.id, video(index + 1));
      expect(stream).toMatchObject({
        relation: "club",
        fan: false,
        byline: "From the club",
      });
    }
    // Signed in to the club (HQ, Pro) is the same, and still not the desk.
    expect(await streams(coach).options({ matchId: match.id })).toMatchObject({
      relation: "club",
      moderator: false,
    });
    await expect(
      api(coach).operator.live.addClubStream({
        matchId: match.id,
        url: video(9),
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    // Staff who do not run the event keep the per-person cap; the desk does not.
    const other = await womenTwo();
    const cory = personActor(live.coach);
    await added(cory, other.id, video(11));
    await added(cory, other.id, video(12));
    expect(await add(cory, other.id, video(13))).toMatchObject({
      added: false,
      refusal: "person_limit",
    });
    for (const n of [14, 15, 16]) await added(owner, other.id, video(n));

    // A coach does not mint a second-camera code as the club.
    expect(
      await streams(cory).mintJoinToken({
        matchId: match.id,
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).toMatchObject({ minted: false, refusal: "not_allowed" });
  });

  it("another club's staff are not this event's club: without Premium they are refused", async () => {
    const match = await womenOne();
    await pg.query(
      `insert into organization_memberships (organization_id, person_id, role)
       values ($1, $2, 'owner')`,
      [live.otherOrg, live.spectator],
    );
    const rival = {
      ...staffActor(live.spectator, "owner"),
      organizationId: live.otherOrg,
    };
    for (const actor of [rival, fan]) {
      expect(await streams(actor).options({ matchId: match.id })).toMatchObject(
        { relation: "fan", allowed: false, refusal: "premium_required" },
      );
      expect(await add(actor, match.id, video(1))).toMatchObject({
        added: false,
        refusal: "premium_required",
      });
    }
    expect(await stored()).toEqual([]);
  });

  it("signed out: nothing can be added, removed or reported", async () => {
    const match = await womenOne();
    const stream = await added(owner, match.id, video(1));
    const visitor = api(undefined).player.live.streams;
    await expect(
      visitor.add({
        matchId: match.id,
        source: { kind: "link", url: video(2) },
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(
      visitor.remove({ streamId: stream.id, idempotencyKey: key() }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(
      visitor.report({
        streamId: stream.id,
        reason: "inappropriate",
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(visitor.options({ matchId: match.id })).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    // Watching needs no account.
    expect((await shown(match.id)).items).toHaveLength(1);
  });

  it("is idempotent: the same request adds one stream", async () => {
    const match = await womenOne();
    const idempotencyKey = key();
    const first = await add(player, match.id, video(1), { idempotencyKey });
    const again = await add(player, match.id, video(1), { idempotencyKey });
    expect(again).toEqual(first);
    expect(await stored()).toHaveLength(1);
    expect(await t.audits("stream.added")).toHaveLength(1);
  });
});

describe("2. links", () => {
  it("accepts only the allow-list and names the accepted services; nothing is fetched", async () => {
    const fetched = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", fetched);
    const match = await womenOne();
    const refused = await add(player, match.id, "https://example.com/live/1");
    expect(refused).toMatchObject({
      added: false,
      refusal: "link_refused",
      linkReason: "host-not-allowed",
    });
    if (refused.added) throw new Error("unreachable");
    expect(refused.services).toEqual(
      expect.arrayContaining(["YouTube", "Vimeo", "Volleyball World", "AVP"]),
    );
    expect(refused.message).toContain("YouTube");
    expect(
      await add(player, match.id, "http://www.youtube.com/watch?v=DunaTest001"),
    ).toMatchObject({ added: false, linkReason: "not-https" });
    expect(
      await streams(player).checkLink({
        matchId: match.id,
        url: "https://youtube.com.example.com/watch?v=DunaTest001",
      }),
    ).toMatchObject({ accepted: false, refusal: "link_refused" });
    expect(
      await streams(player).checkLink({ matchId: match.id, url: video(1) }),
    ).toEqual({ accepted: true, service: "YouTube", mode: "embed" });
    expect(
      await streams(player).checkLink({
        matchId: match.id,
        url: "https://www.avp.com/watch/final",
      }),
    ).toEqual({ accepted: true, service: "AVP", mode: "open-outside" });
    await added(player, match.id, video(1));
    expect(fetched).not.toHaveBeenCalled();
    expect(await stored()).toHaveLength(1);
  });

  it("refuses the same video twice, however the link is written", async () => {
    const match = await womenOne();
    await added(owner, match.id, video(1));
    expect(
      await add(player, match.id, "https://youtu.be/DunaTest001"),
    ).toMatchObject({ added: false, refusal: "duplicate" });
  });

  it("caps a person at two links on a match, and a match at eight streams", async () => {
    const match = await womenOne();
    await added(player, match.id, video(1));
    await added(player, match.id, video(2));
    expect(await add(player, match.id, video(3))).toMatchObject({
      added: false,
      refusal: "person_limit",
    });
    expect(await streams(player).options({ matchId: match.id })).toMatchObject({
      allowed: false,
      refusal: "person_limit",
      limits: { perMatch: 8, perPerson: 2, reportsToHide: 3 },
    });
    // The club is not capped per person, only by the match.
    for (let n = 3; n <= STREAM_POLICY.maximumPerMatch; n += 1)
      await added(owner, match.id, video(n));
    expect(await add(owner, match.id, video(9))).toMatchObject({
      added: false,
      refusal: "match_limit",
    });
    // A removed stream frees its place.
    const first = (await stored()).find(
      (row) => row.added_by_person_id === player.personId,
    );
    await streams(player).remove({
      streamId: first!.id,
      idempotencyKey: key(),
    });
    expect(await add(owner, match.id, video(9))).toMatchObject({ added: true });
  });

  it("stops showing a stream when Super Admin turns its service off, and shows it again when it is back", async () => {
    const match = await womenOne();
    await added(owner, match.id, video(1), { at: later(-2) });
    await added(owner, match.id, "https://vimeo.com/123456789", {
      at: later(-1),
    });
    const before = await open().matchScoring({ matchId: match.id });
    await pg.query(
      `update stream_allowed_hosts set active = false, updated_at = $1 where display_name = 'YouTube'`,
      [later(1)],
    );
    const after = await open(later(1)).matchScoring({
      matchId: match.id,
      version: before.version,
    });
    if (!after.changed) throw new Error("the version did not move");
    expect(after.streams.items.map((stream) => stream.service)).toEqual([
      "Vimeo",
    ]);
    const deskView = await club("owner").streams({ sessionId: live.session });
    expect(
      deskView.matches[0]!.streams.map((stream) => [
        stream.link,
        stream.serviceAccepted,
        stream.showing,
      ]),
    ).toEqual([
      ["https://vimeo.com/123456789", true, true],
      [video(1), false, false],
    ]);
    await pg.query(
      `update stream_allowed_hosts set active = true, updated_at = $1 where display_name = 'YouTube'`,
      [later(2)],
    );
    expect((await shown(match.id, later(2))).items).toHaveLength(2);
  });
});

describe("3. what viewers see", () => {
  it("orders the club first, then players and guardians, then Fan videos, newest first", async () => {
    await premium(live.spectator);
    const match = await womenOne();
    const fanVideo = await added(fan, match.id, video(1), { at: later(1) });
    const mine = await added(player, match.id, video(2), { at: later(2) });
    const theirs = await added(opponent, match.id, video(3), { at: later(3) });
    const clubs = await added(owner, match.id, video(4), { at: later(4) });
    const list = await shown(match.id, later(5));
    expect(list.setting).toBe("on");
    expect(list.items.map((stream) => stream.id)).toEqual([
      clubs.id,
      theirs.id,
      mine.id,
      fanVideo.id,
    ]);
    expect(list.items.map((stream) => stream.fan)).toEqual([
      false,
      false,
      false,
      true,
    ]);
    // An ended stream stays, after the live ones.
    await streams(owner, later(6)).end({
      streamId: clubs.id,
      idempotencyKey: key(),
    });
    const ended = await shown(match.id, later(6));
    expect(ended.items.map((stream) => [stream.id, stream.status])).toEqual([
      [theirs.id, "live"],
      [mine.id, "live"],
      [fanVideo.id, "live"],
      [clubs.id, "ended"],
    ]);
  });

  it("F20: a fan's stream stays listed after their Premium lapses; it leaves the list, the club's and players' stay", async () => {
    await premium(live.spectator);
    const match = await womenOne();
    const fanVideo = await added(fan, match.id, video(1), { at: later(1) });
    const mine = await added(player, match.id, video(2), { at: later(2) });
    expect((await shown(match.id, later(3))).items.map((s) => s.id)).toEqual([
      mine.id,
      fanVideo.id,
    ]);
    await pg.query(
      `update duna_plus_grants set ends_at = $2 where person_id = $1`,
      [live.spectator, later(4)],
    );
    expect((await shown(match.id, later(5))).items.map((s) => s.id)).toEqual([
      mine.id,
    ]);
  });

  it("streams ride on the match read: its version moves when one appears, ends or goes, and an unchanged poll says so", async () => {
    const match = await womenOne();
    const empty = await open().matchScoring({ matchId: match.id });
    if (!empty.changed) throw new Error("unreachable");
    expect(empty.streams).toEqual({ setting: "on", items: [] });
    expect(
      await open().matchScoring({ matchId: match.id, version: empty.version }),
    ).toEqual({ changed: false, version: empty.version });

    const stream = await added(player, match.id, video(1), { at: later(1) });
    const appeared = await open(later(1)).matchScoring({
      matchId: match.id,
      version: empty.version,
    });
    if (!appeared.changed) throw new Error("the version did not move");
    expect(appeared.streams.items.map((item) => item.id)).toEqual([stream.id]);
    expect(appeared.match.streams).toBe(1);

    await streams(player, later(2)).end({
      streamId: stream.id,
      idempotencyKey: key(),
    });
    const ended = await open(later(2)).matchScoring({
      matchId: match.id,
      version: appeared.version,
    });
    if (!ended.changed) throw new Error("the version did not move");
    expect(ended.streams.items[0]).toMatchObject({ status: "ended" });

    await streams(player, later(3)).remove({
      streamId: stream.id,
      idempotencyKey: key(),
    });
    const gone = await open(later(3)).matchScoring({
      matchId: match.id,
      version: ended.version,
    });
    if (!gone.changed) throw new Error("the version did not move");
    expect(gone.streams.items).toEqual([]);
    expect(gone.match.streams).toBeUndefined();
  });

  it("the event snapshot says which matches have something to watch", async () => {
    const match = await womenOne();
    const before = await open().snapshot({ slug: live.slug });
    await added(owner, match.id, video(1), { at: later(1) });
    const after = await open(later(1)).snapshot({
      slug: live.slug,
      version: before.version,
    });
    if (!after.changed) throw new Error("the version did not move");
    const cards = after.divisions.flatMap((division) => division.matches);
    expect(cards.find((card) => card.id === match.id)?.streams).toBe(1);
    expect(cards.filter((card) => card.streams)).toHaveLength(1);
  });

  it("no public or player answer carries a person id, a contact or a full name of the adder", async () => {
    await premium(live.spectator);
    const match = await womenOne();
    await added(fan, match.id, video(1));
    await added(owner, match.id, video(2));
    const text = JSON.stringify([
      await shown(match.id),
      await streams(player).options({ matchId: match.id }),
    ]);
    for (const secret of [live.spectator, live.owner, "Spencer Fan", "Olive"])
      expect(text).not.toContain(secret);
    // The desk sees who it was.
    const deskView = await club("front-desk").streams({
      sessionId: live.session,
    });
    expect(
      deskView.matches[0]!.streams.map((stream) => [
        stream.byline,
        stream.addedBy.name,
      ]),
    ).toEqual([
      ["From the club (Olive Owner)", "Olive Owner"],
      ["Fan video from Spencer Fan", "Spencer Fan"],
    ]);
  });
});

describe("4. junior matches", () => {
  it("take the same rule: a fan must be Premium, and the record holds nothing about the juniors", async () => {
    const semi = await juniorSemi();
    expect(await add(fan, semi.id, video(1))).toMatchObject({
      added: false,
      refusal: "premium_required",
    });
    await premium(live.spectator);
    const stream = await added(fan, semi.id, video(1), { label: "Court 9" });
    expect(stream.byline).toBe("Fan video from Spencer F.");
    const [row] = await t.rows<Record<string, unknown>>(
      `select * from live_match_streams`,
    );
    expect(Object.keys(row!).sort()).toEqual(
      [
        "added_by_person_id",
        "capture_live_input_ref",
        "capture_ref",
        "capture_touched_at",
        "created_at",
        "device_label",
        "ended_at",
        "hidden_at",
        "id",
        "invited_by_person_id",
        "invited_relation",
        "join_token_id",
        "label",
        "link_host",
        "link_url",
        "match_id",
        "organization_id",
        "relation",
        "removed_at",
        "removed_by_person_id",
        "session_id",
        "source_kind",
        "status",
        "updated_at",
      ].sort(),
    );
    // The match around the player keeps the junior naming rules.
    const read = await open().matchScoring({ matchId: semi.id });
    if (!read.changed) throw new Error("unreachable");
    const names = JSON.stringify(read.match);
    const family = (
      await t.rows<{ family_name: string }>(
        `select family_name from people where id = $1`,
        [live.player("juniors", 1, 0)],
      )
    )[0]!.family_name;
    expect(names).not.toContain(family);
    // A guardian's byline does not say whose guardian they are.
    const family2 = await added(guardian, semi.id, video(2));
    expect(family2.byline).toBe("From Gale G. (family)");
  });

  it("a junior playing may add their own stream, named as juniors are", async () => {
    const semi = await juniorSemi();
    const stream = await added(junior, semi.id, video(1));
    expect(stream.relation).toBe("participant");
    expect(stream.byline).toMatch(/^From \S+ \S\. \(playing\)$/);
  });
});

describe("5. removing", () => {
  it("the person who added it removes it; nobody else's request finds it", async () => {
    const match = await womenOne();
    const stream = await added(player, match.id, video(1));
    for (const actor of [opponent, fan, coach, scorer]) {
      await expect(
        streams(actor).remove({ streamId: stream.id, idempotencyKey: key() }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(
        streams(actor).end({ streamId: stream.id, idempotencyKey: key() }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
    }
    const idempotencyKey = key();
    expect(
      await streams(player, later(1)).remove({
        streamId: stream.id,
        idempotencyKey,
      }),
    ).toEqual({ removed: true });
    await streams(player, later(1)).remove({
      streamId: stream.id,
      idempotencyKey,
    });
    expect(await stored()).toMatchObject([
      { status: "removed", removed_by_person_id: player.personId },
    ]);
    expect(await t.audits("stream.removed")).toHaveLength(1);
    expect((await shown(match.id, later(1))).items).toEqual([]);
  });

  it("the club (the event's write scope) removes any stream; a coach, a scorer and another club cannot", async () => {
    const match = await womenOne();
    const stream = await added(player, match.id, video(1));
    const input = () => ({
      streamId: stream.id,
      confirmed: true as const,
      idempotencyKey: key(),
    });
    for (const role of ["coach", "scorekeeper", "accountant"] as const) {
      await expect(club(role).removeStream(input())).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
    }
    const outsider = {
      ...staffActor(live.owner, "manager"),
      organizationId: live.otherOrg,
    };
    await expect(
      api(outsider).operator.live.removeStream(input()),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      api(outsider).operator.live.streams({ sessionId: live.session }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await club("front-desk", later(1)).removeStream(input())).toEqual({
      removed: true,
    });
    expect(await stored()).toMatchObject([
      { status: "removed", removed_by_person_id: live.desk },
    ]);
    expect((await t.audits("stream.removed"))[0]).toMatchObject({
      actor_person_id: live.desk,
      reason: "The club removed a stream from a match.",
    });
  });
});

describe("6. the event's setting", () => {
  const set = (setting: "on" | "club_only" | "off", at = now) =>
    club("director", at).setCommunityStreams({
      sessionId: live.session,
      setting,
      confirmed: true,
      idempotencyKey: key(),
    });

  it("is on by default; club only hides and refuses community streams; off hides and refuses all", async () => {
    await premium(live.spectator);
    const match = await womenOne();
    const mine = await added(player, match.id, video(1));
    const clubs = await added(owner, match.id, video(2));
    expect((await shown(match.id)).setting).toBe("on");

    expect(await set("club_only", later(1))).toEqual({ setting: "club_only" });
    const clubOnly = await shown(match.id, later(1));
    expect(clubOnly.setting).toBe("club_only");
    expect(clubOnly.items.map((stream) => stream.id)).toEqual([clubs.id]);
    for (const actor of [player, fan, guardian]) {
      expect(
        await add(actor, match.id, video(3), { at: later(1) }),
      ).toMatchObject({ added: false, refusal: "club_only" });
    }
    expect(
      await add(owner, match.id, video(3), { at: later(1) }),
    ).toMatchObject({ added: true });
    // The desk still sees the community stream, marked as not showing.
    const deskView = await club("owner", later(1)).streams({
      sessionId: live.session,
    });
    expect(
      deskView.matches[0]!.streams.find((stream) => stream.id === mine.id),
    ).toMatchObject({ showing: false, status: "live" });

    expect(await set("off", later(2))).toEqual({ setting: "off" });
    expect(await shown(match.id, later(2))).toEqual({
      setting: "off",
      items: [],
    });
    expect(
      await add(owner, match.id, video(4), { at: later(2) }),
    ).toMatchObject({ added: false, refusal: "streams_off" });
    const snapshot = await open(later(2)).snapshot({ slug: live.slug });
    if (!snapshot.changed) throw new Error("unreachable");
    expect(
      snapshot.divisions
        .flatMap((division) => division.matches)
        .filter((card) => card.streams),
    ).toEqual([]);

    // Back on: the player's stream shows again. Nothing was deleted.
    await set("on", later(3));
    expect((await shown(match.id, later(3))).items).toHaveLength(3);
    expect(await t.audits("event.community_streams_changed")).toHaveLength(3);
  });

  it("only the event's write scope changes it", async () => {
    const input = () => ({
      sessionId: live.session,
      setting: "off" as const,
      confirmed: true as const,
      idempotencyKey: key(),
    });
    for (const role of ["coach", "scorekeeper", "accountant"] as const) {
      await expect(
        club(role).setCommunityStreams(input()),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    await expect(
      api({
        ...staffActor(live.owner, "manager"),
        organizationId: live.otherOrg,
      }).operator.live.setCommunityStreams(input()),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await club("front-desk").setCommunityStreams(input())).toEqual({
      setting: "off",
    });
  });
});

describe("7. reports", () => {
  const report = (actor: ApiActor, streamId: string, at = now) =>
    streams(actor, at).report({
      streamId,
      reason: "not_this_match",
      idempotencyKey: key(),
    });

  it("go to the club's desk; three different viewers hide the stream until the club keeps or removes it", async () => {
    const match = await womenOne();
    const stream = await added(player, match.id, video(1));
    await expect(report(player, stream.id)).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
    });
    expect(await report(fan, stream.id, later(1))).toEqual({
      reported: true,
      hidden: false,
    });
    // The same person again counts once.
    await report(fan, stream.id, later(1));
    expect(await report(opponent, stream.id, later(2))).toMatchObject({
      hidden: false,
    });
    expect((await shown(match.id, later(2))).items).toHaveLength(1);
    expect(await streams(fan).options({ matchId: match.id })).toMatchObject({
      reported: [stream.id],
    });

    const queue = await club("front-desk", later(2)).streams({
      sessionId: live.session,
    });
    expect(queue.reports).toMatchObject([
      {
        id: stream.id,
        hidden: false,
        reports: {
          open: 2,
          reasons: [{ reason: "not_this_match", count: 2 }],
        },
      },
    ]);

    expect(await report(guardian, stream.id, later(3))).toEqual({
      reported: true,
      hidden: true,
    });
    expect((await shown(match.id, later(3))).items).toEqual([]);
    expect(await t.audits("stream.hidden_by_reports")).toHaveLength(1);

    // Keep: it shows again and the queue is empty.
    const resolve = (decision: "keep" | "remove", at: Date) =>
      club("front-desk", at).resolveStreamReports({
        streamId: stream.id,
        decision,
        confirmed: true,
        idempotencyKey: key(),
      });
    await expect(
      club("coach").resolveStreamReports({
        streamId: stream.id,
        decision: "remove",
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await resolve("keep", later(4))).toEqual({
      status: "live",
      hidden: false,
      resolved: 3,
    });
    expect((await shown(match.id, later(4))).items).toHaveLength(1);
    expect(
      (await club("owner", later(4)).streams({ sessionId: live.session }))
        .reports,
    ).toEqual([]);

    // Remove: gone for everyone.
    await report(scorer, stream.id, later(5));
    expect(await resolve("remove", later(6))).toMatchObject({
      status: "removed",
      resolved: 1,
    });
    expect((await shown(match.id, later(6))).items).toEqual([]);
    expect(
      await t.rows(
        `select resolution from live_stream_reports order by created_at`,
      ),
    ).toEqual([
      { resolution: "kept" },
      { resolution: "kept" },
      { resolution: "kept" },
      { resolution: "removed" },
    ]);
  });
});

describe("7b. the desk is told about a reported stream", () => {
  const report = (actor: ApiActor, streamId: string, at = now) =>
    streams(actor, at).report({
      streamId,
      reason: "inappropriate",
      idempotencyKey: key(),
    });

  it("one notice per stream to each of the desk's staff, a second when three reports hide it, and nothing to the reporter", async () => {
    await pg.query(
      `insert into organization_memberships (organization_id, person_id, role)
       values ($1, $2, 'front-desk'), ($1, $3, 'scorekeeper')`,
      [live.org, live.desk, live.scorer],
    );
    const match = await womenOne();
    const stream = await added(player, match.id, video(1));
    await report(fan, stream.id, later(1));
    // The owner and the front desk run the event; a coach and a scorer do not.
    const first = await t.notices("stream-reported");
    expect(first.map((row) => row.person_id).sort()).toEqual(
      [live.owner, live.desk].sort(),
    );
    expect(first[0]).toMatchObject({
      dedupe_key: `stream-reported:${stream.id}`,
      match_id: match.id,
      // Push has no production values in tests: recorded, not pretended.
      status: "not-configured",
    });
    // A second and a repeated report: no new notice.
    await report(opponent, stream.id, later(2));
    await report(fan, stream.id, later(2));
    expect(await t.notices("stream-reported")).toHaveLength(2);
    expect(await t.notices("stream-hidden")).toEqual([]);
    // The third different reporter hides it: one more notice each.
    await report(guardian, stream.id, later(3));
    const hidden = await t.notices("stream-hidden");
    expect(hidden.map((row) => row.person_id).sort()).toEqual(
      [live.owner, live.desk].sort(),
    );
    expect(await t.notices("stream-reported")).toHaveLength(2);
    // Nobody who reported, and nobody else, was sent anything.
    const told = new Set((await t.notices()).map((row) => row.person_id));
    expect([...told].sort()).toEqual([live.owner, live.desk].sort());
    // Kept, then reported three times again: still one of each per stream.
    await club("front-desk", later(4)).resolveStreamReports({
      streamId: stream.id,
      decision: "keep",
      confirmed: true,
      idempotencyKey: key(),
    });
    await premium(live.spectator);
    for (const actor of [fan, opponent, guardian])
      await report(actor, stream.id, later(5));
    expect(await t.notices()).toHaveLength(4);
  });

  it("a staff member who reports is not told about their own report; the words name the match and nothing else", async () => {
    const match = await womenOne();
    const stream = await added(player, match.id, video(1));
    expect(await report(owner, stream.id, later(1))).toEqual({
      reported: true,
      hidden: false,
    });
    expect(await t.notices()).toEqual([]);
    for (const trigger of ["stream-reported", "stream-hidden"] as const) {
      const copy = liveNoticeCopy({
        trigger,
        eventTitle: "Pier Open",
        matchLabel: "Round 1",
        teams: ["Ortega / Lim", "Haas / Brandt"],
        court: "Court 4",
      });
      expect(`${copy.title} ${copy.body}`).toContain("Ortega / Lim");
      expect(`${copy.title} ${copy.body}`).not.toMatch(
        /inappropriate|not_this_match|Rosa|reason/i,
      );
    }
  });
});

describe("8b. a Duna camera that goes quiet", () => {
  const meta = (at = now) => ({ requestId: crypto.randomUUID(), now: at });
  async function videoOf(personId: string) {
    const id = crypto.randomUUID();
    await pg.query(
      `insert into videos (id, owner_person_id, source, category, title)
       values ($1, $2, 'live', 'practice', 'Court camera')`,
      [id, personId],
    );
    return id;
  }
  const capture = (
    actor: ApiActor,
    matchId: string,
    videoId: string,
    at = now,
    liveInputId?: string,
  ) =>
    attachStream({
      ...meta(at),
      actor,
      matchId,
      source: {
        kind: "duna_capture",
        videoId,
        ...(liveInputId ? { liveInputId } : {}),
      },
      trustedCapture: CAPTURE_PATH,
    });
  const touch = (actor: ApiActor, videoId: string, at: Date) =>
    touchStream({ actor, videoId, now: at, trustedCapture: CAPTURE_PATH });

  const statuses = async (matchId: string, at: Date) =>
    (await shown(matchId, at)).items.map((item) => [item.source, item.status]);

  it("stays live while its recorder touches it; quiet for five minutes it reads 'lost' everywhere, and nothing is written", async () => {
    const match = await womenOne();
    const mine = await videoOf(player.personId);
    await capture(player, match.id, mine);
    await added(owner, match.id, video(1));
    // Touched every minute for ten minutes: live, and no poll is woken.
    const before = await open(later(0)).matchStreams({ matchId: match.id });
    for (let minute = 1; minute <= 10; minute += 1) {
      expect(await touch(player, mine, later(minute))).toEqual({
        touched: true,
        status: "live",
      });
    }
    expect(
      await open(later(10)).matchStreams({
        matchId: match.id,
        version: before.version,
      }),
    ).toEqual({ changed: false, version: before.version });
    expect(await statuses(match.id, later(14))).toEqual([
      ["link", "live"],
      ["duna_capture", "live"],
    ]);

    // No signal after minute 10. At 15 the poll's version moves and the
    // camera reads as lost, after the live stream.
    const poll = await open(later(15)).matchStreams({
      matchId: match.id,
      version: before.version,
    });
    expect(poll.changed).toBe(true);
    expect(await statuses(match.id, later(15))).toEqual([
      ["link", "live"],
      ["duna_capture", "lost"],
    ]);
    const scoring = await open(later(16)).matchScoring({ matchId: match.id });
    expect(
      scoring.changed &&
        scoring.streams.items.find((item) => item.source === "duna_capture")
          ?.status,
    ).toBe("lost");
    const deskView = await club("front-desk", later(16)).streams({
      sessionId: live.session,
    });
    expect(
      deskView.matches[0]?.streams.map((item) => [item.source, item.status]),
    ).toEqual([
      ["link", "live"],
      ["duna_capture", "lost"],
    ]);
    // Read only: the row is still live and nothing was recorded as ended.
    expect(
      (await stored()).map((row) => `${row.source_kind}:${row.status}`).sort(),
    ).toEqual(["duna_capture:live", "link:live"]);
    expect(await t.audits("stream.ended")).toEqual([]);
  });

  it("a camera quiet for twenty minutes is live again at its next touch, and the poll sees it come back", async () => {
    const match = await womenOne();
    const mine = await videoOf(player.personId);
    await capture(player, match.id, mine);
    const lost = await open(later(20)).matchStreams({ matchId: match.id });
    expect(lost.changed && lost.streams.items[0]?.status).toBe("lost");
    expect(await touch(player, mine, later(20))).toEqual({
      touched: true,
      status: "live",
    });
    const back = await open(later(21)).matchStreams({
      matchId: match.id,
      version: lost.version,
    });
    expect(back.changed && back.streams.items[0]?.status).toBe("live");
    // A broadcasting camera (a live input) follows the same rule.
    const broadcast = await videoOf(opponent.personId);
    await capture(opponent, match.id, broadcast, later(21), "input-1");
    expect(await touch(player, mine, later(26))).toMatchObject({
      touched: true,
    });
    expect(await statuses(match.id, later(27))).toEqual([
      ["duna_capture", "live"],
      ["duna_capture", "lost"],
    ]);
    expect(await touch(opponent, broadcast, later(40))).toEqual({
      touched: true,
      status: "live",
    });
  });

  it("ended by its owner stays ended and removed stays removed: a touch does not bring either back", async () => {
    const match = await womenOne();
    const mine = await videoOf(player.personId);
    const second = await videoOf(player.personId);
    const one = await capture(player, match.id, mine);
    const two = await capture(player, match.id, second);
    if (!one.added || !two.added) throw new Error("unreachable");
    await streams(player, later(1)).end({
      streamId: one.stream.id,
      idempotencyKey: key(),
    });
    await club("owner", later(1)).removeStream({
      streamId: two.stream.id,
      confirmed: true,
      idempotencyKey: key(),
    });
    expect(await touch(player, mine, later(2))).toEqual({
      touched: false,
      status: "ended",
    });
    expect(await touch(player, second, later(2))).toEqual({
      touched: false,
      status: "removed",
    });
    expect(await statuses(match.id, later(30))).toEqual([
      ["duna_capture", "ended"],
    ]);
  });

  it("quiet for six hours it is ended for good: the read that notices writes it once, and a touch no longer revives it", async () => {
    const match = await womenOne();
    const mine = await videoOf(player.personId);
    await capture(player, match.id, mine);
    await touch(player, mine, later(10));
    expect(await statuses(match.id, later(10 + 359))).toEqual([
      ["duna_capture", "lost"],
    ]);
    const items = (await shown(match.id, later(10 + 360))).items;
    expect(items).toMatchObject([
      { status: "ended", endedAt: later(15).toISOString() },
    ]);
    await shown(match.id, later(10 + 361));
    expect(await stored()).toMatchObject([{ status: "ended" }]);
    const audits = await t.audits("stream.ended");
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ actor_person_id: null });
    expect(await touch(player, mine, later(10 + 362))).toEqual({
      touched: false,
      status: "ended",
    });
    // A touch that arrives first, after six hours, is the write that notices.
    const other = await videoOf(opponent.personId);
    await capture(opponent, match.id, other);
    expect(await touch(opponent, other, later(361))).toEqual({
      touched: false,
      status: "ended",
    });
  });

  it("links are never ended by time; a touch is for the recorder's own live camera only", async () => {
    const match = await womenOne();
    await added(player, match.id, video(1));
    expect(
      (await shown(match.id, later(6000))).items.map((item) => item.status),
    ).toEqual(["live"]);

    const mine = await videoOf(player.personId);
    await capture(player, match.id, mine, later(600));
    // Someone else's touch, and a video that is on no match, touch nothing.
    expect(await touch(opponent, mine, later(601))).toEqual({
      touched: false,
      status: "none",
    });
    expect(
      await touch(player, await videoOf(player.personId), later(601)),
    ).toEqual({ touched: false, status: "none" });
    // Only server code on the capture path may touch.
    await expect(
      touchStream({
        actor: player,
        videoId: mine,
        now: later(601),
        trustedCapture: { via: "somewhere-else" } as never,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    // Removed by the club: the recorder is told at its next touch.
    const [camera] = (await stored()).filter(
      (row) => row.source_kind === "duna_capture",
    );
    await club("owner", later(602)).removeStream({
      streamId: camera!.id,
      confirmed: true,
      idempotencyKey: key(),
    });
    expect(await touch(player, mine, later(603))).toEqual({
      touched: false,
      status: "removed",
    });
  });
});

describe("8. the capture seam and second cameras", () => {
  const meta = (at = now) => ({ requestId: crypto.randomUUID(), now: at });
  async function videoOf(personId: string) {
    const id = crypto.randomUUID();
    await pg.query(
      `insert into videos (id, owner_person_id, source, category, title)
       values ($1, $2, 'live', 'practice', 'Court camera')`,
      [id, personId],
    );
    return id;
  }
  const capture = (
    actor: ApiActor,
    matchId: string,
    videoId: string,
    extra: { joinToken?: string; deviceLabel?: string; at?: Date } = {},
  ) =>
    attachStream({
      ...meta(extra.at),
      actor,
      matchId,
      source: {
        kind: "duna_capture",
        videoId,
        ...(extra.deviceLabel ? { deviceLabel: extra.deviceLabel } : {}),
        ...(extra.joinToken ? { joinToken: extra.joinToken } : {}),
      },
      trustedCapture: CAPTURE_PATH,
    });
  const mint = (
    actor: ApiActor,
    matchId: string,
    at = now,
    idempotencyKey = key(),
  ) =>
    streams(actor, at).mintJoinToken({
      matchId,
      confirmed: true,
      idempotencyKey,
    });

  it("the public procedure refuses a Duna camera; the capture path attaches the caller's own video", async () => {
    const match = await womenOne();
    const mine = await videoOf(player.personId);
    expect(
      await streams(player).add({
        matchId: match.id,
        source: { kind: "duna_capture", videoId: mine },
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).toMatchObject({ added: false, refusal: "capture_not_available" });
    expect(await stored()).toEqual([]);

    expect(
      await capture(player, match.id, await videoOf(opponent.personId)),
    ).toMatchObject({ added: false, refusal: "capture_not_yours" });
    const answer = await capture(player, match.id, mine, {
      deviceLabel: "Baseline",
    });
    expect(answer).toMatchObject({
      added: true,
      stream: {
        source: "duna_capture",
        relation: "participant",
        invited: false,
        deviceLabel: "Baseline",
        play: { mode: "duna_capture", videoId: mine },
      },
    });
    expect(await capture(player, match.id, mine)).toMatchObject({
      added: false,
      refusal: "duplicate",
    });
    // Several cameras per person: their own cap, apart from links.
    await added(player, match.id, video(1));
    await added(player, match.id, video(2));
    for (
      let n = 2;
      n <= STREAM_POLICY.maximumCapturesPerPersonPerMatch;
      n += 1
    ) {
      expect(
        await capture(player, match.id, await videoOf(player.personId)),
      ).toMatchObject({ added: true });
    }
    expect(
      await capture(player, match.id, await videoOf(player.personId)),
    ).toMatchObject({ added: false, refusal: "person_limit" });
    // A fan without Premium and without a code is refused as for a link.
    const other = await womenTwo();
    expect(
      await capture(fan, other.id, await videoOf(fan.personId)),
    ).toMatchObject({ added: false, refusal: "premium_required" });
  });

  it("a join token lets another signed-in person add a second camera with the minter's standing", async () => {
    const match = await womenOne();
    expect(await mint(fan, match.id)).toMatchObject({
      minted: false,
      refusal: "not_allowed",
    });
    const idempotencyKey = key();
    const minted = await mint(player, match.id, now, idempotencyKey);
    if (!minted.minted || !minted.token) throw new Error("not minted");
    expect(minted.joinToken).toMatchObject({
      matchId: match.id,
      relation: "participant",
      mine: true,
      open: true,
      uses: 0,
      expiresAt: later(STREAM_POLICY.joinTokenMinutes).toISOString(),
    });
    // The secret is returned once and never stored.
    const replay = await mint(player, match.id, now, idempotencyKey);
    expect(replay).toMatchObject({ minted: true });
    expect(replay).not.toHaveProperty("token");
    const everything = JSON.stringify([
      await t.rows(`select * from live_stream_join_tokens`),
      await t.rows(`select * from idempotency_records`),
      await t.rows(`select * from audit_log`),
    ]);
    expect(everything).not.toContain(minted.token);
    expect(await t.audits("stream.join_token_minted")).toHaveLength(1);

    const answer = await capture(fan, match.id, await videoOf(fan.personId), {
      joinToken: minted.token,
      at: later(1),
    });
    expect(answer).toMatchObject({
      added: true,
      stream: {
        relation: "participant",
        fan: false,
        invited: true,
      },
    });
    if (!answer.added) throw new Error("unreachable");
    expect(answer.stream.byline).toMatch(
      /^Second camera, invited by \S+ \S\.$/,
    );
    expect(await stored()).toMatchObject([
      {
        added_by_person_id: fan.personId,
        relation: "fan",
        invited_by_person_id: player.personId,
        invited_relation: "participant",
      },
    ]);
    expect(
      (await streams(player, later(1)).joinTokens({ matchId: match.id })).items,
    ).toMatchObject([{ id: minted.joinToken.id, uses: 1, open: true }]);
    // The fan sees none of the player's codes; the club sees all.
    expect(
      (await streams(fan, later(1)).joinTokens({ matchId: match.id })).items,
    ).toEqual([]);
    expect(
      (await streams(owner, later(1)).joinTokens({ matchId: match.id })).items,
    ).toHaveLength(1);

    // It works for that match only, until it expires or is withdrawn.
    const other = await womenTwo();
    expect(
      await capture(fan, other.id, await videoOf(fan.personId), {
        joinToken: minted.token,
        at: later(2),
      }),
    ).toMatchObject({ added: false, refusal: "join_token_invalid" });
    expect(
      await capture(scorer, match.id, await videoOf(scorer.personId), {
        joinToken: minted.token,
        at: later(STREAM_POLICY.joinTokenMinutes + 1),
      }),
    ).toMatchObject({ added: false, refusal: "join_token_invalid" });
    await expect(
      streams(fan, later(2)).revokeJoinToken({
        tokenId: minted.joinToken.id,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(
      await streams(player, later(2)).revokeJoinToken({
        tokenId: minted.joinToken.id,
        idempotencyKey: key(),
      }),
    ).toEqual({ revoked: true });
    expect(
      await capture(scorer, match.id, await videoOf(scorer.personId), {
        joinToken: minted.token,
        at: later(3),
      }),
    ).toMatchObject({ added: false, refusal: "join_token_invalid" });
    expect(await t.audits("stream.join_token_revoked")).toHaveLength(1);
  });

  it("the club's code labels the camera 'invited by the club'; a person holds three open codes a match", async () => {
    const match = await womenOne();
    const minted = await mint(desk, match.id);
    if (!minted.minted || !minted.token) throw new Error("not minted");
    const answer = await capture(fan, match.id, await videoOf(fan.personId), {
      joinToken: minted.token,
      deviceLabel: "Sideline",
    });
    expect(answer).toMatchObject({
      added: true,
      stream: {
        relation: "club",
        byline: "Sideline, invited by the club",
        invited: true,
      },
    });
    await mint(desk, match.id);
    await mint(desk, match.id);
    expect(await mint(desk, match.id)).toMatchObject({
      minted: false,
      refusal: "token_limit",
    });
    // Expired codes do not count.
    expect(
      await mint(desk, match.id, later(STREAM_POLICY.joinTokenMinutes + 1)),
    ).toMatchObject({ minted: true });
  });

  it("on a junior match the invited camera must be an adult account, vouched for by a guardian or the club", async () => {
    const semi = await juniorSemi();
    const minted = await mint(guardian, semi.id);
    if (!minted.minted || !minted.token) throw new Error("not minted");
    expect(minted.joinToken.relation).toBe("guardian_of_participant");
    const teen = personActor(live.player("juniors", 3, 0), true);
    expect(
      await capture(teen, semi.id, await videoOf(teen.personId), {
        joinToken: minted.token,
      }),
    ).toMatchObject({ added: false, refusal: "adult_required" });
    // An adult without Premium is let in by the code.
    const answer = await capture(fan, semi.id, await videoOf(fan.personId), {
      joinToken: minted.token,
    });
    expect(answer).toMatchObject({
      added: true,
      stream: {
        relation: "guardian_of_participant",
        fan: false,
        byline: "Second camera, invited by Gale G.",
      },
    });
  });
});
