/**
 * LIVE-API-2, item 5: prize money (advanced, adult divisions only), against
 * every real migration in in-memory Postgres.
 *
 * - per division: none, a fixed amount per place, or a percentage of the
 *   division's collected entry fees with a percentage per place;
 * - refused on the server for a junior division and a juniors event;
 * - integer cents, largest remainder: the parts always add up to the pool;
 * - the prize table and the total pool are public; the club's fee totals
 *   and the awards reach `payments:read` only (a test per role);
 * - after `confirmResults`: awards per placing, split between the players,
 *   marked paid by hand. No money moves, and nothing here can move it.
 */
import { readFileSync } from "node:fs";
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

import {
  applyAllMigrations,
  createCatalogTestDatabase,
} from "../../catalog-booking.test-support";
import type { ApiActor } from "../../context";
import {
  loadPublicEventTeamPredictionDefinitions,
  loadPublicMatchPredictionDefinition,
} from "../../prediction-market";
import {
  callerFor,
  key,
  kit,
  moneyKeys,
  staffActor,
  stubPush,
} from "./live-event.test-support";
import { live, seedOpenPayments, seedTournament } from "./live.test-support";

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

const { pg, db } = createCatalogTestDatabase();
state.db = db;
const { now } = live;
const t = kit(pg);
const later = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
const api = (actor?: ApiActor, at = now) => callerFor(actor, at);
const director = (at = now) =>
  api(staffActor(live.director, "director"), at).operator.live;
const owner = (at = now) =>
  api(staffActor(live.owner, "owner"), at).operator.live;

const FIXED = {
  mode: "fixed" as const,
  places: [
    { from: 1, to: 1, amountMinor: 50_000 },
    { from: 2, to: 2, amountMinor: 25_001 },
    { from: 3, to: 4, amountMinor: 10_000 },
  ],
};
const PERCENT = {
  mode: "percent_of_fees" as const,
  poolShareBps: 6_000,
  places: [
    { from: 1, to: 1, shareBps: 5_000 },
    { from: 2, to: 2, shareBps: 3_000 },
    { from: 3, to: 4, shareBps: 2_000 },
  ],
};

const setPrizes = (
  divisionId: string,
  prize: Parameters<
    ReturnType<typeof director>["setDivisionPrizes"]
  >[0]["prize"],
  caller = director(),
) =>
  caller.setDivisionPrizes({
    divisionId,
    prize,
    confirmed: true,
    idempotencyKey: key(),
  });

type Sets = [number, number][];
const WIN_A: Sets = [
  [21, 15],
  [21, 17],
];
const WIN_B: Sets = [
  [15, 21],
  [17, 21],
];

async function record(matchId: string, sets: Sets, at = now) {
  const result = { kind: "score" as const, sets };
  const preview = await director(at).recordMatchResultPreview({
    matchId,
    result,
  });
  return director(at).recordMatchResult({
    matchId,
    result,
    previewHash: preview.previewHash,
    reason: "Score sheet from the court",
    confirmed: true,
    idempotencyKey: key(),
  });
}

/** Plays every match of the Women's double elimination: team A always wins. */
async function playWomen() {
  for (let round = 0; round < 40; round += 1) {
    const ready = await t.rows<{ id: string }>(
      `select id from matches
        where bracket_id = $1 and status = 'scheduled'
          and team_a_id is not null and team_b_id is not null
        order by created_at limit 1`,
      [live.womenBracket],
    );
    if (!ready[0]) return;
    await record(ready[0].id, WIN_A, later(round));
  }
  throw new Error("The division did not finish.");
}

async function finishAndConfirm(at = later(200)) {
  const preview = await director(at).finishEventPreview({
    sessionId: live.session,
  });
  await director(at).finishEvent({
    sessionId: live.session,
    previewHash: preview.previewHash,
    leaveUndecided: true,
    confirmed: true,
    idempotencyKey: key(),
  });
  return confirm(new Date(at.getTime() + 60_000));
}

