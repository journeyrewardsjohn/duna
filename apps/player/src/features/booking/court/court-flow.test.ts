import { describe, expect, it } from "vitest";
import {
  canContinue,
  capWords,
  checkoutSettled,
  confirmingPhase,
  courtFlowReducer,
  guaranteeRequired,
  initialFlowState,
  moneyOutcome,
  openMatchInput,
  openMatchSlot,
  openMatchTerms,
  ownerGuaranteeInput,
  ratingRange,
  sharedChoice,
  type CourtFlowEvent,
  type CourtFlowState,
} from "./court-flow";
import {
  conditionsAt,
  courtSlots,
  localStart,
  openMatchesAt,
  slotsAt,
} from "./court-times";

const chosen = {
  venueId: "venue-1",
  date: "2026-11-28",
  durationMinutes: 90,
  localStartsAt: "2026-11-28T11:30",
  courtId: "court-2",
};

function run(state: CourtFlowState, ...events: CourtFlowEvent[]) {
  return events.reduce(courtFlowReducer, state);
}

const guest = { personId: "p-2", name: "Taylor Crabb" };

describe("court booking flow: nothing is asked twice", () => {
  it("opens on Who's playing when the time and court were chosen on the court-times screen", () => {
    const state = initialFlowState({ selection: chosen });
    expect(state.step).toBe("players");
    expect(state.selection).toEqual(chosen);
  });

  it("opens on the time only when no time was chosen yet", () => {
    const state = initialFlowState({
      selection: {
        venueId: "venue-1",
        date: "2026-11-28",
        durationMinutes: 90,
      },
    });
    expect(state.step).toBe("time");
    expect(canContinue(state)).toBe(false);
  });

  it("a start time with one open court chooses that court", () => {
    const state = run(
      initialFlowState({
        selection: { venueId: "v", date: "2026-11-28", durationMinutes: 60 },
      }),
      {
        type: "choose-time",
        localStartsAt: "2026-11-28T08:00",
        openCourtIds: ["c1"],
      },
    );
    expect(state.selection.courtId).toBe("c1");
    expect(canContinue(state)).toBe(true);
  });

  it("a start time with several open courts waits for the court", () => {
    const state = run(
      initialFlowState({
        selection: { venueId: "v", date: "2026-11-28", durationMinutes: 60 },
      }),
      {
        type: "choose-time",
        localStartsAt: "2026-11-28T08:00",
        openCourtIds: ["c1", "c2"],
      },
    );
    expect(state.selection.courtId).toBeUndefined();
    expect(
      run(state, { type: "choose-court", courtId: "c2" }).selection.courtId,
    ).toBe("c2");
  });

  it("a new start keeps the chosen court when it is open then", () => {
    const state = run(initialFlowState({ selection: chosen }), {
      type: "choose-time",
      localStartsAt: "2026-11-28T12:00",
      openCourtIds: ["court-1", "court-2"],
    });
    expect(state.selection.courtId).toBe("court-2");
  });
});

describe("court booking flow: back keeps choices", () => {
  it("back from paying to the roster to the time keeps the roster, the payment and the policy", () => {
    let state = run(
      initialFlowState({ selection: chosen, intent: "host" }),
      { type: "set-guests", guests: [guest] },
      { type: "set-payment-mode", mode: "split" },
      { type: "continue" },
      { type: "accept-policy", read: true },
    );
    expect(state.step).toBe("pay");
    state = run(state, { type: "back" });
    expect(state.step).toBe("players");
    state = run(state, { type: "back" });
    expect(state.step).toBe("time");
    expect(state.selection).toEqual(chosen);
    expect(state.guests).toEqual([guest]);
    expect(state.paymentMode).toBe("split");
    expect(state.intent).toBe("host");
    expect(state.policyAccepted).toBe(true);
    state = run(state, { type: "continue" }, { type: "continue" });
    expect(state.step).toBe("pay");
    expect(
      canContinue(state, { policyRequired: true, requireFullScroll: true }),
    ).toBe(true);
  });

  it("a new day clears only the time, court and policy; the roster stays", () => {
    const state = run(
      initialFlowState({ selection: chosen }),
      { type: "set-guests", guests: [guest] },
      { type: "accept-policy", read: false },
      { type: "back" },
      { type: "set-date", date: "2026-11-29" },
    );
    expect(state.selection).toEqual({
      venueId: "venue-1",
      date: "2026-11-29",
      durationMinutes: 90,
    });
    expect(state.guests).toEqual([guest]);
    expect(state.policyAccepted).toBe(false);
  });

  it("splitting needs a guest, and removing the last guest returns to paying everything", () => {
    let state = initialFlowState({ selection: chosen });
    expect(
      run(state, { type: "set-payment-mode", mode: "split" }).paymentMode,
    ).toBe("full");
    state = run(
      state,
      { type: "set-guests", guests: [guest] },
      { type: "set-payment-mode", mode: "split" },
    );
    expect(state.paymentMode).toBe("split");
    expect(run(state, { type: "set-guests", guests: [] }).paymentMode).toBe(
      "full",
    );
  });
});

