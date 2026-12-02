/**
 * The Player's typed route table (M-P0). Pure data: no React Native, so the
 * shell reducer, the deep-link map and the tests read the same table.
 *
 * Navigation (board P-IA, contract "Navigation"): four verbs on the system
 * tab bar, Find · Play · + · Improve · Connect. "+" is not a tab: it opens
 * the New sheet from every tab and every size. Play's root is Home.
 *
 * ADDING A ROUTE (screen packages M-P1 … M-P7): add ONE entry to `ROUTES`
 * below, for example
 *
 *   courts: route("find", "Book a court", "court", "Open times at your clubs"),
 *
 * then give it a renderer in `screens.tsx` (the compiler refuses to build
 * until every key has one). A rebuilt screen replaces its legacy entry and
 * drops `legacy: true`; nothing else in the shell changes.
 */
import type { GlyphName } from "@duna/ui/native/icons";

export type TabKey = "find" | "play" | "improve" | "connect";

/**
 * Where a route opens:
 * - `pane`: in its tab, as the pushed detail (compact) or the second pane
 *   (regular and expanded);
 * - `tab`: over its whole tab, tab bar still visible (the film studio);
 * - `window`: over the whole window, tab bar hidden (Concierge, Ask Duna).
 */
export type RoutePresentation = "pane" | "tab" | "window";

/**
 * The brand ground a rebuilt screen opens on (M-P8, M-LOOK): Night court,
 * the one dark ground of the app. The shell draws the route's Back row on it
 * and gives the status bar light text while the route is what the bar sits
 * over; the screen's own band continues below.
 */
export type RouteBand = "night-court";

export interface RouteDefinition {
  readonly tab: TabKey;
  readonly title: string;
  readonly icon: GlyphName;
  /** One line under the title in the tab's hub list. */
  readonly summary: string;
  readonly presentation: RoutePresentation;
  /** Still the pre-Tideline screen inside the new shell's header. */
  readonly legacy: boolean;
  /** Listed in its tab's hub (false for routes reached only from elsewhere). */
  readonly listed: boolean;
  /**
   * The screen draws its own one Jost title (a session's name); the shell
   * header shows only Back.
   */
  readonly ownTitle: boolean;
  /** The screen opens on this brand ground (its band); none on Salt. */
  readonly band: RouteBand | null;
  /**
   * `screen`: the screen draws its own top (its surface runs up under the
   * status bar, with Back on it) from `RouteChromeContext`; the shell draws
   * no header. `shell` (the default): the shell's header.
   */
  readonly chrome: "shell" | "screen";
}

function route(
  tab: TabKey,
  title: string,
  icon: GlyphName,
  summary: string,
  options: Partial<
    Pick<
      RouteDefinition,
      "presentation" | "legacy" | "listed" | "ownTitle" | "band" | "chrome"
    >
  > = {},
): RouteDefinition {
  return {
    tab,
    title,
    icon,
    summary,
    presentation: options.presentation ?? "pane",
    legacy: options.legacy ?? true,
    listed: options.listed ?? true,
    ownTitle: options.ownTitle ?? false,
    band: options.band ?? null,
    chrome: options.chrome ?? "shell",
  };
}

