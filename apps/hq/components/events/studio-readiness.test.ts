import { describe, expect, it } from "vitest";
import {
  newDraft,
  newTicket,
  problems,
  type StudioDraft,
} from "./studio-model";
import {
  applyQuickFix,
  moneyLines,
  pricesToQuote,
  readiness,
  readinessHeading,
  type PriceQuote,
  type ReadinessItem,
} from "./studio-readiness";
import { schedulePreview } from "./studio-schedule";

const venues = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Harbor Beach",
    timezone: "America/Los_Angeles",
    courts: [
      { id: "22222222-2222-4222-8222-222222222221", name: "Court 1" },
      { id: "22222222-2222-4222-8222-222222222222", name: "Court 2" },
    ],
  },
];
const context = {
  currency: "USD",
  venues,
  paymentsReady: true,
  money: true,
};

function filled(change: Partial<StudioDraft> = {}): StudioDraft {
  const draft = newDraft({
    prefill: {},
    venues,
    timeZone: "America/Los_Angeles",
    nowMs: Date.UTC(2026, 10, 28, 18),
  });
  return {
    ...draft,
    title: "Harbor Doubles Classic",
    shortSummary: "Two divisions, pool play into a final.",
    divisions: draft.divisions.map((division) => ({
      ...division,
      name: "Men's Open",
      feeMinor: 8_000,
    })),
    ...change,
  };
}

const ticket = (change: Partial<ReturnType<typeof newTicket>> = {}) => ({
  ...newTicket("VIP"),
  priceMinor: 2_500,
  ...change,
});

/** The one missing line a draft produces, checked for its single fix. */
function only(draft: StudioDraft) {
  const result = readiness(draft, context);
  const missing = result.items.filter((item) => item.state === "missing");
  expect(missing).toHaveLength(1);
  expect(result.missing).toBe(1);
  expect(result.canPublish).toBe(false);
  const [item] = missing;
  // Exactly one fix-it target: a step and the field to focus.
  expect(item!.fix).toBeDefined();
  expect(item!.fix!.label.length).toBeGreaterThan(3);
  expect(item!.fix!.field).toBe(item!.id);
  return item!;
}

