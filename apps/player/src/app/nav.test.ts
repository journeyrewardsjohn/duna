/**
 * Back goes where the person came from (M-NAV): the cold-link parent table,
 * the stack every open is pushed onto, the place Back names, and what a
 * route remembers while it is not mounted.
 */
import { describe, expect, it } from "vitest";
import { backLabel } from "../shared/back-label";
import {
  eventMatchView,
  findEventMatch,
} from "../features/event-day/match-model";
import { previewLiveDay } from "../features/event-day/preview-event-day";
import {
  deepLinkNavigation,
  internalPathTarget,
  parsePlayerDeepLink,
} from "./deep-links";
import { createRouteMemory } from "./route-memory";
import { COLD_PARENTS, coldParentProblems, coldPath } from "./route-parents";
import { ROUTES, type RouteKey } from "./router";
import {
  backPlace,
  closePlace,
  initialShellState,
  shellReducer,
  stackOf,
  type ShellAction,
  type ShellState,
} from "./shell-state";

const run = (...actions: ShellAction[]) =>
  actions.reduce(shellReducer, initialShellState());
const keys = (
  state: ShellState,
  tab: "find" | "play" | "improve" | "connect",
) => stackOf(state.stacks[tab]).map((entry) => entry.key);

describe("cold-link parents", () => {
  it("names a parent for every route, inside its own tab", () => {
    expect(Object.keys(COLD_PARENTS).sort()).toEqual(
      Object.keys(ROUTES).sort(),
    );
    expect(coldParentProblems()).toEqual([]);
  });

  it("states each route's path from its tab's root", () => {
    expect(coldPath("eventDay")).toEqual([]);
    expect(coldPath("eventPlayers")).toEqual(["eventDay"]);
    expect(coldPath("eventPlayer")).toEqual(["eventDay", "eventPlayers"]);
    expect(coldPath("eventMatch")).toEqual(["eventDay"]);
    expect(coldPath("eventScore")).toEqual(["eventDay", "eventMatch"]);
    expect(coldPath("filmMatch")).toEqual(["eventDay", "eventMatch"]);
    expect(coldPath("eventResults")).toEqual(["eventDay"]);
    expect(coldPath("result")).toEqual([]);
    expect(coldPath("insights")).toEqual(["performance"]);
    expect(coldPath("predictions")).toEqual(["wallet"]);
    expect(coldPath("proTour")).toEqual([]);
    expect(coldPath("proEvent")).toEqual(["proTour"]);
    expect(coldPath("proPlayers")).toEqual(["proTour", "proEvent"]);
    expect(coldPath("proTeam")).toEqual(["proTour", "proEvent"]);
    expect(coldPath("proMatch")).toEqual(["proTour", "proEvent"]);
  });

  it("a cold link to a pro match sits on its event, on the Pro Tour list", () => {
    const state = run({
      type: "open",
      route: "proMatch",
      targetId: "hermosa-open",
      subject: "match-1",
      origin: "cold",
    });
    expect(state.tab).toBe("find");
    expect(state.stacks.find).toMatchObject({
      key: "proMatch",
      subject: "match-1",
      parent: {
        key: "proEvent",
        targetId: "hermosa-open",
        parent: { key: "proTour" },
      },
    });
    const event = shellReducer(state, { type: "back" });
    expect(event.stacks.find).toMatchObject({ key: "proEvent" });
    expect(event.stacks.find?.subject).toBeUndefined();
    const list = shellReducer(event, { type: "back" });
    expect(list.stacks.find).toMatchObject({ key: "proTour" });
    expect(shellReducer(list, { type: "back" }).stacks.find).toBeNull();
  });

  it("a pick opened from My picks returns to My picks", () => {
    const state = run(
      { type: "open", route: "predictions", origin: "cold" },
      { type: "open", route: "proMatch", targetId: "e", subject: "m" },
    );
    expect(state.tab).toBe("find");
    const back = shellReducer(state, { type: "back" });
    expect(back.tab).toBe("connect");
    expect(back.stacks.connect).toMatchObject({ key: "predictions" });
  });

  it("a cold link to an event's player search sits on that event's day", () => {
    const state = run({
      type: "open",
      route: "eventPlayers",
      targetId: "golden-hour-open",
      origin: "cold",
    });
    expect(state.tab).toBe("play");
    expect(state.stacks.play).toMatchObject({
      key: "eventPlayers",
      parent: { key: "eventDay", targetId: "golden-hour-open" },
    });
    const back = shellReducer(state, { type: "back" });
    expect(back.stacks.play).toMatchObject({
      key: "eventDay",
      targetId: "golden-hour-open",
    });
    expect(shellReducer(back, { type: "back" }).stacks.play).toBeNull();
  });

  it("a cold link to a match sits on Play, whatever tab it was parsed on", () => {
    const state = run(
      { type: "select-tab", tab: "connect" },
      { type: "open", route: "result", targetId: "m1", origin: "cold" },
    );
    expect(keys(state, "play")).toEqual(["result"]);
    const back = shellReducer(state, { type: "back" });
    expect(back.tab).toBe("play");
    expect(back.stacks.play).toBeNull();
  });

  it("a cold link to an event match sits on that event's day", () => {
    const state = run({
      type: "open",
      route: "eventMatch",
      targetId: "golden-hour-open",
      subject: "match-1",
      origin: "cold",
    });
    expect(keys(state, "play")).toEqual(["eventDay", "eventMatch"]);
    expect(backPlace(state, "play")).toBe("Event day");
  });
});

