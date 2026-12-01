/**
 * The setup's last page (H-LIVE): readiness as a checklist in plain words.
 * Every missing thing is one line with one fix-it action that goes to the
 * field ("Men's Open has no entry fee: set a fee or mark it free."); a few
 * can also be settled in place. Then what each entry brings the club after
 * fees, for people who may see money, from the quote checkout itself uses.
 * Pure: the screen fetches the quotes and passes them in.
 */
import {
  feeWords,
  moneyWords,
  problems,
  STUDIO_STEPS,
  summary,
  type Problem,
  type StudioDraft,
  type StudioStep,
  type StudioVenue,
} from "./studio-model";
import type { SchedulePreview } from "./studio-schedule";

/** A fix that needs no typing, applied where the line is. */
export type QuickFix =
  | { readonly kind: "free-division"; readonly key: string }
  | { readonly kind: "free-ticket"; readonly key: string }
  | { readonly kind: "remove-ticket"; readonly key: string }
  | { readonly kind: "remove-feature"; readonly id: string }
  | { readonly kind: "remove-policy"; readonly id: string };

export interface ReadinessItem {
  readonly id: string;
  readonly step: StudioStep;
  /**
   * `missing` stops saving and publishing; `blocked` stops publishing only;
   * `note` is worth a look and stops nothing; `ready` is done.
   */
  readonly state: "missing" | "blocked" | "note" | "ready";
  readonly words: string;
  /** The one action that fixes it: where to go and which field to focus. */
  readonly fix?: {
    readonly label: string;
    readonly step: StudioStep;
    readonly field: string;
    /** A page outside the setup (Duna Pay), instead of a step. */
    readonly href?: string;
  };
  /** The same fix without leaving the page, when one click settles it. */
  readonly quick?: { readonly label: string; readonly fix: QuickFix };
}

export interface Readiness {
  readonly items: readonly ReadinessItem[];
  /** Things that stop the draft from being saved or published. */
  readonly missing: number;
  /** True when nothing stops publishing. */
  readonly canPublish: boolean;
}

