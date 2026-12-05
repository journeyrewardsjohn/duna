/**
 * Smart check-in against every real migration in in-memory Postgres: the
 * pass code, who may resolve and confirm (front desk, coach, scorekeeper),
 * what each role learns about money, blockers and the window, the existing
 * attendance writers, idempotency, a coach's arrival and the self seam.
 */
import { PASS_CODE_STATIC_WINDOW, parsePassCode } from "@duna/core";
import * as schema from "@duna/db/schema";
import { log } from "@duna/observability";
import { drizzle } from "drizzle-orm/pglite";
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
  academy,
  applyAllMigrations,
  createCatalogTestDatabase,
  seedAcademy,
  testActor,
} from "../../catalog-booking.test-support";
import { startCatalogCheckout } from "../../catalog-checkout";
import type { ApiActor } from "../../context";
import { createApiContext } from "../../context";
import { loadMemberWalletPassRecord } from "../../member-card-service";
import { roleScopes } from "../../role-scopes";
import { createCaller } from "../../router";
import { issuePassCode } from "./pass";

void drizzle;
void schema;
const { pg, db } = createCatalogTestDatabase();
state.db = db;
const { org, coach, owner, players, item, variant, occurrence } = academy;

/** Thirty minutes before the academy's session starts. */
const at = new Date("2026-12-10T16:30:00.000Z");
const otherOrg = "11000000-0000-4000-8000-000000000001";
const venue = "61000000-0000-4000-8000-000000000001";
const court = "62000000-0000-4000-8000-000000000001";
const booking = "63000000-0000-4000-8000-000000000001";
const program = "64000000-0000-4000-8000-000000000001";
const openPlay = "65000000-0000-4000-8000-000000000001";
const eventSession = "65000000-0000-4000-8000-000000000002";
const eventOrder = "66000000-0000-4000-8000-000000000001";
const tier = "67000000-0000-4000-8000-000000000001";
const waiver = "68000000-0000-4000-8000-000000000001";
const junior = "31000000-0000-4000-8000-000000000001";
const stranger = "31000000-0000-4000-8000-000000000002";
const [booked, alsoBooked, courtPlayer, member, lapsedMember, eventPlayer] =
  players as unknown as [string, string, string, string, string, string];
const deskPerson = players[6]!;
const scorerPerson = players[7]!;

const staff = (
  personId: string,
  role: "front-desk" | "coach" | "scorekeeper" | "manager",
): ApiActor => ({
  ...testActor(personId, org),
  roles: [role],
  scopes: roleScopes[role],
});
const frontDesk = staff(deskPerson, "front-desk");
const coachActor = staff(coach, "coach");
const scorer = staff(scorerPerson, "scorekeeper");
const manager = staff(owner, "manager");

const api = (actor: ApiActor, now = at) =>
  createCaller(createApiContext({ actor, now }));
const key = () => crypto.randomUUID();
const iso = at.toISOString();

function book(personId: string) {
  return startCatalogCheckout({
    actor: testActor(personId),
    catalogItemId: item,
    catalogVariantId: variant,
    paymentMethod: "credit",
    quantity: 1,
    catalogSessionOccurrenceId: occurrence,
    successUrl: "",
    cancelUrl: "",
    idempotencyKey: crypto.randomUUID(),
    requestId: crypto.randomUUID(),
    now: academy.now,
  });
}

async function count(table: string, where = "true") {
  const result = await pg.query<{ count: number }>(
    `select count(*)::int as count from ${table} where ${where}`,
  );
  return result.rows[0]!.count;
}

const codeFor = async (personId: string) =>
  (await issuePassCode({ personId, now: at, mode: "rotating" })).code;

const confirm = (
  actor: ApiActor,
  personId: string,
  target: { kind: string; id: string },
  extra: Record<string, unknown> = {},
) =>
  api(actor).operator.checkIn.confirm({
    personId,
    target: target as never,
    at: iso,
    surface: "desk",
    method: "scanner",
    idempotencyKey: key(),
    ...extra,
  });

