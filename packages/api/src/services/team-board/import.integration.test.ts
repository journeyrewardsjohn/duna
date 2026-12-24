/**
 * Teams from a pasted list, against every real migration in in-memory
 * Postgres: the preview writes nothing, the import writes every team or
 * none, people are never guessed, and nobody is told.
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
  getTransactionalDatabase: () => state.db,
}));

import {
  applyAllMigrations,
  createCatalogTestDatabase,
  testActor,
} from "../../catalog-booking.test-support";
import {
  loadOperatorDivisionDetail,
  reconcileDivisionSelection,
} from "../../event-operations-service";
import { live, playerName, seedTournament } from "../live/live.test-support";
import { importTeamList, previewTeamList } from "./import";
import { moveTeamPlayer } from "./move";

vi.setConfig({ testTimeout: 90_000, hookTimeout: 180_000 });

const { pg, db } = createCatalogTestDatabase();
state.db = db;

const context = {
  actor: { ...testActor(live.owner, live.org), scopes: ["*"] },
  organizationId: live.org,
  now: live.now,
  requestId: "import-test",
};
const divisionId = "d0000000-0000-4000-8000-0000000000f4";
const ana = "f8000000-0000-4000-8000-000000000001";
const stranger = "f8000000-0000-4000-8000-000000000002";
const hidden = "f8000000-0000-4000-8000-000000000003";

const teamOf = (label: string, count = 5) => ({
  name: label,
  players: Array.from({ length: count }, (_, index) => ({
    name: `${label} Player${index + 1}`,
    position: ["Open", "Setter", "A", "B", "6th"][index],
  })),
});
const detail = () =>
  loadOperatorDivisionDetail({ organizationId: live.org, divisionId });

beforeAll(() => applyAllMigrations(pg), 180_000);
afterAll(() => pg.close());

beforeEach(async () => {
  await seedTournament(pg, db);
  await db
    .update(schema.sessions)
    .set({ status: "published" })
    .where(eq(schema.sessions.id, live.session));
  await db.insert(schema.divisions).values({
    id: divisionId,
    sessionId: live.session,
    name: "Co-Ed 4s",
    discipline: "beach-4s",
    teamSize: 4,
    capacity: 64,
    maximumTeams: 16,
    entryFeeMinor: 0,
    currency: "USD",
    settings: { seeding: "manual", seedingFinalizedAt: "2026-12-01" },
  });
  await db.insert(schema.people).values([
    { id: ana, displayName: "Ana Núñez", handle: "ana", ageBand: "adult" },
    {
      id: stranger,
      displayName: "Bo Tran",
      handle: "bo",
      ageBand: "adult",
      profileClaimStatus: "claimed",
      profileVisibility: "public",
    },
    {
      id: hidden,
      displayName: "Cy Lund",
      handle: "cy",
      ageBand: "adult",
      profileClaimStatus: "claimed",
      profileVisibility: "private",
    },
  ]);
  await db.insert(schema.organizationParticipants).values({
    organizationId: live.org,
    personId: ana,
    relationship: "player",
  });
});

describe("the preview", () => {
  it("offers club people and public profiles, and says who is entered", async () => {
    await db.insert(schema.organizationParticipants).values({
      organizationId: live.org,
      personId: live.player("open", 1, 0),
      relationship: "player",
    });
    const entered = playerName("open", 1, 0).display;
    const preview = await previewTeamList(context, {
      divisionId,
      names: ["ana nunez", "Bo Tran", "Cy Lund", entered, "Nobody Here"],
    });
    expect(preview.room).toBe(16);
    const byName = new Map(
      preview.matches.map((match) => [match.name, match.people]),
    );
    expect(byName.get("ana nunez")).toMatchObject([
      { personId: ana, connection: "club", entered: false },
    ]);
    expect(byName.get("Bo Tran")).toMatchObject([
      { personId: stranger, connection: "duna" },
    ]);
    // A private profile is not revealed by asking for its name.
    expect(byName.has("Cy Lund")).toBe(false);
    expect(byName.get(entered)).toMatchObject([{ entered: true }]);
    await expect(
      previewTeamList(
        { ...context, organizationId: live.otherOrg },
        { divisionId, names: ["Bo Tran"] },
      ),
    ).rejects.toThrow(/not found/);
  });
});

describe("the import", () => {
  it("adds sixteen named teams, their players and positions", async () => {
    const before = await db.select().from(schema.people);
    const teams = Array.from({ length: 16 }, (_, index) =>
      teamOf(`Team ${index + 1}`, index < 8 ? 6 : 5),
    );
    const first = teams[0]!;
    teams[0] = {
      name: "Twin Palms",
      players: [
        { name: "Ana Nunez", position: "Open", personId: ana } as never,
        ...first.players.slice(1),
      ],
    };
    const result = await importTeamList(context, {
      divisionId,
      teams,
      payment: "paid-outside",
    });
    expect(result).toEqual({
      divisionId,
      teams: 16,
      newPlayers: 87,
      existingPlayers: 1,
    });
    const view = await detail();
    expect(view.teams).toHaveLength(16);
    expect(view.division.seedingFinalizedAt).toBeUndefined();
    const palms = view.teams.find((team) => team.name === "Twin Palms")!;
    expect(palms).toMatchObject({
      seed: 1,
      selectionStatus: "confirmed",
      fullyPaid: true,
      needsAttention: false,
    });
    expect(palms.roster[0]).toMatchObject({
      personId: ana,
      displayName: "Ana Núñez",
      position: "Open",
      status: "captain",
    });
    expect(palms.roster).toHaveLength(6);
    const known = new Set(before.map((person) => person.id));
    const added = (await db.select().from(schema.people)).filter(
      (person) => !known.has(person.id),
    );
    expect(added).toHaveLength(87);
    expect(
      added.every(
        (person) =>
          person.profileClaimStatus === "unclaimed" &&
          person.profileVisibility === "private" &&
          person.email === null,
      ),
    ).toBe(true);
    expect(await db.select().from(schema.messages)).toHaveLength(0);
    expect(await db.select().from(schema.orders)).toHaveLength(0);

    // Places given again keep the names and everyone's place, and a player
    // can be moved between two imported teams.
    await reconcileDivisionSelection({ ...context, divisionId, force: true });
    const other = view.teams.find((team) => team.name === "Team 9")!;
    await moveTeamPlayer(context, {
      divisionId,
      personId: palms.roster[2]!.personId!,
      fromTeamEntryId: palms.id,
      toTeamEntryId: other.id,
    });
    const after = await detail();
    expect(
      after.teams.every((team) => team.selectionStatus === "confirmed"),
    ).toBe(true);
    expect(
      after.teams.find((team) => team.id === other.id)!.roster,
    ).toHaveLength(6);
  });

  it("writes nothing when anything on the list is refused", async () => {
    const people = (await db.select().from(schema.people)).length;
    const attempt = (
      teams: Parameters<typeof importTeamList>[1]["teams"],
      words: RegExp,
    ) =>
      expect(
        importTeamList(context, { divisionId, teams, payment: "free" }),
      ).rejects.toThrow(words);
    await attempt(
      Array.from({ length: 17 }, (_, index) => teamOf(`T${index}`)),
      /room for 16 more teams/,
    );
    await attempt([teamOf("Same"), teamOf("same ")], /already a team called/);
    const twice = { name: "Mo Ito" };
    await attempt(
      [
        { name: "One", players: [twice] },
        { name: "Two", players: [twice] },
      ],
      /on two teams/,
    );
    await attempt(
      [
        {
          name: "One",
          players: [
            { name: "Ana", personId: ana },
            { name: "Ana", personId: ana },
          ],
        },
      ],
      /same person is on two teams/,
    );
    await attempt(
      [{ name: "One", players: [{ name: "Cy Lund", personId: hidden }] }],
      /can't be added/,
    );
    expect(await db.select().from(schema.people)).toHaveLength(people);

    // Two people who share a name are fine once the organizer says so.
    await importTeamList(context, {
      divisionId,
      teams: [
        { name: "One", players: [twice] },
        { name: "Two", players: [{ ...twice, separate: true }] },
      ],
      payment: "free",
    });
    await attempt([teamOf("One")], /already a team called One/);
    await attempt(
      [
        {
          name: "Three",
          players: [
            {
              name: "Someone",
              personId: (await detail()).teams[0]!.roster[0]!.personId!,
            },
          ],
        },
      ],
      /already in this event/,
    );
  });
});
