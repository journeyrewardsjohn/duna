/**
 * The Player shell's navigation state and reducer (M-P0). Pure and
 * unit-tested (`shell-state.test.ts`).
 *
 * - Each tab keeps its own selected route, so switching tabs (or opening and
 *   closing the Duo) keeps the person's place.
 * - `window` routes (Concierge, Ask Duna) cover the whole window and return
 *   to what they covered (the tab, or the window underneath).
 * - Tapping the selected tab again goes back to its root (iOS convention).
 * - Back goes where the person came from (M-NAV): every open is pushed over
 *   what its tab shows, and a route opened from another tab or from a window
 *   remembers that place (`returnTo`). Only an open from a tab's own root
 *   (`origin: "root"`) or a cold link (`origin: "cold"`, parents from
 *   `route-parents.ts`) starts the tab's stack again.
 */
import type { DiscoverIntentKind } from "../features/find/discover-intent";
import { coldParent } from "./route-parents";
import {
  INITIAL_TAB,
  ROUTES,
  TABS,
  type RouteKey,
  type TabKey,
} from "./router";

export interface RouteEntry {
  readonly key: RouteKey;
  /** Find's search opens on a kind of result (a match, a court, an event). */
  readonly intent?: DiscoverIntentKind;
  /** Messages: the thread to open; "support" opens Duna support. */
  readonly conversationId?: string;
  /** Ask Duna: a first question. */
  readonly prompt?: string;
  /** The thing a detail route shows (a session occurrence, a venue). */
  readonly targetId?: string;
  /** Court times: the day, length and kind of booking to open on. */
  readonly court?: CourtRouteOptions;
  /** Event day: the junior whose day it is (a verified guardian's view). */
  readonly personId?: string;
  /**
   * A player's page in an event: "player:<key>" or "team:<id>", then the
   * name. A match in an event: the match's id.
   */
  readonly subject?: string;
  /** The route underneath in the same tab: Back returns to it. */
  readonly parent?: RouteEntry;
  /**
   * Where the person was when this opened, when that is not "underneath in
   * this tab": another tab, or a window (Messages, Ask Duna). Back returns
   * there.
   */
  readonly returnTo?: ReturnPlace;
  /** Changes on every open, so re-opening the same route re-applies its intent. */
  readonly nonce: number;
}

export interface CourtRouteOptions {
  readonly date?: string;
  readonly durationMinutes?: number;
  readonly intent?: "private" | "host";
}

/** A whole-window route, the tab under it and the window it covers. */
export interface WindowFrame {
  readonly entry: RouteEntry;
  readonly from: TabKey;
  readonly under?: WindowFrame;
}

export interface ReturnPlace {
  readonly tab: TabKey;
  readonly window?: WindowFrame;
}

export interface ShellState {
  readonly tab: TabKey;
  /** What each tab shows: the top of its stack (`parent` is underneath). */
  readonly stacks: Readonly<Record<TabKey, RouteEntry | null>>;
  readonly window: WindowFrame | null;
  readonly sheet: "new" | null;
}

/**
 * Where an open comes from. Absent: from wherever the person is (pushed).
 * `root`: from a tab's own root (its hub, Home, Find's list), which starts
 * that tab's stack again. `cold`: a link that launched the app, which gets
 * the parents of `route-parents.ts`.
 */
export type OpenOrigin = "root" | "cold";

export type ShellAction =
  | { readonly type: "select-tab"; readonly tab: TabKey }
  | {
      readonly type: "open";
      readonly route: RouteKey;
      readonly intent?: DiscoverIntentKind;
      readonly conversationId?: string;
      readonly prompt?: string;
      readonly targetId?: string;
      readonly court?: CourtRouteOptions;
      readonly personId?: string;
      readonly subject?: string;
      readonly origin?: OpenOrigin;
      readonly nonce?: number;
    }
  /**
   * A flow has finished (a booking confirmed, a purchase made): what it
   * started from is taken off the stacks, so Back from where it lands never
   * returns into the checkout. With a `route`, that route shows over Home;
   * without one, Home shows. Use `finishFlowTo` (`finish-flow.ts`).
   */
  | {
      readonly type: "finish";
      readonly route?: RouteKey;
      readonly targetId?: string;
      readonly personId?: string;
      readonly subject?: string;
    }
  /** Back in a tab (the tab showing when none is given). */
  | { readonly type: "back"; readonly tab?: TabKey }
  | { readonly type: "close-window" }
  | { readonly type: "open-sheet" }
  | { readonly type: "close-sheet" };

