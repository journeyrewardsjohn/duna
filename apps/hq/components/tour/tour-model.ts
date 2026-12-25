import type { PersonRole } from "@duna/core";
import type { OperatorModule } from "../navigation";
import type { ShellSession } from "../shell/session-types";

/**
 * What the HQ tour shows, by role and access (no React, no DOM). A stop is
 * one item of the shell; a person only sees stops they may open, and only
 * the handful their role lives in.
 */
export interface TourStop {
  readonly target: OperatorModule;
  readonly title: string;
  readonly text: string;
}

export interface Tour {
  /** "a director": how the welcome names them. */
  readonly as: string;
  readonly summary: string;
  readonly stops: readonly TourStop[];
}

type TourRole =
  | "owner"
  | "director"
  | "manager"
  | "coach"
  | "front-desk"
  | "accountant"
  | "scorekeeper";

interface RoleTour {
  readonly as: string;
  readonly summary: string;
  readonly stops: readonly OperatorModule[];
}

const roleTours: Readonly<Record<TourRole, RoleTour>> = {
  owner: {
    as: "the owner",
    summary: "You can open and change everything in the club.",
    stops: ["today", "events", "people", "team", "money", "ask"],
  },
  director: {
    as: "a director",
    summary: "You lead the club with its owner: people, events, team, money.",
    stops: ["today", "events", "people", "team", "money", "ask"],
  },
  manager: {
    as: "a manager",
    summary: "You run the club day to day: people, the schedule, the team.",
    stops: ["today", "schedule", "events", "people", "team", "ask"],
  },
  coach: {
    as: "a coach",
    summary: "You run sessions, plan practices and score matches.",
    stops: ["today", "schedule", "training", "people", "inbox", "ask"],
  },
  "front-desk": {
    as: "front desk",
    summary: "You check people in, book courts and take payments.",
    stops: ["today", "schedule", "people", "inbox", "ask"],
  },
  accountant: {
    as: "an accountant",
    summary: "You see the club's money and reports.",
    stops: ["today", "money", "reports", "ask"],
  },
  scorekeeper: {
    as: "a scorekeeper",
    summary: "You score matches at the club's events.",
    stops: ["today", "events", "ask"],
  },
};

const seniority: readonly (readonly [PersonRole, TourRole])[] = [
  ["super-admin", "owner"],
  ["owner", "owner"],
  ["manager", "manager"],
  ["coach", "coach"],
  ["front-desk", "front-desk"],
  ["scorekeeper", "scorekeeper"],
  ["accountant", "accountant"],
];

const stopScopes: Partial<Record<OperatorModule, string>> = {
  schedule: "sessions:read",
  inbox: "messages:read",
  people: "members:read",
  team: "members:write",
  training: "training:read",
  events: "sessions:read",
  money: "payments:read",
  reports: "reports:read",
};

const stopWords: Partial<
  Record<OperatorModule, { readonly title: string; readonly text: string }>
> = {
  today: {
    title: "Start on Today",
    text: "Today's sessions, and anything that needs you.",
  },
  schedule: {
    title: "Schedule",
    text: "Every court and session, day by day.",
  },
  inbox: {
    title: "Inbox",
    text: "Messages with players and families. You press send, always.",
  },
  people: {
    title: "People",
    text: "Players and families. Open a name to see their page.",
  },
  team: {
    title: "Team",
    text: "Coaches and staff. Invite someone and choose what they can do.",
  },
  training: {
    title: "Training",
    text: "Programs, practice plans and the drill library.",
  },
  events: {
    title: "Events",
    text: "Tournaments and leagues, from entries to results.",
  },
  money: {
    title: "Money",
    text: "What came in, what was paid out and what was refunded.",
  },
  reports: {
    title: "Reports",
    text: "How the club is doing over any period.",
  },
  ask: {
    title: "Ask Duna",
    text: "Ask a question or hand over a task. You approve what it changes.",
  },
};

export function tourFor(
  session: Pick<ShellSession, "roles" | "scopes" | "askDuna">,
  director = false,
): Tour | undefined {
  const role = seniority.find(([held]) => session.roles.includes(held))?.[1];
  if (!role) return undefined;
  const plan = roleTours[role === "manager" && director ? "director" : role];
  const holds = (scope: string | undefined) =>
    !scope || session.scopes.includes("*") || session.scopes.includes(scope);
  return {
    as: plan.as,
    summary: plan.summary,
    stops: plan.stops
      .filter((stop) => stop !== "ask" || session.askDuna === "ready")
      .filter((stop) => holds(stopScopes[stop]))
      .map((stop) => ({ target: stop, ...stopWords[stop]! })),
  };
}

export interface Box {
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
}

const GAP = 12;

/**
 * Where the card sits: beside an item of the sidebar, above one in the phone
 * bar, under one in the top bar. Always wholly on screen.
 */
export function placeCard(
  target: Box,
  card: { readonly width: number; readonly height: number },
  view: { readonly width: number; readonly height: number },
): { readonly top: number; readonly left: number } {
  const right = target.left + target.width + GAP;
  const beside =
    target.left < view.width / 4 && right + card.width + GAP <= view.width;
  const low = target.top > view.height / 2;
  const top = beside
    ? target.top
    : low
      ? target.top - card.height - GAP
      : target.top + target.height + GAP;
  const left = beside ? right : target.left + target.width / 2 - card.width / 2;
  const clamp = (value: number, size: number, limit: number) =>
    Math.max(GAP, Math.min(value, limit - size - GAP));
  return {
    top: clamp(top, card.height, view.height),
    left: clamp(left, card.width, view.width),
  };
}
