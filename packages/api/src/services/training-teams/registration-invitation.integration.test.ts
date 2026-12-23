/**
 * Registering for a tryout and answering a team invitation, against an
 * in-memory Postgres with every migration: who may register, places never
 * oversold, a paid registration in a demo club, late money, one answer per
 * invitation, and the lower team offered over cost or travel. The states
 * are modelled in docs/state-machines/tla (TryoutRegistration,
 * TeamInvitation).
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
  getTransactionalDatabase: () => state.db,
  isDatabaseConfigured: () => true,
}));

import {
  academy,
  applyAllMigrations,
  createCatalogTestDatabase,
  seedAcademy,
} from "../../catalog-booking.test-support";
import type { ApiActor } from "../../context";
import {
  trainingTeamsOpenTryoutsSchema,
  trainingTeamsRegistrationSchema,
  trainingTeamsRevealSchema,
  trainingTeamsStepDownSchema,
} from "../../contracts/training-teams";
import { clearDemoWorkspaceCache } from "../../demo-workspaces";
import { startCatalogCheckout } from "../../catalog-checkout";
import { executeWaiver } from "../../waiver-service";
import { releaseUnpaidOrder } from "../../workflows";
import {
  acceptInvitation,
  createTeam,
  createTryout,
  declineInvitation,
  getDraft,
  listAttendees,
  listTryouts,
  markAttendance,
  myResults,
  openResult,
  openTryouts,
  placePlayer,
  publishCheck,
  publishNow,
  readStepDown,
  registerForTryout,
  removeAttendee,
  setCoach,
  setInvitation,
  setStepDownTeam,
  signUp,
  unplacePlayer,
  updateTryout,
  withdraw,
} from "./index";
import { confirmPaidTryoutRegistration } from "./registration-paid";
import type { TrainingContext } from "./shared";

const { pg, db } = createCatalogTestDatabase();
state.db = db;

const { org, players } = academy;
const [ana, bo, cy, junior] = players as [string, string, string, string];
const ids = {
  guardian: "20000000-0000-4000-8000-0000000000e1",
  unverified: "20000000-0000-4000-8000-0000000000e2",
  elite: "60000000-0000-4000-8000-000000000a01",
  premier: "60000000-0000-4000-8000-000000000a02",
  waiver: "70000000-0000-4000-8000-000000000a01",
  waiverVersion: "70000000-0000-4000-8000-000000000a02",
  otherOrg: "10000000-0000-4000-8000-0000000000f1",
  otherProgram: "60000000-0000-4000-8000-0000000000f2",
};
const now = new Date("2026-12-01T12:00:00.000Z");
const later = (minutes: number) => new Date(now.getTime() + minutes * 60_000);

function player(personId: string): ApiActor {
  return {
    personId,
    displayName: "Player",
    roles: ["player"],
    scopes: [],
    ageBand: "adult",
    isDemo: false,
  };
}
const family = (personId: string, at = now) => ({
  actor: player(personId),
  requestId: `req-${personId.slice(-4)}`,
  now: at,
});
const owner: TrainingContext = {
  actor: {
    ...player(academy.owner),
    roles: ["owner"],
    organizationId: org,
    scopes: ["*"],
  },
  organizationId: org,
  requestId: "req-owner",
  now,
};
const urls = {
  successUrl: "https://duna.coach/ok",
  cancelUrl: "https://duna.coach/cancel",
};
let key = 0;
const register = (
  who: string,
  tryoutId: string,
  input: { personId?: string; interestProgramId?: string } = {},
  at = now,
) =>
  registerForTryout(family(who, at), {
    tryoutId,
    ...urls,
    idempotencyKey: `test-key-${(key += 1)}`,
    ...input,
  }).then((result) => trainingTeamsRegistrationSchema.parse(result));

const tryoutWith = (terms: Partial<Parameters<typeof createTryout>[1]> = {}) =>
  createTryout(owner, {
    programId: ids.elite,
    startsAt: "2026-12-05T17:00:00.000Z",
    endsAt: "2026-12-05T20:00:00.000Z",
    signupOpen: true,
    ...terms,
  });

async function one<T>(text: string): Promise<T> {
  return (await pg.query<T>(text)).rows[0]!;
}

beforeAll(() => applyAllMigrations(pg), 120_000);
afterAll(() => pg.close());
beforeEach(async () => {
  await seedAcademy(pg);
  clearDemoWorkspaceCache();
  await pg.exec(`
    INSERT INTO people (id, display_name, handle) VALUES
      ('${ids.guardian}', 'Parent', 'parent'),
      ('${ids.unverified}', 'Other Parent', 'other-parent');
    UPDATE people SET is_minor = true, birth_date = '2012-05-01', given_name = 'Ada', family_name = 'Lopez', display_name = 'Ada Lopez'
      WHERE id = '${junior}';
    UPDATE people SET birth_date = '2000-01-01' WHERE id IN ('${ana}', '${bo}');
    INSERT INTO guardianships (guardian_id, minor_id, relationship, verified, review_status, can_approve_spending)
      VALUES ('${ids.guardian}', '${junior}', 'parent', true, 'verified', true),
             ('${ids.unverified}', '${junior}', 'parent', false, 'pending', true);
    INSERT INTO organizations (id, slug, name, currency, timezone)
      VALUES ('${ids.otherOrg}', 'other-club', 'Other Club', 'USD', 'UTC');
    INSERT INTO training_programs (id, organization_id, slug, title, purpose, target_audience, approach, status, start_date, end_date, timezone) VALUES
      ('${ids.elite}', '${org}', 'elite', 'Elite', '', '', '', 'active', '2026-12-01', '2027-03-01', 'UTC'),
      ('${ids.premier}', '${org}', 'premier', 'Premier', '', '', '', 'active', '2026-12-01', '2027-03-01', 'UTC'),
      ('${ids.otherProgram}', '${ids.otherOrg}', 'theirs', 'Theirs', '', '', '', 'active', '2026-12-01', '2027-03-01', 'UTC');
  `);
});

const makeDemoClub = async () => {
  await pg.exec(
    `UPDATE organizations SET demo_kind = 'instance', demo_owner_person_id = '${academy.owner}' WHERE id = '${org}'`,
  );
  clearDemoWorkspaceCache();
};

describe("tryout terms", () => {
  it("keeps the fee, dates, places and programs a club sets", async () => {
    const tryout = await tryoutWith({
      feeMinor: 4_000,
      capacity: 2,
      bornFrom: "2011-09-01",
      bornTo: "2013-08-31",
      programIds: [ids.premier],
    });
    expect(tryout).toMatchObject({
      feeMinor: 4_000,
      currency: "USD",
      capacity: 2,
      programs: [{ programId: ids.premier, title: "Premier" }],
      counts: { signedUp: 0, paying: 0 },
    });
    const updated = await updateTryout(owner, {
      tryoutId: tryout.id,
      capacity: null,
      programIds: [],
    });
    expect(updated.capacity).toBeUndefined();
    expect(updated.programs).toEqual([]);
    expect(updated.feeMinor).toBe(4_000);
  });

  it("refuses another club's programs, its own program twice and dates the wrong way round", async () => {
    await expect(
      tryoutWith({ programIds: [ids.otherProgram] }),
    ).rejects.toThrow("Choose programs of this club.");
    await expect(tryoutWith({ programIds: [ids.elite] })).rejects.toThrow(
      "already for this program",
    );
    const tryout = await tryoutWith({ bornFrom: "2012-01-01" });
    await expect(
      updateTryout(owner, { tryoutId: tryout.id, bornTo: "2011-01-01" }),
    ).rejects.toThrow("comes before the last");
  });
});

describe("registering", () => {
  it("asks for the program a family hopes for and shows it to that program", async () => {
    const tryout = await tryoutWith({ programIds: [ids.premier] });
    await expect(register(ana, tryout.id)).rejects.toThrow(
      "Choose the program",
    );
    await expect(
      register(ana, tryout.id, { interestProgramId: ids.otherProgram }),
    ).rejects.toThrow("Choose one of the programs");
    await expect(
      signUp(player(ana), { tryoutId: tryout.id }, now),
    ).rejects.toThrow("from its own page");

    const done = await register(ana, tryout.id, {
      interestProgramId: ids.premier,
    });
    expect(done.status).toBe("confirmed");
    expect(done.checkout).toBeUndefined();
    const [me] = done.tryout.people;
    expect(me).toMatchObject({
      signedUp: true,
      registration: {
        status: "confirmed",
        interestProgramId: ids.premier,
      },
    });
    const { items } = await listAttendees(owner, tryout.id);
    expect(items[0]!.interest).toEqual({
      programId: ids.premier,
      title: "Premier",
    });

    // Premier's builder has the player; Elite does not owe them an answer.
    await markAttendance(owner, {
      tryoutId: tryout.id,
      personId: ana,
      attendance: "attended",
    });
    const premier = await getDraft(owner, ids.premier);
    expect(premier.unplaced.map((row) => row.person.personId)).toEqual([ana]);
    expect((await publishCheck(owner, ids.elite)).attendedNotPlaced).toEqual(
      [],
    );
    expect(
      (await publishCheck(owner, ids.premier)).attendedNotPlaced,
    ).toHaveLength(1);
    // It is listed on both programs' pages.
    for (const programId of [ids.elite, ids.premier]) {
      const listed = trainingTeamsOpenTryoutsSchema.parse(
        await openTryouts(player(bo), { programId }, now),
      );
      expect(listed.items.map((item) => item.id)).toEqual([tryout.id]);
    }
  });

  it("lets only a reviewed guardian register a junior, by birth date", async () => {
    const tryout = await tryoutWith({
      bornFrom: "2011-09-01",
      bornTo: "2013-08-31",
    });
    await expect(register(junior, tryout.id)).rejects.toThrow(
      "Ask your parent or guardian",
    );
    await expect(
      register(ids.unverified, tryout.id, { personId: junior }),
    ).rejects.toThrow("not found");
    await expect(register(ana, tryout.id)).rejects.toThrow("another age");
    await expect(register(cy, tryout.id)).rejects.toThrow("birth date");
    const done = await register(ids.guardian, tryout.id, { personId: junior });
    expect(done.status).toBe("confirmed");
    expect(
      done.tryout.people.find((person) => person.personId === junior),
    ).toMatchObject({ signedUp: true, fits: "yes" });
  });

  it("waits for the waiver", async () => {
    await pg.exec(`
      INSERT INTO waiver_documents (id, organization_id, title, slug, status, current_version_id)
        VALUES ('${ids.waiver}', '${org}', 'Tryout waiver', 'tryout-waiver', 'active', '${ids.waiverVersion}');
      INSERT INTO waiver_versions (id, waiver_document_id, version, title, markdown, content_hash, requires_parent_for_minors, player_acknowledgement_minimum_age)
        VALUES ('${ids.waiverVersion}', '${ids.waiver}', 1, 'Tryout waiver', 'Terms', 'hash-1', true, NULL);
    `);
    const tryout = await tryoutWith({ waiverDocumentId: ids.waiver });
    expect(tryout.waiver?.title).toBe("Tryout waiver");
    const forJunior = () =>
      register(ids.guardian, tryout.id, { personId: junior });
    await expect(forJunior()).rejects.toThrow("Read and accept the waiver");
    await executeWaiver({
      actor: player(ids.guardian),
      organizationId: org,
      waiverDocumentId: ids.waiver,
      subjectPersonId: junior,
      typedLegalName: "Parent",
      acknowledgedSectionIds: [],
      displayedInline: true,
      scrolledToEnd: true,
      confirmed: true,
      requestId: "req-waiver",
      now,
    });
    expect((await forJunior()).status).toBe("confirmed");
  });

  it("never gives out more places than the date has", async () => {
    const tryout = await tryoutWith({ capacity: 1 });
    await register(ana, tryout.id);
    await expect(register(bo, tryout.id)).rejects.toThrow("full");
    expect(
      (await openTryouts(player(bo), { programId: ids.elite }, now)).items[0]!
        .placesLeft,
    ).toBe(0);
    await withdraw(player(ana), { tryoutId: tryout.id }, now);
    expect((await register(bo, tryout.id)).status).toBe("confirmed");
  });

  it("takes the fee as a normal order and shows it to staff", async () => {
    await makeDemoClub();
    const tryout = await tryoutWith({ feeMinor: 4_000, capacity: 5 });
    const done = await register(ana, tryout.id);
    expect(done).toMatchObject({
      status: "confirmed",
      checkout: { demoPaymentSimulated: true },
    });
    const { items } = await listAttendees(owner, tryout.id);
    expect(items).toHaveLength(1);
    expect(items[0]!.payment).toEqual({
      amountMinor: 4_000,
      currency: "USD",
      state: "paid",
    });
    // Registering again changes nothing.
    expect((await register(ana, tryout.id)).registrationId).toBe(
      done.registrationId,
    );
    // The hidden offer is not for sale outside the registration.
    const offer = await one<{ item: string; variant: string }>(
      `SELECT catalog_item_id AS item, catalog_variant_id AS variant FROM training_tryouts WHERE id = '${tryout.id}'`,
    );
    await expect(
      startCatalogCheckout({
        actor: player(bo),
        catalogItemId: offer.item,
        catalogVariantId: offer.variant,
        paymentMethod: "card",
        quantity: 1,
        ...urls,
        idempotencyKey: "outside-the-registration",
        requestId: "req-outside",
        now,
      }),
    ).rejects.toThrow("Register for this tryout from its own page.");
    // A new fee is charged to the next family.
    await updateTryout(owner, { tryoutId: tryout.id, feeMinor: 5_500 });
    await register(bo, tryout.id);
    const paid = await listAttendees(owner, tryout.id);
    expect(paid.items.map((item) => item.payment?.amountMinor).sort()).toEqual([
      4_000, 5_500,
    ]);
  });

  it("frees the place when the club can't take a card payment", async () => {
    const tryout = await tryoutWith({ feeMinor: 4_000, capacity: 1 });
    await expect(register(ana, tryout.id)).rejects.toThrow(
      "can't take card payments yet",
    );
    const { items } = await listTryouts(owner, ids.elite);
    expect(items[0]!.counts).toMatchObject({ signedUp: 0, paying: 0 });
  });
});

describe("money and holds", () => {
  const orderId = "80000000-0000-4000-8000-000000000001";
  const registrationId = "81000000-0000-4000-8000-000000000001";

  async function holdFor(personId: string, tryoutId: string) {
    await pg.exec(`
      INSERT INTO orders (id, organization_id, buyer_person_id, status, currency, subtotal_minor, total_minor, idempotency_key)
        VALUES ('${orderId}', '${org}', '${personId}', 'pending', 'USD', 4000, 4000, 'hold-1');
      INSERT INTO training_tryout_registrations (id, tryout_id, organization_id, person_id, registered_by_person_id, interest_program_id, status, amount_minor, currency, held_until, order_id)
        VALUES ('${registrationId}', '${tryoutId}', '${org}', '${personId}', '${personId}', '${ids.elite}', 'pending-payment', 4000, 'USD', '${later(35).toISOString()}', '${orderId}');
    `);
  }
  const paid = () =>
    confirmPaidTryoutRegistration({ registrationId, orderId, now: later(60) });

  it("counts a held place until its time and keeps it off the list", async () => {
    const tryout = await tryoutWith({ capacity: 1 });
    await holdFor(ana, tryout.id);
    await expect(register(bo, tryout.id)).rejects.toThrow("full");
    const { items } = await listTryouts(owner, ids.elite);
    expect(items[0]!.counts).toMatchObject({ signedUp: 0, paying: 1 });
    expect((await register(bo, tryout.id, {}, later(36))).status).toBe(
      "confirmed",
    );
  });

  it("keeps a closed tryout in view only for the family still paying", async () => {
    const tryout = await tryoutWith({ capacity: 4 });
    await holdFor(ana, tryout.id);
    await pg.exec(
      `UPDATE training_tryouts SET signup_open = false WHERE id = '${tryout.id}'`,
    );
    const seen = async (personId: string, at = now) =>
      (await openTryouts(player(personId), { programId: ids.elite }, at)).items;
    const [mine] = await seen(ana);
    expect(mine!.people[0]!.registration).toMatchObject({
      status: "pending-payment",
    });
    expect(await seen(bo)).toEqual([]);
    expect(await seen(ana, later(36))).toEqual([]);
  });

  it("frees the place when the unpaid order is released", async () => {
    const tryout = await tryoutWith({ capacity: 1 });
    await holdFor(ana, tryout.id);
    await releaseUnpaidOrder({
      orderId,
      now: later(1),
      traceId: "test",
      action: "order.checkout_expired",
    });
    expect((await register(bo, tryout.id)).status).toBe("confirmed");
  });

  it("gives a family that paid its place, however late the money lands", async () => {
    const tryout = await tryoutWith({ capacity: 1 });
    await holdFor(ana, tryout.id);
    await register(bo, tryout.id, {}, later(36));
    await paid();
    await paid();
    const { items } = await listAttendees(owner, tryout.id);
    expect(items.map((item) => item.person.personId).sort()).toEqual(
      [ana, bo].sort(),
    );
  });

  it("closes the registration when staff take a player off the list", async () => {
    const tryout = await tryoutWith({ capacity: 1 });
    await register(ana, tryout.id);
    await removeAttendee(owner, { tryoutId: tryout.id, personId: ana });
    const row = await one<{ status: string }>(
      `SELECT status FROM training_tryout_registrations WHERE person_id = '${ana}'`,
    );
    expect(row.status).toBe("cancelled");
    expect((await register(ana, tryout.id)).status).toBe("confirmed");
  });
});

/**
 * Elite's "Gold" asks families to accept, and offers Premier's "Black"
 * over cost or travel. Black takes two players and has one.
 */