export function initialShellState(tab: TabKey = INITIAL_TAB): ShellState {
  return {
    tab,
    stacks: Object.fromEntries(TABS.map((t) => [t.key, null])) as Record<
      TabKey,
      RouteEntry | null
    >,
    window: null,
    sheet: null,
  };
}

let nonceCounter = 0;
function nextNonce(): number {
  nonceCounter += 1;
  return nonceCounter;
}

/** Whether two entries show the same thing (the same route and target). */
function sameDestination(a: RouteEntry, b: RouteEntry): boolean {
  return (
    a.key === b.key &&
    a.targetId === b.targetId &&
    a.subject === b.subject &&
    a.personId === b.personId
  );
}

/** Messages and Ask Duna: the two spaces of the Connect window. */
function isSpace(key: RouteKey): boolean {
  return key === "messages" || key === "ai";
}

/** A cold link's parents: the table's chain, bottom first, as one entry. */
function coldStack(entry: RouteEntry): RouteEntry | null {
  const parentKey = coldParent(entry.key);
  if (!parentKey) return null;
  const parent: RouteEntry = {
    key: parentKey,
    // The parents of an event's routes are that event's routes.
    ...(entry.targetId && ROUTES[parentKey].tab === ROUTES[entry.key].tab
      ? { targetId: entry.targetId }
      : {}),
    // A match's score sheet sits on that match.
    ...(entry.key === "eventScore" && entry.subject
      ? { subject: entry.subject }
      : {}),
    nonce: nextNonce(),
  };
  const under = coldStack(parent);
  return under ? { ...parent, parent: under } : parent;
}

export function shellReducer(
  state: ShellState,
  action: ShellAction,
): ShellState {
  switch (action.type) {
    case "select-tab": {
      if (action.tab === state.tab && !state.window) {
        // Reselecting the current tab returns to its root.
        if (!state.stacks[action.tab]) return state;
        return { ...state, stacks: { ...state.stacks, [action.tab]: null } };
      }
      return { ...state, tab: action.tab, window: null, sheet: null };
    }
    case "open": {
      const definition = ROUTES[action.route];
      const entry: RouteEntry = {
        key: action.route,
        ...(action.intent ? { intent: action.intent } : {}),
        ...(action.conversationId
          ? { conversationId: action.conversationId }
          : {}),
        ...(action.prompt ? { prompt: action.prompt } : {}),
        ...(action.targetId ? { targetId: action.targetId } : {}),
        ...(action.court ? { court: action.court } : {}),
        ...(action.personId ? { personId: action.personId } : {}),
        ...(action.subject ? { subject: action.subject } : {}),
        nonce: action.nonce ?? nextNonce(),
      };
      // The tab the person is on (under any window).
      const here = state.window?.from ?? state.tab;
      if (definition.presentation === "window") {
        // The same window again takes its place, and so does its peer
        // (Messages and Ask Duna are two spaces of one window: the switch
        // between them is not a push). Any other window covers it.
        const top = state.window?.entry.key;
        const replaces =
          top === action.route ||
          (top !== undefined && isSpace(top) && isSpace(action.route));
        const covered = replaces
          ? state.window?.under
          : (state.window ?? undefined);
        return {
          ...state,
          sheet: null,
          window: { entry, from: here, ...(covered ? { under: covered } : {}) },
        };
      }
      const shown = state.stacks[definition.tab];
      let under: RouteEntry | null;
      let returnTo: ReturnPlace | undefined;
      if (action.route === "discover") {
        // Find's search is Find's root: opening it (with an intent, from
        // anywhere) shows the root, with nothing under it to go back to.
        under = null;
      } else if (action.origin === "cold") {
        under = coldStack(entry);
      } else if (
        action.origin === "root" &&
        definition.tab === here &&
        !state.window
      ) {
        under = null;
      } else if (shown && sameDestination(shown, entry) && !state.window) {
        // Opening what already shows re-applies it; it is not pushed twice.
        under = shown.parent ?? null;
        returnTo = shown.returnTo;
      } else {
        under = shown;
        if (state.window) returnTo = { tab: here, window: state.window };
        else if (here !== definition.tab) returnTo = { tab: here };
      }
      return {
        ...state,
        tab: definition.tab,
        sheet: null,
        window: null,
        stacks: {
          ...state.stacks,
          [definition.tab]: {
            ...entry,
            ...(under ? { parent: under } : {}),
            ...(returnTo ? { returnTo } : {}),
          },
        },
      };
    }
    case "finish": {
      // The flow's own screens: what the tab under it shows, and Home's tab.
      const here = state.window?.from ?? state.tab;
      const cleared = { ...state.stacks, [here]: null, [INITIAL_TAB]: null };
      const definition = action.route ? ROUTES[action.route] : undefined;
      if (!action.route || !definition || definition.presentation !== "pane")
        return {
          ...state,
          tab: INITIAL_TAB,
          window: null,
          sheet: null,
          stacks: cleared,
        };
      const entry: RouteEntry = {
        key: action.route,
        ...(action.targetId ? { targetId: action.targetId } : {}),
        ...(action.personId ? { personId: action.personId } : {}),
        ...(action.subject ? { subject: action.subject } : {}),
        nonce: nextNonce(),
      };
      // The same screen stays as it is (a session that now says "booked").
      const shown = state.stacks[definition.tab];
      const nonce =
        shown && sameDestination(shown, entry) ? shown.nonce : entry.nonce;
      return {
        ...state,
        tab: definition.tab,
        window: null,
        sheet: null,
        stacks: {
          ...cleared,
          [definition.tab]: {
            ...entry,
            nonce,
            // Back goes Home, whichever tab the destination lives in.
            ...(definition.tab === INITIAL_TAB
              ? {}
              : { returnTo: { tab: INITIAL_TAB } }),
          },
        },
      };
    }
    case "back": {
      const tab = action.tab ?? state.tab;
      const shown = state.stacks[tab];
      if (!shown) return state;
      const stacks = { ...state.stacks, [tab]: shown.parent ?? null };
      if (!shown.returnTo) return { ...state, stacks };
      return {
        ...state,
        stacks,
        tab: shown.returnTo.tab,
        window: shown.returnTo.window ?? null,
      };
    }
    case "close-window":
      if (!state.window) return state;
      return {
        ...state,
        tab: state.window.from,
        window: state.window.under ?? null,
      };
    case "open-sheet":
      return { ...state, sheet: "new" };
    case "close-sheet":
      return state.sheet ? { ...state, sheet: null } : state;
  }
}