describe("court booking flow: paying", () => {
  const atPay = run(initialFlowState({ selection: chosen }), {
    type: "continue",
  });

  it("pay is single flight and counts attempts", () => {
    const paying = run(atPay, { type: "pay" });
    expect(paying.step).toBe("confirming");
    expect(paying.attempt).toBe(1);
    expect(run(paying, { type: "pay" }).attempt).toBe(1);
  });

  it("closing the payment sheet returns to paying with everything kept", () => {
    const state = run(atPay, { type: "pay" }, { type: "payment-cancelled" });
    expect(state.step).toBe("pay");
    expect(state.selection).toEqual(chosen);
  });

  it("progress only moves forward, then confirmed", () => {
    const state = run(
      atPay,
      { type: "pay" },
      { type: "progress", phase: 2 },
      { type: "progress", phase: 1 },
    );
    expect(state.phase).toBe(2);
    const done = run(state, { type: "confirmed", bookingId: "b1" });
    expect(done.step).toBe("confirmed");
    expect(done.bookingId).toBe("b1");
  });

  it("a failure says what happened to the money; retry returns to paying", () => {
    const failed = run(
      atPay,
      { type: "pay" },
      {
        type: "failed",
        failure: { message: "Taken", money: "not-charged", reference: "err_1" },
      },
    );
    expect(failed.failure?.money).toBe("not-charged");
    const retried = run(failed, { type: "retry" });
    expect(retried.step).toBe("pay");
    expect(run(retried, { type: "pay" }).failure).toBeUndefined();
  });
});

describe("confirming steps follow the checkout status", () => {
  const base = {
    bookingStatus: "held",
    complete: false,
    sharePaid: false,
    awaitingParticipants: false,
  };
  it("payment, court, then match and invitations", () => {
    expect(confirmingPhase(base, "host")).toBe(0);
    expect(confirmingPhase({ ...base, sharePaid: true }, "host")).toBe(1);
    expect(
      confirmingPhase(
        {
          ...base,
          sharePaid: true,
          complete: true,
          bookingStatus: "confirmed",
        },
        "host",
      ),
    ).toBe(2);
    expect(
      confirmingPhase(
        {
          ...base,
          sharePaid: true,
          complete: true,
          bookingStatus: "confirmed",
          match: { id: "m" },
        },
        "host",
      ),
    ).toBe(3);
    expect(
      confirmingPhase(
        {
          ...base,
          sharePaid: true,
          complete: true,
          bookingStatus: "confirmed",
        },
        "private",
      ),
    ).toBe(3);
  });
  it("a split booking held for the others counts as secured", () => {
    expect(
      confirmingPhase(
        { ...base, sharePaid: true, awaitingParticipants: true },
        "private",
      ),
    ).toBe(3);
  });
  it("settles on a cancelled hold and says the money honestly", () => {
    const lost = { ...base, sharePaid: true, bookingStatus: "expired" };
    expect(checkoutSettled(lost, "private")).toBe(true);
    expect(moneyOutcome(lost)).toBe("received-unresolved");
    expect(moneyOutcome({ ...lost, orderStatus: "refunded" })).toBe("refunded");
    expect(moneyOutcome({ ...base, sharePaid: true })).toBe("received-pending");
    expect(moneyOutcome({ ...base, orderStatus: "failed" })).toBe(
      "not-charged",
    );
    expect(moneyOutcome(undefined)).toBe("received-pending");
  });
});

