/**
 * A club enters teams, pays once, hands in rosters and has one team
 * refunded, against a real database (docs/product/club-entries.md).
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyAllMigrations,
  createCatalogTestDatabase,
  testActor,
} from "../../catalog-booking.test-support";

const state = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock("@duna/db", async (original) => ({
  ...(await original<typeof import("@duna/db")>()),
  getDatabase: () => state.db,
  getReadOnlyDatabase: () => state.db,
  getTransactionalDatabase: () => state.db,
}));
const stripe = vi.hoisted(() => ({
  create: vi.fn(),
  expire: vi.fn(),
  retrieve: vi.fn(),
}));
vi.mock("../../payments", async (original) => ({
  ...(await original<typeof import("../../payments")>()),
  isStripeConfigured: () => true,
  createEventCheckoutSession: stripe.create,
  getStripeClient: () => ({
    checkout: {
      sessions: { retrieve: stripe.retrieve, expire: stripe.expire },
    },
  }),
}));
const refundCall = vi.hoisted(() => vi.fn());
vi.mock("../../catalog-service", async (original) => ({
  ...(await original<typeof import("../../catalog-service")>()),
  refundOrganizationOrder: refundCall,
}));

const { legalDocument } = await import("@duna/core/legal-documents");
const { cancelClubEntry, quoteClubEntry, startClubEntry } =
  await import("./checkout");
const { linkEntryToClub } = await import("./club");
const { clubEntryOptions, getClubEntry, hostEntries, myEntries } =
  await import("./read");
const { submitRoster } = await import("./roster");
const { refundShare, withdrawClubPlace } = await import("./withdraw");
const { addClubTeamMember, endClubTeamMember, getClubTeam, saveClubTeam } =
  await import("../club-teams/teams");
const { reconcilePaidOrderDivisionSelections } =
  await import("../../event-operations-service");
const { reconcileTeamEntryPayment } = await import("../../checkout");
const { databaseRepository } = await import("../../database-repository");

const { pg, db } = createCatalogTestDatabase();
state.db = db;
const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const host = id(1);
const club = id(2);
const director = id(10);
const stranger = id(11);
const hostOwner = id(12);
const event = id(20);
const sixteens = id(21);
const fifteens = id(22);
const now = new Date("2026-12-24T18:00:00.000Z");
let key = 0;
const context = (personId = director) => ({
  actor: testActor(personId),
  now,
  requestId: `test-${(key += 1)}`,
});
const inClub = () => ({ ...context(), organizationId: club });
const start = (
  teams: { divisionId: string; name: string; clubTeamId?: string }[],
  more: Record<string, unknown> = {},
) =>
  startClubEntry(context(), {
    sessionId: event,
    clubName: "Bay Volleyball",
    teams,
    acceptedPolicyIds: [],
    readPolicyIds: [],
    acceptedTermsVersion: legalDocument("terms").version,
    marketingEmail: false,
    expectedTotalMinor: 0,
    origin: "https://duna.test",
    idempotencyKey: `key-${(key += 1)}-00000`,
    ...more,
  });
const total = async (
  teams: { divisionId: string; name: string }[],
): Promise<number> =>
  (await quoteClubEntry(context(), { sessionId: event, teams })).totalMinor;

async function pay(entryId: string) {
  const { rows } = await pg.query<{ order_id: string }>(
    `SELECT order_id FROM club_entries WHERE id = $1`,
    [entryId],
  );
  const orderId = rows[0]!.order_id;
  await pg.query(`SELECT duna_project_order_payment($1, $2, $3, $4, 'trace')`, [
    orderId,
    `pi_${orderId}`,
    `ch_${orderId}`,
    now,
  ]);
  await reconcileTeamEntryPayment(orderId, now);
  await reconcilePaidOrderDivisionSelections({
    orderId,
    now,
    requestId: `paid-${orderId}`,
  });
  return orderId;
}

beforeAll(async () => {
  await applyAllMigrations(pg);
}, 120_000);

beforeEach(async () => {
  stripe.create.mockReset().mockImplementation(async () => ({
    id: `cs_${(key += 1)}`,
    url: "https://pay.test/session",
    expiresAt: new Date(now.getTime() + 30 * 60_000).toISOString(),
  }));
  stripe.retrieve.mockReset().mockResolvedValue({ id: "cs", status: "open" });
  stripe.expire.mockReset().mockResolvedValue({});
  refundCall.mockReset().mockResolvedValue({
    id: id(900),
    entity: "refund",
    status: "succeeded",
  });
  await pg.exec(`
    TRUNCATE organizations, people CASCADE;
    INSERT INTO organizations (id, slug, name, stripe_account_id, stripe_charges_enabled) VALUES
      ('${host}', 'host', 'Host Club', 'acct_1', true);
    INSERT INTO organizations (id, slug, name) VALUES ('${club}', 'bay', 'Bay Volleyball');
    INSERT INTO people (id, display_name, handle, email, workos_user_id) VALUES
      ('${director}', 'Dana Director', 'dana', 'dana@bay.test', 'user_1'),
      ('${stranger}', 'Sam Stranger', 'sam', 'sam@else.test', 'user_2'),
      ('${hostOwner}', 'Hana Host', 'hana', 'hana@host.test', 'user_3');
    INSERT INTO organization_memberships (organization_id, person_id, role) VALUES
      ('${club}', '${director}', 'owner'), ('${host}', '${hostOwner}', 'owner');
    INSERT INTO event_types (id, organization_id, title, kind, duration_minutes, capacity) VALUES ('${id(30)}', '${host}', 'Winter Open', 'tournament', 600, 6);
    INSERT INTO sessions (id, event_type_id, title, slug, starts_at, ends_at, timezone, capacity, status)
      VALUES ('${event}', '${id(30)}', 'Winter Open', 'winter-open', '2027-01-16T15:00:00Z', '2027-01-17T23:00:00Z', 'America/Denver', 6, 'registration-open');
    INSERT INTO divisions (id, session_id, name, discipline, capacity, maximum_teams, team_size, price_basis, entry_fee_minor, currency) VALUES
      ('${sixteens}', '${event}', '16U Girls', 'indoor', 24, 4, 6, 'per-team', 30000, 'USD'),
      ('${fifteens}', '${event}', '15U Girls', 'indoor', 24, 4, 6, 'per-person', 4000, 'USD');
  `);
});

const three = [
  { divisionId: sixteens, name: "16 Gold" },
  { divisionId: sixteens, name: "16 Black" },
  { divisionId: fifteens, name: "15 Gold" },
];

describe("choosing divisions", () => {
  it("shows a price per team and the places left", async () => {
    const options = await clubEntryOptions("winter-open", now);
    expect(options.closed).toBeUndefined();
    expect(
      options.divisions.map((division) => [
        division.name,
        division.teamPriceMinor,
        division.placesLeft,
        division.ageLimit,
        division.gender,
      ]),
    ).toEqual([
      ["15U Girls", 24000, 4, 15, "girls"],
      ["16U Girls", 30000, 4, 16, "girls"],
    ]);
  });

  it("says why nothing can be entered", async () => {
    await pg.query(
      `INSERT INTO event_blueprints (session_id, registration_settings) VALUES ($1, '{"registrationClosesAt":"2026-12-20T00:00:00Z"}')`,
      [event],
    );
    expect((await clubEntryOptions("winter-open", now)).closed).toBe(
      "registration-closed",
    );
    await expect(
      start(three, { expectedTotalMinor: await total(three) }),
    ).rejects.toThrow("closed");
    await pg.query(
      `UPDATE organizations SET stripe_charges_enabled = false WHERE id = $1`,
      [host],
    );
    await pg.query(`DELETE FROM event_blueprints`);
    expect((await clubEntryOptions("winter-open", now)).closed).toBe(
      "no-payments",
    );
  });
});

describe("paying once for several teams", () => {
  it("holds every place, takes one payment and confirms them all", async () => {
    const started = await start(three, {
      expectedTotalMinor: await total(three),
    });
    expect(started.checkoutUrl).toBe("https://pay.test/session");
    expect(stripe.create).toHaveBeenCalledTimes(1);
    const held = await getClubEntry(context(), started.entryId);
    expect(held.payment).toBe("waiting");
    expect(held.teams.map((team) => team.status)).toEqual([
      "held",
      "held",
      "held",
    ]);
    await pay(started.entryId);
    const paid = await getClubEntry(context(), started.entryId);
    expect(paid.payment).toBe("paid");
    expect(paid.teams.map((team) => [team.name, team.status])).toEqual([
      ["16 Gold", "entered"],
      ["16 Black", "entered"],
      ["15 Gold", "entered"],
    ]);
    const { rows } = await pg.query<{ name: string; members: number }>(
      `SELECT teams.name, (SELECT count(*)::int FROM team_members WHERE team_id = teams.id) AS members FROM teams ORDER BY name`,
    );
    expect(rows).toEqual([
      { name: "Bay Volleyball 15 Gold", members: 0 },
      { name: "Bay Volleyball 16 Black", members: 0 },
      { name: "Bay Volleyball 16 Gold", members: 0 },
    ]);
  });

  it("keeps the terms agreed to, and optional email only on its own yes", async () => {
    const expectedTotalMinor = await total(three);
    await expect(
      start(three, { expectedTotalMinor, acceptedTermsVersion: "2020-01-01" }),
    ).rejects.toThrow("terms changed");
    expect(stripe.create).not.toHaveBeenCalled();
    await start(three.slice(0, 1), {
      expectedTotalMinor: await total(three.slice(0, 1)),
    });
    const consents = () =>
      pg.query(
        `SELECT person_id, scope, granted, disclosure_text FROM consents`,
      );
    expect((await consents()).rows).toEqual([]);
    const { rows } = await pg.query(
      `SELECT person_id, document_key, document_version, surface, evidence->>'termsUrl' AS url FROM legal_acceptances`,
    );
    const terms = legalDocument("terms");
    expect(rows).toEqual([
      {
        person_id: director,
        document_key: "consumer-terms",
        document_version: terms.version,
        surface: "web-checkout",
        url: expect.stringMatching(/\/terms$/),
      },
    ]);
    await start(three.slice(2), {
      expectedTotalMinor: await total(three.slice(2)),
      marketingEmail: true,
    });
    expect((await consents()).rows).toEqual([
      {
        person_id: director,
        scope: "marketing-email",
        granted: true,
        disclosure_text: expect.stringContaining("optional email updates"),
      },
    ]);
  });

  it("starts once however often the button is pressed", async () => {
    const input = {
      expectedTotalMinor: await total(three),
      idempotencyKey: "pressed-twice",
    };
    const first = await start(three, input);
    stripe.retrieve.mockResolvedValue({
      id: "cs",
      status: "open",
      url: "https://pay.test/session",
      expires_at: now.getTime() / 1000 + 1800,
    });
    const second = await start(three, input);
    expect(second.entryId).toBe(first.entryId);
    expect(stripe.create).toHaveBeenCalledTimes(1);
  });

  it("gives all the places or none", async () => {
    const five = [1, 2, 3, 4, 5].map((n) => ({
      divisionId: sixteens,
      name: `16 Team ${n}`,
    }));
    await expect(
      start(five, { expectedTotalMinor: await total(five) }),
    ).rejects.toThrow("16U Girls has 4 places left.");
    const { rows } = await pg.query(`SELECT 1 FROM registrations`);
    expect(rows).toHaveLength(0);
  });

  it("refuses a total the director did not see", async () => {
    await expect(start(three, { expectedTotalMinor: 100 })).rejects.toThrow(
      "price changed",
    );
  });

  it("gives the places back when the payment page can't open", async () => {
    stripe.create.mockRejectedValue(new Error("down"));
    await expect(
      start(three, { expectedTotalMinor: await total(three) }),
    ).rejects.toThrow("down");
    const options = await clubEntryOptions("winter-open", now);
    expect(options.divisions[1]!.placesLeft).toBe(4);
  });

  it("lets the director cancel before paying, not after", async () => {
    const first = await start(three, {
      expectedTotalMinor: await total(three),
    });
    await cancelClubEntry(context(), first.entryId);
    expect((await getClubEntry(context(), first.entryId)).payment).toBe(
      "released",
    );
    const second = await start(three, {
      expectedTotalMinor: await total(three),
    });
    await pay(second.entryId);
    await expect(cancelClubEntry(context(), second.entryId)).rejects.toThrow(
      "host",
    );
  });

  it("enters free divisions at once", async () => {
    await pg.query(`UPDATE divisions SET entry_fee_minor = 0`);
    const started = await start(three);
    expect(started.checkoutUrl).toBeUndefined();
    const entry = await getClubEntry(context(), started.entryId);
    expect(entry.payment).toBe("nothing-due");
    expect(entry.teams.every((team) => team.status === "entered")).toBe(true);
  });
});

describe("who sees an entry", () => {
  it("is the director, whoever runs the club, and the host", async () => {
    const { entryId } = await start(three, {
      expectedTotalMinor: await total(three),
    });
    await expect(getClubEntry(context(stranger), entryId)).rejects.toThrow(
      "not found",
    );
    expect((await myEntries(context(stranger))).entries).toHaveLength(0);
    await linkEntryToClub(context(), { entryId, organizationId: club });
    expect((await getClubEntry(context(), entryId)).club?.name).toBe(
      "Bay Volleyball",
    );
    const seen = await hostEntries(host, event, now);
    expect(seen.entries[0]?.submittedBy.displayName).toBe("Dana Director");
    expect((await hostEntries(club, event, now)).entries).toHaveLength(0);
  });

  it("never links to a club the director does not run", async () => {
    const { entryId } = await start(three, {
      expectedTotalMinor: await total(three),
    });
    await expect(
      linkEntryToClub(context(), { entryId, organizationId: host }),
    ).rejects.toThrow("owner or a manager");
  });
});

async function teamOf(name: string, players: string[]) {
  const saved = await saveClubTeam(inClub(), {
    name,
    kind: "junior",
    discipline: "indoor",
    gender: "girls",
    ageLimit: 16,
    level: undefined,
    externalCode: undefined,
  });
  for (const [index, player] of players.entries()) {
    await addClubTeamMember(inClub(), {
      teamId: saved.team.id,
      person: { kind: "new", name: player },
      role: "player",
      jerseyNumber: index + 1,
      isCaptain: index === 0,
      position: index === 0 ? "Setter" : undefined,
      highSchool: undefined,
      graduationYear: 2028,
      commitment: "committed",
      college: "Example State",
    });
  }
  return saved.team.id;
}

describe("rosters", () => {
  it("copies the club's team to the event and names the captain", async () => {
    const teamId = await teamOf("16 Gold", ["Ada A", "Bea B", "Cleo C"]);
    const { entryId } = await start(
      [{ divisionId: sixteens, name: "16 Gold", clubTeamId: teamId }],
      {
        organizationId: club,
        expectedTotalMinor: await total(three.slice(0, 1)),
      },
    );
    const entryTeamId = (await getClubEntry(context(), entryId)).teams[0]!.id;
    await expect(
      submitRoster(inClub(), { entryTeamId, clubTeamId: teamId }),
    ).rejects.toThrow("Pay for the entry first");
    await pay(entryId);
    await submitRoster(inClub(), { entryTeamId, clubTeamId: teamId });
    const [team] = (await getClubEntry(context(), entryId)).teams;
    expect(
      team!.players.map((player) => [
        player.displayName,
        player.jerseyNumber,
        player.isCaptain,
        player.onDuna,
      ]),
    ).toEqual([
      ["Ada A", 1, true, false],
      ["Bea B", 2, false, false],
      ["Cleo C", 3, false, false],
    ]);
    const { rows } = await pg.query<{ members: number }>(
      `SELECT count(*)::int AS members FROM team_members`,
    );
    expect(rows[0]!.members).toBe(3);
    // The club's team changes; what was handed in stays until sent again.
    const roster = (await getClubTeam(club, teamId, now)).roster;
    expect(roster[0]).toMatchObject({
      college: "Example State",
      graduationYear: 2028,
      isMinor: true,
    });
    await endClubTeamMember(inClub(), {
      memberId: roster[2]!.id,
      reason: "left-club",
    });
    expect(
      (await getClubEntry(context(), entryId)).teams[0]!.players,
    ).toHaveLength(3);
    await submitRoster(inClub(), { entryTeamId, clubTeamId: teamId });
    expect(
      (await getClubEntry(context(), entryId)).teams[0]!.players,
    ).toHaveLength(2);
    expect((await getClubTeam(club, teamId, now)).events[0]?.title).toBe(
      "Winter Open",
    );
  });

  it("shows the tournament to the players and their parents", async () => {
    const teamId = await teamOf("16 Gold", ["Ada A"]);
    const { entryId } = await start(
      [{ divisionId: sixteens, name: "16 Gold", clubTeamId: teamId }],
      {
        organizationId: club,
        expectedTotalMinor: await total(three.slice(0, 1)),
      },
    );
    await pay(entryId);
    const entryTeamId = (await getClubEntry(context(), entryId)).teams[0]!.id;
    await submitRoster(inClub(), { entryTeamId, clubTeamId: teamId });
    const [ada] = (await getClubTeam(club, teamId, now)).roster;
    await pg.query(
      `INSERT INTO guardianships (guardian_id, minor_id, relationship, verified, review_status) VALUES ($1, $2, 'Parent', false, 'pending')`,
      [stranger, ada!.personId],
    );
    vi.stubEnv("DATABASE_URL", "postgres://test");
    const bookings = async (person: string) =>
      (await databaseRepository.player.dashboard(person)).bookings;
    expect(await bookings(ada!.personId)).toMatchObject([
      {
        title: "Winter Open",
        paymentStatus: "paid",
        amount: { amountMinor: 0 },
        canCancel: false,
      },
    ]);
    expect(await bookings(stranger)).toMatchObject([
      { title: "Winter Open (Ada)" },
    ]);
    // The director paid; it is not something they play in.
    expect(await bookings(director)).toEqual([]);
    vi.unstubAllEnvs();
  });

  it("moves a player and keeps where they were", async () => {
    const gold = await teamOf("16 Gold", ["Ada A"]);
    const black = await teamOf("16 Black", ["Bea B"]);
    const [ada] = (await getClubTeam(club, gold, now)).roster;
    await endClubTeamMember(inClub(), {
      memberId: ada!.id,
      reason: "moved-team",
      moveToTeamId: black,
    });
    const before = await getClubTeam(club, gold, now);
    expect(before.roster).toHaveLength(0);
    expect(before.former.map((member) => member.endReason)).toEqual([
      "moved-team",
    ]);
    const after = await getClubTeam(club, black, now);
    expect(
      after.roster.map((member) => [member.displayName, member.jerseyNumber]),
    ).toEqual([
      ["Bea B", 1],
      ["Ada A", undefined],
    ]);
  });

  it("refuses a number somebody wears", async () => {
    const team = await teamOf("16 Gold", ["Ada A"]);
    await expect(
      addClubTeamMember(inClub(), {
        teamId: team,
        person: { kind: "new", name: "Bea B" },
        role: "player",
        jerseyNumber: 1,
        isCaptain: false,
        position: undefined,
        highSchool: undefined,
        college: undefined,
      }),
    ).rejects.toThrow("wears this number");
  });
});

describe("refunding one team", () => {
  it("splits the payment so the parts add up to the whole", () => {
    const order = { totalMinor: 100_01, subtotalMinor: 90_00 };
    const first = refundShare({
      ...order,
      amountMinor: 30_00,
      refundedMinor: 0,
      othersEntered: 2,
    });
    const second = refundShare({
      ...order,
      amountMinor: 30_00,
      refundedMinor: first,
      othersEntered: 1,
    });
    const last = refundShare({
      ...order,
      amountMinor: 30_00,
      refundedMinor: first + second,
      othersEntered: 0,
    });
    expect([first, second, last]).toEqual([3334, 3334, 3333]);
  });

  it("takes out that team only", async () => {
    const { entryId } = await start(three, {
      expectedTotalMinor: await total(three),
    });
    await pay(entryId);
    const { rows } = await pg.query<{ registration_id: string }>(
      `SELECT registration_id FROM club_entry_teams WHERE name = '16 Black'`,
    );
    await withdrawClubPlace(
      { ...context(hostOwner), organizationId: host },
      { registrationId: rows[0]!.registration_id, reason: "Injuries" },
    );
    expect(refundCall).toHaveBeenCalledTimes(1);
    const entry = await getClubEntry(context(), entryId);
    expect(entry.teams.map((team) => team.status)).toEqual([
      "entered",
      "withdrawn",
      "entered",
    ]);
    expect(
      (await clubEntryOptions("winter-open", now)).divisions[1]!.placesLeft,
    ).toBe(3);
    await expect(
      withdrawClubPlace(
        { ...context(hostOwner), organizationId: host },
        { registrationId: rows[0]!.registration_id, reason: "Injuries" },
      ),
    ).rejects.toThrow("already withdrawn");
  });
});