async function invite(options: { blackLimit?: number } = {}) {
  const team = async (
    programId: string,
    name: string,
    colourKey: "tide" | "reef",
    playerIds: readonly string[],
    playerLimit?: number,
  ) => {
    let { draft } = await createTeam(owner, {
      programId,
      version: 0,
      name,
      colourKey,
      ...(playerLimit ? { playerLimit } : {}),
    });
    const teamId = draft.teams[0]!.id;
    ({ draft } = await setCoach(owner, {
      programId,
      version: draft.version,
      teamId,
      personId: academy.coach,
      role: "head",
    }));
    for (const personId of playerIds) {
      ({ draft } = await placePlayer(owner, {
        programId,
        version: draft.version,
        teamId,
        personId,
      }));
    }
    return { teamId, version: draft.version };
  };
  const black = await team(
    ids.premier,
    "Black",
    "reef",
    [cy],
    options.blackLimit ?? 2,
  );
  await publishNow(owner, { programId: ids.premier, version: black.version });
  const gold = await team(ids.elite, "Gold", "tide", [ana, bo, junior]);
  let { draft } = await setInvitation(owner, {
    programId: ids.elite,
    version: gold.version,
    asksToAccept: true,
    answerBy: later(60 * 24).toISOString(),
  });
  ({ draft } = await setStepDownTeam(owner, {
    programId: ids.elite,
    version: draft.version,
    teamId: gold.teamId,
    stepDownTeamId: black.teamId,
  }));
  ({ draft } = await publishNow(owner, {
    programId: ids.elite,
    version: draft.version,
  }));
  expect(draft.status).toBe("published");
  const resultOf = async (personId: string) =>
    (
      await one<{ id: string }>(
        `SELECT id FROM training_team_results WHERE person_id = '${personId}' AND team_id = '${gold.teamId}'`,
      )
    ).id;
  return { gold: gold.teamId, black: black.teamId, draft, resultOf };
}