function worded(
  problem: Problem,
  draft: StudioDraft,
): Pick<ReadinessItem, "words" | "fix" | "quick"> {
  const go = (label: string) => ({
    label,
    step: problem.step,
    field: problem.field,
  });
  const division = /^divisions\.(\d+)\.(\w+)$/.exec(problem.field);
  if (division) {
    const at = Number(division[1]);
    const entry = draft.divisions[at];
    const name = entry?.name.trim() || `Division ${at + 1}`;
    switch (division[2]) {
      case "name":
        return {
          words: `Division ${at + 1} has no name: give it one.`,
          fix: go("Name it"),
        };
      case "fee":
        return {
          words: `${name} has no entry fee: set a fee or mark it free.`,
          fix: go("Set the fee"),
          ...(entry
            ? {
                quick: {
                  label: "Mark it free",
                  fix: { kind: "free-division", key: entry.key },
                },
              }
            : {}),
        };
      case "maximumTeams":
        return {
          words: `${name} allows fewer entries than it needs to run: raise the most or lower the fewest.`,
          fix: go("Fix the numbers"),
        };
      case "rating":
        return {
          words: `${name} limits Sand Rating but the range isn't complete: finish it.`,
          fix: go("Finish the range"),
        };
      case "age":
        return {
          words: `${name} limits age but the range isn't complete: finish it.`,
          fix: go("Finish the range"),
        };
      case "pools":
        return {
          words: `${name} sends more teams through than a pool holds: lower how many advance.`,
          fix: go("Fix the pools"),
        };
      case "kob":
        return {
          words: `${name} has no rounds: add at least one.`,
          fix: go("Add a round"),
        };
    }
  }
  const ticket = /^tickets\.(\d+)\.(\w+)$/.exec(problem.field);
  if (ticket) {
    const at = Number(ticket[1]);
    const entry = draft.tickets[at];
    const name = entry?.name.trim() || `Ticket ${at + 1}`;
    const remove =
      entry && !entry.hasHistory
        ? {
            quick: {
              label: "Remove the ticket",
              fix: { kind: "remove-ticket" as const, key: entry.key },
            },
          }
        : {};
    switch (ticket[2]) {
      case "name":
        return {
          words: `Ticket ${at + 1} has no name: name it.`,
          fix: go("Name it"),
          ...remove,
        };
      case "price":
        return {
          words: `${name} tickets have no price: set a price or make them free.`,
          fix: go("Set the price"),
          ...(entry
            ? {
                quick: {
                  label: "Make it free",
                  fix: { kind: "free-ticket", key: entry.key },
                },
              }
            : {}),
        };
      case "channels":
        return {
          words: `${name} tickets aren't sold anywhere: sell them online, at the desk or both.`,
          fix: go("Choose where"),
          ...remove,
        };
    }
  }
  const policy = /^policies\.(\d+)$/.exec(problem.field);
  if (policy) {
    const entry = draft.policies[Number(policy[1])];
    const noun = entry?.kind === "policy" ? "policy" : "waiver";
    return {
      words: `A ${noun} is missing its title or its text: finish it or remove it.`,
      fix: go(`Finish the ${noun}`),
      ...(entry
        ? {
            quick: {
              label: "Remove it",
              fix: { kind: "remove-policy", id: entry.id },
            },
          }
        : {}),
    };
  }
  const feature = /^features\.(\d+)$/.exec(problem.field);
  if (feature) {
    const entry = draft.features[Number(feature[1])];
    return {
      words:
        "An extra on the public page has no title: give it one or remove it.",
      fix: go("Give it a title"),
      ...(entry
        ? {
            quick: {
              label: "Remove it",
              fix: { kind: "remove-feature", id: entry.id },
            },
          }
        : {}),
    };
  }
  if (problem.field.startsWith("recurrence.")) {
    return {
      words: `A league night ends before it starts: fix its hours. (${problem.message})`,
      fix: go("Fix the hours"),
    };
  }
  const plain: Readonly<Record<string, readonly [string, string]>> = {
    title: ["The event has no name: give it one.", "Name the event"],
    shortSummary: [
      "The public page has no one-line summary: write one.",
      "Write the summary",
    ],
    venueName: ["The event has no place: say where it is.", "Add the place"],
    venueId: [
      "No place is chosen: pick one of your places.",
      "Choose the place",
    ],
    address: ["The place has no address: add it.", "Add the address"],
    onlineUrl: [
      "The online event has no link: add one that starts with https://.",
      "Add the link",
    ],
    divisions: ["There is no division: add at least one.", "Add a division"],
    minimumAttendance: [
      "Cancelling when too few enter is on, but the number isn't set: set the fewest entries to run.",
      "Set the number",
    ],
    startsAt: [
      "The event has no start: choose the first day and its hours.",
      "Choose the dates",
    ],
    endsAt: [
      "The event ends before it starts: fix the last day or the hours.",
      "Fix the dates",
    ],
    registrationClosesAt: [
      "Entries close after the event starts: close them earlier, or leave it empty to close at the start.",
      "Fix when entries close",
    ],
    recurrence: [
      "The league has no night: choose at least one day of the week.",
      "Choose a day",
    ],
  };
  if (problem.field === "endsAt" && /^Choose/.test(problem.message)) {
    return {
      words: "The event has no end: choose the last day and its hours.",
      fix: go("Choose the dates"),
    };
  }
  const known = plain[problem.field];
  return known
    ? { words: known[0], fix: go(known[1]) }
    : { words: problem.message, fix: go("Fix it") };
}

/**
 * The checklist: what is missing (each with its one fix), what stops
 * publishing, what is worth a look, and one "ready" line per finished step.
 */
