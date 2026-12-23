/**
 * Club player profiles in in-memory Postgres with every real migration,
 * through the real router: who may read and change what, what reaches a
 * website and when it leaves it (ClubProfileConsent.tla), and past clubs.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@duna/db", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getDatabase: () => state.db,
  getReadOnlyDatabase: () => state.db,
  getTransactionalDatabase: () => state.db,
}));

import type { PersonRole } from "@duna/core";
import {
  applyAllMigrations,
  createCatalogTestDatabase,
} from "../../catalog-booking.test-support";
import { scopesForRoles, type ApiActor } from "../../context";
import type { ClubProfileField } from "../../contracts/club-profiles";
import { createCaller } from "../../router";
import { mergeClubProfiles } from "./merge";

const { pg, db } = createCatalogTestDatabase();
state.db = db;

const ids = {
  club: "31000000-0000-4000-8000-000000000001",
  otherClub: "31000000-0000-4000-8000-000000000002",
  owner: "32000000-0000-4000-8000-000000000001",
  coach: "32000000-0000-4000-8000-000000000002",
  coachOther: "32000000-0000-4000-8000-000000000003",
  frontDesk: "32000000-0000-4000-8000-000000000004",
  otherOwner: "32000000-0000-4000-8000-000000000005",
  adult: "33000000-0000-4000-8000-000000000001",
  junior: "33000000-0000-4000-8000-000000000002",
  parent: "33000000-0000-4000-8000-000000000003",
  unverified: "33000000-0000-4000-8000-000000000004",
  duplicate: "33000000-0000-4000-8000-000000000005",
  program: "34000000-0000-4000-8000-000000000001",
  teamSet: "35000000-0000-4000-8000-000000000001",
  gold: "35000000-0000-4000-8000-000000000002",
  black: "35000000-0000-4000-8000-000000000003",
} as const;

let clock = new Date("2026-12-01T18:00:00.000Z");
const film = "https://media.example.test/clubs/intro.mp4";
const fields: Record<string, ClubProfileField> = {};

function actor(
  personId: string,
  roles: readonly PersonRole[],
  organizationId?: string,
): ApiActor {
  return {
    personId,
    displayName: "Someone",
    roles,
    organizationId,
    scopes: scopesForRoles(roles),
    ageBand: personId === ids.junior ? "teen" : "adult",
    isDemo: false,
  };
}
function as(viewer: ApiActor) {
  // Every call a second later, so two asks never carry the same time.
  clock = new Date(clock.getTime() + 1000);
  return createCaller({
    actor: viewer,
    requestId: crypto.randomUUID(),
    now: clock,
  });
}
const owner = () =>
  as(actor(ids.owner, ["owner"], ids.club)).operator.clubProfiles;
const coach = () =>
  as(actor(ids.coach, ["coach"], ids.club)).operator.clubProfiles;
const family = (personId: string) =>
  as(actor(personId, ["player"])).player.clubProfiles;
const website = async (organizationSlug = "hive") =>
  (
    await as(actor(ids.otherOwner, ["player"])).public.clubProfiles.list({
      organizationSlug,
    })
  ).players;
const key = () => ({ idempotencyKey: crypto.randomUUID() });
const page = (personId: string, more: object = {}) => ({
  personId,
  jerseyNumber: 7 as number | null,
  position: "Libero",
  headline: "",
  photoUrl: null,
  filmUrl: film as string | null,
  answers: [] as { fieldId: string; value: string }[],
  ...key(),
  ...more,
});
const junior = { organizationId: ids.club, personId: ids.junior };

async function addField(
  name: string,
  input: Partial<ClubProfileField> & Pick<ClubProfileField, "kind">,
) {
  const saved = await owner().saveField({
    label: name,
    filledBy: "staff",
    audience: "public",
    ...input,
    options: [...(input.options ?? [])],
    ...key(),
  });
  fields[name] = saved.fields.find((field) => field.label === name)!;
}

async function shareJunior() {
  const asked = await owner().askToShare({
    personId: ids.junior,
    confirmed: true,
    ...key(),
  });
  return family(ids.parent).answerSharing({
    ...junior,
    answer: "yes",
    askedAt: asked.sharing.askedAt!,
  });
}

beforeAll(async () => {
  await applyAllMigrations(pg);
  await pg.exec(`
    INSERT INTO organizations (id, slug, name, currency, timezone) VALUES
      ('${ids.club}', 'hive', 'Hive', 'USD', 'UTC'),
      ('${ids.otherClub}', 'elsewhere', 'Elsewhere', 'USD', 'UTC');
    INSERT INTO people (id, display_name, given_name, family_name, handle, is_minor, birth_date, age_band, height_millimeters) VALUES
      ('${ids.owner}', 'Olive Owner', null, null, 'cp-1', false, '1980-01-01', 'adult', null),
      ('${ids.coach}', 'Casey Coach', null, null, 'cp-2', false, '1985-01-01', 'adult', null),
      ('${ids.coachOther}', 'Other Coach', null, null, 'cp-3', false, '1985-01-01', 'adult', null),
      ('${ids.frontDesk}', 'Fran Desk', null, null, 'cp-4', false, '1985-01-01', 'adult', null),
      ('${ids.otherOwner}', 'Else Owner', null, null, 'cp-5', false, '1985-01-01', 'adult', null),
      ('${ids.adult}', 'Dana Adult', null, null, 'cp-6', false, '1999-01-01', 'adult', 1803),
      ('${ids.junior}', 'Ada Lovell', 'Ada', 'Lovell', 'cp-7', true, '2011-01-01', 'teen', null),
      ('${ids.parent}', 'Pat Lovell', null, null, 'cp-8', false, '1980-01-01', 'adult', null),
      ('${ids.unverified}', 'Not Yet', null, null, 'cp-9', false, '1980-01-01', 'adult', null),
      ('${ids.duplicate}', 'Dana A.', null, null, 'cp-10', false, null, 'adult', null);
    INSERT INTO organization_memberships (organization_id, person_id, role) VALUES
      ('${ids.club}', '${ids.owner}', 'owner'),
      ('${ids.club}', '${ids.coach}', 'coach'),
      ('${ids.club}', '${ids.coachOther}', 'coach'),
      ('${ids.otherClub}', '${ids.otherOwner}', 'owner');
    INSERT INTO organization_participants (organization_id, person_id, relationship, status) VALUES
      ('${ids.club}', '${ids.adult}', 'player', 'active'),
      ('${ids.club}', '${ids.junior}', 'player', 'active'),
      ('${ids.club}', '${ids.duplicate}', 'player', 'active'),
      ('${ids.otherClub}', '${ids.junior}', 'player', 'active');
    INSERT INTO guardianships (guardian_id, minor_id, relationship, verified, review_status) VALUES
      ('${ids.parent}', '${ids.junior}', 'parent', true, 'verified'),
      ('${ids.unverified}', '${ids.junior}', 'parent', false, 'pending');
  `);
}, 120_000);
afterAll(() => pg.close());

describe("fields", () => {
  it("only owners and managers add them, and a player never fills a hidden one", async () => {
    await addField("Reach", { kind: "number", unit: "in" });
    await addField("Song", { kind: "short-text", filledBy: "player" });
    await addField("Focus", { kind: "long-text", audience: "staff" });
    await addField("Hand", {
      kind: "choice",
      options: ["Left", "Right"],
      audience: "family",
      filledBy: "player",
    });
    expect((await owner().fields()).fields.map((f) => f.label)).toEqual([
      "Reach",
      "Song",
      "Focus",
      "Hand",
    ]);
    const input = {
      label: "Mine",
      kind: "short-text" as const,
      filledBy: "player" as const,
      audience: "public" as const,
      options: [],
    };
    await expect(
      coach().saveField({ ...input, ...key() }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      owner().saveField({ ...input, audience: "staff", ...key() }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      as(
        actor(ids.otherOwner, ["owner"], ids.otherClub),
      ).operator.clubProfiles.saveField({
        ...input,
        id: fields.Song!.id,
        ...key(),
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("puts them in the order asked, once each", async () => {
    const order = [fields.Song!, fields.Reach!, fields.Hand!, fields.Focus!];
    const saved = await owner().orderFields({
      ids: order.map((field) => field.id),
      ...key(),
    });
    expect(saved.fields.map((field) => field.label)).toEqual(
      order.map((field) => field.label),
    );
    await expect(
      owner().orderFields({ ids: [fields.Song!.id], ...key() }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });
});

describe("the page", () => {
  it("staff fill in theirs, and the height comes from the Duna profile", async () => {
    const saved = await owner().save(
      page(ids.adult, {
        answers: [
          { fieldId: fields.Reach!.id, value: "94" },
          { fieldId: fields.Focus!.id, value: "Late hands." },
        ],
      }),
    );
    expect(saved.person.height).toBe("5 ft 11 in");
    expect(saved.jerseyNumber).toBe(7);
    expect(saved.answers.find((a) => a.label === "Focus")?.value).toBe(
      "Late hands.",
    );
    await expect(
      owner().save(
        page(ids.adult, {
          answers: [{ fieldId: fields.Song!.id, value: "Not theirs" }],
        }),
      ),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      owner().save(
        page(ids.adult, {
          answers: [{ fieldId: fields.Reach!.id, value: "tall" }],
        }),
      ),
    ).rejects.toThrow(/Reach: enter a number/);
    await expect(
      owner().save(page(ids.adult, { filmUrl: "http://example.test/a.mp4" })),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("a coach works on the players they coach, and nobody else's", async () => {
    await expect(coach().save(page(ids.junior))).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await pg.exec(`
      INSERT INTO training_programs (id, organization_id, slug, title, purpose, target_audience, approach, status, start_date, end_date, timezone) VALUES
        ('${ids.program}', '${ids.club}', 'fall', 'Fall', '', '', '', 'active', '2026-09-01', '2027-03-01', 'UTC');
      INSERT INTO training_program_participants (program_id, person_id) VALUES ('${ids.program}', '${ids.junior}');
      INSERT INTO training_program_coaches (program_id, person_id, role) VALUES ('${ids.program}', '${ids.coach}', 'lead');
    `);
    const saved = await coach().save(page(ids.junior, { jerseyNumber: 11 }));
    expect(saved.canEdit).toBe(true);
    await expect(
      coach().askToShare({ personId: ids.junior, confirmed: true, ...key() }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      as(
        actor(ids.coachOther, ["coach"], ids.club),
      ).operator.clubProfiles.person({ personId: ids.junior }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      as(
        actor(ids.otherOwner, ["owner"], ids.otherClub),
      ).operator.clubProfiles.person({ personId: ids.adult }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("the family reads it without the staff's own fields, and fills in theirs", async () => {
    const mine = await family(ids.parent).mine();
    expect(mine).toMatchObject([
      { personId: ids.junior, isSelf: false, jerseyNumber: 11, toFill: 2 },
    ]);
    const filled = await family(ids.parent).fill({
      ...junior,
      answers: [{ fieldId: fields.Song!.id, value: " Here  comes the sun " }],
    });
    expect(filled.answers.map((answer) => answer.label)).toEqual([
      "Song",
      "Reach",
      "Hand",
    ]);
    expect(filled.answers[0]?.value).toBe("Here comes the sun");
    const adult = await family(ids.adult).get({ organizationId: ids.club });
    expect(JSON.stringify(adult)).not.toContain("Late hands");
    await expect(
      family(ids.parent).fill({
        ...junior,
        answers: [{ fieldId: fields.Focus!.id, value: "x" }],
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    for (const stranger of [ids.unverified, ids.adult]) {
      await expect(family(stranger).get(junior)).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
    }
  });
});

describe("the website", () => {
  it("shows nothing until a guardian says yes, and then only what they read", async () => {
    expect(await website()).toEqual([]);
    const first = await owner().askToShare({
      personId: ids.junior,
      confirmed: true,
      ...key(),
    });
    expect(first.sharing).toMatchObject({ state: "asked", canAnswer: false });
    expect(await website()).toEqual([]);
    // A junior can't say yes for themself.
    await expect(
      family(ids.junior).answerSharing({
        organizationId: ids.club,
        answer: "yes",
        askedAt: first.sharing.askedAt!,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    // Another ask went out while the first was on the screen.
    await owner().save(page(ids.junior, { jerseyNumber: 12 }));
    const second = await owner().askToShare({
      personId: ids.junior,
      confirmed: true,
      ...key(),
    });
    await expect(
      family(ids.parent).answerSharing({
        ...junior,
        answer: "yes",
        askedAt: first.sharing.askedAt!,
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await family(ids.parent).answerSharing({
      ...junior,
      answer: "yes",
      askedAt: second.sharing.askedAt!,
    });
    expect(await website()).toEqual([
      {
        id: expect.any(String),
        displayName: "Ada L.",
        jerseyNumber: 12,
        position: "Libero",
        filmUrl: film,
        teams: [],
        facts: [{ label: "Song", value: "Here comes the sun" }],
      },
    ]);
    expect(await website("elsewhere")).toEqual([]);
  });

  it("keeps the approved copy while a change waits, and after a no", async () => {
    const saved = await owner().save(page(ids.junior, { jerseyNumber: 13 }));
    expect(saved.sharing).toMatchObject({ state: "shared", newer: true });
    expect((await website())[0]?.jerseyNumber).toBe(12);
    const asked = await owner().askToShare({
      personId: ids.junior,
      confirmed: true,
      ...key(),
    });
    expect(asked.sharing).toMatchObject({ state: "changed", newer: false });
    await family(ids.parent).answerSharing({
      ...junior,
      answer: "no",
      askedAt: asked.sharing.askedAt!,
    });
    expect((await website())[0]?.jerseyNumber).toBe(12);
  });

  it("drops a field everywhere the moment it stops being public, for good", async () => {
    const change = (audience: "family" | "public") =>
      owner().saveField({
        id: fields.Song!.id,
        label: "Song",
        kind: "short-text",
        filledBy: "player",
        audience,
        options: [],
        ...key(),
      });
    await change("family");
    expect((await website())[0]?.facts).toEqual([]);
    await change("public");
    expect((await website())[0]?.facts).toEqual([]);
    await shareJunior();
    expect((await website())[0]?.facts).toHaveLength(1);
    await owner().retireField({
      id: fields.Song!.id,
      retired: true,
      ...key(),
    });
    expect((await website())[0]?.facts).toEqual([]);
    await owner().retireField({
      id: fields.Song!.id,
      retired: false,
      ...key(),
    });
    expect((await website())[0]?.facts).toEqual([]);
  });

  it("keeps a staff-only field staff only once a coach wrote in it", async () => {
    await expect(
      owner().saveField({
        id: fields.Focus!.id,
        label: "Focus",
        kind: "long-text",
        filledBy: "staff",
        audience: "public",
        options: [],
        ...key(),
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  describe("the player's team", () => {
    const teams = async () => (await website())[0]?.teams;
    const place = (teamId: string, answer: string | null = null) =>
      pg.exec(`
        DELETE FROM training_team_players WHERE person_id = '${ids.junior}';
        DELETE FROM training_team_results WHERE person_id = '${ids.junior}';
        INSERT INTO training_team_players (team_id, set_id, person_id)
          VALUES ('${teamId}', '${ids.teamSet}', '${ids.junior}');
        INSERT INTO training_team_results (set_id, organization_id, person_id, outcome, team_id, answer, answered_at)
          VALUES ('${ids.teamSet}', '${ids.club}', '${ids.junior}', 'made', '${teamId}',
            ${answer ? `'${answer}'` : "null"}, ${answer === "accepted" ? "now()" : "null"});
      `);

    it("is not on the website until the family says yes to it", async () => {
      await pg.exec(`
        INSERT INTO training_team_sets (id, organization_id, program_id, status) VALUES
          ('${ids.teamSet}', '${ids.club}', '${ids.program}', 'draft');
        INSERT INTO training_teams (id, set_id, organization_id, name, colour_key) VALUES
          ('${ids.gold}', '${ids.teamSet}', '${ids.club}', '16 Elite Gold', 'tide'),
          ('${ids.black}', '${ids.teamSet}', '${ids.club}', '16 Elite Black', 'tide');
      `);
      await place(ids.gold);
      const person = () => owner().person({ personId: ids.junior });
      // Teams the club has not published are nobody's business yet.
      await shareJunior();
      expect(await teams()).toEqual([]);
      await pg.exec(
        `UPDATE training_team_sets SET status = 'published', published_at = now()`,
      );
      expect((await person()).sharing.newer).toBe(true);
      expect(await teams()).toEqual([]);
      const shared = await shareJunior();
      expect(shared.sharing.shared?.teams).toEqual([
        { teamId: ids.gold, name: "16 Elite Gold" },
      ]);
      expect(await teams()).toEqual(["16 Elite Gold"]);
    });

    it("goes when they change teams, and the new one waits for a yes", async () => {
      await place(ids.black);
      expect(await website()).toHaveLength(1);
      expect(await teams()).toEqual([]);
      await shareJunior();
      expect(await teams()).toEqual(["16 Elite Black"]);
    });

    it("shows only while the place is accepted and the season is on", async () => {
      await place(ids.black, "pending");
      expect(await teams()).toEqual([]);
      await place(ids.black, "accepted");
      expect(await teams()).toEqual(["16 Elite Black"]);
      await pg.exec(`UPDATE training_team_results SET withdrawn_at = now()`);
      expect(await teams()).toEqual([]);
      await place(ids.black);
      for (const status of ["completed", "archived"]) {
        await pg.exec(`UPDATE training_programs SET status = '${status}'`);
        expect(await teams()).toEqual([]);
      }
      await pg.exec(
        `UPDATE training_programs SET status = 'active', end_date = '2026-11-30'`,
      );
      expect(await teams()).toEqual([]);
      await pg.exec(`UPDATE training_programs SET end_date = '2027-03-01'`);
      expect(await teams()).toEqual(["16 Elite Black"]);
    });
  });

  it("anyone on the page can take it down, a junior included", async () => {
    const stopped = await family(ids.junior).stopSharing({
      organizationId: ids.club,
    });
    expect(stopped.sharing).toMatchObject({
      state: "declined",
      canAnswer: false,
    });
    expect(await website()).toEqual([]);
  });
});

describe("leaving and merging", () => {
  it("a past club's page is read only, off the website, and starts private on return", async () => {
    await shareJunior();
    expect(await website()).toHaveLength(1);
    const input = { personId: ids.junior, confirmed: true as const };
    const left = await owner().setLeft({ ...input, left: true, ...key() });
    expect(left).toMatchObject({
      canEdit: false,
      sharing: { state: "private" },
    });
    expect(await website()).toEqual([]);
    expect((await family(ids.parent).mine())[0]).toMatchObject({
      jerseyNumber: 13,
      toFill: 0,
      leftAt: expect.any(String),
    });
    await expect(owner().save(page(ids.junior))).rejects.toMatchObject({
      code: "CONFLICT",
    });
    await expect(
      family(ids.parent).fill({
        ...junior,
        answers: [{ fieldId: fields.Song!.id, value: "New" }],
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    const back = await owner().setLeft({ ...input, left: false, ...key() });
    expect(back).toMatchObject({
      canEdit: true,
      sharing: { state: "private" },
    });
    expect(await website()).toEqual([]);
  });

  it("someone the club marked inactive is not on its website", async () => {
    await shareJunior();
    await pg.query(
      `UPDATE organization_participants SET status = 'inactive' WHERE person_id = $1 AND organization_id = $2`,
      [ids.junior, ids.club],
    );
    expect(await website()).toEqual([]);
  });

  it("a merged record's page fills the blanks, without its yes", async () => {
    await owner().save(
      page(ids.duplicate, {
        jerseyNumber: 99,
        headline: "Serves tough",
        answers: [{ fieldId: fields.Reach!.id, value: "80" }],
      }),
    );
    const asked = await owner().askToShare({
      personId: ids.duplicate,
      confirmed: true,
      ...key(),
    });
    await family(ids.duplicate).answerSharing({
      organizationId: ids.club,
      answer: "yes",
      askedAt: asked.sharing.askedAt!,
    });
    await db.transaction((tx) =>
      mergeClubProfiles(tx as never, {
        organizationId: ids.club,
        keepId: ids.adult,
        mergeId: ids.duplicate,
        now: clock,
      }),
    );
    const kept = await owner().person({ personId: ids.adult });
    expect(kept).toMatchObject({
      jerseyNumber: 7,
      headline: "Serves tough",
      sharing: { state: "private" },
    });
    expect(kept.answers.find((a) => a.label === "Reach")?.value).toBe("94");
    expect(await website()).toEqual([]);
  });
});