describe("court booking flow: sharing the cost needs the booker's agreement", () => {
  const offer = {
    offered: true,
    capMinor: 4000,
    shareDeadlineAt: "2026-11-28T21:00:00.000Z",
    consentText: "I agree to pay any share still unpaid, up to $40.00.",
    graceHours: 24,
    balanceOwedMinor: 0,
  };
  const split = run(
    initialFlowState({ selection: chosen }),
    { type: "set-guests", guests: [guest] },
    { type: "set-payment-mode", mode: "split" },
    { type: "continue" },
  );

  it("a split with something to pay cannot be paid until I agree is on", () => {
    const required = guaranteeRequired({
      paymentMode: split.paymentMode,
      totalMinor: 6000,
      offer,
    });
    expect(required).toBe(true);
    expect(canContinue(split, { guaranteeRequired: required })).toBe(false);
    const agreed = run(split, { type: "set-guarantee", accepted: true });
    expect(canContinue(agreed, { guaranteeRequired: required })).toBe(true);
    expect(ownerGuaranteeInput(agreed, offer)).toEqual({
      accepted: true,
      capMinor: 4000,
    });
    expect(ownerGuaranteeInput(split, offer)).toBeUndefined();
  });
  it("paying everything, a free court or a club that does not offer sharing asks for nothing", () => {
    expect(
      guaranteeRequired({ paymentMode: "full", totalMinor: 6000, offer }),
    ).toBe(false);
    expect(
      guaranteeRequired({ paymentMode: "split", totalMinor: 0, offer }),
    ).toBe(false);
    expect(
      guaranteeRequired({
        paymentMode: "split",
        totalMinor: 6000,
        offer: { ...offer, offered: false },
      }),
    ).toBe(false);
    const full = run(split, { type: "set-payment-mode", mode: "full" });
    expect(run(full, { type: "set-guarantee", accepted: true })).toBe(full);
    expect(ownerGuaranteeInput(full, offer)).toBeUndefined();
  });
  it("anything that changes the words agreed to asks again", () => {
    const agreed = run(split, { type: "set-guarantee", accepted: true });
    expect(agreed.guaranteeAccepted).toBe(true);
    for (const event of [
      { type: "set-guests", guests: [guest, { name: "Kerri" }] },
      { type: "set-payment-mode", mode: "full" },
      { type: "choose-court", courtId: "court-9" },
      { type: "set-date", date: "2026-11-29" },
      { type: "set-duration", durationMinutes: 60 },
      {
        type: "choose-time",
        localStartsAt: "2026-11-28T13:00",
        openCourtIds: ["court-2"],
      },
    ] as const satisfies readonly CourtFlowEvent[])
      expect(run(agreed, event).guaranteeAccepted).toBe(false);
    // Looking at the roster and coming back keeps it.
    expect(
      run(agreed, { type: "back" }, { type: "continue" }).guaranteeAccepted,
    ).toBe(true);
  });
  it("reads what to show from the server's offer alone", () => {
    expect(sharedChoice(undefined)).toEqual({ kind: "unknown" });
    expect(sharedChoice({ ...offer, offered: false })).toEqual({
      kind: "not-offered",
      balanceOwedMinor: 0,
    });
    expect(sharedChoice({ ...offer, balanceOwedMinor: 1500 }).kind).toBe(
      "balance-owed",
    );
    expect(sharedChoice(offer)).toEqual({ kind: "offered", offer });
  });
  it("the owner's payment confirms the court while other shares are open", () => {
    const status = {
      bookingStatus: "confirmed",
      complete: false,
      sharePaid: true,
      awaitingParticipants: false,
    };
    expect(confirmingPhase(status, "private")).toBe(3);
    expect(checkoutSettled(status, "private")).toBe(true);
  });
});