describe("answering an invitation", () => {
  it("invites the players, and accepting makes the place theirs", async () => {
    const { draft, resultOf } = await invite();
    expect(draft.teams[0]!.stepDownTeam?.name).toBe("Black");
    expect(draft.teams[0]!.players.map((row) => row.answer)).toEqual([
      "pending",
      "pending",
      "pending",
    ]);
    const participant = () =>
      one<{ status: string }>(
        `SELECT status FROM training_program_participants WHERE program_id = '${ids.elite}' AND person_id = '${ana}'`,
      );
    expect((await participant()).status).toBe("invited");
    // A sealed card gives nothing away.
    const [card] = (await myResults(player(ana))).items;
    expect(card).toMatchObject({ state: "sealed" });
    expect(card!.answer).toBeUndefined();

    const resultId = await resultOf(ana);
    const opened = trainingTeamsRevealSchema.parse(
      await openResult(player(ana), resultId, now),
    );
    expect(opened).toMatchObject({
      invitation: { answer: "pending", closed: false },
    });
    const accepted = await acceptInvitation(family(ana), resultId);
    expect(accepted).toMatchObject({ invitation: { answer: "accepted" } });
    // Twice is once.
    await acceptInvitation(family(ana), resultId);
    expect((await participant()).status).toBe("active");
    await expect(
      declineInvitation(family(ana), { resultId, reason: "other" }),
    ).rejects.toThrow("already answered");
  });

  it("has a guardian answer for a junior", async () => {
    const { resultOf } = await invite();
    const resultId = await resultOf(junior);
    await expect(acceptInvitation(family(junior), resultId)).rejects.toThrow(
      "Ask your parent or guardian",
    );
    await expect(
      acceptInvitation(family(ids.unverified), resultId),
    ).rejects.toThrow("not found");
    expect(
      await acceptInvitation(family(ids.guardian), resultId),
    ).toMatchObject({ invitation: { answer: "accepted" } });
  });

  it("offers the lower team over cost or travel, and moves the family in one step", async () => {
    const { black, resultOf } = await invite();
    const resultId = await resultOf(ana);
    expect(
      await readStepDown(player(ana), { resultId, reason: "schedule" }, now),
    ).toEqual({});
    const { offer } = trainingTeamsStepDownSchema.parse(
      await readStepDown(player(ana), { resultId, reason: "cost" }, now),
    );
    expect(offer).toMatchObject({
      team: { teamId: black, name: "Black", players: [] },
      placesLeft: 1,
    });
    const answered = trainingTeamsRevealSchema.parse(
      await declineInvitation(family(ana), {
        resultId,
        reason: "cost",
        note: "Dues are a stretch this year.",
        takeTeamId: black,
      }),
    );
    expect(answered).toMatchObject({
      team: { players: [] },
      invitation: {
        answer: "declined",
        declineReason: "cost",
        steppedTo: { teamId: black, programTitle: "Premier" },
      },
    });
    const elite = await getDraft(owner, ids.elite);
    expect(elite.teams[0]!.players).toHaveLength(2);
    expect(elite.declined).toMatchObject([
      {
        person: { personId: ana },
        reason: "cost",
        note: "Dues are a stretch this year.",
        steppedTo: { name: "Black" },
      },
    ]);
    const premier = await getDraft(owner, ids.premier);
    expect(
      premier.teams[0]!.players.map((row) => row.person.personId),
    ).toContain(ana);
    const statuses = await pg.query<{ program_id: string; status: string }>(
      `SELECT program_id, status FROM training_program_participants WHERE person_id = '${ana}' ORDER BY program_id`,
    );
    expect(statuses.rows.map((row) => row.status)).toEqual([
      "removed",
      "active",
    ]);
  });

  it("keeps the first place when the lower team fills up in between", async () => {
    const { black, resultOf } = await invite();
    const [first, second] = [await resultOf(ana), await resultOf(bo)];
    for (const [who, resultId] of [
      [ana, first],
      [bo, second],
    ] as const) {
      expect(
        (await readStepDown(player(who), { resultId, reason: "travel" }, now))
          .offer,
      ).toBeDefined();
    }
    await declineInvitation(family(ana), {
      resultId: first,
      reason: "travel",
      takeTeamId: black,
    });
    await expect(
      declineInvitation(family(bo), {
        resultId: second,
        reason: "travel",
        takeTeamId: black,
      }),
    ).rejects.toThrow("You still have your first place");
    expect(await openResult(player(bo), second, now)).toMatchObject({
      invitation: { answer: "pending" },
    });
    // Nothing is offered any more, and a plain no still works.
    expect(
      await readStepDown(
        player(bo),
        { resultId: second, reason: "travel" },
        now,
      ),
    ).toEqual({});
    expect(
      await declineInvitation(family(bo), {
        resultId: second,
        reason: "travel",
      }),
    ).toMatchObject({ invitation: { answer: "declined" } });
  });

  it("offers nothing when the lower team is full", async () => {
    const { resultOf } = await invite({ blackLimit: 1 });
    expect(
      await readStepDown(
        player(ana),
        { resultId: await resultOf(ana), reason: "cost" },
        now,
      ),
    ).toEqual({});
  });

  it("closes at the answer-by time until the club gives more", async () => {
    const { draft, resultOf } = await invite();
    const resultId = await resultOf(ana);
    const late = later(60 * 25);
    await expect(acceptInvitation(family(ana, late), resultId)).rejects.toThrow(
      "The time to answer has passed",
    );
    expect(await openResult(player(ana), resultId, late)).toMatchObject({
      invitation: { closed: true },
    });
    await expect(
      setInvitation(owner, {
        programId: ids.elite,
        version: draft.version,
        asksToAccept: false,
        answerBy: null,
      }),
    ).rejects.toThrow("only the answer-by time");
    await setInvitation(owner, {
      programId: ids.elite,
      version: draft.version,
      asksToAccept: true,
      answerBy: later(60 * 48).toISOString(),
    });
    expect(await acceptInvitation(family(ana, late), resultId)).toMatchObject({
      invitation: { answer: "accepted" },
    });
  });

  it("asks again when staff place a family that said no, and never after removal", async () => {
    const { gold, resultOf } = await invite();
    const resultId = await resultOf(ana);
    await declineInvitation(family(ana), { resultId, reason: "other-team" });
    let draft = await getDraft(owner, ids.elite);
    ({ draft } = await placePlayer(owner, {
      programId: ids.elite,
      version: draft.version,
      teamId: gold,
      personId: ana,
    }));
    expect(draft.declined).toEqual([]);
    expect(await openResult(player(ana), resultId, now)).toMatchObject({
      invitation: { answer: "pending" },
    });
    await unplacePlayer(owner, {
      programId: ids.elite,
      version: draft.version,
      personId: ana,
      note: "Moved away",
    });
    await expect(acceptInvitation(family(ana), resultId)).rejects.toThrow(
      "not found",
    );
  });
});
