import { describe, expect, it } from "vitest";
import {
  draftFromEditor,
  fitKobToField,
  individualKob,
  isPublished,
  newDraft,
  newTicket,
  pairSavedIds,
  parseStoredDraft,
  prefillFrom,
  problems,
  publishWords,
  summary,
  teamKob,
  ticketSalesWords,
  toPayload,
  withFormat,
  withIds,
  worthResuming,
  type DraftEditorLike,
  type StudioDraft,
} from "./studio-model";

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
const now = Date.UTC(2026, 10, 28, 18);
const context = { venues, people: [] };

function filled(change: Partial<StudioDraft> = {}): StudioDraft {
  const draft = newDraft({
    prefill: {},
    venues,
    timeZone: "America/Los_Angeles",
    nowMs: now,
  });
  return {
    ...draft,
    title: "Harbor Doubles Classic",
    shortSummary: "Two divisions, pool play into a final.",
    divisions: draft.divisions.map((division) => ({
      ...division,
      feeMinor: 8_000,
    })),
    ...change,
  };
}

describe("a new event", () => {
  it("starts at the club's first place, two weeks out, with one Open division and no fee", () => {
    const draft = newDraft({
      prefill: {},
      venues,
      timeZone: "America/New_York",
      nowMs: now,
    });
    expect(draft.status).toBe("new");
    expect(draft.location).toMatchObject({
      mode: "venue",
      venueId: venues[0]!.id,
      venueName: "Harbor Beach",
    });
    expect(draft.timeZone).toBe("America/Los_Angeles");
    expect(draft.startsAt).toBe("2026-12-12T09:00");
    expect(draft.endsAt).toBe("2026-12-12T17:00");
    expect(draft.divisions).toHaveLength(1);
    // No price is invented: the director sets every fee.
    expect(draft.divisions[0]!.feeMinor).toBeNull();
    expect(draft.tickets).toEqual([]);
  });

  it("takes the public site's starter, cleaned, and an address instead of a place", () => {
    const prefill = prefillFrom({
      type: "league",
      title: "  Hermosa   Moonlight League ",
      summary: "Six weeks of balanced teams.",
      venue: "Hermosa Beach",
      starts: "2027-01-08T18:30",
    });
    expect(prefill).toEqual({
      kind: "league",
      title: "Hermosa Moonlight League",
      summary: "Six weeks of balanced teams.",
      venue: "Hermosa Beach",
      starts: "2027-01-08T18:30",
    });
    expect(prefillFrom({ starts: "tomorrow", type: "party" })).toEqual({});
    const draft = newDraft({
      prefill,
      venues,
      timeZone: "America/Los_Angeles",
      nowMs: now,
    });
    expect(draft.kind).toBe("league");
    expect(draft.title).toBe("Hermosa Moonlight League");
    expect(draft.location).toMatchObject({
      mode: "address",
      venueName: "Hermosa Beach",
    });
    expect(draft.startsAt).toBe("2027-01-08T18:30");
  });
});

describe("what each step still needs", () => {
  it("names every missing piece by step", () => {
    const draft = newDraft({
      prefill: {},
      venues,
      timeZone: "UTC",
      nowMs: now,
    });
    const open = problems(draft);
    expect(open.map((problem) => [problem.step, problem.field])).toEqual([
      ["kind", "title"],
      ["kind", "shortSummary"],
      ["divisions", "divisions.0.fee"],
    ]);
    expect(open[2]!.message).toBe("Set Open's entry fee (0 if it's free).");
  });

  it("accepts free as a fee, but not a missing one", () => {
    expect(problems(filled())).toEqual([]);
    const free = filled();
    expect(
      problems({
        ...free,
        divisions: [{ ...free.divisions[0]!, feeMinor: 0 }],
      }),
    ).toEqual([]);
  });

  it("checks dates, ranges, pools, tickets, waivers and league nights", () => {
    const draft = filled();
    const division = draft.divisions[0]!;
    const open = problems({
      ...draft,
      kind: "league",
      endsAt: draft.startsAt,
      registrationClosesAt: "2026-12-13T08:00",
      divisions: [
        {
          ...division,
          maximumTeams: 2,
          minimumTeams: 4,
          rating: { enabled: true, minimum: 5, maximum: 4 },
          poolPlay: { ...division.poolPlay, teamsAdvancing: 6 },
        },
      ],
      tickets: [
        {
          key: "t",
          name: "VIP",
          description: "",
          priceMinor: null,
          quantity: null,
          waitlistEnabled: false,
          approvalRequired: false,
          availableOnline: false,
          availableInPerson: false,
          sold: 0,
          hasHistory: false,
        },
      ],
      policies: [
        {
          id: "w",
          kind: "waiver",
          title: "Waiver",
          markdown: " ",
          required: true,
          requireFullScroll: true,
        },
      ],
      recurrence: { ...draft.recurrence, days: [] },
    }).map((problem) => problem.field);
    // In the order of the steps: divisions, spectators, where and when,
    // registration.
    expect(open).toEqual([
      "divisions.0.maximumTeams",
      "divisions.0.rating",
      "divisions.0.pools",
      "tickets.0.price",
      "tickets.0.channels",
      "endsAt",
      "recurrence",
      "policies.0",
      "registrationClosesAt",
    ]);
  });
});