export function readiness(
  draft: StudioDraft,
  context: {
    readonly currency: string;
    readonly venues: readonly StudioVenue[];
    readonly paymentsReady: boolean;
    /** May see money: decides who is sent to Duna Pay. */
    readonly money: boolean;
    readonly schedule?: SchedulePreview;
  },
): Readiness {
  const open = problems(draft);
  const items: ReadinessItem[] = open.map((problem) => ({
    id: problem.field,
    step: problem.step,
    state: "missing",
    ...worded(problem, draft),
  }));

  const paid =
    draft.divisions.some((division) => (division.feeMinor ?? 0) > 0) ||
    draft.tickets.some((ticket) => (ticket.priceMinor ?? 0) > 0);
  if (paid && !context.paymentsReady) {
    items.push({
      id: "payments",
      step: "review",
      state: "blocked",
      words: context.money
        ? "The club can't take online payments yet: finish Duna Pay before publishing an event with a fee."
        : "The club can't take online payments yet: the club's owner finishes Duna Pay before an event with a fee is published.",
      ...(context.money
        ? {
            fix: {
              label: "Set up Duna Pay",
              step: "review",
              field: "payments",
              href: "/money/duna-pay",
            },
          }
        : {}),
    });
  }

  const preview = context.schedule;
  if (preview?.state === "no-courts" && draft.location.mode !== "online") {
    items.push({
      id: "courts",
      step: "place",
      state: "note",
      words:
        "No courts are chosen yet: pick the courts in play so matches can be scheduled.",
      fix: { label: "Choose courts", step: "place", field: "courts" },
    });
  }
  if (preview?.state === "ok" && !preview.fits) {
    items.push({
      id: "schedule",
      step: "place",
      state: "note",
      words: `A full field doesn't fit the day: ${preview.words}`,
      fix: { label: "Change courts or hours", step: "place", field: "courts" },
    });
  }
  if (!draft.policies.some((policy) => policy.kind === "waiver")) {
    items.push({
      id: "waiver",
      step: "registration",
      state: "note",
      words: "There is no waiver: entrants accept nothing at checkout.",
      fix: { label: "Add a waiver", step: "registration", field: "policies" },
    });
  }

  const sections = summary(draft, context);
  for (const section of sections) {
    if (
      items.some(
        (item) => item.step === section.step && item.state === "missing",
      )
    )
      continue;
    items.push({
      id: `ready:${section.step}`,
      step: section.step,
      state: "ready",
      words: `${section.title}: ${section.lines.filter(Boolean).join(" · ")}`,
    });
  }

  const rank = { missing: 0, blocked: 1, note: 2, ready: 3 } as const;
  const order = (step: StudioStep) =>
    STUDIO_STEPS.findIndex((entry) => entry.id === step);
  const sorted = items
    .map((item, index) => ({ item, index }))
    .sort(
      (left, right) =>
        rank[left.item.state] - rank[right.item.state] ||
        order(left.item.step) - order(right.item.step) ||
        left.index - right.index,
    )
    .map(({ item }) => item);
  const missing = sorted.filter((item) => item.state === "missing").length;
  return {
    items: sorted,
    missing,
    canPublish:
      missing === 0 && !sorted.some((item) => item.state === "blocked"),
  };
}

/**
 * The checklist's heading: how many things stop publishing (missing or
 * blocked, both listed in red), and separately how many are only worth a
 * look. The count always matches the rows under it.
 */
export function readinessHeading(
  result: Pick<Readiness, "items">,
  published = false,
): string {
  const count = (...states: ReadinessItem["state"][]) =>
    result.items.filter((item) => states.includes(item.state)).length;
  const blocking = count("missing", "blocked");
  const notes = count("note");
  const main =
    blocking === 0
      ? published
        ? "Everything is in place"
        : "Ready to publish"
      : blocking === 1
        ? "One thing is still missing"
        : `${blocking} things are still missing`;
  if (notes === 0) return main;
  return `${main}${blocking === 0 ? "," : ""} and ${notes} worth a look`;
}