export const ROUTES = {
  // Find: discover courts, clubs, matches, events and coaches.
  // Find's root (M-P1): Where · When · What, results as a list and a map.
  // The key stays "discover" so every link already shipped still lands here.
  discover: route(
    "find",
    "Find",
    "find",
    "Courts, clubs, matches and events near you",
    { legacy: false, listed: false, ownTitle: true },
  ),
  // A group session (lesson, clinic, group training, open play) and its booking.
  session: route("find", "Session", "lesson", "A session and its group", {
    legacy: false,
    listed: false,
    ownTitle: true,
  }),
  // A venue's open court times: day, length and time, then checkout.
  court: route("find", "Court times", "court", "Open times at a venue", {
    legacy: false,
    listed: false,
    ownTitle: true,
  }),
  coaches: route(
    "find",
    "Coaches",
    "coach",
    "Lessons, clinics and coaches to book",
    { legacy: false, ownTitle: true, band: "night-court" },
  ),
  // Pro Tour (M-TOUR): tournaments Duna does not run, shown as Duna Live
  // events. The list, an event (its tab in `subject`), finding a player in
  // it, a team's path (`subject` is the team) and a match (`subject` is the
  // match). Each draws its own Night court top.
  proTour: route(
    "find",
    "Pro Tour",
    "tournament",
    "Pro tournaments, live scores and picks",
    { legacy: false, listed: false, ownTitle: true, chrome: "screen" },
  ),
  proEvent: route("find", "Pro event", "tournament", "A pro tournament", {
    legacy: false,
    listed: false,
    ownTitle: true,
    chrome: "screen",
  }),
  proPlayers: route(
    "find",
    "Find a player",
    "search",
    "Any team in a pro event, and where it is",
    { legacy: false, listed: false, ownTitle: true, chrome: "screen" },
  ),
  proTeam: route("find", "Team", "users", "A team's path in a pro event", {
    legacy: false,
    listed: false,
    ownTitle: true,
    chrome: "screen",
  }),
  proMatch: route("find", "Match", "score", "A match in a pro event", {
    legacy: false,
    listed: false,
    ownTitle: true,
    chrome: "screen",
  }),
  // Play: Home is the tab's root; plans and results live here.
  plans: route(
    "play",
    "Plans",
    "schedule",
    "Your bookings, matches and calendar",
    { legacy: false, ownTitle: true, band: "night-court" },
  ),
  // Duna Live (M-LIVE): the event day ("which court am I on?"), finding a
  // player in the event, and a player's or a team's day. Opened from the
  // Play card, Find, and a notice's link; never listed.
  eventDay: route("play", "Event day", "tournament", "Your court and day", {
    legacy: false,
    listed: false,
    ownTitle: true,
    chrome: "screen",
  }),
  eventPlayers: route(
    "play",
    "Find a player",
    "search",
    "Anyone in the event, and their court",
    { legacy: false, listed: false, ownTitle: true, chrome: "screen" },
  ),
  eventPlayer: route("play", "Player", "player", "A player's day", {
    legacy: false,
    listed: false,
    ownTitle: true,
    chrome: "screen",
  }),
  // A match of an event (M-NAV): what every schedule, bracket and day row
  // opens. Its teams, court and event link onward.
  eventMatch: route("play", "Match", "score", "A match in an event", {
    legacy: false,
    listed: false,
    ownTitle: true,
  }),
  // Filming an event match as another camera: where a second phone lands
  // after scanning the code on the phone already filming. `subject` is the
  // match.
  filmMatch: route("play", "Film this match", "film", "Add a camera", {
    legacy: false,
    listed: false,
    ownTitle: true,
    chrome: "screen",
  }),
  // Keeping score of an event match (M-LIVE-2): the shared score sheet on
  // its own Night court ground. `subject` is the match.
  eventScore: route("play", "Keep score", "score", "Score an event match", {
    legacy: false,
    listed: false,
    ownTitle: true,
    chrome: "screen",
  }),
  // An event's final results (M-LIVE-2): placings per division and, where
  // the club publishes it, prize money.
  eventResults: route(
    "play",
    "Final results",
    "podium",
    "Placings and prize money",
    { legacy: false, listed: false, ownTitle: true, chrome: "screen" },
  ),
  // Scoring and results (M-P4a): add a result, a result and its states,
  // and the scorekeeper (whole window, the live zone).
  score: route("play", "Add a result", "trophy", "Your opponents confirm it", {
    legacy: false,
  }),
  result: route("play", "Match", "score", "A match, its state and rating", {
    legacy: false,
    listed: false,
    ownTitle: true,
  }),
  live: route("play", "Score a match", "score", "Keep score point by point", {
    presentation: "window",
    legacy: false,
    listed: false,
  }),
  // Improve: rating, film, health, training and the player profile.
  performance: route(
    "improve",
    "Sand Rating",
    "rating",
    "Your rating, recent matches and what counts",
    { legacy: false },
  ),
  // Performance in depth (M-TOUR): form, partners, upsets and every rated
  // match, reached from the Sand Rating home.
  insights: route(
    "improve",
    "Performance in depth",
    "rating",
    "Form, partners, upsets and every rated match",
    { legacy: false, listed: false, ownTitle: true, band: "night-court" },
  ),
  video: route(
    "improve",
    "Film",
    "film",
    "Record, review and share your games",
    { presentation: "tab" },
  ),
  // Health (M-HEALTH): "How ready am I today?" on its own Night court
  // surface; a signal's detail is this route pushed with a `subject`.
  health: route(
    "improve",
    "Health",
    "heart-rate",
    "How ready you are today, and why",
    { legacy: false, ownTitle: true, chrome: "screen" },
  ),
  training: route(
    "improve",
    "Training",
    "whistle",
    "Programs, practice and coaching notes",
    { legacy: false, ownTitle: true, band: "night-court" },
  ),
  // Tryouts and teams (TEAMS-APP): a tryout result (`targetId` is the
  // result; `subject` "replay" plays the reveal again) and a team's page
  // (`targetId` is the team, `personId` a junior a guardian acts for).
  // Opened from Training, Home's notices and the results push; never listed.
  teamResult: route("improve", "Tryout results", "whistle", "Your result", {
    legacy: false,
    listed: false,
    ownTitle: true,
    chrome: "screen",
  }),
  team: route("improve", "Team", "users", "Your team, coaches and practices", {
    legacy: false,
    listed: false,
    ownTitle: true,
    chrome: "screen",
  }),
  // The profile (M-P5): the person first, then four named sections.
  you: route(
    "improve",
    "Profile",
    "player",
    "Your details, clubs and settings",
    { legacy: false, ownTitle: true },
  ),
  // Connect: Concierge, Ask Duna, wallet and the account.
  messages: route(
    "connect",
    "Messages",
    "message",
    "Clubs, coaches and the people you play with",
    { presentation: "window", legacy: false, ownTitle: true },
  ),
  ai: route(
    "connect",
    "Ask Duna",
    "thread",
    "Ask about your games, bookings and clubs",
    { presentation: "window", legacy: false, ownTitle: true },
  ),
  // The wallet (WALLET-2): club cards, the pass, credits and the balance.
  wallet: route(
    "connect",
    "Wallet",
    "wallet",
    "Passes, memberships and credits",
    { legacy: false, ownTitle: true },
  ),
  // My picks (M-TOUR): open and settled picks, the record and the balance
  // of free-play credits. Reached from the wallet, the profile and an event.
  predictions: route(
    "connect",
    "My picks",
    "podium",
    "Your picks, your record and your free-play credits",
    { legacy: false, listed: false, ownTitle: true, band: "night-court" },
  ),
  // Duna Premium (PREMIUM-IAP): the plan the person has, what Premium
  // includes and, on iPhone, buying it through Apple's in-app purchase.
  // Every "Premium is needed" in the app opens it with what the person was
  // doing in `subject`; Back returns there. Also reached from the profile
  // (Memberships and billing) and Performance in depth; never listed.
  premium: route(
    "connect",
    "Duna Premium",
    "member-card",
    "Your plan, and what Premium includes",
    { legacy: false, listed: false, ownTitle: true, chrome: "screen" },
  ),
  account: route(
    "connect",
    "Account",
    "you",
    "Organisations, sign-in and appearance",
    { legacy: false, ownTitle: true, band: "night-court" },
  ),
} as const satisfies Record<string, RouteDefinition>;