describe("what is sent to Duna", () => {
  it("builds the draft the API takes, with the courts by name and no empty fields", () => {
    const draft = filled({
      description: "  ",
      location: {
        ...filled().location,
        courtIds: [venues[0]!.courts[1]!.id],
      },
    });
    const payload = toPayload(draft, context);
    expect(payload).toMatchObject({
      title: "Harbor Doubles Classic",
      kind: "tournament",
      location: {
        mode: "venue",
        venueId: venues[0]!.id,
        venueName: "Harbor Beach",
        courtIds: [venues[0]!.courts[1]!.id],
        courtNames: ["Court 2"],
      },
      timezone: "America/Los_Angeles",
      localStartsAt: "2026-12-12T09:00",
    });
    expect(payload).not.toHaveProperty("description");
    expect(payload).not.toHaveProperty("recurrence");
    expect(payload.divisions[0]).toMatchObject({
      name: "Open",
      priceMinor: 8_000,
      priceBasis: "per-team",
      tournamentFormat: "double-elimination-true",
    });
    // A division not saved yet carries no id; a saved one keeps its own.
    expect(payload.divisions[0]).not.toHaveProperty("id");
  });

  it("keeps a league's nights and reads every waiver to the end", () => {
    const draft = filled({
      kind: "league",
      policies: [
        {
          id: "p",
          kind: "waiver",
          title: "Participation waiver",
          markdown: "I accept the risks.",
          required: true,
          requireFullScroll: false,
        },
      ],
    });
    const payload = toPayload(draft, context);
    expect(payload.recurrence?.days).toEqual([
      { day: "monday", startsAt: "18:00", endsAt: "21:00" },
    ]);
    expect(payload.policies[0]!.requireFullScroll).toBe(true);
  });

  it("fits KOB rounds to the field when a division turns into KOB", () => {
    const draft = filled();
    const kob = withFormat(
      { ...draft.divisions[0]!, maximumTeams: 12 },
      "kob-qob",
    );
    expect(kob.teamFormat).toBe("solo");
    expect(kob.priceBasis).toBe("per-person");
    expect(kob.poolPlay.enabled).toBe(false);
    const payload = toPayload({ ...draft, divisions: [kob] }, context);
    expect(payload.divisions[0]!.kobConfig?.stages).toMatchObject([
      { advanceCount: 8, eliminationCount: 4 },
      { advanceCount: 1, eliminationCount: 7 },
    ]);
    // A division whose draw exists keeps its format.
    expect(
      withFormat({ ...draft.divisions[0]!, competitionLocked: true }, "kob-qob")
        .format,
    ).toBe("double-elimination-true");
  });

  it("keeps each KOB round inside the field", () => {
    expect(
      fitKobToField(teamKob(), 6).stages.map((stage) => [
        stage.poolSize,
        stage.advanceCount,
        stage.eliminationCount,
      ]),
    ).toEqual([
      [6, 4, 2],
      [4, 3, 1],
      [3, 1, 2],
    ]);
    expect(fitKobToField(individualKob(), 3).stages[0]!.advanceCount).toBe(3);
  });
});