describe("links to a match", () => {
  it("a link to an event's match opens its detail on that event's day", () => {
    const link = parsePlayerDeepLink(
      "duna://events/golden-hour-open/matches/match-7",
    );
    expect(link).toEqual({
      kind: "event-match",
      slug: "golden-hour-open",
      matchId: "match-7",
    });
    const navigation = deepLinkNavigation(link!)!;
    expect(navigation).toEqual({
      type: "open",
      route: "eventMatch",
      targetId: "golden-hour-open",
      subject: "match-7",
    });
    const cold = shellReducer(
      initialShellState(),
      navigation.type === "open"
        ? { ...navigation, origin: "cold" }
        : navigation,
    );
    expect(keys(cold, "play")).toEqual(["eventDay", "eventMatch"]);
    expect(cold.stacks.play?.parent?.targetId).toBe("golden-hour-open");
  });

  it("a message's path to an event's match opens the same detail", () => {
    expect(
      internalPathTarget("/events/golden-hour-open/matches/match-7"),
    ).toEqual({
      kind: "navigate",
      action: {
        type: "open",
        route: "eventMatch",
        targetId: "golden-hour-open",
        subject: "match-7",
      },
    });
    // The event's day and a played match keep their own links.
    expect(internalPathTarget("/events/golden-hour-open/my-day").kind).toBe(
      "navigate",
    );
    expect(internalPathTarget("/matches/m1")).toEqual({
      kind: "match",
      matchId: "m1",
    });
  });
});