beforeAll(() => applyAllMigrations(pg), 120_000);
afterAll(() => pg.close());
beforeEach(async () => {
  await seedAcademy(pg);
  await pg.exec(`
    INSERT INTO people (id, display_name, handle, is_minor, avatar_url)
      VALUES ('${junior}', 'Mia Lewis', 'mia-lewis', true, 'https://example.test/mia.jpg'),
             ('${stranger}', 'Somebody Else', 'somebody-else', false, null);
    UPDATE people SET avatar_url = 'https://example.test/p1.jpg' WHERE id = '${booked}';
    INSERT INTO guardianships (guardian_id, minor_id, relationship, verified, review_status, can_approve_spending)
      VALUES ('${alsoBooked}', '${junior}', 'parent', true, 'verified', true);
    INSERT INTO organization_participants (organization_id, person_id, relationship, status)
      VALUES ('${org}', '${junior}', 'player', 'active');
    INSERT INTO organizations (id, slug, name, currency, timezone)
      VALUES ('${otherOrg}', 'other-club', 'Other Club', 'USD', 'UTC');
    INSERT INTO organization_memberships (organization_id, person_id, role)
      VALUES ('${org}', '${deskPerson}', 'front-desk'), ('${org}', '${scorerPerson}', 'scorekeeper');
    INSERT INTO venues (id, organization_id, slug, name, timezone)
      VALUES ('${venue}', '${org}', 'pier', 'Pier Courts', 'UTC');
    INSERT INTO courts (id, venue_id, name, qr_token) VALUES ('${court}', '${venue}', 'Court 3', 'court-3-token');
    INSERT INTO court_bookings (id, organization_id, venue_id, court_id, person_id, starts_at, ends_at, status, payment_mode, total_amount_minor, idempotency_key)
      VALUES ('${booking}', '${org}', '${venue}', '${court}', '${courtPlayer}', '2026-12-10T17:00:00Z', '2026-12-10T18:00:00Z', 'confirmed', 'split', 4000, 'check-in-booking');
    INSERT INTO court_booking_participants (booking_id, person_id, invite_token, role, status, share_amount_minor)
      VALUES ('${booking}', '${courtPlayer}', 'check-in-token', 'organizer', 'organizer', 2000);
    INSERT INTO programs (id, organization_id, slug, title, kind, status)
      VALUES ('${program}', '${org}', 'open-play', 'Open play', 'open-play', 'published');
    INSERT INTO sessions (id, program_id, venue_id, title, slug, starts_at, ends_at, timezone, status, capacity)
      VALUES ('${openPlay}', '${program}', '${venue}', 'Open play', 'open-play-thu', '2026-12-10T16:00:00Z', '2026-12-10T19:00:00Z', 'UTC', 'published', 40),
             ('${eventSession}', null, '${venue}', 'Winter Doubles', 'winter-doubles', '2026-12-10T17:00:00Z', '2026-12-10T22:00:00Z', 'UTC', 'published', 40);
    INSERT INTO orders (id, organization_id, buyer_person_id, status, currency, subtotal_minor, total_minor, idempotency_key)
      VALUES ('${eventOrder}', '${org}', '${eventPlayer}', 'paid', 'USD', 3500, 3500, 'check-in-event-order');
    INSERT INTO registrations (session_id, person_id, status, eligibility_decision, order_id)
      VALUES ('${eventSession}', '${eventPlayer}', 'confirmed', '{}'::jsonb, '${eventOrder}');
    INSERT INTO membership_tiers (id, organization_id, code, name, price_minor, currency, interval)
      VALUES ('${tier}', '${org}', 'sand', 'Sand Club', 5000, 'USD', 'month');
    INSERT INTO memberships (person_id, tier_id, status)
      VALUES ('${member}', '${tier}', 'active'), ('${lapsedMember}', '${tier}', 'canceled');
  `);
  await book(booked);
  await book(alsoBooked);
});