describe("the summary and what publishing makes public", () => {
  it("summarises each step with what is left", () => {
    const draft = filled();
    const sections = summary(draft, { currency: "USD", venues });
    expect(sections.map((section) => [section.title, section.todo])).toEqual([
      ["Kind and format", 0],
      ["Divisions", 0],
      ["Spectators", 0],
      ["Where and when", 0],
      ["Registration", 0],
    ]);
    expect(sections[0]!.lines[1]).toBe(
      "Pool play into true double elimination",
    );
    expect(sections[2]!.lines).toEqual(["Free to watch"]);
    expect(sections[1]!.lines).toEqual([
      "1 division, room for 16",
      "Open: $80 a team",
    ]);
    expect(sections[3]!.lines[1]).toBe(
      "Sat, Dec 12, 9:00 AM to Sat, Dec 12, 5:00 PM",
    );
  });

  it("restates the page, fees, waivers and when entries close", () => {
    const draft = filled({
      registrationClosesAt: "2026-12-10T20:00",
      policies: [
        {
          id: "w",
          kind: "waiver",
          title: "Participation waiver",
          markdown: "Text",
          required: true,
          requireFullScroll: true,
        },
      ],
    });
    expect(publishWords(draft, "USD")).toEqual([
      "The public page for Harbor Doubles Classic with its summary, place and dates.",
      "Open: open to enter, $80 a team, up to 16 teams.",
      "Watching is free: there are no tickets.",
      "Entrants accept Participation waiver at checkout.",
      "Entries close Thu, Dec 10, 8:00 PM.",
    ]);
  });
});

const editor: DraftEditorLike = {
  id: "33333333-3333-4333-8333-333333333333",
  status: "registration-open",
  title: "Autumn Sand Classic",
  shortSummary: "One division.",
  kind: "tournament",
  media: [],
  location: {
    mode: "venue",
    venueId: venues[0]!.id,
    venueName: "Harbor Beach",
    courtIds: [],
  },
  timezone: "America/Los_Angeles",
  localStartsAt: "2026-12-12T09:00",
  localEndsAt: "2026-12-12T17:00",
  divisions: [
    {
      id: "44444444-4444-4444-8444-444444444444",
      name: "Open",
      minimumTeams: 4,
      maximumTeams: 16,
      teamFormat: "doubles",
      surface: "sand",
      gender: "open",
      priceBasis: "per-team",
      priceMinor: 7_000,
      ratingEnabled: false,
      ageEnabled: false,
      tournamentFormat: "single-elimination",
      poolPlay: {
        enabled: false,
        teamsPerPool: 4,
        format: "full",
        teamsAdvancing: 2,
      },
      seeding: "first-come",
      activeRegistrationCount: 6,
      paidRegistrationCount: 5,
      removalLocked: true,
      teamFormatLocked: true,
      competitionLocked: false,
    },
  ],
  tickets: [],
  features: [],
  policies: [],
  smartRules: {
    waitlistEnabled: true,
    approvalRequired: false,
    refundPolicyMode: "refundable",
    freeCancellationHours: 24,
    allowLateCancellation: false,
    bookingOpensDays: 90,
    bookingClosesMinutes: 60,
    autoCancelLowAttendance: false,
    minimumAttendance: 4,
  },
  pricingProtection: { paidRegistrationCount: 5, eventTypeLocked: true },
};

describe("an event already saved", () => {
  it("opens as published, with its fees protected and its kind locked", () => {
    const fallback = filled();
    const draft = draftFromEditor(editor, fallback);
    expect(isPublished(draft)).toBe(true);
    expect(draft.kindLocked).toBe(true);
    expect(draft.paidRegistrations).toBe(5);
    expect(draft.divisions[0]).toMatchObject({
      id: editor.divisions[0]!.id,
      feeMinor: 7_000,
      savedFeeMinor: 7_000,
      paid: 5,
      removalLocked: true,
    });
    expect(problems(draft)).toEqual([]);
    expect(toPayload(draft, context).divisions[0]).toMatchObject({
      id: editor.divisions[0]!.id,
    });
  });

  it("pairs new divisions with the ids the server gave them, by name then order", () => {
    const local = [
      { key: "a", name: "Open" },
      { key: "b", name: "Women's AA" },
      { key: "c", name: "Coed", id: "kept" },
    ];
    const pairs = pairSavedIds(local, [
      { id: "kept", name: "Coed" },
      { id: "x", name: "Women's AA" },
      { id: "y", name: "Open (renamed on save)" },
    ]);
    expect([...pairs]).toEqual([
      ["b", "x"],
      ["a", "y"],
    ]);
    const base = filled();
    const draft = withIds(base, new Map([[base.divisions[0]!.key, "z"]]));
    expect(draft.divisions[0]!.id).toBe("z");
    expect(toPayload(draft, context).divisions[0]).not.toHaveProperty("id");
  });
});

