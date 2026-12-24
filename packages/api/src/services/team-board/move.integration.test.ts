/**
 * Moving players between teams, against every real migration in in-memory
 * Postgres: payments travel with the player who paid, a captain hands over,
 * a payment landing at the same moment is never lost, and what cannot be
 * moved is refused with nothing written.
 */
import * as schema from "@duna/db/schema";
import { eq, inArray } from "drizzle-orm";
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
import { reconcileTeamEntryPayment } from "../../checkout";
import {
  loadOperatorDivisionDetail,
  reconcileDivisionSelection,
} from "../../event-operations-service";
import { live, playerName, seedTournament } from "../live/live.test-support";
import { moveTeamPlayer, type MoveTeamPlayerInput } from "./move";
import type { RosterSlot } from "./plan";
import { renameTeam } from "./rename";

vi.setConfig({ testTimeout: 90_000, hookTimeout: 180_000 });

const { pg, db } = createCatalogTestDatabase();
state.db = db;

const context = {
  actor: { ...testActor(live.owner, live.org), scopes: ["*"] },
  organizationId: live.org,
  now: live.now,
  requestId: "move-test",
};
const person = (seed: number, index: 0 | 1) => live.player("open", seed, index);
const name = (seed: number, index: 0 | 1) =>
  playerName("open", seed, index).display;