describe("Back goes where the person came from", () => {
  it("every open is pushed over what the tab shows", () => {
    const state = run(
      { type: "open", route: "eventDay", targetId: "a" },
      { type: "open", route: "eventMatch", targetId: "a", subject: "m1" },
      { type: "open", route: "eventPlayer", targetId: "a", subject: "team:t1" },
      { type: "open", route: "eventDay", targetId: "a" },
    );
    expect(keys(state, "play")).toEqual([
      "eventDay",
      "eventMatch",
      "eventPlayer",
      "eventDay",
    ]);
    const back = shellReducer(state, { type: "back" });
    expect(back.stacks.play).toMatchObject({ key: "eventPlayer" });
  });

  it("Back returns the same screen it left: the entry (and so its mounted screen) is kept", () => {
    const search = run(
      { type: "open", route: "eventDay", targetId: "a" },
      { type: "open", route: "eventPlayers", targetId: "a" },
    );
    const searchEntry = search.stacks.play!;
    const player = shellReducer(search, {
      type: "open",
      route: "eventPlayer",
      targetId: "a",
      subject: "player:pk1",
    });
    // The search stays in the stack under the player, with the same nonce:
    // TabRoot keys each mounted screen by it, so the typed search and its
    // results are still there.
    expect(stackOf(player.stacks.play).map((entry) => entry.nonce)).toContain(
      searchEntry.nonce,
    );
    const back = shellReducer(player, { type: "back" });
    expect(back.stacks.play).toBe(searchEntry);
  });

  it("opening what already shows does not push it twice", () => {
    const state = run(
      { type: "open", route: "eventDay", targetId: "a" },
      { type: "open", route: "eventDay", targetId: "a" },
    );
    expect(keys(state, "play")).toEqual(["eventDay"]);
  });

  it("a route opened from another tab returns to that tab, not to its own tab's root", () => {
    const state = run(
      { type: "select-tab", tab: "improve" },
      { type: "open", route: "performance", origin: "root" },
      { type: "open", route: "result", targetId: "m1" },
    );
    expect(state.tab).toBe("play");
    expect(backPlace(state, "play")).toBe("Sand Rating");
    const back = shellReducer(state, { type: "back" });
    expect(back.tab).toBe("improve");
    expect(back.stacks.improve?.key).toBe("performance");
    expect(back.stacks.play).toBeNull();
  });

  it("keeps the other tab's place under a route opened across tabs", () => {
    const state = run(
      { type: "open", route: "eventDay", targetId: "a" },
      { type: "select-tab", tab: "improve" },
      { type: "open", route: "result", targetId: "m1" },
    );
    expect(keys(state, "play")).toEqual(["eventDay", "result"]);
    const back = shellReducer(state, { type: "back" });
    expect(back.tab).toBe("improve");
    expect(keys(back, "play")).toEqual(["eventDay"]);
  });

  it("a tab's own root starts its stack again; another tab's root pushes", () => {
    const fromRoot = run(
      { type: "open", route: "plans", origin: "root" },
      { type: "open", route: "eventDay", targetId: "a", origin: "root" },
    );
    expect(keys(fromRoot, "play")).toEqual(["eventDay"]);
    const across = run(
      { type: "select-tab", tab: "connect" },
      { type: "open", route: "wallet", origin: "root" },
      { type: "select-tab", tab: "play" },
      { type: "open", route: "account", origin: "root" },
    );
    expect(keys(across, "connect")).toEqual(["wallet", "account"]);
    expect(shellReducer(across, { type: "back" }).tab).toBe("play");
  });

  it("Find's search is Find's root: opening it leaves nothing to go back to", () => {
    const state = run(
      { type: "select-tab", tab: "find" },
      { type: "open", route: "session", targetId: "s1", origin: "root" },
      { type: "select-tab", tab: "play" },
      { type: "open", route: "discover", intent: "find-match" },
    );
    expect(state.tab).toBe("find");
    expect(keys(state, "find")).toEqual(["discover"]);
    expect(state.stacks.find?.returnTo).toBeUndefined();
  });

  it("a match opened from Messages returns to Messages", () => {
    const messages = run(
      { type: "select-tab", tab: "connect" },
      { type: "open", route: "messages", conversationId: "c1" },
    );
    const match = shellReducer(messages, {
      type: "open",
      route: "result",
      targetId: "m1",
    });
    expect(match.window).toBeNull();
    expect(match.tab).toBe("play");
    expect(backPlace(match, "play")).toBe("Messages");
    const back = shellReducer(match, { type: "back" });
    expect(back.window?.entry).toBe(messages.window?.entry);
    expect(back.tab).toBe("connect");
    expect(shellReducer(back, { type: "close-window" }).tab).toBe("connect");
  });

  it("Messages and Ask Duna are two spaces of one window; the scorekeeper covers either", () => {
    const spaces = run(
      { type: "open", route: "messages" },
      { type: "open", route: "ai" },
    );
    expect(spaces.window?.entry.key).toBe("ai");
    expect(spaces.window?.under).toBeUndefined();
    const scoring = shellReducer(spaces, { type: "open", route: "live" });
    expect(scoring.window?.under?.entry.key).toBe("ai");
    expect(closePlace(scoring)).toBe("Ask Duna");
    const closed = shellReducer(scoring, { type: "close-window" });
    expect(closed.window?.entry.key).toBe("ai");
    expect(closePlace(closed)).toBe("Play");
  });

  it("names the place Back returns to", () => {
    const day = run({ type: "open", route: "eventDay", targetId: "a" });
    expect(backPlace(day, "play")).toBe("Play");
    const search = shellReducer(day, {
      type: "open",
      route: "eventPlayers",
      targetId: "a",
    });
    expect(backPlace(search, "play")).toBe("Event day");
    expect(backLabel(backPlace(search, "play"))).toBe("Back to Event day");
    expect(backLabel("")).toBe("Back");
    // Every route's title can be read after "Back to".
    for (const key of Object.keys(ROUTES) as RouteKey[])
      expect(ROUTES[key].title.trim().length, key).toBeGreaterThan(0);
  });
});

