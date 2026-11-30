/**
 * The solo private offer against every real migration in in-memory
 * Postgres: the owner's small group lesson (2 to 6 players, 2 credits each,
 * decided 3 hours before the start) where the only booked player may run it
 * as a private lesson for the club's price instead of the call-off.
 * Accept, decline, too few credits, the lapse when a second player books,
 * and the three lock outcomes (accepted, declined, unanswered).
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
  getTransactionalDatabase: () => state.db,
}));

import {
  academy,
  applyAllMigrations,
  configureParticipation,
  createCatalogTestDatabase,
  seedAcademy,
  testActor,
  walletState,
} from "./catalog-booking.test-support";
import { startCatalogCheckout } from "./catalog-checkout";
import {
  evaluateCatalogSessionParticipation,
  loadOperatorCatalogSessionOccurrences,
  refundCancelledOccurrenceBookings,
} from "./catalog-participation";
import { loadPlayerCatalogSessionBookings } from "./catalog-session-bookings";
import { createApiContext, type ApiActor } from "./context";
import { createCaller } from "./router";
import { ParticipationError } from "./services/participation/catalog";
import { answerSoloPrivateOffer } from "./services/participation/solo-private";

const { pg, db } = createCatalogTestDatabase();
state.db = db;
const { org, coach, owner, players, item, variant, occurrence, now } = academy;
const [maya, jordan, stranger] = players as [string, string, string];

/** Thursday 10 December 17:00 UTC; the group is decided at 14:00. */
const lockAt = new Date("2026-12-10T14:00:00.000Z");
const insideOffer = new Date("2026-12-10T10:00:00.000Z");
const beforeOffer = new Date("2026-12-09T10:00:00.000Z");
const afterLock = new Date("2026-12-10T14:30:00.000Z");

async function configure(privateCredits = 5) {
  await configureParticipation(
    pg,
    {
      version: 2,
      minParticipants: 2,
      minimumPolicy: "cancel",
      lockMinutesBeforeStart: 180,
      waitlist: false,
      tiers: [],
      // Illustrative club price; the offer opens 24 hours before the lock.
      soloPrivateOffer: { privateCredits, opensMinutesBeforeLock: 1_440 },
    },
    2,
  );
}

async function book(
  personId: string,
  extra: Partial<Parameters<typeof startCatalogCheckout>[0]> = {},
) {
  return startCatalogCheckout({
    actor: testActor(personId),
    catalogItemId: item,
    catalogVariantId: variant,
    paymentMethod: "credit",
    quantity: 1,
    catalogSessionOccurrenceId: occurrence,
    successUrl: "https://example.test/success",
    cancelUrl: "https://example.test/cancel",
    idempotencyKey: crypto.randomUUID(),
    requestId: crypto.randomUUID(),
    now,
    ...extra,
  });
}

async function bookingIdFor(orderId: string): Promise<string> {
  const result = await pg.query<{ id: string }>(
    `select id from catalog_fulfillments where order_id = $1`,
    [orderId],
  );
  return result.rows[0]!.id;
}

function answer(
  personId: string,
  bookingId: string,
  value: "accept" | "decline",
  at = insideOffer,
) {
  return answerSoloPrivateOffer({
    actor: testActor(personId),
    bookingId,
    answer: value,
    requestId: crypto.randomUUID(),
    now: at,
  });
}

function evaluate(at: Date) {
  return evaluateCatalogSessionParticipation({
    occurrenceId: occurrence,
    requestId: crypto.randomUUID(),
    now: at,
  });
}

async function expectWallet(personId: string, credits: number) {
  expect(await walletState(pg, personId)).toEqual({
    cached: credits,
    granted: credits,
    ledger: credits,
  });
}

async function notices() {
  const result = await pg.query<{ kind: string; recipient: string }>(
    `select kind, recipient_person_id as recipient from participation_notices
      where subject_id = $1 order by kind, recipient_person_id`,
    [occurrence],
  );
  return result.rows;
}

async function offerRecord(bookingId: string) {
  const result = await pg.query<{ offer: Record<string, unknown> | null }>(
    `select details -> 'soloPrivateOffer' as offer from catalog_fulfillments where id = $1`,
    [bookingId],
  );
  return result.rows[0]?.offer ?? null;
}

async function soleBooking(): Promise<string> {
  const result = await book(maya);
  // The booking takes the fixed price: 2 of Maya's 10 credits.
  await expectWallet(maya, 8);
  return bookingIdFor(result.orderId);
}

beforeAll(() => applyAllMigrations(pg), 120_000);
afterAll(() => pg.close());
beforeEach(async () => {
  await seedAcademy(pg);
  await configure();
});