/** A tab's stack from the bottom to what shows (each stays mounted). */
export function stackOf(entry: RouteEntry | null): readonly RouteEntry[] {
  const stack: RouteEntry[] = [];
  for (let at = entry; at; at = at.parent ?? null) stack.unshift(at);
  return stack;
}

/** The windows from the bottom to the one showing. */
export function windowsOf(window: WindowFrame | null): readonly WindowFrame[] {
  const frames: WindowFrame[] = [];
  for (let at = window; at; at = at.under ?? null) frames.unshift(at);
  return frames;
}

/**
 * The name of the place Back returns to from what a tab shows: "Back to
 * Event day". The route underneath, the window or tab the person came from,
 * else the tab itself.
 */
export function backPlace(state: ShellState, tab: TabKey): string {
  const shown = state.stacks[tab];
  const tabTitle = (key: TabKey) => TABS.find((t) => t.key === key)!.title;
  if (!shown) return tabTitle(tab);
  if (shown.returnTo?.window)
    return ROUTES[shown.returnTo.window.entry.key].title;
  if (shown.returnTo) {
    const there = state.stacks[shown.returnTo.tab];
    return there ? ROUTES[there.key].title : tabTitle(shown.returnTo.tab);
  }
  return shown.parent ? ROUTES[shown.parent.key].title : tabTitle(tab);
}

/** The name of the place closing the window returns to. */
export function closePlace(state: ShellState): string {
  if (!state.window) return "";
  if (state.window.under) return ROUTES[state.window.under.entry.key].title;
  const there = state.stacks[state.window.from];
  return there
    ? ROUTES[there.key].title
    : TABS.find((t) => t.key === state.window!.from)!.title;
}

/** The route a tab shows: its selection, or (when there is room) its default. */
export function visibleRoute(
  state: ShellState,
  tab: TabKey,
  paneCount: number,
): RouteEntry | null {
  const selected = state.stacks[tab];
  if (selected) return selected;
  if (paneCount < 2) return null;
  const fallback = TABS.find((t) => t.key === tab)?.defaultRoute;
  return fallback ? { key: fallback, nonce: 0 } : null;
}

/** Whether the route is the one shown (the film studio's `active`). */
export function isRouteActive(state: ShellState, key: RouteKey): boolean {
  const definition = ROUTES[key];
  if (definition.presentation === "window")
    return state.window?.entry.key === key;
  return (
    state.tab === definition.tab &&
    !state.window &&
    state.stacks[definition.tab]?.key === key
  );
}
