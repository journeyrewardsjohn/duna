/**
 * LIVE-API-2, item 3: members-only entry, against every real migration in
 * in-memory Postgres.
 *
 * - `everyone` or `members_only` on the event and/or a division, optionally
 *   narrowed to chosen membership plans; a division's rule overrides;
 * - enforced on the server at entry, at team completion (every player,
 *   unless the club chose "captain only") and on waitlist promotion;
 * - a non-member is refused with which memberships qualify and where to
 *   join, and no price;
 * - staff can let a non-member in from the desk (audited); a membership
 *   that lapses after entry does not remove a team.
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

import {
  applyAllMigrations,
  createCatalogTestDatabase,
} from "../../catalog-booking.test-support";
import { claimTeamEntry } from "../../checkout";
import { evaluateRegistrationForSession } from "../../commerce";
import type { ApiActor } from "../../context";
import {
  planDivisionSelection,
  reconcileDivisionSelection,
} from "../../event-operations-service";
import {
  callerFor,
  key,
  kit,
  moneyKeys,
  personActor,
  staffActor,
} from "./live-event.test-support";
import { live, seedOpenPayments, seedTournament } from "./live.test-support";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });

const { pg, db } = createCatalogTestDatabase();
state.db = db;
const { now } = live;
const t = kit(pg);
const api = (actor?: ApiActor, at = now) => callerFor(actor, at);
const director = () => api(staffActor(live.director, "director")).operator.live;

const GOLD = "70000000-0000-4000-8000-000000000001";
const FOUNDERS = "70000000-0000-4000-8000-000000000002";
const OTHER_CLUB_TIER = "70000000-0000-4000-8000-000000000003";

async function member(
  personId: string,
  tierId = GOLD,
  extra: { status?: string; endsAt?: Date; pausedUntil?: Date } = {},
) {
  await pg.query(
    `insert into memberships (person_id, tier_id, status, current_period_ends_at, paused_until)
     values ($1, $2, $3, $4, $5)`,
    [
      personId,
      tierId,
      extra.status ?? "active",
      extra.endsAt ?? null,
      extra.pausedUntil ?? null,
    ],
  );
}

const mayEnter = (
  personId: string,
  divisionId: string | undefined = live.women,
  entryRole?: "captain" | "teammate",
) =>
  evaluateRegistrationForSession({
    actor: personActor(personId),
    sessionId: live.session,
    ...(divisionId ? { divisionId } : {}),
    subjectPersonId: personId,
    inviteCodes: [],
    ...(entryRole ? { entryRole } : {}),
    now,
  });

const setRule = (
  rule: Parameters<ReturnType<typeof director>["setEntryAccess"]>[0]["rule"],
  divisionId?: string,
) =>
  director().setEntryAccess({
    sessionId: live.session,
    ...(divisionId ? { divisionId } : {}),
    rule,
    confirmed: true,
    idempotencyKey: key(),
  });

const nonMember = live.player("women", 1, 0);
const goldMember = live.player("women", 2, 0);
const foundersMember = live.player("women", 3, 0);

beforeAll(() => applyAllMigrations(pg), 180_000);
afterAll(() => pg.close());
beforeEach(async () => {
  vi.useFakeTimers({ now, toFake: ["Date"] });
  await seedTournament(pg, db);
  // Registration is open (the day itself is seeded as live).
  await pg.query(
    `update sessions set status = 'registration-open' where id = $1`,
    [live.session],
  );
  await pg.query(
    `insert into membership_tiers (id, organization_id, code, name, price_minor, currency, interval)
     values ($1, $4, 'gold', 'Gold', 9900, 'USD', 'month'),
            ($2, $4, 'founders', 'Founders', 19900, 'USD', 'year'),
            ($3, $5, 'other', 'Other Club Pass', 5000, 'USD', 'month')`,
    [GOLD, FOUNDERS, OTHER_CLUB_TIER, live.org, live.otherOrg],
  );
  await member(goldMember, GOLD);
  await member(foundersMember, FOUNDERS);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("3a. the rule", () => {
  it("is open to everyone until the club says otherwise", async () => {
    await expect(mayEnter(nonMember)).resolves.toMatchObject({
      decision: { status: "eligible" },
    });
    const shown = await api().public.live.entryAccess({ slug: live.slug });
    expect(shown.event).toEqual({
      access: "everyone",
      narrowed: false,
      memberships: [],
      teamRule: "every_player",
    });
    expect(shown.divisions.every((division) => division.inherited)).toBe(true);
  });

  it("refuses a non-member with the memberships that qualify and where to join, and no price", async () => {
    await setRule({
      access: "members_only",
      tierIds: [],
      teamRule: "every_player",
    });
    const refusal = await mayEnter(nonMember).catch((error: unknown) => error);
    expect(refusal).toMatchObject({
      code: "INELIGIBLE",
      message:
        "This event is for members of Golden Hour Beach Club: every player needs a membership. Any Golden Hour Beach Club membership qualifies (Founders, Gold). Join on the club's page.",
      details: {
        membersOnly: {
          memberships: ["Founders", "Gold"],
          joinPath: "/clubs/golden-hour",
        },
      },
    });
    // Never a price: nothing in the refusal looks like money.
    expect(JSON.stringify(refusal)).not.toMatch(/\$|9900|19900|99\b/);
    expect(moneyKeys((refusal as { details: unknown }).details)).toEqual([]);
    await expect(mayEnter(goldMember)).resolves.toBeDefined();
    await expect(mayEnter(foundersMember)).resolves.toBeDefined();
    // Public: "Members only", and which memberships qualify by name.
    const shown = await api().public.live.entryAccess({ slug: live.slug });
    expect(shown).toMatchObject({
      club: { name: "Golden Hour Beach Club", joinPath: "/clubs/golden-hour" },
      event: {
        access: "members_only",
        narrowed: false,
        memberships: ["Founders", "Gold"],
      },
    });
    expect(moneyKeys(shown)).toEqual([]);
    expect(JSON.stringify(shown)).not.toContain("Other Club Pass");
  });

  it("counts only a membership that is current: not lapsed, cancelled or paused", async () => {
    await setRule({
      access: "members_only",
      tierIds: [],
      teamRule: "every_player",
    });
    const lapsed = live.player("women", 4, 0);
    const cancelled = live.player("women", 5, 0);
    const paused = live.player("women", 6, 0);
    const elsewhere = live.player("women", 7, 0);
    await member(lapsed, GOLD, {
      endsAt: new Date(now.getTime() - 86_400_000),
    });
    await member(cancelled, GOLD, { status: "canceled" });
    await member(paused, GOLD, {
      pausedUntil: new Date(now.getTime() + 86_400_000),
    });
    await member(elsewhere, OTHER_CLUB_TIER);
    for (const personId of [lapsed, cancelled, paused, elsewhere]) {
      await expect(mayEnter(personId)).rejects.toMatchObject({
        code: "INELIGIBLE",
      });
    }
    const trial = live.player("women", 8, 0);
    await member(trial, GOLD, {
      status: "trialing",
      endsAt: new Date(now.getTime() + 86_400_000),
    });
    await expect(mayEnter(trial)).resolves.toBeDefined();
  });

  it("lets a division override the event, and narrows to chosen plans", async () => {
    await setRule({
      access: "members_only",
      tierIds: [],
      teamRule: "every_player",
    });
    // Women is open to everyone although the event is members only.
    await setRule(
      { access: "everyone", tierIds: [], teamRule: "every_player" },
      live.women,
    );
    await expect(mayEnter(nonMember, live.women)).resolves.toBeDefined();
    await expect(mayEnter(nonMember, live.open)).rejects.toMatchObject({
      code: "INELIGIBLE",
    });
    // Open is narrowed to Founders.
    await setRule(
      { access: "members_only", tierIds: [FOUNDERS], teamRule: "every_player" },
      live.open,
    );
    await expect(mayEnter(goldMember, live.open)).rejects.toMatchObject({
      message:
        "This division is for members of Golden Hour Beach Club: every player needs a membership. A Founders membership qualifies. Join on the club's page.",
    });
    await expect(mayEnter(foundersMember, live.open)).resolves.toBeDefined();
    const shown = await api().public.live.entryAccess({ slug: live.slug });
    expect(
      shown.divisions.map((division) => [
        division.name,
        division.access,
        division.inherited,
        division.memberships,
      ]),
    ).toEqual([
      ["Juniors", "members_only", true, ["Founders", "Gold"]],
      ["Open", "members_only", false, ["Founders"]],
      ["Women", "everyone", false, []],
    ]);
    // The division follows the event again.
    const back = await setRule({ inherit: true }, live.women);
    expect(
      back.divisions.find((division) => division.divisionId === live.women),
    ).toMatchObject({ access: "members_only", inherited: true });
    await expect(mayEnter(nonMember, live.women)).rejects.toMatchObject({
      code: "INELIGIBLE",
    });
  });

  it("validates the rule and audits each change once", async () => {
    await expect(
      setRule({
        access: "members_only",
        tierIds: [OTHER_CLUB_TIER],
        teamRule: "every_player",
      }),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "Choose from this club's current memberships.",
    });
    await expect(setRule({ inherit: true })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    const rule = {
      access: "members_only" as const,
      tierIds: [GOLD],
      teamRule: "captain_only" as const,
    };
    await setRule(rule);
    await setRule(rule);
    expect(await t.audits("event.entry_access_changed")).toHaveLength(1);
    // The front desk manages the day; a coach, a scorer and another club do not.
    await api(staffActor(live.desk, "front-desk")).operator.live.setEntryAccess(
      {
        sessionId: live.session,
        rule: { access: "everyone", tierIds: [], teamRule: "every_player" },
        confirmed: true,
        idempotencyKey: key(),
      },
    );
    for (const [personId, role] of [
      [live.coach, "coach"],
      [live.scorer, "scorekeeper"],
      [live.accountant, "accountant"],
    ] as const) {
      await expect(
        api(staffActor(personId, role)).operator.live.setEntryAccess({
          sessionId: live.session,
          rule,
          confirmed: true,
          idempotencyKey: key(),
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    await expect(
      api({
        ...staffActor(live.director, "director"),
        organizationId: live.otherOrg,
      }).operator.live.entryAccess({ sessionId: live.session }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("3b. team completion", () => {
  it("checks every player who takes a place, unless the club chose captain only", async () => {
    await setRule({
      access: "members_only",
      tierIds: [],
      teamRule: "every_player",
    });
    await expect(
      mayEnter(nonMember, live.women, "teammate"),
    ).rejects.toMatchObject({
      code: "INELIGIBLE",
      message: expect.stringContaining(
        "every player on a team needs a membership",
      ),
    });
    await setRule({
      access: "members_only",
      tierIds: [],
      teamRule: "captain_only",
    });
    // A teammate need not be a member; the captain still must be.
    await expect(
      mayEnter(nonMember, live.women, "teammate"),
    ).resolves.toBeDefined();
    await expect(
      mayEnter(nonMember, live.women, "captain"),
    ).rejects.toMatchObject({
      message: expect.stringContaining("the team's captain needs a membership"),
    });
  });

  it("refuses a non-member who claims a place on a team, through the team invitation", async () => {
    await seedOpenPayments(db);
    // The unpaid entry holds no place to reconcile in this seed; the others
    // are paid for by their captains.
    await pg.query(`delete from team_entries where claim_token = 'claim-16'`);
    await pg.query(`update team_entries set payment_mode = 'team'`);
    await setRule(
      { access: "members_only", tierIds: [], teamRule: "every_player" },
      live.open,
    );
    const teammate = live.player("open", 3, 1);
    await pg.query(
      `update team_entries set roster = $2::jsonb where claim_token = $1`,
      ["claim-3", JSON.stringify([{ personId: teammate, status: "selected" }])],
    );
    const claim = () =>
      claimTeamEntry({
        actor: personActor(teammate),
        claimToken: "claim-3",
        requestId: "claim",
        now,
      });
    await expect(claim()).rejects.toMatchObject({
      code: "INELIGIBLE",
      message: expect.stringContaining("Join on the club's page."),
    });
    expect(
      await t.rows(
        `select roster->0->>'status' as status from team_entries where claim_token = 'claim-3'`,
      ),
    ).toEqual([{ status: "selected" }]);
    await member(teammate);
    await expect(claim()).resolves.toMatchObject({
      status: expect.any(String),
    });
    expect(
      await t.rows(
        `select roster->0->>'status' as status from team_entries where claim_token = 'claim-3'`,
      ),
    ).toEqual([{ status: "claimed" }]);
  });
});

describe("3c. waitlist promotion", () => {
  it("does not give a place to a team that may only wait, and keeps a team a person confirmed", () => {
    const team = (id: string, extra: object = {}) => ({
      id,
      fullyPaid: true,
      fullyPaidAt: `2026-12-0${id}T10:00:00.000Z`,
      registeredAt: `2026-12-0${id}T09:00:00.000Z`,
      selectionStatus: "waitlisted" as const,
      selectionLocked: false,
      ...extra,
    });
    const plan = planDivisionSelection({
      method: "first-come",
      maximumTeams: 2,
      teams: [
        team("1", { promotable: false }),
        team("2"),
        team("3"),
        team("4", {
          promotable: false,
          selectionLocked: true,
          selectionStatus: "confirmed",
        }),
      ],
    });
    expect(plan.map((entry) => [entry.id, entry.selectionStatus])).toEqual([
      // First in line, but a player does not qualify: it waits.
      ["1", "waitlisted"],
      ["2", "confirmed"],
      ["3", "waitlisted"],
      // Staff confirmed it by hand: it keeps its place.
      ["4", "confirmed"],
    ]);
  });

  it("promotes only teams whose players qualify; a lapse after entry removes nobody", async () => {
    await seedOpenPayments(db);
    // The unpaid entry holds no place to reconcile in this seed; the others
    // are paid for by their captains.
    await pg.query(`delete from team_entries where claim_token = 'claim-16'`);
    await pg.query(`update team_entries set payment_mode = 'team'`);
    // Each paid team's roster: the captain's partner, already claimed.
    for (let seed = 1; seed <= 14; seed += 1) {
      await pg.query(
        `update team_entries set payment_mode = 'team', roster = $2::jsonb where claim_token = $1`,
        [
          `claim-${seed}`,
          JSON.stringify([
            { personId: live.player("open", seed, 1), status: "claimed" },
          ]),
        ],
      );
    }
    // Every team is still waiting for a place.
    await pg.query(
      `update registrations set status = 'waitlisted'
        where id in (select registration_id from team_entries)`,
    );
    await pg.query(`update team_entries set selection_status = 'waitlisted'`);
    // Seeds 1 and 2: both players are members. Seed 3: only the captain.
    for (const personId of [
      live.player("open", 1, 0),
      live.player("open", 1, 1),
      live.player("open", 2, 0),
      live.player("open", 2, 1),
      live.player("open", 3, 0),
    ])
      await member(personId);
    await setRule(
      { access: "members_only", tierIds: [], teamRule: "every_player" },
      live.open,
    );
    const actor = staffActor(live.director, "director");
    const reconcile = (at = now) =>
      reconcileDivisionSelection({
        actor,
        divisionId: live.open,
        requestId: "reconcile",
        now: at,
      });
    const selection = async () =>
      Object.fromEntries(
        (
          await t.rows<{ claim_token: string; selection_status: string }>(
            `select claim_token, selection_status from team_entries
              where claim_token in ('claim-1', 'claim-2', 'claim-3', 'claim-4')`,
          )
        ).map((row) => [row.claim_token, row.selection_status]),
      );
    await reconcile();
    expect(await selection()).toEqual({
      "claim-1": "confirmed",
      "claim-2": "confirmed",
      // The captain is a member, the partner is not: the team waits.
      "claim-3": "waitlisted",
      "claim-4": "waitlisted",
    });
    expect(
      await t.rows(
        `select selection_reason from team_entries where claim_token = 'claim-3'`,
      ),
    ).toEqual([
      {
        selection_reason:
          "Members only: every player needs a qualifying membership",
      },
    ]);
    // "Captain only": seed 3 now qualifies and is promoted; seed 4 is not.
    await setRule(
      { access: "members_only", tierIds: [], teamRule: "captain_only" },
      live.open,
    );
    await reconcile();
    expect(await selection()).toMatchObject({
      "claim-3": "confirmed",
      "claim-4": "waitlisted",
    });
    // Staff let seed 4's two players in from the desk: promoted next time.
    for (const index of [0, 1] as const) {
      await director().allowNonMemberEntry({
        sessionId: live.session,
        personId: live.player("open", 4, index),
        allowed: true,
        reason: "Visiting pro, invited by the club",
        confirmed: true,
        idempotencyKey: key(),
      });
    }
    await setRule(
      { access: "members_only", tierIds: [], teamRule: "every_player" },
      live.open,
    );
    await reconcile();
    expect((await selection())["claim-4"]).toBe("confirmed");
    // Seed 1's memberships lapse after the team is in: the team stays.
    await pg.query(
      `update memberships set status = 'canceled' where person_id = any($1::uuid[])`,
      [[live.player("open", 1, 0), live.player("open", 1, 1)]],
    );
    await reconcile(new Date(now.getTime() + 3_600_000));
    expect((await selection())["claim-1"]).toBe("confirmed");
  });
});

describe("3d. the desk and the reads", () => {
  it("lets staff add a non-member by hand, audited, and take it back", async () => {
    await setRule({
      access: "members_only",
      tierIds: [],
      teamRule: "every_player",
    });
    await expect(mayEnter(nonMember)).rejects.toMatchObject({
      code: "INELIGIBLE",
    });
    const desk = api(staffActor(live.desk, "front-desk")).operator.live;
    const allow = {
      sessionId: live.session,
      personId: nonMember,
      allowed: true,
      reason: "Guest of the club for this event",
      confirmed: true as const,
      idempotencyKey: key(),
    };
    expect(await desk.allowNonMemberEntry(allow)).toEqual({
      personId: nonMember,
      allowed: true,
    });
    expect(await desk.allowNonMemberEntry(allow)).toEqual({
      personId: nonMember,
      allowed: true,
    });
    await expect(mayEnter(nonMember)).resolves.toBeDefined();
    expect(await t.audits("event.non_member_allowed")).toEqual([
      {
        action: "event.non_member_allowed",
        entity_id: nonMember,
        reason: "Guest of the club for this event",
        actor_person_id: live.desk,
      },
    ]);
    const staffView = await director().entryAccess({ sessionId: live.session });
    expect(staffView.exceptions).toMatchObject([
      { personId: nonMember, reason: "Guest of the club for this event" },
    ]);
    expect(staffView.memberships.map((tier) => tier.name)).toEqual([
      "Founders",
      "Gold",
    ]);
    await desk.allowNonMemberEntry({
      ...allow,
      allowed: false,
      reason: "Added to the wrong event",
      idempotencyKey: key(),
    });
    await expect(mayEnter(nonMember)).rejects.toMatchObject({
      code: "INELIGIBLE",
    });
    // A coach cannot add anyone.
    await expect(
      api(staffActor(live.coach, "coach")).operator.live.allowNonMemberEntry({
        ...allow,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("tells a signed-in person (or a guardian for their junior) whether they may enter, with no money for any role", async () => {
    await setRule(
      { access: "members_only", tierIds: [GOLD], teamRule: "every_player" },
      live.juniors,
    );
    const mine = await api(personActor(nonMember)).player.live.entryAccess({
      sessionId: live.session,
      divisionId: live.juniors,
    });
    expect(mine).toEqual({
      access: "members_only",
      allowed: false,
      teamRule: "every_player",
      message:
        "This division is for members of Golden Hour Beach Club: every player needs a membership. A Gold membership qualifies. Join on the club's page.",
      memberships: ["Gold"],
      joinPath: "/clubs/golden-hour",
    });
    expect(
      await api(personActor(goldMember)).player.live.entryAccess({
        sessionId: live.session,
        divisionId: live.juniors,
      }),
    ).toEqual({
      access: "members_only",
      allowed: true,
      teamRule: "every_player",
    });
    // A verified guardian asks for their junior; anyone else is refused.
    const junior = live.player("juniors", 1, 0);
    await member(junior, GOLD);
    expect(
      await api(personActor(live.guardian)).player.live.entryAccess({
        sessionId: live.session,
        divisionId: live.juniors,
        personId: junior,
      }),
    ).toMatchObject({ allowed: true });
    await expect(
      api(personActor(live.spectator)).player.live.entryAccess({
        sessionId: live.session,
        divisionId: live.juniors,
        personId: junior,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    // No read here carries money, for a coach, a scorer, or anyone.
    for (const [personId, role] of [
      [live.coach, "coach"],
      [live.scorer, "scorekeeper"],
      [live.desk, "front-desk"],
      [live.owner, "owner"],
    ] as const) {
      const view = await api(
        staffActor(personId, role),
      ).operator.live.entryAccess({ sessionId: live.session });
      expect(moneyKeys(view)).toEqual([]);
      expect(JSON.stringify(view)).not.toMatch(/9900|19900/);
    }
    expect(moneyKeys(mine)).toEqual([]);
  });
});