/** Applies a quick fix to the draft. */
export function applyQuickFix(draft: StudioDraft, fix: QuickFix): StudioDraft {
  switch (fix.kind) {
    case "free-division":
      return {
        ...draft,
        divisions: draft.divisions.map((division) =>
          division.key === fix.key && division.feeMinor === null
            ? { ...division, feeMinor: 0 }
            : division,
        ),
      };
    case "free-ticket":
      return {
        ...draft,
        tickets: draft.tickets.map((ticket) =>
          ticket.key === fix.key && ticket.priceMinor === null
            ? { ...ticket, priceMinor: 0 }
            : ticket,
        ),
      };
    case "remove-ticket":
      return {
        ...draft,
        tickets: draft.tickets.filter(
          (ticket) => ticket.key !== fix.key || ticket.hasHistory,
        ),
      };
    case "remove-feature":
      return {
        ...draft,
        features: draft.features.filter((feature) => feature.id !== fix.id),
      };
    case "remove-policy":
      return {
        ...draft,
        policies: draft.policies.filter((policy) => policy.id !== fix.id),
      };
  }
}

/* ───────────────────────────── Money ───────────────────────────── */

/** What checkout would charge for one price, from `operator.fees.quote`. */
export type PriceQuote =
  | {
      readonly status: "ok";
      readonly playerPaysMinor: number;
      readonly clubReceivesMinor: number;
    }
  | { readonly status: "unavailable"; readonly message: string };

export interface MoneyLine {
  readonly id: string;
  readonly name: string;
  /** "$80 a team" */
  readonly price: string;
  /** "A team pays $84.30 by card", when the quote is known. */
  readonly pays?: string;
  /** "The club receives $76.12", when the quote is known. */
  readonly receives?: string;
  /** Why there is no figure (free, or the quote isn't available). */
  readonly note?: string;
}

/** The distinct paid prices of a draft: what to ask the quote for. */
export function pricesToQuote(draft: StudioDraft): number[] {
  return [
    ...new Set(
      [
        ...draft.divisions.map((division) => division.feeMinor),
        ...draft.tickets.map((ticket) => ticket.priceMinor),
      ].filter((minor): minor is number => minor !== null && minor > 0),
    ),
  ].sort((left, right) => left - right);
}

/**
 * Per entry and per ticket: what the buyer pays all-in and what the club
 * receives after fees. Empty for anyone who may not see money: the caller
 * passes `money` from the server's permissions and never fetches quotes
 * without it.
 */
export function moneyLines(
  draft: StudioDraft,
  context: {
    readonly currency: string;
    readonly money: boolean;
    readonly quotes: ReadonlyMap<number, PriceQuote>;
  },
): MoneyLine[] {
  if (!context.money) return [];
  const figure = (minor: number) =>
    new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: context.currency,
    }).format(minor / 100);
  const line = (
    id: string,
    name: string,
    price: string,
    minor: number | null,
    buyer: string,
  ): MoneyLine => {
    if (minor === null) return { id, name, price, note: "No price set yet." };
    if (minor === 0)
      return { id, name, price, note: "Free: nothing is collected." };
    const quote = context.quotes.get(minor);
    if (!quote) return { id, name, price };
    if (quote.status === "unavailable")
      return { id, name, price, note: quote.message };
    return {
      id,
      name,
      price,
      pays: `${buyer} pays ${figure(quote.playerPaysMinor)} by card`,
      receives: `The club receives ${figure(quote.clubReceivesMinor)}`,
    };
  };
  return [
    ...draft.divisions.map((division, index) =>
      line(
        `division:${division.key}`,
        division.name.trim() || `Division ${index + 1}`,
        feeWords(division, context.currency),
        division.feeMinor,
        division.priceBasis === "per-person" ? "A player" : "A team",
      ),
    ),
    ...draft.tickets.map((ticket, index) =>
      line(
        `ticket:${ticket.key}`,
        `${ticket.name.trim() || `Ticket ${index + 1}`} ticket`,
        moneyWords(ticket.priceMinor, context.currency),
        ticket.priceMinor,
        "A spectator",
      ),
    ),
  ];
}
