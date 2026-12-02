/**
 * Where Back goes from a route that was opened cold (M-NAV): a link that
 * launched the app (`duna://events/<slug>/players`, a notice, a shared
 * match) has nowhere the person came from, so each route names the route it
 * sits on. `null` is the root of the route's own tab (Find, Play's Home, the
 * Improve and Connect hubs). Pure data: the shell reducer builds the stack
 * from it and `shell.test.ts` reads the same table.
 *
 * A warm link (the app was already open) is pushed over where the person is
 * instead, like any other open.
 */
import { ROUTES, type RouteKey } from "./router";

export const COLD_PARENTS = {
  // Find
  discover: null,
  session: null,
  court: null,
  coaches: null,
  // Pro Tour: an event sits on the list; its search, teams and matches on it.
  proTour: null,
  proEvent: "proTour",
  proPlayers: "proEvent",
  proTeam: "proEvent",
  proMatch: "proEvent",
  // Play
  plans: null,
  eventDay: null,
  eventPlayers: "eventDay",
  eventPlayer: "eventPlayers",
  eventMatch: "eventDay",
  // The score sheet sits on its match; the final results on the day.
  eventScore: "eventMatch",
  // "Film this match" sits on its match too.
  filmMatch: "eventMatch",
  eventResults: "eventDay",
  score: null,
  result: null,
  live: null,
  // Improve
  performance: null,
  insights: "performance",
  video: null,
  health: null,
  training: null,
  // A result and a team's page sit on Training, where tryouts show.
  teamResult: "training",
  team: "training",
  you: null,
  // Connect
  messages: null,
  ai: null,
  wallet: null,
  predictions: "wallet",
  premium: "wallet",
  account: null,
} as const satisfies Record<RouteKey, RouteKey | null>;

/** The route a cold-opened route sits on, or null for its tab's root. */
export function coldParent(key: RouteKey): RouteKey | null {
  return COLD_PARENTS[key];
}

/** A cold route's parents from the tab's root up, for the pull request and tests. */
export function coldPath(key: RouteKey): readonly RouteKey[] {
  const path: RouteKey[] = [];
  for (let at: RouteKey | null = coldParent(key); at; at = coldParent(at)) {
    if (path.includes(at) || at === key) break;
    path.unshift(at);
  }
  return path;
}

/** Every parent is a route of the same tab that is not itself a window. */
export function coldParentProblems(): readonly string[] {
  const problems: string[] = [];
  for (const key of Object.keys(COLD_PARENTS) as RouteKey[]) {
    const parent = COLD_PARENTS[key];
    if (!parent) continue;
    if (ROUTES[parent].tab !== ROUTES[key].tab)
      problems.push(`${key}: parent ${parent} is in another tab`);
    if (ROUTES[parent].presentation === "window")
      problems.push(`${key}: parent ${parent} is a window`);
    if (coldPath(key).length > 4) problems.push(`${key}: parent chain loops`);
  }
  return problems;
}