describe("readiness catches each missing thing, with one fix each", () => {
  const base = filled();
  const division = base.divisions[0]!;
  const withDivision = (change: Partial<typeof division>) =>
    filled({ divisions: [{ ...division, ...change }] });

  it("nothing missing: every step reads ready and publishing is open", () => {
    const result = readiness(base, context);
    expect(result.missing).toBe(0);
    expect(result.canPublish).toBe(true);
    expect(
      result.items
        .filter((item) => item.state === "ready")
        .map((item) => item.step),
    ).toEqual(["kind", "divisions", "spectators", "place", "registration"]);
    expect(
      result.items.find((item) => item.id === "ready:divisions")!.words,
    ).toBe("Divisions: 1 division, room for 16 · Men's Open: $80 a team");
  });

  it("no name", () => {
    const item = only(filled({ title: "" }));
    expect(item.words).toBe("The event has no name: give it one.");
    expect(item.fix).toMatchObject({ step: "kind", field: "title" });
  });

  it("no summary", () => {
    const item = only(filled({ shortSummary: " " }));
    expect(item.fix).toMatchObject({ step: "kind", field: "shortSummary" });
  });

  it("an extra without a title", () => {
    const item = only(
      filled({
        features: [{ id: "f", kind: "guest", title: " ", description: "" }],
      }),
    );
    expect(item.fix).toMatchObject({ step: "kind", field: "features.0" });
    expect(item.quick!.fix).toEqual({ kind: "remove-feature", id: "f" });
  });

  it("no division", () => {
    const item = only(filled({ divisions: [] }));
    expect(item.words).toBe("There is no division: add at least one.");
    expect(item.fix).toMatchObject({ step: "divisions", field: "divisions" });
  });

  it("a division without a name", () => {
    const item = only(withDivision({ name: "" }));
    expect(item.words).toBe("Division 1 has no name: give it one.");
    expect(item.fix!.field).toBe("divisions.0.name");
  });

  it("a division without an entry fee: set a fee or mark it free", () => {
    const item = only(withDivision({ feeMinor: null }));
    expect(item.words).toBe(
      "Men's Open has no entry fee: set a fee or mark it free.",
    );
    expect(item.fix).toEqual({
      label: "Set the fee",
      step: "divisions",
      field: "divisions.0.fee",
    });
    expect(item.quick).toEqual({
      label: "Mark it free",
      fix: { kind: "free-division", key: division.key },
    });
    const fixed = applyQuickFix(
      withDivision({ feeMinor: null }),
      item.quick!.fix,
    );
    expect(fixed.divisions[0]!.feeMinor).toBe(0);
    expect(problems(fixed)).toEqual([]);
  });

  it("a division that allows fewer than it needs", () => {
    const item = only(withDivision({ minimumTeams: 8, maximumTeams: 4 }));
    expect(item.fix!.field).toBe("divisions.0.maximumTeams");
  });

  it("an unfinished rating range", () => {
    const item = only(
      withDivision({ rating: { enabled: true, minimum: 4, maximum: null } }),
    );
    expect(item.words).toContain("Sand Rating");
    expect(item.fix!.field).toBe("divisions.0.rating");
  });

  it("an unfinished age range", () => {
    const item = only(
      withDivision({ age: { enabled: true, minimum: null, maximum: 18 } }),
    );
    expect(item.fix!.field).toBe("divisions.0.age");
  });

  it("more teams through than a pool holds", () => {
    const item = only(
      withDivision({
        poolPlay: { ...division.poolPlay, enabled: true, teamsAdvancing: 9 },
      }),
    );
    expect(item.fix!.field).toBe("divisions.0.pools");
  });

  it("a King / Queen of the Beach division with no round", () => {
    const item = only(
      withDivision({
        format: "kob-qob",
        kob: {
          entryMode: "individual",
          balanceByRating: true,
          avoidRepeatOpponents: true,
          stages: [],
        },
      }),
    );
    expect(item.fix!.field).toBe("divisions.0.kob");
  });

  it("a ticket without a name", () => {
    const item = only(filled({ tickets: [ticket({ name: "" })] }));
    expect(item.fix).toMatchObject({
      step: "spectators",
      field: "tickets.0.name",
    });
  });

  it("a ticket without a price: set one or make it free", () => {
    const made = ticket({ priceMinor: null });
    const item = only(filled({ tickets: [made] }));
    expect(item.words).toBe(
      "VIP tickets have no price: set a price or make them free.",
    );
    expect(item.fix!.field).toBe("tickets.0.price");
    const fixed = applyQuickFix(filled({ tickets: [made] }), item.quick!.fix);
    expect(fixed.tickets[0]!.priceMinor).toBe(0);
  });

  it("a ticket sold nowhere", () => {
    const made = ticket({ availableOnline: false, availableInPerson: false });
    const item = only(filled({ tickets: [made] }));
    expect(item.fix!.field).toBe("tickets.0.channels");
    expect(
      applyQuickFix(filled({ tickets: [made] }), item.quick!.fix).tickets,
    ).toEqual([]);
  });

  it("no place name, no place chosen, no address, no link", () => {
    const location = base.location;
    expect(
      only(filled({ location: { ...location, venueName: "" } })).fix,
    ).toMatchObject({ step: "place", field: "venueName" });
    expect(
      only(filled({ location: { ...location, venueId: "" } })).fix!.field,
    ).toBe("venueId");
    expect(
      only(filled({ location: { ...location, mode: "address", address: "" } }))
        .fix!.field,
    ).toBe("address");
    expect(
      only(
        filled({
          location: { ...location, mode: "online", onlineUrl: "duna.coach" },
        }),
      ).fix!.field,
    ).toBe("onlineUrl");
  });

  it("no start, or an end before the start", () => {
    expect(only(filled({ startsAt: "" })).fix).toMatchObject({
      step: "place",
      field: "startsAt",
    });
    expect(only(filled({ endsAt: base.startsAt })).fix!.field).toBe("endsAt");
  });

  it("a league without a night, or a night that ends before it starts", () => {
    const league = filled({ kind: "league" });
    expect(
      only({ ...league, recurrence: { ...league.recurrence, days: [] } }).fix,
    ).toMatchObject({ step: "place", field: "recurrence" });
    expect(
      only({
        ...league,
        recurrence: {
          ...league.recurrence,
          days: [{ day: "monday", startsAt: "21:00", endsAt: "18:00" }],
        },
      }).fix!.field,
    ).toBe("recurrence.monday");
  });

  it("entries that close after it starts", () => {
    const item = only(filled({ registrationClosesAt: "2027-01-01T10:00" }));
    expect(item.fix).toMatchObject({
      step: "registration",
      field: "registrationClosesAt",
    });
  });

  it("a waiver without its text", () => {
    const item = only(
      filled({
        policies: [
          {
            id: "w",
            kind: "waiver",
            title: "Waiver",
            markdown: "",
            required: true,
            requireFullScroll: true,
          },
        ],
      }),
    );
    expect(item.fix!.field).toBe("policies.0");
    expect(item.quick!.fix).toEqual({ kind: "remove-policy", id: "w" });
  });

  it("cancelling on low entries with no number", () => {
    const item = only(
      filled({
        rules: {
          ...base.rules,
          autoCancelLowAttendance: true,
          minimumAttendance: 0,
        },
      }),
    );
    expect(item.fix!.field).toBe("minimumAttendance");
  });

  it("every problem the model can raise has its own line and fix", () => {
    const messy = filled({
      title: "",
      shortSummary: "",
      divisions: [{ ...division, name: "", feeMinor: null }],
      tickets: [ticket({ priceMinor: null })],
      startsAt: "",
    });
    const open = problems(messy);
    const result = readiness(messy, context);
    const missing = result.items.filter((item) => item.state === "missing");
    expect(missing.map((item) => item.id)).toEqual(
      open.map((problem) => problem.field),
    );
    expect(new Set(missing.map((item) => item.words)).size).toBe(
      missing.length,
    );
    expect(missing.every((item) => item.fix && !item.fix.href)).toBe(true);
    // A step with something missing has no "ready" line.
    expect(result.items.some((item) => item.id === "ready:kind")).toBe(false);
    expect(result.items.some((item) => item.id === "ready:registration")).toBe(
      true,
    );
  });
});