describe("the pass code", () => {
  it("carries one pass, signed, and nothing about the person", async () => {
    const code = await codeFor(booked);
    const parsed = parsePassCode(code)!;
    expect(parsed.window).not.toBe(PASS_CODE_STATIC_WINDOW);
    const row = await pg.query<{
      display_name: string;
      duna_member_id: string;
    }>(
      `select display_name, duna_member_id from people where id = '${booked}'`,
    );
    expect(code).not.toContain(row.rows[0]!.duna_member_id);
    expect(code.toLowerCase()).not.toContain("player");
    // One pass per person however often a code is drawn.
    await codeFor(booked);
    expect(await count("member_passes", `person_id = '${booked}'`)).toBe(1);
  });

  it("is what the wallet card and the wallet file carry", async () => {
    const card = await loadMemberWalletPassRecord({
      personId: booked,
      now: at,
    });
    const file = await loadMemberWalletPassRecord({
      personId: booked,
      now: at,
      surface: "wallet-file",
    });
    expect(parsePassCode(card!.credentialPayload)?.key).toBe(
      parsePassCode(file!.credentialPayload)?.key,
    );
    expect(parsePassCode(file!.credentialPayload)?.window).toBe(
      PASS_CODE_STATIC_WINDOW,
    );
    const resolved = await api(frontDesk).operator.checkIn.resolve({
      code: file!.credentialPayload,
      at: iso,
    });
    expect(resolved.outcome).toBe("matched");
    expect(resolved.codeFreshness).toBe("static");
  });

  it("resolves a fresh code, an old screenshot and the earlier credential", async () => {
    const fresh = await api(frontDesk).operator.checkIn.resolve({
      code: `]Q1${await codeFor(booked)}\r`,
      at: iso,
    });
    expect(fresh).toMatchObject({ outcome: "matched", codeFreshness: "fresh" });
    const old = (
      await issuePassCode({
        personId: booked,
        now: new Date(at.getTime() - 3 * 3_600_000),
        mode: "rotating",
      })
    ).code;
    const stale = await api(frontDesk).operator.checkIn.resolve({
      code: old,
      at: iso,
    });
    expect(stale).toMatchObject({ outcome: "matched", codeFreshness: "stale" });
    expect(stale.person?.id).toBe(booked);
    const token = await pg.query<{ membership_qr_token: string }>(
      `select membership_qr_token from people where id = '${booked}'`,
    );
    const legacy = await api(frontDesk).operator.checkIn.resolve({
      code: `duna:member:v1:${token.rows[0]!.membership_qr_token}`,
      at: iso,
    });
    expect(legacy).toMatchObject({
      outcome: "matched",
      codeFreshness: "legacy",
    });
  });

  it("answers not found for a forged signature or an unknown pass", async () => {
    const code = await codeFor(booked);
    const forged = `${code.slice(0, -1)}${code.endsWith("0") ? "1" : "0"}`;
    for (const bad of [forged, "DP1" + "0".repeat(45), "hello there friend"]) {
      const answer = await api(frontDesk).operator.checkIn.resolve({
        code: bad,
        at: iso,
      });
      expect(answer.outcome).toBe("not-found");
      expect(answer.person).toBeUndefined();
    }
  });

  it("stops resolving when the pass is replaced; the new one works", async () => {
    const before = await codeFor(booked);
    const token = await pg.query<{ membership_qr_token: string }>(
      `select membership_qr_token from people where id = '${booked}'`,
    );
    await expect(
      api(coachActor).operator.checkIn.replacePass({
        personId: booked,
        reason: "lost",
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await api(frontDesk).operator.checkIn.replacePass({
      personId: booked,
      reason: "lost",
      confirmed: true,
      idempotencyKey: key(),
    });
    const resolve = (code: string) =>
      api(frontDesk).operator.checkIn.resolve({ code, at: iso });
    expect((await resolve(before)).outcome).toBe("pass-revoked");
    expect((await resolve(before)).person).toBeUndefined();
    expect(
      (await resolve(`duna:member:v1:${token.rows[0]!.membership_qr_token}`))
        .outcome,
    ).toBe("not-found");
    expect((await resolve(await codeFor(booked))).outcome).toBe("matched");
    expect(await count("audit_log", "action = 'check-in.pass_replaced'")).toBe(
      1,
    );
  });

  it("tells a club nothing about someone who has nothing to do with it", async () => {
    const answer = await api(frontDesk).operator.checkIn.resolve({
      code: await codeFor(stranger),
      at: iso,
    });
    expect(answer.outcome).toBe("not-at-this-club");
    expect(answer.person).toBeUndefined();
    expect(JSON.stringify(answer)).not.toContain("Somebody");
  });
});

describe("resolve", () => {
  it("answers the person, their membership and the best match first", async () => {
    const answer = await api(frontDesk).operator.checkIn.resolve({
      code: await codeFor(booked),
      at: iso,
    });
    expect(answer.person).toEqual({
      id: booked,
      displayName: "Player 1",
      photoUrl: "https://example.test/p1.jpg",
      isJunior: false,
    });
    expect(answer.membership).toEqual({ state: "none" });
    expect(answer.matches[0]).toMatchObject({
      target: { kind: "catalog-session", id: occurrence },
      title: "Group training",
      state: "ready",
      booked: true,
      blockers: [],
    });
    expect(answer.settings).toMatchObject({
      opensMinutesBefore: 60,
      closesMinutesAfterEnd: 0,
      autoConfirm: false,
    });
  });

  it("lists open play a member's membership covers after their booking", async () => {
    await book(member);
    const answer = await api(frontDesk).operator.checkIn.resolve({
      personId: member,
      at: iso,
    });
    expect(answer.membership).toMatchObject({
      state: "active",
      planName: "Sand Club",
    });
    expect(answer.matches.map((match) => match.target.kind)).toEqual([
      "catalog-session",
      "member-entry",
    ]);
    expect(answer.matches[1]).toMatchObject({
      label: "open-play",
      booked: false,
      state: "ready",
      placeName: "Pier Courts",
    });
  });

  it("blocks open play on a lapsed membership; a non-member is just not booked", async () => {
    const lapsed = await api(frontDesk).operator.checkIn.resolve({
      personId: lapsedMember,
      at: iso,
    });
    expect(lapsed.membership?.state).toBe("lapsed");
    expect(lapsed.matches[0]).toMatchObject({
      state: "blocked",
      blockers: [
        {
          code: "membership-lapsed",
          action: { kind: "renew-membership" },
        },
      ],
    });
    const walkIn = await api(frontDesk).operator.checkIn.resolve({
      personId: junior,
      at: iso,
    });
    // Not booked on anything: no match is invented, the desk may book them.
    expect(walkIn).toMatchObject({
      outcome: "matched",
      matches: [],
      canBook: true,
    });
  });

  it("says too early outside the club's window and reopens when the club widens it", async () => {
    const early = new Date("2026-12-10T15:30:00.000Z");
    const resolveEarly = () =>
      api(frontDesk, early).operator.checkIn.resolve({
        personId: booked,
        at: early.toISOString(),
      });
    expect((await resolveEarly()).matches[0]).toMatchObject({
      state: "blocked",
      blockers: [{ code: "too-early" }],
    });
    await api(frontDesk).operator.checkIn.setSettings({
      opensMinutesBefore: 120,
      idempotencyKey: key(),
    });
    expect((await resolveEarly()).matches[0]?.state).toBe("ready");
    const late = new Date("2026-12-10T18:20:00.000Z");
    const afterEnd = await api(frontDesk, late).operator.checkIn.resolve({
      personId: booked,
      at: late.toISOString(),
    });
    expect(afterEnd.matches[0]?.blockers[0]?.code).toBe("too-late");
    // Tomorrow's bookings are not "nearby in time".
    const dayBefore = new Date("2026-12-09T16:30:00.000Z");
    const none = await api(frontDesk, dayBefore).operator.checkIn.resolve({
      personId: booked,
      at: dayBefore.toISOString(),
    });
    expect(none).toMatchObject({ outcome: "matched", matches: [] });
  });

  it("blocks on an unsigned waiver with the address to sign at", async () => {
    await pg.exec(`
      INSERT INTO waiver_documents (id, organization_id, title, slug, status)
        VALUES ('${waiver}', '${org}', 'Club waiver', 'club-waiver', 'active');
      INSERT INTO waiver_assignments (organization_id, waiver_document_id, scope, required)
        VALUES ('${org}', '${waiver}', 'all-members', true);
    `);
    const answer = await api(coachActor).operator.checkIn.resolve({
      personId: booked,
      at: iso,
    });
    const blocker = answer.matches[0]!.blockers[0]!;
    expect(blocker.code).toBe("waiver-unsigned");
    expect(blocker.action).toMatchObject({
      kind: "sign-waiver",
      documentTitle: "Club waiver",
    });
    expect(
      blocker.action?.kind === "sign-waiver" && blocker.action.url,
    ).toContain(`waiverDocumentId=${waiver}`);
  });

  it("G7: a new waiver version, or half a junior's signatures, does not block check-in", async () => {
    const v1 = "68000000-0000-4000-8000-0000000000a1";
    const v2 = "68000000-0000-4000-8000-0000000000a2";
    const blockers = async () =>
      (
        await api(coachActor).operator.checkIn.resolve({
          personId: booked,
          at: iso,
        })
      ).matches[0]!.blockers.map((blocker) => blocker.code);
    const sign = (version: string, role: string) =>
      pg.exec(`
        INSERT INTO waiver_executions (organization_id, waiver_document_id,
          waiver_version_id, subject_person_id, signer_person_id, signer_role,
          typed_legal_name, content_hash, expires_at)
        VALUES ('${org}', '${waiver}', '${version}', '${booked}', '${booked}',
          '${role}', 'Signed', 'hash', '2027-12-01T00:00:00Z');
      `);
    await pg.exec(`
      INSERT INTO waiver_documents (id, organization_id, title, slug, status)
        VALUES ('${waiver}', '${org}', 'Club waiver', 'club-waiver', 'active');
      INSERT INTO waiver_versions (id, waiver_document_id, version, title, markdown,
          content_hash, player_acknowledgement_minimum_age)
        VALUES ('${v1}', '${waiver}', 1, 'Club waiver', 'One', 'h1', 13),
               ('${v2}', '${waiver}', 2, 'Club waiver', 'Two', 'h2', 13);
      UPDATE waiver_documents SET current_version_id = '${v1}' WHERE id = '${waiver}';
      INSERT INTO waiver_assignments (organization_id, waiver_document_id, scope, required)
        VALUES ('${org}', '${waiver}', 'all-members', true);
    `);
    await sign(v1, "adult-player");
    expect(await blockers()).toEqual([]);
    // The club publishes version 2: the version 1 signature no longer counts.
    await pg.exec(
      `UPDATE waiver_documents SET current_version_id = '${v2}' WHERE id = '${waiver}'`,
    );
    expect(await blockers()).toEqual(["waiver-unsigned"]);
    // A teen: their own acknowledgement alone is half the signatures.
    await pg.exec(
      `UPDATE people SET is_minor = true, age_band = 'teen' WHERE id = '${booked}'`,
    );
    await sign(v2, "player-acknowledgement");
    expect(await blockers()).toEqual(["waiver-unsigned"]);
    await sign(v2, "parent-or-guardian");
    expect(await blockers()).toEqual([]);
  });

  it("rejects a scan time far from the server's clock", async () => {
    await expect(
      api(frontDesk).operator.checkIn.resolve({
        personId: booked,
        at: "2026-12-12T16:30:00.000Z",
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});

describe("money, by role", () => {
  const resolveCourt = (actor: ApiActor) =>
    api(actor).operator.checkIn.resolve({ personId: courtPlayer, at: iso });

  it("a manager sees the amount owed", async () => {
    const match = (await resolveCourt(manager)).matches[0]!;
    expect(match.state).toBe("blocked");
    expect(match.blockers[0]).toMatchObject({ code: "payment-owed" });
    expect(match.payment).toEqual({ amountMinor: 2000, currency: "USD" });
  });

  it("the front desk sees that payment is owed, never the amount, and may take it", async () => {
    const answer = await resolveCourt(frontDesk);
    const match = answer.matches[0]!;
    expect(match.payment).toEqual({});
    expect(match.blockers[0]).toMatchObject({
      code: "payment-owed",
      message: "Payment owed.",
      action: {
        kind: "take-payment",
        scheduleSource: "court-booking",
        scheduleItemId: booking,
        localDate: "2026-12-10",
      },
    });
    expect(JSON.stringify(answer)).not.toMatch(/2000|amountMinor/);
  });

  it("a coach sees none of someone else's court booking", async () => {
    const answer = await resolveCourt(coachActor);
    expect(answer.outcome).toBe("not-on-your-sessions");
    expect(answer.person).toBeUndefined();
  });

  it("a coach sees payment owed on their own session without the amount or a payment action", async () => {
    await pg.exec(
      `update orders set status = 'pending', total_minor = 2500, subtotal_minor = 2500
         where id in (select order_id from catalog_fulfillments where person_id = '${booked}')`,
    );
    const match = (
      await api(coachActor).operator.checkIn.resolve({
        personId: booked,
        at: iso,
      })
    ).matches[0]!;
    expect(match.blockers[0]).toEqual({
      code: "payment-owed",
      message: "Payment owed.",
    });
    expect(match.payment).toEqual({});
    const seen = (
      await api(manager).operator.checkIn.resolve({ personId: booked, at: iso })
    ).matches[0]!;
    expect(seen.payment).toEqual({ amountMinor: 2500, currency: "USD" });
  });

  it("a role with no payment scope is told to see the desk, not that money is owed", async () => {
    const answer = await resolveCourt({
      ...frontDesk,
      scopes: ["sessions:read", "sessions:write", "members:read"],
    });
    expect(answer.matches[0]!.blockers[0]!.code).toBe("desk-hold");
    expect(answer.matches[0]!.payment).toBeUndefined();
    expect(JSON.stringify(answer)).not.toMatch(/owed|2000/i);
  });

  it("a paid event entry is ready", async () => {
    const answer = await api(frontDesk).operator.checkIn.resolve({
      personId: eventPlayer,
      at: iso,
    });
    expect(answer.matches[0]).toMatchObject({
      target: { kind: "session", id: eventSession },
      state: "ready",
    });
    expect(answer.matches[0]!.payment).toBeUndefined();
  });
});

describe("roles", () => {
  it("a scorekeeper can neither resolve nor confirm nor read the list", async () => {
    const calls = [
      () => api(scorer).operator.checkIn.resolve({ personId: booked, at: iso }),
      () =>
        confirm(scorer, booked, { kind: "catalog-session", id: occurrence }),
      () => api(scorer).operator.checkIn.today({ at: iso }),
      () => api(scorer).operator.checkIn.search({ query: "Player" }),
    ];
    for (const call of calls) {
      await expect(call()).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    expect(await count("check_ins")).toBe(0);
  });

  it("a coach checks a player in to the session the coach runs", async () => {
    const answer = await api(coachActor).operator.checkIn.resolve({
      code: await codeFor(booked),
      at: iso,
    });
    expect(answer.canOverride).toBe(false);
    expect(answer.matches).toHaveLength(1);
    const done = await confirm(
      coachActor,
      booked,
      { kind: "catalog-session", id: occurrence },
      { surface: "pro", method: "camera" },
    );
    expect(done.status).toBe("checked-in");
    expect(
      await count(
        "participation_attendance",
        `status = 'attended' and marked_by_person_id = '${coach}'`,
      ),
    ).toBe(1);
  });

  it("a coach cannot check someone in to what the coach does not run, or override", async () => {
    expect(
      await confirm(coachActor, courtPlayer, {
        kind: "court-booking",
        id: booking,
      }),
    ).toMatchObject({
      status: "refused",
      refusal: { code: "TARGET_NOT_AVAILABLE" },
    });
    const early = new Date("2026-12-10T15:00:00.000Z");
    const refused = await api(coachActor, early).operator.checkIn.confirm({
      personId: booked,
      target: { kind: "catalog-session", id: occurrence },
      override: { reason: "Came early to warm up" },
      at: early.toISOString(),
      surface: "pro",
      method: "camera",
      idempotencyKey: key(),
    });
    expect(refused.refusal?.code).toBe("OVERRIDE_NOT_ALLOWED");
    expect(await count("check_ins")).toBe(0);
  });

  it("only the desk finds people by name; another club's ids find nothing", async () => {
    const found = await api(frontDesk).operator.checkIn.search({
      query: "player 1",
    });
    expect(found.people.map((person) => person.displayName)).toEqual([
      "Player 1",
    ]);
    await expect(
      api(coachActor).operator.checkIn.search({ query: "player" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    const elsewhere = await api({
      ...frontDesk,
      organizationId: otherOrg,
    }).operator.checkIn.resolve({ personId: booked, at: iso });
    expect(elsewhere.outcome).toBe("not-at-this-club");
  });
});

describe("confirm", () => {
  const target = { kind: "catalog-session", id: occurrence };

  it("records through the catalog attendance writer, once, audited", async () => {
    const audits = await count("audit_log");
    const first = await confirm(frontDesk, booked, target);
    expect(first).toMatchObject({
      status: "checked-in",
      checkedInAt: iso,
    });
    expect(await count("participation_attendance", `status = 'attended'`)).toBe(
      1,
    );
    expect(await count("check_ins", `person_id = '${booked}'`)).toBe(1);
    expect(await count("audit_log", "action = 'check-in.confirmed'")).toBe(1);
    expect(
      await count("audit_log", "action = 'participation.attendance_recorded'"),
    ).toBe(1);
    // A second press (a new key) and a replay (the same key) change nothing.
    const again = await confirm(frontDesk, booked, target);
    expect(again.status).toBe("already-checked-in");
    const idempotencyKey = key();
    const input = {
      personId: alsoBooked,
      target: target as never,
      at: iso,
      surface: "desk" as const,
      method: "scanner" as const,
      idempotencyKey,
    };
    const one = await api(frontDesk).operator.checkIn.confirm(input);
    const two = await api(frontDesk).operator.checkIn.confirm(input);
    expect(two).toEqual(one);
    expect(await count("check_ins")).toBe(2);
    expect(await count("participation_attendance")).toBe(2);
    expect(await count("audit_log")).toBe(audits + 4);
    const resolved = await api(frontDesk).operator.checkIn.resolve({
      personId: booked,
      at: iso,
    });
    expect(resolved.matches[0]).toMatchObject({
      state: "checked-in",
      blockers: [],
    });
  });

  it("F24: attendance commits, the ledger insert never happens, and the retry that reads checked in repairs the list", async () => {
    await confirm(frontDesk, booked, target);
    // A crash between the two commits: attended, missing from the list.
    await pg.exec(`delete from check_ins`);
    expect(await count("participation_attendance", `status = 'attended'`)).toBe(
      1,
    );
    const retry = await confirm(frontDesk, booked, target);
    expect(retry.status).toBe("already-checked-in");
    expect(await count("check_ins", `person_id = '${booked}'`)).toBe(1);
    expect(
      await count("audit_log", "action = 'check-in.ledger_repaired'"),
    ).toBe(1);
    // Repeating it writes nothing more.
    await confirm(frontDesk, booked, target);
    expect(await count("check_ins")).toBe(1);
    expect(
      await count("audit_log", "action = 'check-in.ledger_repaired'"),
    ).toBe(1);
    const today = await api(frontDesk).operator.checkIn.today({ at: iso });
    expect(JSON.stringify(today)).toContain("Group training");
  });

  it("records an event entry through the session writer", async () => {
    const done = await confirm(frontDesk, eventPlayer, {
      kind: "session",
      id: eventSession,
    });
    expect(done.status).toBe("checked-in");
    expect(
      await count(
        "registrations",
        `session_id = '${eventSession}' and status = 'checked-in'`,
      ),
    ).toBe(1);
    expect(await count("session_attendance", `status = 'attended'`)).toBe(1);
    expect(
      await count("audit_log", "action = 'session.attendance_recorded'"),
    ).toBe(1);
  });

  it("refuses a blocked check-in without a reason, and records the override with one", async () => {
    const courtTarget = { kind: "court-booking", id: booking };
    const refused = await confirm(frontDesk, courtPlayer, courtTarget);
    expect(refused).toMatchObject({
      status: "refused",
      refusal: { code: "BLOCKED", blockers: [{ code: "payment-owed" }] },
    });
    expect(await count("activity_attendance")).toBe(0);
    await expect(
      confirm(frontDesk, courtPlayer, courtTarget, {
        override: { reason: "x" },
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const done = await confirm(frontDesk, courtPlayer, courtTarget, {
      override: { reason: "Paying after the game, agreed with Dana" },
    });
    expect(done.status).toBe("checked-in");
    expect(
      await count(
        "activity_attendance",
        `status = 'attended' and source = 'member-qr'`,
      ),
    ).toBe(1);
    const ledger = await pg.query<{
      overridden_blockers: string[];
      override_reason: string;
    }>(`select overridden_blockers, override_reason from check_ins`);
    expect(ledger.rows[0]).toEqual({
      overridden_blockers: ["payment-owed"],
      override_reason: "Paying after the game, agreed with Dana",
    });
    expect(
      await count("audit_log", "action = 'check-in.confirmed_with_override'"),
    ).toBe(1);
    // The override changed no money.
    expect(
      await count("court_booking_participants", "paid_at is not null"),
    ).toBe(0);
  });

  it("records a member's entry to open play in the ledger only", async () => {
    const done = await confirm(frontDesk, member, {
      kind: "member-entry",
      id: openPlay,
    });
    expect(done.status).toBe("checked-in");
    expect(await count("check_ins", `target_kind = 'member-entry'`)).toBe(1);
    expect(await count("registrations", `session_id = '${openPlay}'`)).toBe(0);
    expect(await count("orders", `buyer_person_id = '${member}'`)).toBe(0);
    expect(
      (await confirm(frontDesk, member, { kind: "member-entry", id: openPlay }))
        .status,
    ).toBe("already-checked-in");
  });

  it("keeps today's list, newest first, with juniors by short name", async () => {
    await pg.exec(
      `update catalog_fulfillments set person_id = '${junior}' where person_id = '${alsoBooked}'`,
    );
    const notices = await Promise.all(
      [
        "participation_notices",
        "messaging_channel_outbox",
        "live_notifications",
      ].map((table) => count(table)),
    );
    await confirm(frontDesk, booked, target);
    const resolved = await api(frontDesk).operator.checkIn.resolve({
      personId: junior,
      at: iso,
    });
    expect(resolved.person).toEqual({
      id: junior,
      displayName: "Mia L.",
      isJunior: true,
    });
    await confirm(frontDesk, junior, target, {
      at: new Date(at.getTime() + 60_000).toISOString(),
    });
    const today = await api(frontDesk).operator.checkIn.today({ at: iso });
    expect(today.localDate).toBe("2026-12-10");
    expect(today.entries.map((entry) => entry.person.displayName)).toEqual([
      "Mia L.",
      "Player 1",
    ]);
    expect(JSON.stringify(today)).not.toContain("Lewis");
    // A junior's check-in tells nobody new.
    expect(
      await Promise.all(
        [
          "participation_notices",
          "messaging_channel_outbox",
          "live_notifications",
        ].map((table) => count(table)),
      ),
    ).toEqual(notices);
  });

  it("logs no personal data", async () => {
    const info = vi.spyOn(log, "info");
    const code = await codeFor(booked);
    await api(frontDesk).operator.checkIn.resolve({ code, at: iso });
    await confirm(frontDesk, booked, target);
    const lines = JSON.stringify(
      info.mock.calls.filter(([event]) => String(event).startsWith("checkIn.")),
    );
    expect(lines).toContain("checkIn.scan.resolved");
    expect(lines).toContain("checkIn.arrival.confirmed");
    for (const secret of [booked, "Player 1", code, parsePassCode(code)!.key]) {
      expect(lines).not.toContain(secret);
    }
    info.mockRestore();
  });
});

describe("a coach arriving", () => {
  const arrival = { kind: "staff-arrival", id: org };

  it("is the best match for a coach, recorded once for the day's sessions", async () => {
    const answer = await api(frontDesk).operator.checkIn.resolve({
      code: await codeFor(coach),
      at: iso,
    });
    expect(answer.membership).toEqual({ state: "staff" });
    expect(answer.matches[0]).toMatchObject({
      target: arrival,
      label: "coaching",
      role: "coach",
      state: "ready",
      sessionCount: 1,
    });
    expect((await confirm(frontDesk, coach, arrival)).status).toBe(
      "checked-in",
    );
    expect((await confirm(frontDesk, coach, arrival)).status).toBe(
      "already-checked-in",
    );
    const rows = await pg.query<{
      local_date: string;
      sessions: { kind: string; id: string }[];
      recorded_by_person_id: string;
    }>(
      `select local_date::text, sessions, recorded_by_person_id from staff_arrivals`,
    );
    expect(rows.rows).toHaveLength(1);
    expect(rows.rows[0]).toMatchObject({
      local_date: "2026-12-10",
      recorded_by_person_id: deskPerson,
    });
    expect(rows.rows[0]!.sessions).toMatchObject([
      { kind: "catalog-session", id: occurrence },
    ]);
    expect(await count("audit_log", "action = 'check-in.staff_arrived'")).toBe(
      1,
    );
    const today = await api(manager).operator.checkIn.today({ at: iso });
    expect(today.entries).toMatchObject([
      { kind: "staff-arrival", role: "coach", person: { id: coach } },
    ]);
  });

  it("a coach scans themselves in; nobody is offered an arrival on a day they do not coach", async () => {
    expect(
      (
        await confirm(coachActor, coach, arrival, {
          surface: "pro",
          method: "camera",
        })
      ).status,
    ).toBe("checked-in");
    const notCoaching = await api(frontDesk).operator.checkIn.resolve({
      personId: booked,
      at: iso,
    });
    expect(
      notCoaching.matches.some(
        (match) => match.target.kind === "staff-arrival",
      ),
    ).toBe(false);
  });
});

describe("player.checkIn.self", () => {
  const self = (
    personId: string,
    extra: Record<string, unknown> = {},
    now = at,
  ) =>
    api(testActor(personId), now).player.checkIn.self({
      organizationId: org,
      at: now.toISOString(),
      idempotencyKey: key(),
      ...extra,
    });
  const turnOn = () =>
    api(frontDesk).operator.checkIn.setSettings({
      selfCheckIn: true,
      idempotencyKey: key(),
    });

  it("is off until the club turns it on", async () => {
    expect(await self(booked)).toMatchObject({
      status: "refused",
      todo: [{ code: "SELF_CHECK_IN_OFF" }],
    });
    expect(await count("check_ins")).toBe(0);
  });

  it("checks a member in to the one thing that is ready, once", async () => {
    await turnOn();
    const done = await self(booked);
    expect(done).toMatchObject({
      status: "checked-in",
      target: { kind: "catalog-session", id: occurrence },
      title: "Group training",
    });
    expect(
      await count(
        "participation_attendance",
        `status = 'attended' and marked_by_person_id = '${booked}'`,
      ),
    ).toBe(1);
    expect(await count("check_ins", `surface = 'self'`)).toBe(1);
    expect((await self(booked)).status).toBe("already-checked-in");
    expect(await count("check_ins")).toBe(1);
  });

  it("names what to do first: pay (their own amount), sign, wait", async () => {
    await turnOn();
    expect(await self(courtPlayer)).toMatchObject({
      status: "refused",
      todo: [
        {
          code: "PAYMENT_OWED",
          amountMinor: 2000,
          currency: "USD",
          target: { kind: "court-booking", id: booking },
        },
      ],
    });
    await pg.exec(`
      INSERT INTO waiver_documents (id, organization_id, title, slug, status)
        VALUES ('${waiver}', '${org}', 'Club waiver', 'club-waiver', 'active');
      INSERT INTO waiver_assignments (organization_id, waiver_document_id, scope, required)
        VALUES ('${org}', '${waiver}', 'all-members', true);
    `);
    const unsigned = await self(booked);
    expect(unsigned.todo[0]).toMatchObject({ code: "WAIVER_NEEDED" });
    expect(unsigned.todo[0]!.url).toContain("/waivers/complete");
    await pg.exec(`delete from waiver_assignments`);
    const early = new Date("2026-12-10T15:00:00.000Z");
    expect((await self(booked, {}, early)).todo[0]).toMatchObject({
      code: "TOO_EARLY",
      opensAt: "2026-12-10T16:00:00.000Z",
    });
    expect((await self(lapsedMember)).todo[0]?.code).toBe("MEMBERSHIP_LAPSED");
    expect(
      (
        await self(players[5]!, {
          target: { kind: "catalog-session", id: occurrence },
        })
      ).todo[0]?.code,
    ).toBe("NOT_BOOKED");
    expect(await count("check_ins")).toBe(0);
  });

  it("F26: a member missed yesterday's session; today, at the club, their app sends yesterday's time", async () => {
    await turnOn();
    const today = new Date(at.getTime() + 20 * 3_600_000);
    const sent = await api(testActor(booked), today).player.checkIn.self({
      organizationId: org,
      at: iso,
      idempotencyKey: key(),
    });
    expect(sent.status).not.toBe("checked-in");
    expect(await count("check_ins")).toBe(0);
    expect(await count("participation_attendance", `status = 'attended'`)).toBe(
      0,
    );
  });

  it("asks which one when two things are ready, and never offers a coach's arrival", async () => {
    await turnOn();
    await book(member);
    const choose = await self(member);
    expect(choose.status).toBe("choose");
    expect(choose.matches.map((match) => match.target.kind)).toEqual([
      "catalog-session",
      "member-entry",
    ]);
    expect(
      (await self(member, { target: { kind: "member-entry", id: openPlay } }))
        .status,
    ).toBe("checked-in");
    expect((await self(coach)).todo[0]?.code).toBe("NOT_BOOKED");
    expect(await count("staff_arrivals")).toBe(0);
  });

  it("G8: a guardian keeps their powers after the junior turns 18", async () => {
    await turnOn();
    const forJunior = () =>
      api(testActor(alsoBooked)).player.checkIn.self({
        organizationId: org,
        forPersonId: junior,
        at: iso,
        idempotencyKey: key(),
      });
    await pg.exec(
      `UPDATE people SET birth_date = DATE '${iso.slice(0, 10)}' - INTERVAL '17 years' WHERE id = '${junior}'`,
    );
    expect((await forJunior()).todo[0]?.code).toBe("ASK_THE_DESK");
    await pg.exec(
      `UPDATE people SET birth_date = DATE '${iso.slice(0, 10)}' - INTERVAL '18 years' WHERE id = '${junior}'`,
    );
    await expect(forJunior()).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("sends a junior to the desk", async () => {
    await turnOn();
    expect(
      (
        await api(testActor(junior, undefined, "teen")).player.checkIn.self({
          organizationId: org,
          at: iso,
          idempotencyKey: key(),
        })
      ).todo[0]?.code,
    ).toBe("ASK_THE_DESK");
  });
});
