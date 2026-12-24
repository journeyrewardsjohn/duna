/**
 * Recruiting in in-memory Postgres with every real migration, through the
 * real router: who may put a page up, which college sees it, when a college
 * is named, whose contact is shown, trips, joining an account, the rules
 * check and merging (Recruiting.tla).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@duna/db", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getDatabase: () => state.db,
  getReadOnlyDatabase: () => state.db,
  getTransactionalDatabase: () => state.db,
}));

import { type PersonRole, startingRulebook } from "@duna/core";
import {
  applyAllMigrations,
  createCatalogTestDatabase,
} from "../../catalog-booking.test-support";
import { scopesForRoles } from "../../context";
import { createCaller } from "../../router";
import { mergeRecruiting } from "./merge";
import { loadRulebooks } from "./rulebooks";
import { checkRulebook, type RuleAnswer } from "./rules-check";

const { pg, db } = createCatalogTestDatabase();
state.db = db;

const id = (n: number) =>
  `41000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ids = {
  club: id(1),
  college: id(2),
  beachCollege: id(3),
  naia: id(4),
  owner: id(10),
  coach: id(11),
  collegeOwner: id(12),
  beachOwner: id(13),
  naiaOwner: id(14),
  admin: id(15),
  stranger: id(16),
  desk: id(17),
  senior: id(20),
  junior: id(21),
  parent: id(22),
  child: id(23),
  other: id(24),
  duplicate: id(25),
  team: id(30),
  otherTeam: id(31),
  program: id(40),
  tournament: id(41),
  division: id(42),
  small: id(43),
  past: id(44),
  ownFilm: id(50),
  clubFilm: id(51),
  otherFilm: id(52),
} as const;
const D1 = "us-stanford-university";
const NAIA = "us-alice-lloyd-college";

let clock = new Date("2026-12-10T18:00:00.000Z");
const key = () => ({ idempotencyKey: crypto.randomUUID() });
function as(
  personId: string,
  roles: readonly PersonRole[],
  organizationId?: string,
) {
  clock = new Date(clock.getTime() + 1000);
  return createCaller({
    actor: {
      personId,
      displayName: "Someone",
      roles,
      organizationId,
      scopes: scopesForRoles(roles),
      ageBand: personId === ids.junior ? "teen" : "adult",
      isDemo: false,
    },
    requestId: crypto.randomUUID(),
    now: clock,
  });
}
const family = (personId: string) => as(personId, ["player"]).player.recruiting;
const club = () => as(ids.owner, ["owner"], ids.club).operator.recruiting;
const clubCoach = () => as(ids.coach, ["coach"], ids.club).operator.recruiting;
const college = () =>
  as(ids.collegeOwner, ["owner"], ids.college).operator.recruiting;
const beach = () =>
  as(ids.beachOwner, ["owner"], ids.beachCollege).operator.recruiting;
const naia = () => as(ids.naiaOwner, ["owner"], ids.naia).operator.recruiting;
const admin = () => as(ids.admin, ["super-admin"]).admin.recruiting;
const open = () => as(ids.stranger, ["player"]).public.recruiting;

const fields = (more: object = {}) => ({
  gradYear: 2027 as number | null,
  programs: ["womens-indoor" as const],
  positions: ["outside" as const],
  country: "US",
  state: "UT",
  highSchool: "Bayview High",
  gpa: 3.8,
  heightMm: 1830,
  standingReachMm: null,
  attackTouchMm: 3000,
  blockTouchMm: null,
  academicInterests: "",
  about: "",
  films: [{ title: "Highlights", url: "https://video.example.test/a" }] as (
    { title: string; url: string } | { title: string; videoId: string }
  )[],
  commitment: null,
  ...more,
});
const reach = (more: object = {}) => ({
  name: "",
  email: "",
  emailToColleges: false,
  emailToClub: false,
  phone: "",
  phoneToColleges: false,
  phoneToClub: false,
  ...more,
});
const parentReach = (more: object = {}) =>
  reach({
    name: "Pat Lovell",
    email: "Family@people.example.test",
    emailToColleges: true,
    phone: "+18015550111",
    ...more,
  });
const sharing = (more: object = {}) => ({
  sharesSchedule: true,
  sharesWithClub: true,
  listedPublicly: false,
  clubOrganizationId: ids.club as string | null,
  contactRoute: "club" as "club" | "parent" | "player",
  parent: reach(),
  player: reach(),
  ...more,
});
const up = { status: "live" as const, confirmed: true as const };
const down = { status: "paused" as const, confirmed: true as const };
const mark = (
  personId: string,
  interest: "watching" | "interested" | "priority" | "offer" | null,
  shared = true,
) => ({ personId, interest, shared, ...key() });
const seen = async (caller = college(), input: object = {}) =>
  (await caller.search(input)).players.map((item) => item.person.personId);

beforeAll(async () => {
  await applyAllMigrations(pg);
  const person = (
    personId: string,
    name: string,
    birth: string | null,
    band: string,
  ) =>
    `('${personId}', '${name}', '${name.split(" ")[0]}', '${name.split(" ")[1]}', 'rc-${personId.slice(-2)}', ${band !== "adult"}, ${birth ? `'${birth}'` : "null"}, '${band}', '${personId.slice(-2)}@people.example.test')`;
  await pg.exec(`
    INSERT INTO organizations (id, slug, name, currency, timezone) VALUES
      ('${ids.club}', 'hive', 'Hive', 'USD', 'UTC'),
      ('${ids.college}', 'college', 'College Women', 'USD', 'UTC'),
      ('${ids.beachCollege}', 'college-beach', 'College Beach', 'USD', 'UTC'),
      ('${ids.naia}', 'naia', 'NAIA College', 'USD', 'UTC');
    INSERT INTO people (id, display_name, given_name, family_name, handle, is_minor, birth_date, age_band, email) VALUES
      ${[
        person(ids.owner, "Olive Owner", "1980-01-01", "adult"),
        person(ids.coach, "Casey Coach", "1985-01-01", "adult"),
        person(ids.collegeOwner, "Harper Head", "1980-01-01", "adult"),
        person(ids.beachOwner, "Bailey Beach", "1980-01-01", "adult"),
        person(ids.naiaOwner, "Nico Naia", "1980-01-01", "adult"),
        person(ids.admin, "Ari Admin", "1980-01-01", "adult"),
        person(ids.stranger, "Sam Stranger", "1980-01-01", "adult"),
        person(ids.desk, "Fran Desk", "1980-01-01", "adult"),
        person(ids.senior, "Dana Senior", "2008-06-01", "adult"),
        person(ids.junior, "Ada Lovell", "2011-01-01", "teen"),
        person(ids.parent, "Pat Lovell", "1980-01-01", "adult"),
        person(ids.child, "Kit Young", "2015-01-01", "under-13"),
        person(ids.other, "Ola Other", "2008-06-01", "adult"),
        person(ids.duplicate, "Dana Copy", "2008-06-01", "adult"),
      ].join(",\n")};
    INSERT INTO organization_memberships (organization_id, person_id, role) VALUES
      ('${ids.club}', '${ids.owner}', 'owner'),
      ('${ids.club}', '${ids.coach}', 'coach'),
      ('${ids.college}', '${ids.collegeOwner}', 'owner'),
      ('${ids.beachCollege}', '${ids.beachOwner}', 'owner'),
      ('${ids.naia}', '${ids.naiaOwner}', 'owner');
    INSERT INTO organization_participants (organization_id, person_id, relationship, status) VALUES
      ('${ids.club}', '${ids.senior}', 'player', 'active'),
      ('${ids.club}', '${ids.junior}', 'player', 'active');
    INSERT INTO guardianships (guardian_id, minor_id, relationship, verified, review_status) VALUES
      ('${ids.parent}', '${ids.junior}', 'parent', true, 'verified'),
      ('${ids.parent}', '${ids.child}', 'parent', true, 'verified'),
      ('${ids.stranger}', '${ids.junior}', 'parent', false, 'pending');
    INSERT INTO club_teams (id, organization_id, name, discipline) VALUES
      ('${ids.team}', '${ids.club}', '18 Gold', 'indoor'),
      ('${ids.otherTeam}', '${ids.club}', '16 Gold', 'indoor');
    INSERT INTO club_team_members (organization_id, team_id, person_id, role, started_on) VALUES
      ('${ids.club}', '${ids.team}', '${ids.senior}', 'player', '2026-08-01'),
      ('${ids.club}', '${ids.otherTeam}', '${ids.junior}', 'player', '2026-08-01'),
      ('${ids.club}', '${ids.team}', '${ids.coach}', 'head-coach', '2026-08-01');
    INSERT INTO programs (id, organization_id, slug, title, kind) VALUES
      ('${ids.program}', '${ids.club}', 'classic', 'Classic', 'tournament');
    INSERT INTO sessions (id, program_id, slug, title, starts_at, ends_at, timezone, capacity, status) VALUES
      ('${ids.tournament}', '${ids.program}', 'classic', 'February Classic', '2027-02-13T15:00:00Z', '2027-02-14T23:00:00Z', 'UTC', 64, 'published'),
      ('${ids.small}', '${ids.program}', 'quiet', 'January Open', '2027-01-16T15:00:00Z', '2027-01-17T23:00:00Z', 'UTC', 64, 'published'),
      ('${ids.past}', '${ids.program}', 'past', 'Fall Open', '2026-10-01T15:00:00Z', '2026-10-02T23:00:00Z', 'UTC', 64, 'completed');
    INSERT INTO divisions (id, session_id, name, discipline, capacity, entry_fee_minor, currency) VALUES
      ('${ids.division}', '${ids.tournament}', '18 Open', 'indoor', 32, 0, 'USD');
    INSERT INTO registrations (session_id, person_id, division_id, status, eligibility_decision) VALUES
      ('${ids.tournament}', '${ids.senior}', '${ids.division}', 'confirmed', '{}'::jsonb),
      ('${ids.small}', '${ids.senior}', null, 'confirmed', '{}'::jsonb),
      ('${ids.past}', '${ids.senior}', null, 'confirmed', '{}'::jsonb);
    WITH t AS (INSERT INTO teams (division_id, name) VALUES ('${ids.division}', '16 Gold') RETURNING id)
      INSERT INTO team_members (team_id, person_id) SELECT id, '${ids.junior}' FROM t;
  `);
}, 120_000);
afterAll(() => pg.close());

describe("putting a page up", () => {
  it("an adult does it alone, once the facts are there", async () => {
    const page = await family(ids.senior).mine({});
    expect(page.status).toBe("draft");
    expect(page.missing.length).toBe(3);
    // The team's club is suggested, not chosen for them.
    expect(page.sharing.clubOrganizationId).toBe(ids.club);
    await expect(
      family(ids.senior).setStatus({ ...up, ...key() }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await family(ids.senior).saveProfile({
      fields: fields({ gradYear: null }),
      ...key(),
    });
    await expect(
      family(ids.senior).setStatus({ ...up, ...key() }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await family(ids.senior).saveProfile({ fields: fields(), ...key() });
    await family(ids.senior).saveSharing({ sharing: sharing(), ...key() });
    const live = await family(ids.senior).setStatus({ ...up, ...key() });
    expect(live.status).toBe("live");
    await expect(
      family(ids.senior).saveProfile({
        fields: fields({ gradYear: null }),
        ...key(),
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("a junior writes it, and only a verified guardian puts it up", async () => {
    await family(ids.junior).saveProfile({
      fields: fields({ gradYear: 2029 }),
      ...key(),
    });
    expect((await family(ids.junior).mine({})).canAllow).toBe(false);
    for (const attempt of [
      () => family(ids.junior).setStatus({ ...up, ...key() }),
      () =>
        family(ids.junior).saveSharing({
          sharing: sharing({ listedPublicly: true }),
          ...key(),
        }),
    ]) {
      await expect(attempt()).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    // A guardian nobody verified isn't even told there is a page.
    await expect(
      family(ids.stranger).setStatus({ ...up, personId: ids.junior, ...key() }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    const parent = { personId: ids.junior };
    // Colleges can't be sent to somebody they may not see.
    await expect(
      family(ids.parent).saveSharing({
        ...parent,
        sharing: sharing({
          contactRoute: "parent",
          parent: parentReach({ emailToColleges: false }),
        }),
        ...key(),
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await family(ids.parent).saveSharing({
      ...parent,
      sharing: sharing({
        contactRoute: "parent",
        parent: parentReach({ phoneToClub: true }),
      }),
      ...key(),
    });
    const live = await family(ids.parent).setStatus({
      ...parent,
      ...up,
      ...key(),
    });
    expect(live).toMatchObject({ status: "live", canAllow: true });
  });

  it("nobody under 13 has one", async () => {
    await expect(
      family(ids.parent).saveProfile({
        personId: ids.child,
        fields: fields({ gradYear: 2033 }),
        ...key(),
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("a college account", () => {
  it("sees nobody until a person at Duna confirmed it", async () => {
    await expect(college().search({})).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    const start = (universityId: string, programs: string[]) => ({
      universityId,
      programs: programs as ["womens-indoor"],
      ...key(),
    });
    await college().startCollege(start(D1, ["womens-indoor"]));
    await beach().startCollege(start(D1, ["womens-beach"]));
    await naia().startCollege(start(NAIA, ["womens-indoor"]));
    await expect(college().search({})).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(
      college().contact({ personId: ids.senior, ...key() }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    // A club can't confirm anybody.
    await expect(
      as(ids.owner, ["owner"], ids.club).admin.recruiting.overview(),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    const waiting = await admin().overview();
    expect(waiting.accounts.filter((a) => a.status === "pending").length).toBe(
      3,
    );
    for (const organizationId of [ids.college, ids.beachCollege, ids.naia]) {
      await admin().reviewAccount({
        organizationId,
        decision: "verified",
        confirmed: true,
        ...key(),
      });
    }
    const own = await college().account();
    expect(own).toMatchObject({
      kind: "college",
      status: "verified",
      siblings: [{ name: "College Beach" }],
    });
    expect(
      own.college!.programs.find((p) => p.program === "womens-indoor"),
    ).toMatchObject({ body: "ncaa", division: "I" });
    expect((await club().account()).kind).toBe("club");
  });

  it("finds live players of its programs by what a coach looks for", async () => {
    expect((await seen()).sort()).toEqual([ids.senior, ids.junior].sort());
    expect(await seen(college(), { gradYears: [2027] })).toEqual([ids.senior]);
    expect(await seen(college(), { q: "16 gold" })).toEqual([ids.junior]);
    expect(await seen(college(), { positions: ["setter"] })).toEqual([]);
    expect(await seen(college(), { sessionId: ids.small })).toEqual([
      ids.senior,
    ]);
    // Nobody here plays beach.
    expect(await seen(beach())).toEqual([]);
    const card = (await college().player({ personId: ids.senior })).tournaments;
    expect(card.map((item) => item.title)).toEqual([
      "January Open",
      "February Classic",
    ]);
  });

  it("the front desk has no part in it", async () => {
    await expect(
      as(ids.desk, ["front-desk"], ids.college).operator.recruiting.search({}),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("who is named to whom", () => {
  it("a Division I college is a number until it may message the class", async () => {
    await college().favorite(mark(ids.senior, "priority"));
    await college().favorite(mark(ids.junior, "offer"));
    const senior = await family(ids.senior).mine({});
    expect(senior.interest).toMatchObject({
      total: 1,
      unnamed: 0,
      named: [{ college: { id: D1 }, interest: "priority" }],
    });
    const junior = await family(ids.junior).mine({});
    expect(junior.interest).toEqual({
      total: 1,
      named: [],
      unnamed: 1,
      nextNamedOn: "2027-06-15",
    });
    // Not under any other field either.
    expect(JSON.stringify(junior)).not.toMatch(/stanford/i);
  });

  it("the college's own place on the list doesn't give it away", async () => {
    const saved = await family(ids.junior).saveColleges({
      colleges: [
        {
          universityId: D1,
          stage: "interested",
          note: "",
          visibleToCollege: true,
        },
      ],
      ...key(),
    });
    expect(saved.colleges[0]).toMatchObject({
      messages: "closed",
      messagesOpenOn: "2027-06-15",
    });
    expect(saved.colleges[0]!.interest).toBeUndefined();
    expect(await seen(college(), { interestedInUs: true })).toEqual([
      ids.junior,
    ]);
  });

  it("an NAIA college is named at once, and a private mark never counts", async () => {
    await naia().favorite(mark(ids.junior, "interested"));
    expect(
      (await family(ids.parent).mine({ personId: ids.junior })).interest,
    ).toMatchObject({
      total: 2,
      unnamed: 1,
      named: [{ college: { id: NAIA } }],
    });
    await naia().favorite(mark(ids.junior, "interested", false));
    expect((await family(ids.junior).mine({})).interest.total).toBe(1);
  });

  it("two accounts of one school count once", async () => {
    await beach().favorite(mark(ids.senior, "watching"));
    expect((await family(ids.senior).mine({})).interest).toMatchObject({
      total: 1,
      named: [{ interest: "priority" }],
    });
    await beach().favorite(mark(ids.senior, null));
  });
});

describe("the club's board", () => {
  it("shows managers everyone and a coach their own team", async () => {
    const board = await club().board();
    expect(board.players.map((p) => p.person.personId).sort()).toEqual(
      [ids.senior, ids.junior].sort(),
    );
    const junior = board.players.find((p) => p.person.personId === ids.junior)!;
    expect(junior).toMatchObject({
      gradYear: 2029,
      topColleges: [{ id: D1 }],
      interest: { total: 1, unnamed: 1, named: [] },
      // The number is for the club; the email is for colleges only.
      contacts: [
        { whose: "parent", name: "Pat Lovell", phone: "+18015550111" },
      ],
    });
    expect(junior.contacts[0]!.email).toBeUndefined();
    expect(
      (await clubCoach().board()).players.map((p) => p.person.personId),
    ).toEqual([ids.senior]);
  });

  it("goes quiet when the family stops sharing", async () => {
    await family(ids.parent).saveSharing({
      personId: ids.junior,
      sharing: sharing({
        sharesWithClub: false,
        contactRoute: "parent",
        parent: parentReach({ phoneToClub: true }),
      }),
      ...key(),
    });
    const row = (await club().board()).players.find(
      (p) => p.person.personId === ids.junior,
    )!;
    expect(row).toMatchObject({
      status: "none",
      topColleges: [],
      collegeCount: 0,
      sharesWithClub: false,
      contacts: [],
    });
    expect(row.interest).toBeUndefined();
  });
});

describe("the contact", () => {
  it("is the club until the rules let the college write to the family", async () => {
    // The family chose its own address, and Division I may not use it yet.
    await expect(
      college().contact({ personId: ids.junior, ...key() }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await club().saveContact({
      name: "Jo Pike",
      title: "Recruiting",
      email: "recruiting@hive.example.test",
      phone: "",
      ...key(),
    });
    expect(await college().contact({ personId: ids.junior, ...key() })).toEqual(
      {
        people: [
          {
            whose: "club",
            name: "Jo Pike",
            title: "Recruiting",
            email: "recruiting@hive.example.test",
            clubName: "Hive",
          },
        ],
      },
    );
    expect(
      (await college().player({ personId: ids.junior })).contact,
    ).toMatchObject({
      people: [{ whose: "club" }],
      later: { opensOn: "2027-06-15" },
    });
    // The parent first, as chosen, and without the number nobody shared.
    const { people } = await naia().contact({ personId: ids.junior, ...key() });
    expect(people.map((item) => item.whose)).toEqual(["parent", "club"]);
    expect(people[0]).toEqual({
      whose: "parent",
      name: "Pat Lovell",
      email: "family@people.example.test",
    });
    const looked = await pg.query<{ n: number }>(
      `select count(*)::int as n from audit_log where action = 'recruiting.contact.viewed'`,
    );
    expect(looked.rows[0]!.n).toBe(2);
    const written = await pg.query<{ text: string }>(
      `select string_agg(reason, ' ') as text from audit_log where action like 'recruiting.%'`,
    );
    expect(written.rows[0]!.text).not.toMatch(/example\.test|8015550111/);
  });

  it("gives a mobile number only where it is shared and calls are open", async () => {
    await family(ids.senior).saveSharing({
      sharing: sharing({
        contactRoute: "player",
        player: reach({ phone: "+18015550122", phoneToColleges: true }),
      }),
      ...key(),
    });
    const { people } = await college().contact({
      personId: ids.senior,
      ...key(),
    });
    expect(people[0]).toEqual({
      whose: "player",
      name: "Dana Senior",
      phone: "+18015550122",
    });
    await family(ids.senior).saveSharing({ sharing: sharing(), ...key() });
  });
});

describe("home", () => {
  it("is a country first, and colleges can look by it", async () => {
    expect(await seen(college(), { countries: ["US"] })).toHaveLength(2);
    await family(ids.senior).saveProfile({
      fields: fields({ country: "BR", state: "Ceará" }),
      ...key(),
    });
    expect(await seen(college(), { countries: ["BR"] })).toEqual([ids.senior]);
    expect(await college().player({ personId: ids.senior })).toMatchObject({
      country: "BR",
      state: "Ceará",
    });
    await expect(
      family(ids.senior).saveProfile({
        fields: fields({ country: "Brazil" }),
        ...key(),
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await family(ids.senior).saveProfile({ fields: fields(), ...key() });
  });
});

describe("film", () => {
  const show = (...films: { title: string; videoId: string }[]) =>
    family(ids.senior).saveProfile({ fields: fields({ films }), ...key() });

  beforeAll(async () => {
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "test");
    vi.stubEnv("CF_ACCESS_KEY_ID", "test");
    vi.stubEnv("CE_SECRET_ACCESS_KEY", "test");
    await pg.exec(`
      INSERT INTO videos (id, owner_person_id, title, source, category, status, r2_object_key) VALUES
        ('${ids.ownFilm}', '${ids.senior}', 'My serve', 'upload', 'practice', 'ready', 'videos/own.mp4'),
        ('${ids.clubFilm}', '${ids.stranger}', 'Regional final', 'upload', 'practice', 'ready', 'videos/club.mp4'),
        ('${ids.otherFilm}', '${ids.stranger}', 'Somebody else', 'upload', 'practice', 'ready', 'videos/other.mp4');
      INSERT INTO video_participants (video_id, person_id, profile_status, decided_at) VALUES
        ('${ids.clubFilm}', '${ids.senior}', 'included', now());
    `);
  });
  afterAll(() => vi.unstubAllEnvs());

  it("comes from the player's own Film section", async () => {
    const { videos } = await family(ids.senior).videos({});
    expect(videos.map((video) => video.id).sort()).toEqual([
      ids.ownFilm,
      ids.clubFilm,
    ]);
    await expect(
      show({ title: "Not mine", videoId: ids.otherFilm }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await show(
      { title: "Serve", videoId: ids.ownFilm },
      { title: "Final", videoId: ids.clubFilm },
    );
    const { films } = await college().player({ personId: ids.senior });
    expect(films.map((film) => film.title)).toEqual(["Serve", "Final"]);
  });

  it("plays for a college while it is on the page, and never else", async () => {
    const play = (videoId: string, caller = college()) =>
      caller.playFilm({ personId: ids.senior, videoId });
    const film = await play(ids.clubFilm);
    expect(film.title).toBe("Final");
    expect(film.sourceUrl).toMatch(/^https:.*club\.mp4.*X-Amz-Expires/);
    await expect(play(ids.otherFilm)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(play(ids.clubFilm, club())).rejects.toBeTruthy();
    // Off the video, off the page, without anyone editing it.
    await pg.exec(
      `DELETE FROM video_participants WHERE video_id = '${ids.clubFilm}'`,
    );
    await expect(play(ids.clubFilm)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    const { films } = await college().player({ personId: ids.senior });
    expect(films.map((item) => item.title)).toEqual(["Serve"]);
    await family(ids.senior).setStatus({ ...down, ...key() });
    await expect(play(ids.ownFilm)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await family(ids.senior).saveProfile({ fields: fields(), ...key() });
    await family(ids.senior).setStatus({ ...up, ...key() });
  });
});

describe("trips", () => {
  it("puts the tournament with the most wanted players first", async () => {
    const plan = await college().tournaments({});
    expect(plan.markedPlayers).toBe(2);
    expect(plan.withoutTournament).toBe(0);
    expect(plan.tournaments.map((t) => [t.title, t.watch, t.score])).toEqual([
      ["February Classic", "open", 7],
      // January is a quiet period: a trip a coach can't make goes last.
      ["January Open", "closed", 3],
    ]);
    expect(plan.tournaments[0]!.marked[0]).toMatchObject({
      interest: "offer",
      team: "16 Gold",
    });
  });

  it("leaves out a schedule the family keeps", async () => {
    await family(ids.senior).saveSharing({
      sharing: sharing({ sharesSchedule: false }),
      ...key(),
    });
    const plan = await college().tournaments({});
    expect(plan.withoutTournament).toBe(1);
    expect(plan.tournaments.map((t) => t.title)).toEqual(["February Classic"]);
    await family(ids.senior).saveSharing({ sharing: sharing(), ...key() });
  });
});

describe("lists", () => {
  it("belong to one account", async () => {
    const { lists } = await college().saveList({ name: "Spring", ...key() });
    const listId = lists[0]!.id;
    const add = { listId, personId: ids.senior, on: true };
    expect((await college().setListPlayer({ ...add, ...key() })).lists).toEqual(
      [{ id: listId, name: "Spring", players: 1 }],
    );
    await expect(
      naia().setListPlayer({ ...add, ...key() }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(naia().search({ listId })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(
      college().saveList({ name: "spring", ...key() }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });
});

describe("the open listing", () => {
  it("shows a junior by first name and last initial, only when asked for", async () => {
    expect((await open().players({})).total).toBe(0);
    await family(ids.parent).saveSharing({
      personId: ids.junior,
      sharing: sharing({ listedPublicly: true }),
      ...key(),
    });
    const listed = await open().players({});
    expect(listed.players).toHaveLength(1);
    expect(listed.players[0]!.name).toBe("Ada L.");
    expect(JSON.stringify(listed)).not.toMatch(/Lovell|Hive|Bayview|video/);
  });
});

describe("taking it down", () => {
  it("anyone it is about can, and it is gone everywhere at once", async () => {
    await family(ids.junior).setStatus({ ...down, ...key() });
    expect((await open().players({})).total).toBe(0);
    expect(await seen()).toEqual([ids.senior]);
    await expect(
      college().player({ personId: ids.junior }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      college().contact({ personId: ids.junior, ...key() }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    const plan = await college().tournaments({});
    expect(plan.tournaments[0]!.marked.map((m) => m.person.personId)).toEqual([
      ids.senior,
    ]);
    // The mark can still come off.
    await college().favorite(mark(ids.junior, null));
    await expect(
      family(ids.junior).setStatus({ ...up, ...key() }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("a declined account", () => {
  it("loses every player, and its mark no longer counts", async () => {
    await admin().reviewAccount({
      organizationId: ids.college,
      decision: "declined",
      confirmed: true,
      ...key(),
    });
    await expect(college().search({})).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect((await family(ids.senior).mine({})).interest.total).toBe(0);
    await admin().reviewAccount({
      organizationId: ids.college,
      decision: "verified",
      confirmed: true,
      ...key(),
    });
  });
});

describe("a school that already has an account", () => {
  it("is found, asked, and answered by its own managers", async () => {
    const stranger = as(ids.stranger, ["player"]).operator.recruiting;
    const found = await stranger.collegeAccounts({ universityId: D1 });
    expect(found.accounts.map((item) => item.name)).toEqual([
      "College Beach",
      "College Women",
    ]);
    await stranger.askToJoin({ organizationId: ids.college, ...key() });
    // Asking twice is one request.
    await stranger.askToJoin({ organizationId: ids.college, ...key() });
    const { joinRequests } = await college().account();
    expect(joinRequests).toHaveLength(1);
    await expect(
      naia().answerJoin({
        id: joinRequests[0]!.id,
        accept: true,
        confirmed: true,
        ...key(),
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    const after = await college().answerJoin({
      id: joinRequests[0]!.id,
      accept: false,
      confirmed: true,
      ...key(),
    });
    expect(after.joinRequests).toEqual([]);
  });
});

describe("the rules check", () => {
  const current = startingRulebook("ncaa-i-womens-indoor")!;
  const answer = (more: Partial<RuleAnswer> = {}): RuleAnswer => ({
    changed: true,
    summary: "The June contact days moved.",
    seasonStart: current.seasonStart,
    seasonEnd: current.seasonEnd,
    calendar: "published",
    rules: current.rules.map(({ action, opens }) => ({
      action,
      kind: opens.kind,
      month: opens.kind === "from" ? opens.month : null,
      day: opens.kind === "from" ? opens.day : null,
      yearsBefore: opens.kind === "from" ? opens.yearsBefore : null,
      note: null,
    })),
    periods: current.periods.map(({ kind, start, end }) => ({
      kind,
      start: start === "2027-06-25" ? "2027-06-24" : start,
      end,
      note: null,
    })),
    sources: [
      {
        title: "Calendar",
        url: "https://ncaaorg.s3.amazonaws.com/a.pdf",
        publisher: "NCAA",
        updated: null,
      },
    ],
    ...more,
  });
  const fetching = (value: RuleAnswer) =>
    (async (url: string | URL | Request) =>
      String(url).includes("ai-gateway")
        ? Response.json({
            status: "completed",
            output: [
              {
                content: [{ type: "output_text", text: JSON.stringify(value) }],
              },
            ],
          })
        : new Response("the same file")) as typeof fetch;

  it("never changes a rule by itself, and a person's approval does", async () => {
    vi.stubEnv("AI_GATEWAY_API_KEY", "test");
    expect(
      await checkRulebook(
        [current],
        clock,
        fetching(answer({ changed: false })),
      ),
    ).toBe("no-change");
    // A recruiting site alone proves nothing.
    expect(
      await checkRulebook(
        [current],
        clock,
        fetching(
          answer({
            sources: [
              {
                title: "Blog",
                url: "https://blog.example.test",
                publisher: "Blog",
                updated: null,
              },
            ],
          }),
        ),
      ),
    ).toBe("failed");
    clock = new Date(clock.getTime() + 1000);
    expect(await checkRulebook([current], clock, fetching(answer()))).toBe(
      "change-found",
    );
    expect((await loadRulebooks()).get(current.key)).toEqual([current]);
    const view = () =>
      open().rules({
        program: "womens-indoor",
        body: "ncaa",
        division: "I",
        on: "2027-06-24",
      });
    expect(await view()).toMatchObject({
      changePending: true,
      period: { kind: "quiet" },
    });
    const { proposals } = await admin().overview();
    expect(proposals).toHaveLength(1);
    await admin().reviewRules({
      id: proposals[0]!.id,
      decision: "approve",
      confirmed: true,
      ...key(),
    });
    expect(await view()).toMatchObject({
      changePending: false,
      period: { kind: "contact" },
    });

    // Next season's calendar joins this one instead of replacing it.
    clock = new Date(clock.getTime() + 1000);
    const seasons = (await loadRulebooks()).get(current.key)!;
    expect(
      await checkRulebook(
        seasons,
        clock,
        fetching(
          answer({
            seasonStart: "2027-08-01",
            seasonEnd: "2028-07-31",
            periods: [
              {
                kind: "quiet",
                start: "2027-08-01",
                end: "2027-08-31",
                note: null,
              },
            ],
          }),
        ),
      ),
    ).toBe("change-found");
    const next = (await admin().overview()).proposals;
    expect(next).toHaveLength(1);
    expect(next[0]!.current).toBeUndefined();
    await admin().reviewRules({
      id: next[0]!.id,
      decision: "approve",
      confirmed: true,
      ...key(),
    });
    expect((await loadRulebooks()).get(current.key)).toHaveLength(2);
    expect(await view()).toMatchObject({
      period: { kind: "contact" },
      upcoming: { seasonStart: "2027-08-01" },
    });
    vi.unstubAllEnvs();
  });
});

describe("merging two records of one person", () => {
  it("brings the page across, down", async () => {
    await family(ids.senior).saveSharing({
      sharing: sharing({
        player: reach({ email: "dana@people.example.test" }),
      }),
      ...key(),
    });
    await (
      db as never as {
        transaction: (run: (tx: never) => Promise<void>) => Promise<void>;
      }
    ).transaction((tx) =>
      mergeRecruiting(tx, { keepId: ids.duplicate, mergeId: ids.senior }),
    );
    const page = await family(ids.duplicate).mine({});
    expect(page.status).toBe("paused");
    expect(page.sharing.player.email).toBe("dana@people.example.test");
    expect(await seen()).toEqual([]);
  });
});