describe("what stops publishing, and what is only worth a look", () => {
  it("a paid event waits for Duna Pay; only people who see money are sent there", () => {
    const owner = readiness(filled(), { ...context, paymentsReady: false });
    expect(owner.missing).toBe(0);
    expect(owner.canPublish).toBe(false);
    const blocked = owner.items.find((item) => item.id === "payments")!;
    expect(blocked.state).toBe("blocked");
    expect(blocked.fix).toMatchObject({ href: "/money/duna-pay" });
    const manager = readiness(filled(), {
      ...context,
      paymentsReady: false,
      money: false,
    });
    expect(
      manager.items.find((item) => item.id === "payments")!.fix,
    ).toBeUndefined();
    // A free event needs no payments.
    const base = filled();
    const free = readiness(
      { ...base, divisions: [{ ...base.divisions[0]!, feeMinor: 0 }] },
      { ...context, paymentsReady: false },
    );
    expect(free.canPublish).toBe(true);
  });

  it("notes no courts, a field that does not fit and no waiver, without blocking", () => {
    const base = filled();
    const none = readiness(base, {
      ...context,
      schedule: schedulePreview({ draft: base, venues }),
    });
    expect(none.canPublish).toBe(true);
    expect(
      none.items.filter((item) => item.state === "note").map((item) => item.id),
    ).toEqual(["courts", "waiver"]);
    const tight = {
      ...base,
      location: { ...base.location, courtIds: [venues[0]!.courts[0]!.id] },
    };
    const result = readiness(tight, {
      ...context,
      schedule: schedulePreview({ draft: tight, venues }),
    });
    const note = result.items.find((item) => item.id === "schedule")!;
    expect(note.state).toBe("note");
    expect(note.words).toContain("do not fit before 5:00 PM on 1 court");
    expect(note.fix).toMatchObject({ step: "place", field: "courts" });
    expect(result.canPublish).toBe(true);
  });
});