describe("answering the offer", () => {
  it("opens for the only booked player and tells them once", async () => {
    const bookingId = await soleBooking();
    expect((await evaluate(beforeOffer)).status).toBe("not-due");
    expect(await notices()).not.toContainEqual(
      expect.objectContaining({ kind: "solo-private-offer" }),
    );
    await evaluate(insideOffer);
    await evaluate(insideOffer);
    expect(
      (await notices()).filter((row) => row.kind === "solo-private-offer"),
    ).toEqual([{ kind: "solo-private-offer", recipient: maya }]);
    const [listed] = await loadPlayerCatalogSessionBookings({
      actor: testActor(maya),
      now: insideOffer,
    });
    expect(listed!.bookingId).toBe(bookingId);
    expect(listed!.soloPrivateOffer).toMatchObject({
      status: "open",
      privateCredits: 5,
      heldCredits: 2,
      extraCredits: 3,
      answerBy: lockAt.toISOString(),
      canAnswer: true,
    });
    expect(listed!.participation?.soloPrivateOffer).toMatchObject({
      status: "open",
      privateCredits: 5,
      answerBy: lockAt.toISOString(),
    });
  });

  it("accepts: the server sets the price and nothing is charged yet", async () => {
    const bookingId = await soleBooking();
    const result = await answer(maya, bookingId, "accept");
    expect(result).toMatchObject({
      bookingId,
      answer: "accepted",
      offer: { status: "accepted", privateCredits: 5, extraCredits: 3 },
    });
    expect(await offerRecord(bookingId)).toMatchObject({
      answer: "accepted",
      answeredByPersonId: maya,
      privateCredits: 5,
    });
    await expectWallet(maya, 8);
  });

  it("declines, and may change the answer until the lock", async () => {
    const bookingId = await soleBooking();
    await answer(maya, bookingId, "accept");
    const declined = await answer(maya, bookingId, "decline");
    expect(declined.offer.status).toBe("declined");
    expect(await offerRecord(bookingId)).toMatchObject({ answer: "declined" });
    await expect(
      answer(maya, bookingId, "accept", afterLock),
    ).rejects.toMatchObject({ code: "ALREADY_DECIDED" });
  });

  it("refuses an acceptance the paying wallet cannot cover", async () => {
    await configure(20);
    const bookingId = await soleBooking();
    const refused = answer(maya, bookingId, "accept");
    await expect(refused).rejects.toBeInstanceOf(ParticipationError);
    await expect(answer(maya, bookingId, "accept")).rejects.toMatchObject({
      code: "INSUFFICIENT_CREDITS",
      message: expect.stringContaining("18 more credits"),
    });
    expect(await offerRecord(bookingId)).toBeNull();
    await expectWallet(maya, 8);
  });

  it("refuses before the window opens and to anyone outside the booking", async () => {
    const bookingId = await soleBooking();
    await expect(
      answer(maya, bookingId, "accept", beforeOffer),
    ).rejects.toMatchObject({ code: "NOT_ALLOWED" });
    await expect(answer(stranger, bookingId, "accept")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("is idempotent through the player procedure", async () => {
    const bookingId = await soleBooking();
    const api = createCaller(
      createApiContext({ actor: testActor(maya), now: insideOffer }),
    );
    const idempotencyKey = crypto.randomUUID();
    const first = await api.player.answerSoloPrivateOffer({
      bookingId,
      answer: "accept",
      idempotencyKey,
    });
    const again = await api.player.answerSoloPrivateOffer({
      bookingId,
      answer: "accept",
      idempotencyKey,
    });
    expect(again).toEqual(first);
    const audits = await pg.query<{ count: number }>(
      `select count(*)::int as count from audit_log where action = 'catalog.solo_private_answered'`,
    );
    expect(audits.rows[0]!.count).toBe(1);
  });
});

describe("a second player before the lock", () => {
  it("lapses the acceptance and runs as a normal group with nothing extra", async () => {
    const bookingId = await soleBooking();
    await answer(maya, bookingId, "accept");
    await book(jordan, { now: insideOffer });
    const record = await offerRecord(bookingId);
    expect(record).toMatchObject({ lapsedAt: insideOffer.toISOString() });
    expect(record).not.toHaveProperty("answer");
    const evaluation = await evaluate(afterLock);
    expect(evaluation).toMatchObject({
      status: "settled",
      outcome: "minimum-met",
      headcount: 2,
    });
    await expectWallet(maya, 8);
    await expectWallet(jordan, 8);
    expect(await notices()).not.toContainEqual(
      expect.objectContaining({ kind: "staff-private" }),
    );
  });
});

describe("the three lock outcomes", () => {
  it("accepted: runs as a private, settles at the private price once", async () => {
    const bookingId = await soleBooking();
    await answer(maya, bookingId, "accept");
    const evaluation = await evaluate(afterLock);
    expect(evaluation).toMatchObject({
      status: "settled",
      outcome: "run-under-minimum",
      headcount: 1,
    });
    // 2 held at booking, 3 more at the lock: the private's 5 credits.
    await expectWallet(maya, 5);
    expect(await offerRecord(bookingId)).toMatchObject({
      answer: "accepted",
      ranPrivateAt: afterLock.toISOString(),
      privateCredits: 5,
      extraCredits: 3,
    });
    const settlement = await pg.query(
      `select headcount, credits_per_player, reserved_credits, settled_credits, returned_credits
         from catalog_participation_settlements where catalog_fulfillment_id = $1`,
      [bookingId],
    );
    expect(settlement.rows).toEqual([
      {
        headcount: 1,
        credits_per_player: 5,
        reserved_credits: 2,
        settled_credits: 2,
        returned_credits: 0,
      },
    ]);
    expect(await notices()).toEqual(
      expect.arrayContaining([
        { kind: "solo-private-confirmed", recipient: maya },
        { kind: "staff-private", recipient: coach },
      ]),
    );
    expect(await notices()).not.toContainEqual(
      expect.objectContaining({ kind: "cancelled-low" }),
    );
    // Re-entrant: the schedule runs again and nothing is charged twice.
    await evaluate(new Date(afterLock.getTime() + 300_000));
    await expectWallet(maya, 5);
    const [listed] = await loadPlayerCatalogSessionBookings({
      actor: testActor(maya),
      now: afterLock,
    });
    expect(listed!.soloPrivateOffer).toMatchObject({
      status: "private",
      canAnswer: false,
    });
    expect(listed!.participation?.soloPrivateOffer?.status).toBe("private");
  });

  it("accepted, then cancelled by the club: the difference comes back too", async () => {
    const bookingId = await soleBooking();
    await answer(maya, bookingId, "accept");
    await evaluate(afterLock);
    await expectWallet(maya, 5);
    const results = await refundCancelledOccurrenceBookings({
      organizationId: org,
      occurrenceId: occurrence,
      actorPersonId: owner,
      requestId: crypto.randomUUID(),
      now: afterLock,
      cancellationReason: "coach",
      refundReason: "Session cancelled by the club.",
    });
    expect(results).toEqual([
      expect.objectContaining({ refundStatus: "credits-restored" }),
    ]);
    await expectWallet(maya, 10);
  });

  it("accepted, but the wallet was spent before the lock: the usual call-off", async () => {
    const bookingId = await soleBooking();
    await answer(maya, bookingId, "accept");
    // Maya spends the rest of her credits on another session afterwards.
    await book(maya, {
      catalogSessionOccurrenceId: academy.secondOccurrence,
      quantity: 4,
      now: insideOffer,
    });
    await expectWallet(maya, 0);
    const evaluation = await evaluate(afterLock);
    expect(evaluation).toMatchObject({
      status: "cancelled",
      outcome: "cancel-under-minimum",
    });
    // Nothing extra was taken; this booking's 2 credits came back.
    await expectWallet(maya, 2);
    expect(await notices()).toEqual(
      expect.arrayContaining([{ kind: "cancelled-low", recipient: maya }]),
    );
  });

  it("declined: called off with credits returned", async () => {
    const bookingId = await soleBooking();
    await answer(maya, bookingId, "decline");
    expect(await evaluate(afterLock)).toMatchObject({
      status: "cancelled",
      outcome: "cancel-under-minimum",
    });
    await expectWallet(maya, 10);
  });

  it("unanswered: called off with credits returned", async () => {
    await soleBooking();
    expect(await evaluate(afterLock)).toMatchObject({
      status: "cancelled",
      outcome: "cancel-under-minimum",
    });
    await expectWallet(maya, 10);
    expect(await notices()).toEqual(
      expect.arrayContaining([
        { kind: "cancelled-low", recipient: maya },
        { kind: "staff-cancelled", recipient: coach },
      ]),
    );
  });
});

describe("staff see the offer, money roles see its credits", () => {
  const staff = (scopes: string[]): ApiActor => ({
    ...testActor(coach, org),
    roles: ["coach"],
    scopes,
  });

  it("a coach sees the state without credits; payments:read sees them", async () => {
    const bookingId = await soleBooking();
    await answer(maya, bookingId, "accept");
    const [coachView] = await loadOperatorCatalogSessionOccurrences({
      actor: staff(["sessions:read"]),
      occurrenceId: occurrence,
      now: insideOffer,
    });
    expect(coachView!.participation?.soloPrivateOffer).toEqual({
      status: "open",
      opensAt: "2026-12-09T14:00:00.000Z",
      answerBy: lockAt.toISOString(),
    });
    expect(coachView!.bookings[0]!.soloPrivateOffer).toEqual({
      status: "accepted",
      answeredAt: insideOffer.toISOString(),
    });
    const [moneyView] = await loadOperatorCatalogSessionOccurrences({
      actor: staff(["sessions:read", "payments:read"]),
      occurrenceId: occurrence,
      now: insideOffer,
    });
    expect(moneyView!.participation?.soloPrivateOffer?.privateCredits).toBe(5);
    expect(moneyView!.bookings[0]!.soloPrivateOffer?.extraCredits).toBe(3);
  });
});