describe("keeping it in the browser", () => {
  it("reads back only a draft this version wrote, and offers it only when there is something in it", () => {
    const draft = filled();
    expect(parseStoredDraft(JSON.stringify(draft))?.title).toBe(
      "Harbor Doubles Classic",
    );
    expect(parseStoredDraft("{not json")).toBeUndefined();
    expect(parseStoredDraft(JSON.stringify({ version: 2 }))).toBeUndefined();
    expect(worthResuming(draft)).toBe(true);
    expect(
      worthResuming(
        newDraft({ prefill: {}, venues, timeZone: "UTC", nowMs: now }),
      ),
    ).toBe(false);
  });
});

describe("when a ticket is on sale", () => {
  const ticket = (change: Partial<ReturnType<typeof newTicket>> = {}) => ({
    ...newTicket("Courtside"),
    priceMinor: 1_200,
    ...change,
  });

  it("is optional: empty means on sale until the event, and nothing is sent", () => {
    const draft = filled({ tickets: [ticket()] });
    expect(problems(draft).map((problem) => problem.field)).toEqual([]);
    const sent = toPayload(draft, context).tickets[0]!;
    expect(sent).not.toHaveProperty("localSalesStartsAt");
    expect(sent).not.toHaveProperty("localSalesEndsAt");
    expect(ticketSalesWords(ticket())).toBe(
      "On sale as soon as the event is published, until the event.",
    );
  });

  it("sends the window as wall times in the event's zone", () => {
    const window = {
      salesStartsAt: "2026-12-01T09:00",
      salesEndsAt: "2026-12-11T18:00",
    };
    const draft = filled({ tickets: [ticket(window)] });
    expect(problems(draft)).toEqual([]);
    expect(toPayload(draft, context).tickets[0]).toMatchObject({
      localSalesStartsAt: "2026-12-01T09:00",
      localSalesEndsAt: "2026-12-11T18:00",
    });
    expect(ticketSalesWords(window)).toBe(
      "On sale from Tue, Dec 1, 9:00 AM until Fri, Dec 11, 6:00 PM.",
    );
    expect(ticketSalesWords({ salesStartsAt: window.salesStartsAt })).toBe(
      "On sale from Tue, Dec 1, 9:00 AM until the event.",
    );
    expect(ticketSalesWords({ salesEndsAt: window.salesEndsAt })).toBe(
      "On sale now, until Fri, Dec 11, 6:00 PM.",
    );
  });

  it("must end after it starts", () => {
    const draft = filled({
      tickets: [
        ticket({
          salesStartsAt: "2026-12-11T18:00",
          salesEndsAt: "2026-12-01T09:00",
        }),
      ],
    });
    const found = problems(draft);
    expect(found.map((problem) => problem.field)).toEqual([
      "tickets.0.salesEndsAt",
    ]);
    expect(found[0]?.message).toContain("sales must end after they start");
  });

  it("reads a saved ticket's window, and a draft kept before the fields existed", () => {
    // As kept in the browser before the sales window existed.
    const old: Record<string, unknown> = { ...ticket() };
    delete old.salesStartsAt;
    delete old.salesEndsAt;
    const draft = filled({
      tickets: [old as unknown as ReturnType<typeof ticket>],
    });
    expect(problems(draft)).toEqual([]);
    expect(toPayload(draft, context).tickets[0]).not.toHaveProperty(
      "localSalesStartsAt",
    );
  });
});