describe("what the club receives", () => {
  const quotes = new Map<number, PriceQuote>([
    [8_000, { status: "ok", playerPaysMinor: 8_450, clubReceivesMinor: 7_620 }],
    [
      2_500,
      { status: "unavailable", message: "Duna Pay does not price this yet." },
    ],
  ]);
  const draft = filled({
    tickets: [ticket(), ticket({ name: "Lawn", priceMinor: 0 })],
  });

  it("asks only for the distinct paid prices", () => {
    expect(pricesToQuote(draft)).toEqual([2_500, 8_000]);
  });

  it("is empty for anyone who may not see money", () => {
    expect(
      moneyLines(draft, { currency: "USD", money: false, quotes }),
    ).toEqual([]);
  });

  it("shows what the buyer pays and the club receives, from the quote only", () => {
    const lines = moneyLines(draft, { currency: "USD", money: true, quotes });
    expect(lines).toEqual([
      {
        id: `division:${draft.divisions[0]!.key}`,
        name: "Men's Open",
        price: "$80 a team",
        pays: "A team pays $84.50 by card",
        receives: "The club receives $76.20",
      },
      {
        id: `ticket:${draft.tickets[0]!.key}`,
        name: "VIP ticket",
        price: "$25",
        note: "Duna Pay does not price this yet.",
      },
      {
        id: `ticket:${draft.tickets[1]!.key}`,
        name: "Lawn ticket",
        price: "Free",
        note: "Free: nothing is collected.",
      },
    ]);
    // No quote yet: no figure is made up.
    const waiting = moneyLines(draft, {
      currency: "USD",
      money: true,
      quotes: new Map(),
    });
    expect(waiting[0]).toEqual({
      id: `division:${draft.divisions[0]!.key}`,
      name: "Men's Open",
      price: "$80 a team",
    });
  });
});

describe("the checklist's heading", () => {
  const items = (...states: ReadinessItem["state"][]) => ({
    items: states.map((state, index) => ({
      id: String(index),
      step: "review" as const,
      state,
      words: "",
    })),
  });

  it("says ready when nothing stops publishing", () => {
    expect(readinessHeading(items("ready", "ready"))).toBe("Ready to publish");
    expect(readinessHeading(items("ready"), true)).toBe(
      "Everything is in place",
    );
    expect(readinessHeading(items("ready", "note", "note"))).toBe(
      "Ready to publish, and 2 worth a look",
    );
  });

  it("counts one blocking thing, whether missing or blocked", () => {
    expect(readinessHeading(items("missing", "ready"))).toBe(
      "One thing is still missing",
    );
    expect(readinessHeading(items("blocked", "note"))).toBe(
      "One thing is still missing and 1 worth a look",
    );
  });

  it("counts every blocking row and names the advisories separately", () => {
    expect(readinessHeading(items("missing", "blocked"))).toBe(
      "2 things are still missing",
    );
    expect(
      readinessHeading(items("missing", "blocked", "note", "note", "ready")),
    ).toBe("2 things are still missing and 2 worth a look");
    expect(readinessHeading(items("missing", "missing", "blocked"))).toBe(
      "3 things are still missing",
    );
  });
});