describe("what a route remembers while it is not mounted", () => {
  it("restores what one open of a route held, and keeps opens apart", () => {
    const memory = createRouteMemory();
    memory.write(7, "thread", "c1");
    memory.write(8, "thread", "c2");
    expect(memory.read<string>(7, "thread")).toBe("c1");
    expect(memory.read<string>(8, "thread")).toBe("c2");
    expect(memory.read<string>(9, "thread")).toBeUndefined();
    memory.write(7, "thread", "c3");
    expect(memory.read<string>(7, "thread")).toBe("c3");
    memory.forget(7);
    expect(memory.read<string>(7, "thread")).toBeUndefined();
    expect(memory.read<string>(8, "thread")).toBe("c2");
  });

  it("is bounded: the oldest opens leave first", () => {
    const memory = createRouteMemory(3);
    for (let nonce = 1; nonce <= 5; nonce += 1)
      memory.write(nonce, "query", `q${nonce}`);
    expect(memory.size).toBe(3);
    expect(memory.read(1, "query")).toBeUndefined();
    expect(memory.read<string>(5, "query")).toBe("q5");
  });
});

describe("a match of an event", () => {
  const { snapshot } = previewLiveDay(
    "bracket",
    Date.parse("2026-11-30T18:00:00Z"),
  );
  const all = snapshot.divisions.flatMap((division) => division.matches);

  it("is found by its id, and is not available when the event does not hold it", () => {
    expect(all.length).toBeGreaterThan(0);
    expect(findEventMatch(snapshot, all[0]!.id)?.id).toBe(all[0]!.id);
    expect(findEventMatch(snapshot, "someone-elses-match")).toBeUndefined();
    expect(findEventMatch(undefined, all[0]!.id)).toBeUndefined();
  });

  it("links onward to each known team and to its court, in words", () => {
    for (const match of all) {
      const view = eventMatchView(match, "UTC");
      expect(view.status.text.length, match.id).toBeGreaterThan(0);
      expect(view.sentence).toContain(view.sides[0].name);
      expect(view.sides[0].teamId).toBe(match.sideA.team?.id);
      expect(view.sides[1].teamId).toBe(match.sideB.team?.id);
      expect(view.court?.name).toBe(match.court?.name);
      if (match.score?.winnerTeamId)
        expect(view.sides.filter((side) => side.won)).toHaveLength(1);
    }
  });
});