/** Extra people with no registration of their own. */
const extra = (n: number) =>
  `f9000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

interface Seed {
  readonly seed: number;
  readonly mode?: "self" | "team";
  readonly size?: number;
  readonly captainOrder?: string;
  readonly captain?: "order" | "complimentary" | "unpaid";
  readonly slots: readonly RosterSlot[];
  readonly status?: string;
  readonly teamName?: string;
  readonly positions?: Record<string, string>;
}

const entryIds = new Map<number, string>();
let orderNumber = 0;

async function order(status: "paid" | "pending" = "paid"): Promise<string> {
  orderNumber += 1;
  const id = `99000000-0000-4000-8000-${String(orderNumber).padStart(12, "0")}`;
  await db.insert(schema.orders).values({
    id,
    organizationId: live.org,
    buyerPersonId: live.owner,
    status,
    currency: "USD",
    subtotalMinor: 8000,
    totalMinor: 8000,
    idempotencyKey: `order-${orderNumber}`,
  });
  return id;
}

/**
 * Builds a team from its captain (whose registration exists) and slots. The
 * fixture gives teammates their own registration too; `alone` drops it.
 */
async function team(input: Seed, alone = true): Promise<string> {
  if (alone) {
    await db
      .delete(schema.registrations)
      .where(eq(schema.registrations.personId, person(input.seed, 1)));
  }
  const captain = person(input.seed, 0);
  const treatment = input.captain ?? "order";
  const orderId = treatment === "order" ? await order() : undefined;
  const [registration] = await db
    .update(schema.registrations)
    .set({
      orderId,
      eligibilityDecision:
        treatment === "complimentary"
          ? { paymentTreatment: "complimentary" }
          : treatment === "unpaid"
            ? { paymentTreatment: "to-be-paid" }
            : {},
    })
    .where(eq(schema.registrations.personId, captain))
    .returning();
  const [entry] = await db
    .insert(schema.teamEntries)
    .values({
      registrationId: registration!.id,
      teamId: live.team("open", input.seed),
      payingPersonId: captain,
      expectedTeamSize: input.size ?? 4,
      paymentMode: input.mode ?? "self",
      roster: input.slots,
      status: input.status ?? "ready",
      teamName: input.teamName,
      positions: input.positions ?? {},
      seed: input.seed,
      selectionStatus: "confirmed",
      selectionLocked: true,
      claimToken: `claim-${input.seed}`,
      claimExpiresAt: new Date(live.now.getTime() + 86_400_000),
    })
    .returning();
  entryIds.set(input.seed, entry!.id);
  return entry!.id;
}

const paid = (n: number, orderId?: string): RosterSlot => ({
  personId: extra(n),
  displayName: `Extra ${n}`,
  status: "claimed",
  paidAt: "2026-12-01T00:00:00.000Z",
  ...(orderId ? { orderId } : {}),
});
const unpaid = (n: number, orderId?: string): RosterSlot => ({
  personId: extra(n),
  displayName: `Extra ${n}`,
  status: "claimed",
  ...(orderId ? { orderId } : {}),
});

const move = (input: Omit<MoveTeamPlayerInput, "divisionId">) =>
  moveTeamPlayer(context, { divisionId: live.open, ...input });

async function board() {
  const detail = await loadOperatorDivisionDetail({
    organizationId: live.org,
    divisionId: live.open,
  });
  return (seed: number) =>
    detail.teams.find((entry) => entry.id === entryIds.get(seed))!;
}
const members = async (seed: number) =>
  (
    await db
      .select()
      .from(schema.teamMembers)
      .where(eq(schema.teamMembers.teamId, live.team("open", seed)))
  )
    .map((row) => `${row.personId}:${row.role}`)
    .sort();
const drawName = async (seed: number) => {
  const [row] = await db
    .select()
    .from(schema.brackets)
    .where(eq(schema.brackets.id, live.openBracket));
  return (row!.structure.teams as { id: string; name: string }[]).find(
    (entry) => entry.id === live.team("open", seed),
  )!.name;
};

beforeAll(() => applyAllMigrations(pg), 180_000);
afterAll(() => pg.close());

beforeEach(async () => {
  entryIds.clear();
  orderNumber = 0;
  await seedTournament(pg, db);
  await db.insert(schema.people).values(
    Array.from({ length: 24 }, (_, index) => ({
      id: extra(index + 1),
      displayName: `Extra ${index + 1}`,
      handle: `extra-${index + 1}`,
      ageBand: "adult",
    })),
  );
});

describe("moving a player", () => {
  it("moves them with their payment, position and place in the draw", async () => {
    const theirs = await order();
    await team({
      seed: 1,
      slots: [paid(1, theirs), paid(2), paid(3)],
      positions: { [extra(1)]: "Setter" },
    });
    await team({ seed: 2, slots: [paid(4), paid(5)], status: "assembling" });
    const result = await move({
      personId: extra(1),
      fromTeamEntryId: entryIds.get(1)!,
      toTeamEntryId: entryIds.get(2)!,
    });
    expect(result.teams.map((entry) => entry.players)).toEqual([3, 4]);
    expect(result.teams.every((entry) => !entry.captainChanged)).toBe(true);

    const at = await board();
    const moved = at(2).roster.find((slot) => slot.personId === extra(1))!;
    expect(moved).toMatchObject({
      paid: true,
      orderId: theirs,
      position: "Setter",
    });
    expect(at(2).status).toBe("ready");
    // The team left short keeps its place.
    expect(at(1).status).toBe("ready");
    expect(at(1).roster.map((slot) => slot.personId)).not.toContain(extra(1));
    expect(await members(2)).toContain(`${extra(1)}:player`);
    expect(await members(1)).not.toContain(`${extra(1)}:player`);
    // Team 1 is named after its first two players: now Extra 2.
    expect(at(1).name).toBe(`${name(1, 0)} / Extra 2`);
    expect(await drawName(1)).toBe(`${name(1, 0)} / Extra 2`);
    const audit = await db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.action, "tournament.team_player_moved"));
    expect(audit).toHaveLength(1);
    expect(await db.select().from(schema.messages)).toHaveLength(0);
  });

  it("keeps the organizer's team name", async () => {
    await team({ seed: 1, slots: [paid(1), paid(2)], teamName: "Twin Palms" });
    await team({ seed: 2, slots: [paid(4)] });
    await move({
      personId: person(1, 0),
      fromTeamEntryId: entryIds.get(1)!,
      toTeamEntryId: entryIds.get(2)!,
    });
    expect((await board())(1).name).toBe("Twin Palms");
    expect(await drawName(1)).toBe("Twin Palms");
  });

  it("hands the captaincy over with both payments, and undo restores it", async () => {
    const theirs = await order();
    await team({ seed: 1, slots: [paid(1, theirs), paid(2)] });
    await team({ seed: 2, slots: [paid(4)] });
    const before = await db.select().from(schema.registrations);
    const captainOrder = before.find(
      (row) => row.personId === person(1, 0),
    )!.orderId!;
    const result = await move({
      personId: person(1, 0),
      fromTeamEntryId: entryIds.get(1)!,
      toTeamEntryId: entryIds.get(2)!,
    });
    expect(result.teams[0]).toMatchObject({
      captainId: extra(1),
      captainChanged: true,
    });
    let at = await board();
    expect(at(1).roster[0]).toMatchObject({
      personId: extra(1),
      status: "captain",
      paid: true,
      orderId: theirs,
    });
    expect(
      at(2).roster.find((slot) => slot.personId === person(1, 0)),
    ).toMatchObject({ paid: true, orderId: captainOrder });

    await move({
      personId: person(1, 0),
      fromTeamEntryId: entryIds.get(2)!,
      toTeamEntryId: entryIds.get(1)!,
      toCaptainId: person(1, 0),
    });
    at = await board();
    expect(at(1).roster[0]).toMatchObject({
      personId: person(1, 0),
      paid: true,
      orderId: captainOrder,
    });
    expect(
      at(1).roster.find((slot) => slot.personId === extra(1)),
    ).toMatchObject({ paid: true, orderId: theirs });
  });

  it("stands the team on a teammate's own registration when they have one", async () => {
    const own = await order();
    await team(
      {
        seed: 1,
        slots: [
          {
            personId: person(1, 1),
            displayName: name(1, 1),
            status: "claimed",
            paidAt: "2026-12-01T00:00:00.000Z",
            orderId: own,
          },
        ],
      },
      false,
    );
    await db
      .update(schema.registrations)
      .set({ orderId: own })
      .where(eq(schema.registrations.personId, person(1, 1)));
    await team({ seed: 2, slots: [paid(4)] });
    await move({
      personId: person(1, 0),
      fromTeamEntryId: entryIds.get(1)!,
      toTeamEntryId: entryIds.get(2)!,
    });
    const at = await board();
    expect(at(1).roster).toHaveLength(1);
    expect(at(1).roster[0]).toMatchObject({
      personId: person(1, 1),
      paid: true,
      orderId: own,
    });
    // Nobody lost their registration.
    const rows = await db
      .select()
      .from(schema.registrations)
      .where(
        inArray(schema.registrations.personId, [person(1, 0), person(1, 1)]),
      );
    expect(rows).toHaveLength(2);
  });

  it("never lets an unpaid captaincy read as paid", async () => {
    await team({ seed: 1, slots: [unpaid(1), paid(2)] });
    await team({ seed: 2, slots: [paid(4)] });
    await move({
      personId: person(1, 0),
      fromTeamEntryId: entryIds.get(1)!,
      toTeamEntryId: entryIds.get(2)!,
      fromCaptainId: extra(1),
    });
    const at = await board();
    expect(at(1).roster[0]).toMatchObject({ personId: extra(1), paid: false });
  });

  it("covers a player leaving a team paid as one, whose payment stays", async () => {
    const shared = await order();
    await team({ seed: 1, mode: "team", slots: [paid(1), paid(2)] });
    await db
      .update(schema.registrations)
      .set({ orderId: shared })
      .where(eq(schema.registrations.personId, person(1, 0)));
    await db
      .update(schema.teamEntries)
      .set({ roster: [paid(1, shared), paid(2, shared)] })
      .where(eq(schema.teamEntries.id, entryIds.get(1)!));
    await team({ seed: 2, slots: [paid(4)] });
    await move({
      personId: extra(1),
      fromTeamEntryId: entryIds.get(1)!,
      toTeamEntryId: entryIds.get(2)!,
    });
    const at = await board();
    const moved = at(2).roster.find((slot) => slot.personId === extra(1))!;
    expect(moved.paid).toBe(true);
    expect(moved.orderId).toBeUndefined();
    expect(at(1).roster[0]).toMatchObject({ orderId: shared, paid: true });
  });
});

describe("swapping two players", () => {
  it("swaps on full teams, captains included", async () => {
    await team({ seed: 1, size: 2, slots: [paid(1)] });
    await team({ seed: 2, size: 2, slots: [paid(4)] });
    await move({
      personId: person(1, 0),
      fromTeamEntryId: entryIds.get(1)!,
      toTeamEntryId: entryIds.get(2)!,
      swapWithPersonId: person(2, 0),
    });
    let at = await board();
    expect(at(1).roster.map((slot) => slot.personId)).toEqual([
      extra(1),
      person(2, 0),
    ]);
    expect(at(2).roster.map((slot) => slot.personId)).toEqual([
      extra(4),
      person(1, 0),
    ]);
    expect(at(1).roster.every((slot) => slot.paid)).toBe(true);
    // Undo: the other way round, with the captains as they were.
    await move({
      personId: person(2, 0),
      fromTeamEntryId: entryIds.get(1)!,
      toTeamEntryId: entryIds.get(2)!,
      swapWithPersonId: person(1, 0),
      fromCaptainId: person(1, 0),
      toCaptainId: person(2, 0),
    });
    at = await board();
    expect(at(1).roster.map((slot) => slot.personId)).toEqual([
      person(1, 0),
      extra(1),
    ]);
    expect(at(2).roster.map((slot) => slot.personId)).toEqual([
      person(2, 0),
      extra(4),
    ]);
    expect(await members(1)).toEqual(
      [`${person(1, 0)}:captain`, `${extra(1)}:player`].sort(),
    );
  });
});

describe("what is refused, with nothing written", () => {
  const snapshot = async () => ({
    entries: await db.select().from(schema.teamEntries),
    registrations: await db.select().from(schema.registrations),
    members: await db.select().from(schema.teamMembers),
  });
  async function refused(
    input: Omit<MoveTeamPlayerInput, "divisionId">,
    words: RegExp,
  ) {
    const before = await snapshot();
    await expect(move(input)).rejects.toThrow(words);
    expect(await snapshot()).toEqual(before);
  }

  it("a full pair, the only player, a stale board and another club", async () => {
    await team({ seed: 1, size: 2, slots: [paid(1)] });
    await team({ seed: 2, size: 2, slots: [paid(4)] });
    await team({ seed: 3, size: 2, slots: [] });
    const [one, two, three] = [1, 2, 3].map((seed) => entryIds.get(seed)!);
    await refused(
      { personId: extra(1), fromTeamEntryId: one!, toTeamEntryId: two! },
      /is full/,
    );
    await refused(
      { personId: person(3, 0), fromTeamEntryId: three!, toTeamEntryId: two! },
      /only player/,
    );
    await refused(
      { personId: extra(9), fromTeamEntryId: one!, toTeamEntryId: three! },
      /changed while you were looking/,
    );
    await expect(
      moveTeamPlayer(
        { ...context, organizationId: live.otherOrg },
        {
          divisionId: live.open,
          personId: extra(1),
          fromTeamEntryId: one!,
          toTeamEntryId: three!,
        },
      ),
    ).rejects.toThrow(/was not found/);
  });

  it("a team that has started a match", async () => {
    await team({ seed: 1, slots: [paid(1)] });
    await team({ seed: 2, slots: [paid(4)] });
    await db
      .update(schema.matches)
      .set({ status: "live", startedAt: live.now })
      .where(eq(schema.matches.teamAId, live.team("open", 2)));
    await refused(
      {
        personId: extra(1),
        fromTeamEntryId: entryIds.get(1)!,
        toTeamEntryId: entryIds.get(2)!,
      },
      /already started a match/,
    );
  });

  it("a player whose payment is going through", async () => {
    await team({ seed: 1, slots: [unpaid(1, await order("pending"))] });
    await team({ seed: 2, slots: [paid(4)] });
    await refused(
      {
        personId: extra(1),
        fromTeamEntryId: entryIds.get(1)!,
        toTeamEntryId: entryIds.get(2)!,
      },
      /paying right now/,
    );
  });

  it("an unpaid player joining a team paid as one", async () => {
    await team({ seed: 1, slots: [unpaid(1)] });
    await team({ seed: 2, mode: "team", slots: [paid(4)] });
    await refused(
      {
        personId: extra(1),
        fromTeamEntryId: entryIds.get(1)!,
        toTeamEntryId: entryIds.get(2)!,
      },
      /hasn't paid/,
    );
  });
});

describe("at the same moment as something else", () => {
  it("a payment for a teammate lands on the moved roster", async () => {
    const pending = await order("pending");
    await team({
      seed: 1,
      slots: [paid(1), unpaid(2, pending)],
      status: "assembling",
    });
    await team({ seed: 2, slots: [paid(4)] });
    // The webhook reads the team, then the organizer moves someone else.
    const original = db.update.bind(db);
    let moved = false;
    const spy = vi.spyOn(db, "update").mockImplementation(((
      table: Parameters<typeof db.update>[0],
    ) => {
      if (table !== schema.teamEntries || moved) return original(table);
      moved = true;
      const builder = original(table);
      return {
        set: (values: never) => {
          const update = builder.set(values);
          return {
            where: (condition: never) => ({
              returning: async (fields: never) => {
                spy.mockRestore();
                await move({
                  personId: extra(1),
                  fromTeamEntryId: entryIds.get(1)!,
                  toTeamEntryId: entryIds.get(2)!,
                });
                return update.where(condition).returning(fields);
              },
            }),
          };
        },
      };
    }) as never);
    await reconcileTeamEntryPayment(pending, live.now);
    expect(moved).toBe(true);
    const at = await board();
    expect(at(1).roster.map((slot) => slot.personId)).toEqual([
      person(1, 0),
      extra(2),
    ]);
    expect(at(1).roster[1]!.paid).toBe(true);
    expect(at(2).roster.map((slot) => slot.personId)).toContain(extra(1));
  });

  it("giving places afterwards keeps the players where they were put", async () => {
    await team({ seed: 1, slots: [paid(1), paid(2), paid(3)] });
    await team({ seed: 2, slots: [paid(4), paid(5)] });
    await move({
      personId: extra(1),
      fromTeamEntryId: entryIds.get(1)!,
      toTeamEntryId: entryIds.get(2)!,
    });
    await reconcileDivisionSelection({
      ...context,
      divisionId: live.open,
      force: true,
    });
    expect(await members(2)).toContain(`${extra(1)}:player`);
    expect(await members(1)).not.toContain(`${extra(1)}:player`);
  });
});

describe("naming a team", () => {
  const rename = (
    seed: number,
    name: string | null,
    previousName: string | null = null,
    on: typeof context = context,
  ) =>
    renameTeam(on, {
      divisionId: live.open,
      teamEntryId: entryIds.get(seed)!,
      name,
      previousName,
    });
  const teamRow = async (seed: number) =>
    (
      await db
        .select()
        .from(schema.teams)
        .where(eq(schema.teams.id, live.team("open", seed)))
    )[0]!.name;

  it("changes it everywhere, survives a move, and gives the players back", async () => {
    await team({ seed: 1, slots: [paid(1), paid(2)] });
    await team({ seed: 2, slots: [paid(4)] });
    const players = (await board())(1).name;
    await rename(1, "Twin Palms");
    expect((await board())(1)).toMatchObject({
      name: "Twin Palms",
      ownName: "Twin Palms",
    });
    expect(await drawName(1)).toBe("Twin Palms");
    expect(await teamRow(1)).toBe("Twin Palms");
    await move({
      personId: extra(2),
      fromTeamEntryId: entryIds.get(1)!,
      toTeamEntryId: entryIds.get(2)!,
    });
    expect((await board())(1).name).toBe("Twin Palms");
    expect(await rename(1, null, "Twin Palms")).toMatchObject({
      name: players,
    });
    expect((await board())(1).ownName).toBeUndefined();
    expect(await drawName(1)).toBe(players);
    expect(await teamRow(1)).toBe(players);
    const audit = await db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.action, "tournament.team_renamed"));
    expect(audit).toHaveLength(2);
    expect(await db.select().from(schema.messages)).toHaveLength(0);
  });

  it("is allowed while the team is playing", async () => {
    await team({ seed: 1, slots: [paid(1)] });
    await db
      .update(schema.matches)
      .set({ status: "live", startedAt: live.now })
      .where(eq(schema.matches.teamAId, live.team("open", 1)));
    await rename(1, "Twin Palms");
    expect(await drawName(1)).toBe("Twin Palms");
  });

  it("refuses a taken name, a stale screen, another club and a finished event", async () => {
    await team({ seed: 1, slots: [paid(1)], teamName: "Twin Palms" });
    await team({ seed: 2, slots: [paid(4)] });
    await expect(rename(2, "twin palms")).rejects.toThrow(/already a team/);
    await expect(rename(1, "Sand Dogs")).rejects.toThrow(/Someone else/);
    await expect(
      rename(2, "Sand Dogs", null, {
        ...context,
        organizationId: extra(24),
      }),
    ).rejects.toThrow(/was not found/);
    await db.update(schema.sessions).set({ status: "completed" });
    await expect(rename(2, "Sand Dogs")).rejects.toThrow(/is over/);
    expect((await board())(1).name).toBe("Twin Palms");
    expect((await board())(2).ownName).toBeUndefined();
  });
});