export type RouteKey = keyof typeof ROUTES;

export interface TabDefinition {
  readonly key: TabKey;
  readonly title: string;
  /**
   * SF Symbol for the system tab bar. Required: the Duo's vertical bar shows
   * only items with a symbol.
   */
  readonly systemImage: string;
  readonly icon: GlyphName;
  /** What a regular or expanded window shows beside the hub before a choice. */
  readonly defaultRoute: RouteKey | null;
  /** The hub's one line under the title. */
  readonly summary: string;
}

/** Tab order on every size (the centre "+" sits between Play and Improve). */
export const TABS: readonly TabDefinition[] = [
  {
    key: "find",
    title: "Find",
    systemImage: "magnifyingglass",
    icon: "find",
    // Find's root is the search itself; the map fills the second pane.
    defaultRoute: null,
    summary: "Courts, clubs, matches, events and coaches",
  },
  {
    key: "play",
    title: "Play",
    systemImage: "figure.volleyball",
    icon: "play",
    defaultRoute: null,
    summary: "Next up, your plans and results",
  },
  {
    key: "improve",
    title: "Improve",
    systemImage: "chart.line.uptrend.xyaxis",
    icon: "improve",
    defaultRoute: "performance",
    summary: "Sand Rating, film, health and training",
  },
  {
    key: "connect",
    title: "Connect",
    systemImage: "bubble.left.and.bubble.right",
    icon: "connect",
    defaultRoute: "wallet",
    summary: "Messages, Ask Duna, wallet and your account",
  },
];

/** The tab the app opens on: Play, whose root is Home. */
export const INITIAL_TAB: TabKey = "play";

/** The centre action: the system's prominent item, never a tab. */
export const NEW_ACTION = {
  key: "new",
  title: "New",
  systemImage: "plus",
  accessibilityLabel: "New: book, match or result",
} as const;

export function tabDefinition(tab: TabKey): TabDefinition {
  return TABS.find((candidate) => candidate.key === tab)!;
}

export function routeDefinition(key: RouteKey): RouteDefinition {
  return ROUTES[key];
}

/** The routes a tab lists in its hub, in table order. */
export function routesForTab(tab: TabKey): readonly RouteKey[] {
  return (Object.keys(ROUTES) as RouteKey[]).filter(
    (key) => ROUTES[key].tab === tab && ROUTES[key].listed,
  );
}

export function isRouteKey(value: string): value is RouteKey {
  return Object.prototype.hasOwnProperty.call(ROUTES, value);
}