describe("court booking flow: the cap is one all-in figure", () => {
  it("says at most, in total, including any sales tax", () => {
    expect(capWords(2000, "USD")).toBe(
      "At most $20.00 in total, including any sales tax",
    );
  });
});

describe("court booking flow: start an open match", () => {
  const quote = {
    placePriceMinor: 1800,
    courtRateMinor: 7200,
    currency: "USD",
    requiredPlayers: 4,
    halfHoldHours: 10,
    lastSeatHoldHours: 3,
    autoCancelHours: 2,
  };
  const key = "00000000-0000-4000-8000-000000000001";
  const atPay = () =>
    run(
      initialFlowState({ selection: chosen }),
      { type: "continue" },
      { type: "set-way", way: "open-match" },
    );

  it("is a third way beside paying in full and sharing, and choosing a way to pay leaves it", () => {
    const initial = initialFlowState({ selection: chosen });
    expect(initial.way).toBe("court");
    const open = atPay();
    expect(open.step).toBe("pay");
    expect(open.way).toBe("open-match");
    expect(run(open, { type: "set-payment-mode", mode: "full" }).way).toBe(
      "court",
    );
    const shared = run(
      open,
      { type: "set-guests", guests: [guest] },
      { type: "set-payment-mode", mode: "split" },
    );
    expect(shared.way).toBe("court");
    expect(shared.paymentMode).toBe("split");
  });

  it("is created, never paid for here: pay does nothing while it is chosen", () => {
    const open = atPay();
    expect(run(open, { type: "pay" })).toBe(open);
    expect(
      run(open, { type: "set-way", way: "court" }, { type: "pay" }).step,
    ).toBe("confirming");
  });

  it("keeps the host's choices across back and forth", () => {
    const open = run(atPay(), {
      type: "set-open-match",
      choices: { format: "4s", matchType: "casual", ratingMinimum: "3" },
    });
    const again = run(open, { type: "back" }, { type: "continue" });
    expect(again.openMatch).toEqual({
      format: "4s",
      matchType: "casual",
      ratingMinimum: "3",
      ratingMaximum: "",
    });
    expect(again.way).toBe("open-match");
  });

  it("quotes the chosen court, time, length and format", () => {
    expect(openMatchSlot(atPay())).toEqual({
      courtId: "court-2",
      localStartsAt: "2026-11-28T11:30",
      durationMinutes: 90,
      format: "2s",
    });
    expect(
      openMatchSlot(
        initialFlowState({
          selection: { venueId: "v", date: "2026-11-28", durationMinutes: 60 },
        }),
      ),
    ).toBeUndefined();
  });

  it("reads an optional Sand Rating range and says what is wrong with one", () => {
    expect(ratingRange({ ratingMinimum: "", ratingMaximum: "" })).toEqual({
      ok: true,
    });
    expect(ratingRange({ ratingMinimum: "3", ratingMaximum: " 4,5 " })).toEqual(
      { ok: true, minimum: 3, maximum: 4.5 },
    );
    expect(ratingRange({ ratingMinimum: "", ratingMaximum: "5" })).toEqual({
      ok: true,
      maximum: 5,
    });
    expect(
      ratingRange({ ratingMinimum: "0.5", ratingMaximum: "" }),
    ).toMatchObject({ ok: false, field: "minimum" });
    expect(
      ratingRange({ ratingMinimum: "", ratingMaximum: "nine" }),
    ).toMatchObject({ ok: false, field: "maximum" });
    const upsideDown = ratingRange({ ratingMinimum: "5", ratingMaximum: "4" });
    expect(upsideDown).toMatchObject({ ok: false, field: "maximum" });
    expect(upsideDown.ok ? "" : upsideDown.message).toContain("Sand Rating");
  });

  it("sends the place price the host saw, the choices and its own key", () => {
    const open = run(atPay(), {
      type: "set-open-match",
      choices: { ratingMinimum: "3", ratingMaximum: "4" },
    });
    expect(openMatchInput(open, quote, key)).toEqual({
      courtId: "court-2",
      localStartsAt: "2026-11-28T11:30",
      durationMinutes: 90,
      format: "2s",
      matchType: "competitive",
      ratingMinimum: 3,
      ratingMaximum: 4,
      expectedPlacePriceMinor: 1800,
      idempotencyKey: key,
    });
    const noRange = openMatchInput(atPay(), quote, key);
    expect(noRange).not.toHaveProperty("ratingMinimum");
    expect(noRange).not.toHaveProperty("ratingMaximum");
  });

  it("sends nothing without a quote, with a bad range, or for a court booking", () => {
    expect(openMatchInput(atPay(), undefined, key)).toBeUndefined();
    const bad = run(atPay(), {
      type: "set-open-match",
      choices: { ratingMinimum: "9" },
    });
    expect(openMatchInput(bad, quote, key)).toBeUndefined();
    expect(
      openMatchInput(
        run(atPay(), { type: "set-way", way: "court" }),
        quote,
        key,
      ),
    ).toBeUndefined();
  });

  it("says the place price, the players and Duna's own rules with the quote's hours", () => {
    const terms = openMatchTerms(quote);
    expect(terms.place).toBe("$18.00");
    expect(terms.players).toBe("4 players needed");
    expect(terms.rules).toHaveLength(3);
    const [reserved, held, cancelled] = terms.rules;
    expect(reserved!.answer).toContain("no court is held");
    expect(held!.answer).toContain("10 hours before the start");
    expect(held!.answer).toContain("3 hours before");
    expect(cancelled!.question).toMatch(/cancelled/);
    expect(cancelled!.answer).toContain("2 hours before the start");
  });
});