async function confirm(at: Date) {
  const preview = await director(at).confirmResultsPreview({
    sessionId: live.session,
  });
  return director(at).confirmResults({
    sessionId: live.session,
    previewHash: preview.previewHash,
    confirmed: true,
    idempotencyKey: key(),
  });
}

/** Rows in the tables money moves through: none may change. */
async function moneyRows() {
  const [row] = await t.rows<Record<string, number>>(
    `select (select count(*) from payouts)::int as payouts,
            (select count(*) from payout_allocations)::int as allocations,
            (select count(*) from ledger_journals)::int as journals,
            (select count(*) from payments)::int as payments,
            (select count(*) from refund_records)::int as refunds,
            (select count(*) from staff_contractor_payouts)::int as contractor_payouts,
            (select count(*) from orders)::int as orders`,
  );
  return row!;
}

beforeAll(() => applyAllMigrations(pg), 180_000);
afterAll(() => pg.close());
beforeEach(async () => {
  vi.useFakeTimers({ now, toFake: ["Date"] });
  stubPush(vi, false);
  await seedTournament(pg, db);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("5a. setting prize money", () => {
  it("sets a fixed table for an adult division and shows the total prize pool publicly", async () => {
    const set = await setPrizes(live.women, FIXED);
    expect(set).toEqual({
      divisionId: live.women,
      name: "Women",
      mode: "fixed",
      currency: "USD",
      // 500.00 + 250.01 + 2 x 100.00
      poolMinor: 95_001,
      table: [
        { from: 1, to: 1, amountMinor: 50_000 },
        { from: 2, to: 2, amountMinor: 25_001 },
        { from: 3, to: 4, amountMinor: 10_000 },
      ],
    });
    const shown = await api().public.live.prizes({ slug: live.slug });
    expect(shown).toEqual({
      divisions: [set],
      total: { poolMinor: 95_001, currency: "USD", projected: false },
    });
    // The same table again writes nothing more.
    await setPrizes(live.women, FIXED);
    expect(await t.audits("division.prize_money_changed")).toHaveLength(1);
    // Removing it.
    expect(await setPrizes(live.women, { mode: "none" })).toMatchObject({
      mode: "none",
      poolMinor: 0,
      table: [],
    });
    expect(await api().public.live.prizes({ slug: live.slug })).toEqual({
      divisions: [],
    });
  });

  it("refuses a junior division and a juniors event, on the server", async () => {
    // A junior is entered in it.
    await expect(setPrizes(live.juniors, FIXED)).rejects.toMatchObject({
      code: "FORBIDDEN",
      message:
        "Prize money is for adult divisions only: a junior is entered in this division.",
    });
    // An age cap on an otherwise adult division.
    await pg.query(
      `update divisions set settings = settings || '{"ageMaximum": 18}'::jsonb where id = $1`,
      [live.women],
    );
    await expect(setPrizes(live.women, FIXED)).rejects.toMatchObject({
      code: "FORBIDDEN",
      message:
        "Prize money is for adult divisions only: this division has an age cap or is a junior division.",
    });
    await expect(setPrizes(live.women, PERCENT)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    // An event flagged as a juniors event: no division of it.
    await pg.query(
      `insert into event_blueprints (session_id, registration_settings)
       values ($1, '{"juniors": true}'::jsonb)`,
      [live.session],
    );
    await expect(setPrizes(live.open, FIXED)).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "Prize money is not available at a juniors event.",
    });
    expect(
      await t.rows(`select count(*)::int as n from live_prize_configs`),
    ).toEqual([{ n: 0 }]);
    // Staff are told which divisions can have it, and why not.
    await pg.query(`delete from event_blueprints where session_id = $1`, [
      live.session,
    ]);
    const view = await director().prizes({ sessionId: live.session });
    expect(
      view.divisions.map((division) => [division.name, division.allowed]),
    ).toEqual([
      ["Juniors", false],
      ["Open", true],
      ["Women", false],
    ]);
    expect(view.payout).toEqual({
      available: false,
      note: "Prize money is recorded here and paid by the club. Sending it through Duna Pay is not built.",
    });
  });

  it("validates a table in whole cents, with places that follow on and percentages that add up", async () => {
    const bad = (prize: Parameters<typeof setPrizes>[1]) =>
      setPrizes(live.women, prize).catch(
        (error: { code: string; message: string }) => [
          error.code,
          error.message,
        ],
      );
    expect(
      await bad({
        mode: "fixed",
        places: [
          { from: 1, to: 1, amountMinor: 100 },
          { from: 3, to: 3, amountMinor: 100 },
        ],
      }),
    ).toEqual([
      "BAD_REQUEST",
      "Places start at 1st and follow on without a gap or an overlap.",
    ]);
    expect(
      await bad({
        mode: "percent_of_fees",
        poolShareBps: 6_000,
        places: [
          { from: 1, to: 1, shareBps: 6_000 },
          { from: 2, to: 2, shareBps: 3_000 },
        ],
      }),
    ).toEqual([
      "BAD_REQUEST",
      "The percentages for the places add up to 100%.",
    ]);
    // Half a cent is not an amount.
    await expect(
      setPrizes(live.women, {
        mode: "fixed",
        places: [{ from: 1, to: 1, amountMinor: 10.5 }],
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    // Setting prize money is a money decision: owner and director only.
    for (const [personId, role] of [
      [live.director, "manager"],
      [live.coach, "coach"],
      [live.desk, "front-desk"],
      [live.scorer, "scorekeeper"],
      [live.accountant, "accountant"],
    ] as const) {
      await expect(
        setPrizes(
          live.women,
          FIXED,
          api(staffActor(personId, role)).operator.live,
        ),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    await expect(setPrizes(live.women, FIXED, owner())).resolves.toMatchObject({
      poolMinor: 95_001,
    });
    await expect(
      setPrizes(
        live.women,
        FIXED,
        api({
          ...staffActor(live.director, "director"),
          organizationId: live.otherOrg,
        }).operator.live,
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("5b. a percentage of the entry fees", () => {
  /** Registration is open until tomorrow; fourteen captains have paid $80. */
  async function openRegistration() {
    await seedOpenPayments(db);
    await pg.query(
      `update sessions set status = 'registration-open',
              starts_at = $2, ends_at = $3 where id = $1`,
      [
        live.session,
        new Date(now.getTime() + 86_400_000),
        new Date(now.getTime() + 86_400_000 + 9 * 3_600_000),
      ],
    );
  }
  const refund = (seed: number, amountMinor: number, status = "succeeded") =>
    pg.query(
      `insert into refund_records (organization_id, order_id, disposition, amount_minor,
                                   currency, reason, status, initiated_by_person_id)
       values ($1, $2, 'original-payment', $3, 'USD', 'Test refund', $4, $5)`,
      [
        live.org,
        `99000000-0000-4000-8000-${String(seed).padStart(12, "0")}`,
        amountMinor,
        status,
        live.director,
      ],
    );
  const publicOpen = async (at = now) =>
    (await api(undefined, at).public.live.prizes({ slug: live.slug }))
      .divisions[0]!;

  it("is projected at N entries until registration closes, on the entry fee before the service fee and tax, less refunds", async () => {
    await openRegistration();
    const set = await setPrizes(live.open, PERCENT);
    // 14 paid entries x $80.00 (not the $84.00 charged) = $1,120.00; 60%.
    expect(set).toEqual({
      divisionId: live.open,
      name: "Open",
      mode: "percent_of_fees",
      currency: "USD",
      poolMinor: 67_200,
      poolShareBps: 6_000,
      basis: "projected",
      entries: 14,
      table: [
        { from: 1, to: 1, amountMinor: 33_600, shareBps: 5_000 },
        { from: 2, to: 2, amountMinor: 20_160, shareBps: 3_000 },
        { from: 3, to: 4, amountMinor: 6_720, shareBps: 2_000 },
      ],
    });
    // A refund reduces it; a refund that failed does not.
    await refund(1, 3_333);
    await refund(2, 8_000, "failed");
    const reduced = await publicOpen();
    // $1,120.00 - $33.33 = $1,086.67; 60% is $652.002: the pool is $652.00.
    expect(reduced).toMatchObject({
      poolMinor: 65_200,
      basis: "projected",
      entries: 14,
    });
    // The rows always add up to the pool, to the cent (largest remainder).
    expect(reduced.table.map((row) => row.amountMinor)).toEqual([
      32_600, 19_560, 6_520,
    ]);
    expect(32_600 + 19_560 + 2 * 6_520).toBe(65_200);
    // An entry refunded in full is no longer an entry.
    await refund(3, 8_000);
    expect(await publicOpen()).toMatchObject({
      poolMinor: 60_400,
      entries: 13,
    });
    const total = (await api().public.live.prizes({ slug: live.slug })).total;
    expect(total).toEqual({
      poolMinor: 60_400,
      currency: "USD",
      projected: true,
    });
  });

  it("is fixed when registration closes, and no longer moves", async () => {
    await openRegistration();
    await setPrizes(live.open, PERCENT);
    expect(await publicOpen()).toMatchObject({
      basis: "projected",
      poolMinor: 67_200,
    });
    // Two days on: registration closed when the event started.
    const after = new Date(now.getTime() + 2 * 86_400_000);
    const fixed = await publicOpen(after);
    expect(fixed).toMatchObject({
      basis: "fixed",
      poolMinor: 67_200,
      entries: 14,
      fixedAt: after.toISOString(),
    });
    // A refund after that does not change the published pool.
    await refund(1, 8_000);
    expect(await publicOpen(new Date(after.getTime() + 3_600_000))).toEqual(
      fixed,
    );
    expect(
      (await api(undefined, after).public.live.prizes({ slug: live.slug }))
        .total,
    ).toEqual({ poolMinor: 67_200, currency: "USD", projected: false });
    // Changing the rule works it out afresh.
    const changed = await setPrizes(
      live.open,
      { ...PERCENT, poolShareBps: 5_000 },
      director(after),
    );
    // $1,120.00 - $80.00 refunded = $1,040.00; 50%.
    expect(changed).toMatchObject({ basis: "fixed", poolMinor: 52_000 });
  });

  it("shows the club's fee totals to roles with payments:read only; the pool is public", async () => {
    await openRegistration();
    await setPrizes(live.open, PERCENT);
    await refund(1, 2_000);
    const feesOf = async (
      personId: string,
      role: Parameters<typeof staffActor>[1],
    ) => {
      const view = await api(staffActor(personId, role)).operator.live.prizes({
        sessionId: live.session,
      });
      const open = view.divisions.find((division) => division.name === "Open")!;
      return { view, open };
    };
    // Owner, director, manager and accountant: the totals behind the pool.
    for (const [personId, role] of [
      [live.owner, "owner"],
      [live.director, "director"],
      [live.director, "manager"],
      [live.accountant, "accountant"],
    ] as const) {
      const { view, open } = await feesOf(personId, role);
      expect(open.fees, role).toEqual({
        entries: 14,
        collectedMinor: 112_000,
        refundedMinor: 2_000,
        basisMinor: 110_000,
      });
      expect(view.awards, role).toEqual([]);
    }
    // Coach, front desk and scorekeeper: the published numbers, and no fee
    // total at all (absent, never zero).
    for (const [personId, role] of [
      [live.coach, "coach"],
      [live.desk, "front-desk"],
      [live.scorer, "scorekeeper"],
    ] as const) {
      const { view, open } = await feesOf(personId, role);
      expect(open, role).toMatchObject({ poolMinor: 66_000, entries: 14 });
      expect(open, role).not.toHaveProperty("fees");
      expect(view, role).not.toHaveProperty("awards");
      const text = JSON.stringify(view);
      for (const field of ["collectedMinor", "refundedMinor", "basisMinor"])
        expect(text, role).not.toContain(field);
      expect(text, role).not.toContain("112000");
    }
    // The public answer: the pool and the table, and nothing of the fees.
    const shown = await api().public.live.prizes({ slug: live.slug });
    expect(shown.divisions[0]).toMatchObject({ poolMinor: 66_000 });
    expect(JSON.stringify(shown)).not.toMatch(
      /collectedMinor|refundedMinor|basisMinor|112000|110000/,
    );
    expect(moneyKeys(shown).sort()).toEqual([
      "amountMinor",
      "currency",
      "poolMinor",
    ]);
  });
});

describe("5c. prize awards", () => {
  const awards = () =>
    t.rows<{
      id: string;
      team_id: string;
      place: number;
      amount_minor: number;
      status: string;
      results_version: number;
      paid_before_correction: boolean;
      split: { personId: string; amountMinor: number }[];
    }>(
      `select id, team_id, place, amount_minor, status, results_version,
              paid_before_correction, split
         from live_prize_awards order by results_version, place, amount_minor desc`,
    );

  it("records what each placing is owed, split between the players, and moves no money", async () => {
    await setPrizes(live.women, FIXED);
    await playWomen();
    const before = await moneyRows();
    const confirmed = await finishAndConfirm();
    expect(confirmed).toMatchObject({ prizeAwards: 4, prizeAwardsToReview: 0 });
    const rows = await awards();
    expect(
      rows.map((row) => [row.place, row.amount_minor, row.status]),
    ).toEqual([
      [1, 50_000, "owed"],
      [2, 25_001, "owed"],
      [3, 10_000, "owed"],
      [4, 10_000, "owed"],
    ]);
    // Split equally between the team's two players; the odd cent to one.
    expect(rows[0]!.split.map((share) => share.amountMinor)).toEqual([
      25_000, 25_000,
    ]);
    expect(rows[1]!.split.map((share) => share.amountMinor)).toEqual([
      12_501, 12_500,
    ]);
    for (const row of rows) {
      expect(row.split.reduce((sum, share) => sum + share.amountMinor, 0)).toBe(
        row.amount_minor,
      );
    }
    // Awards never exceed the published pool.
    expect(rows.reduce((sum, row) => sum + row.amount_minor, 0)).toBe(95_001);
    // No money moved: not a payout, a transfer, a payment or a ledger entry.
    expect(await moneyRows()).toEqual(before);
    // Staff with payments:read see the awards; a coach does not.
    const view = await director(later(300)).prizes({ sessionId: live.session });
    expect(view.resultsConfirmed).toBe(true);
    expect(
      view.awards!.map((award) => [
        award.place,
        award.amountMinor,
        award.status,
      ]),
    ).toEqual([
      [1, 50_000, "owed"],
      [2, 25_001, "owed"],
      [3, 10_000, "owed"],
      [4, 10_000, "owed"],
    ]);
    expect(view.awards![0]!.split).toHaveLength(2);
    const coach = await api(
      staffActor(live.coach, "coach"),
      later(300),
    ).operator.live.prizes({ sessionId: live.session });
    expect(coach).not.toHaveProperty("awards");
    // The public reads carry no award and no name of who is owed what.
    const shown = await api(undefined, later(300)).public.live.prizes({
      slug: live.slug,
    });
    expect(JSON.stringify(shown)).not.toContain("split");
  });

  it("marks an award paid by hand, with who, when and how, and lets the club edit the split", async () => {
    await setPrizes(live.women, FIXED);
    await playWomen();
    await finishAndConfirm();
    const before = await moneyRows();
    const [first, second] = await awards();
    const mark = {
      awardId: first!.id,
      paid: true,
      how: "Cash at the event",
      confirmed: true as const,
      idempotencyKey: key(),
    };
    const paid = await director(later(310)).markPrizeAward(mark);
    expect(paid).toEqual({
      awardId: first!.id,
      status: "marked_paid",
      moneyMoved: false,
    });
    expect(await director(later(310)).markPrizeAward(mark)).toEqual(paid);
    expect(
      await t.rows(
        `select status, marked_paid_by_person_id, marked_paid_at, paid_how
           from live_prize_awards where id = $1`,
        [first!.id],
      ),
    ).toEqual([
      {
        status: "marked_paid",
        marked_paid_by_person_id: live.director,
        marked_paid_at: later(310),
        paid_how: "Cash at the event",
      },
    ]);
    expect(await t.audits("prize_award.marked_paid")).toMatchObject([
      {
        entity_id: first!.id,
        actor_person_id: live.director,
        reason:
          "A person recorded that this prize was paid. Duna moved no money.",
      },
    ]);
    const view = await director(later(311)).prizes({ sessionId: live.session });
    expect(view.awards![0]).toMatchObject({
      status: "marked_paid",
      markedPaid: {
        at: later(310).toISOString(),
        how: "Cash at the event",
      },
    });
    // The split of an award still owed can be edited: it must add up exactly.
    const [one, two] = second!.split;
    const edit = (split: { personId: string; amountMinor: number }[]) =>
      director(later(312)).editPrizeSplit({
        awardId: second!.id,
        split,
        confirmed: true,
        idempotencyKey: key(),
      });
    await expect(
      edit([
        { personId: one!.personId, amountMinor: 20_000 },
        { personId: two!.personId, amountMinor: 5_000 },
      ]),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "The players' amounts must add up to the award exactly.",
    });
    await expect(
      edit([{ personId: live.spectator, amountMinor: 25_001 }]),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(
      await edit([
        { personId: one!.personId, amountMinor: 25_001 },
        { personId: two!.personId, amountMinor: 0 },
      ]),
    ).toMatchObject({ awardId: second!.id });
    expect(
      (await director(later(313)).prizes({ sessionId: live.session }))
        .awards![1],
    ).toMatchObject({ splitEdited: true });
    // A paid award's split is not edited; the mark can be taken back.
    await expect(
      director(later(314)).editPrizeSplit({
        awardId: first!.id,
        split: first!.split,
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(
      await director(later(315)).markPrizeAward({
        awardId: first!.id,
        paid: false,
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).toMatchObject({ status: "owed", moneyMoved: false });
    // Only the people who handle money mark awards.
    for (const [personId, role] of [
      [live.director, "manager"],
      [live.coach, "coach"],
      [live.desk, "front-desk"],
    ] as const) {
      await expect(
        api(staffActor(personId, role)).operator.live.markPrizeAward({
          ...mark,
          idempotencyKey: key(),
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    expect(await moneyRows()).toEqual(before);
  });

  it("recomputes the awards after a correction, and flags one already marked paid", async () => {
    await setPrizes(live.women, FIXED);
    await playWomen();
    await finishAndConfirm();
    const first = (await awards())[0]!;
    const second = (await awards())[1]!;
    await director(later(310)).markPrizeAward({
      awardId: first.id,
      paid: true,
      how: "Cash at the event",
      confirmed: true,
      idempotencyKey: key(),
    });
    // The final was entered the wrong way round. The owner reopens.
    await owner(later(320)).reopenResults({
      sessionId: live.session,
      reason: "The final was entered the wrong way round",
      resumePlay: false,
      confirmed: true,
      idempotencyKey: key(),
    });
    const [final] = await t.rows<{ id: string; team_a_id: string }>(
      `select id, team_a_id from matches
        where bracket_id = $1 and status = 'complete' and format->>'bracket' = 'final'
        order by (format->>'round')::int desc limit 1`,
      [live.womenBracket],
    );
    const result = { kind: "score" as const, sets: WIN_B };
    const preview = await director(later(321)).correctMatchResultPreview({
      matchId: final!.id,
      result,
    });
    await director(later(321)).correctMatchResult({
      matchId: final!.id,
      result,
      choices: [],
      previewHash: preview.previewHash,
      reason: "The final was entered the wrong way round",
      confirmed: true,
      idempotencyKey: key(),
    });
    // True double elimination: the team from the contenders' side won the
    // first final after all, so the deciding final is played. It wins that too.
    const [decider] = await t.rows<{ id: string; team_a_id: string }>(
      `select id, team_a_id from matches
        where bracket_id = $1 and status = 'scheduled'
          and team_a_id is not null and team_b_id is not null`,
      [live.womenBracket],
    );
    await record(
      decider!.id,
      decider!.team_a_id === second.team_id ? WIN_A : WIN_B,
      later(325),
    );
    const again = await confirm(later(330));
    expect(again).toMatchObject({
      version: 2,
      prizeAwards: 4,
      prizeAwardsToReview: 1,
    });
    const rows = await awards();
    const current = rows.filter((row) => row.results_version === 2);
    // The two finalists swap places.
    expect(
      current.map((row) => [row.place, row.amount_minor, row.team_id]),
    ).toEqual([
      [1, 50_000, second.team_id],
      [2, 25_001, first.team_id],
      [3, 10_000, rows[2]!.team_id],
      [4, 10_000, rows[3]!.team_id],
    ]);
    // The team that was paid $500.00 is now owed $250.01: flagged for a person.
    expect(
      current.map((row) => [row.status, row.paid_before_correction]),
    ).toEqual([
      ["owed", false],
      ["marked_paid", true],
      ["owed", false],
      ["owed", false],
    ]);
    // The earlier confirmation's awards no longer stand.
    expect(
      rows
        .filter((row) => row.results_version === 1)
        .every((row) => row.status === "void"),
    ).toBe(true);
    const view = await director(later(331)).prizes({ sessionId: live.session });
    expect(
      view.awards!.filter((award) => award.paidBeforeCorrection),
    ).toMatchObject([{ place: 2, amountMinor: 25_001, status: "marked_paid" }]);
    // A void award cannot be marked.
    await expect(
      director(later(332)).markPrizeAward({
        awardId: first.id,
        paid: false,
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    // Confirmed again: prize money is locked until the results are reopened.
    await expect(setPrizes(live.women, { mode: "none" })).rejects.toMatchObject(
      {
        code: "PRECONDITION_FAILED",
      },
    );
  });

  it("F18: the owner reopens results to fix the final; meanwhile the desk cannot pay the old champion from the list", async () => {
    await setPrizes(live.women, FIXED);
    await playWomen();
    await finishAndConfirm();
    const champion = (await awards())[0]!;
    await owner(later(320)).reopenResults({
      sessionId: live.session,
      reason: "The final was entered the wrong way round",
      resumePlay: false,
      confirmed: true,
      idempotencyKey: key(),
    });
    // The list shows the standing awards on hold, not owed.
    const view = await director(later(321)).prizes({ sessionId: live.session });
    expect(
      view.awards!.every((award) => award.status === "owed" && award.onHold),
    ).toBe(true);
    const pay = (at: Date) =>
      director(at).markPrizeAward({
        awardId: champion.id,
        paid: true,
        how: "Cash at the event",
        confirmed: true,
        idempotencyKey: key(),
      });
    await expect(pay(later(322))).rejects.toMatchObject({
      code: "CONFLICT",
      message:
        "This award is on hold: the results were reopened. Confirm the results again before marking it paid.",
    });
    // Refused again on a repeat; nothing was written or audited.
    await expect(pay(later(322))).rejects.toMatchObject({ code: "CONFLICT" });
    expect((await awards()).map((row) => row.status)).toEqual([
      "owed",
      "owed",
      "owed",
      "owed",
    ]);
    expect(await t.audits("prize_award.marked_paid")).toHaveLength(0);
    // Confirmed again: the old version's awards no longer stand and cannot
    // be paid; the new version's can.
    await confirm(later(330));
    await expect(pay(later(331))).rejects.toMatchObject({ code: "CONFLICT" });
    const fresh = (await awards()).find(
      (row) => row.results_version === 2 && row.place === 1,
    )!;
    expect(
      await director(later(332)).markPrizeAward({
        awardId: fresh.id,
        paid: true,
        how: "Cash at the event",
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).toMatchObject({ awardId: fresh.id, status: "marked_paid" });
    const after = await director(later(333)).prizes({
      sessionId: live.session,
    });
    expect(after.awards!.some((award) => award.onHold)).toBe(false);
  });

  it("never awards prize money in a junior division, whatever is stored", async () => {
    // A table that reached the database some other way.
    await pg.query(
      `insert into live_prize_configs (division_id, organization_id, session_id, mode, currency, places)
       values ($1, $2, $3, 'fixed', 'USD', $4::jsonb)`,
      [
        live.juniors,
        live.org,
        live.session,
        JSON.stringify([{ from: 1, to: 1, amountMinor: 10_000 }]),
      ],
    );
    for (const logical of ["juniors-w-r1-m1", "juniors-w-r1-m2"]) {
      await record((await t.match(live.juniorsBracket, logical)).id, WIN_A);
    }
    await record(
      (await t.match(live.juniorsBracket, "juniors-w-r2-m1")).id,
      WIN_A,
      later(60),
    );
    const confirmed = await finishAndConfirm();
    expect(confirmed).toMatchObject({ teamsPlaced: 4, prizeAwards: 0 });
    expect(await awards()).toEqual([]);
  });
});

describe("5e. no picks on a junior division", () => {
  it("offers no prediction on a junior match, a junior team or a division with an age cap", async () => {
    const women = await t.match(live.womenBracket, "women-w-r1-m1");
    const junior = await t.match(live.juniorsBracket, "juniors-w-r1-m1");
    expect(await loadPublicMatchPredictionDefinition(women.id)).toMatchObject({
      subjectType: "match",
      subjectId: women.id,
    });
    expect(
      await loadPublicMatchPredictionDefinition(junior.id),
    ).toBeUndefined();
    // "Who wins the event": adult teams only.
    const event = await loadPublicEventTeamPredictionDefinitions(live.slug);
    const offered = event!.entries.map((entry) => entry.externalTeamId);
    expect(offered).toContain(live.team("women", 1));
    for (let seed = 1; seed <= 4; seed += 1)
      expect(offered).not.toContain(live.team("juniors", seed));
    // An age cap makes a division a junior division, whoever is in it.
    await pg.query(
      `update divisions set settings = settings || '{"ageMaximum": 18}'::jsonb where id = $1`,
      [live.women],
    );
    expect(await loadPublicMatchPredictionDefinition(women.id)).toBeUndefined();
    expect(
      (await loadPublicEventTeamPredictionDefinitions(live.slug))!.entries.map(
        (entry) => entry.externalTeamId,
      ),
    ).not.toContain(live.team("women", 1));
  });
});

describe("5d. nothing here can move money", () => {
  it("the prize service imports no payment, payout, transfer or ledger code", () => {
    const source = readFileSync(
      new URL("./prizes.ts", import.meta.url),
      "utf8",
    );
    const imports = [...source.matchAll(/from\s+"([^"]+)"/g)].map(
      (match) => match[1]!,
    );
    expect(imports.sort()).toEqual(
      [
        "@duna/db",
        "@duna/league-engine",
        "drizzle-orm",
        "../../canonical",
        "../../context",
        "../../money-visibility",
        "./load",
        "./model",
        "./store",
        "./types",
      ].sort(),
    );
    // Of the database it names only what it reads, and its own two tables.
    const tables = /import \{([^}]+)\} from "@duna\/db";/.exec(source)![1]!;
    expect(tables).not.toMatch(
      /payout|transfer|ledger|payments|stripe|refunds\b/i,
    );
    expect(source).not.toMatch(/stripe|createTransfer|createPayout/i);
  });
});