describe("court times", () => {
  const slot = (court: string, start: string, amountMinor: number) => ({
    courtId: court,
    courtName: court === "c1" ? "Court 10" : "Court 2",
    startsAt: `2026-11-28T${start}:00.000Z`,
    endsAt: `2026-11-28T${start}:00.000Z`,
    localStartsAt: `2026-11-28T${start}:00`,
    localEndsAt: `2026-11-28T${start}:00`,
    durationMinutes: 90,
    price: { amountMinor, currency: "USD" as const },
    daylightStatus: "daylight" as const,
  });
  const availability = {
    slots: [
      slot("c1", "08:00", 3000),
      slot("c2", "08:00", 3000),
      slot("c2", "09:30", 2500),
    ],
    openMatches: [],
  };

  it("groups courts per start with the lowest price", () => {
    expect(courtSlots(availability)).toEqual([
      {
        startMinute: 480,
        available: true,
        remaining: 2,
        fromMinor: 3000,
        currency: "USD",
      },
      {
        startMinute: 570,
        available: true,
        remaining: 1,
        fromMinor: 2500,
        currency: "USD",
      },
    ]);
  });

  it("lists the courts at a start, cheapest then by name (numeric)", () => {
    expect(slotsAt(availability, 480).map((entry) => entry.courtName)).toEqual([
      "Court 2",
      "Court 10",
    ]);
    expect(slotsAt(availability, null)).toEqual([]);
    expect(openMatchesAt({ openMatches: [] }, 480)).toEqual([]);
  });

  it("formats the local start the checkout takes", () => {
    expect(localStart("2026-11-28", 570)).toBe("2026-11-28T09:30");
  });

  it("reads the slot's forecast as conditions, never a far-away hour", () => {
    const at = "2026-11-28T15:00:00.000Z";
    const conditions = conditionsAt(
      {
        slots: [],
        forecast: {
          hourly: [
            {
              startsAt: "2026-11-28T15:00:00.000Z",
              temperatureC: 17,
              windSpeedKph: 12,
              precipitationProbability: 10,
              condition: "Clear",
              icon: "clear",
            },
          ],
        } as never,
      },
      { startsAt: at },
    );
    expect(conditions).toEqual({
      at: Date.parse(at),
      temperatureC: 17,
      windSpeedKph: 12,
      precipChancePct: 10,
    });
    expect(
      conditionsAt(
        {
          slots: [],
          forecast: {
            hourly: [
              {
                startsAt: "2026-11-28T03:00:00.000Z",
                condition: "",
                icon: "clear",
              },
            ],
          } as never,
        },
        { startsAt: at },
      ),
    ).toBeUndefined();
  });
});
