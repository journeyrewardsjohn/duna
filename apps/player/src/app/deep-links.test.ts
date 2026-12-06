import { describe, expect, it } from "vitest";
import {
  deepLinkNavigation,
  internalPathTarget,
  parseDevShellUrl,
  parsePlayerDeepLink,
} from "./deep-links";
import { ROUTES } from "./router";
import { initialShellState, shellReducer } from "./shell-state";

describe("parsePlayerDeepLink", () => {
  it("ignores missing and unrecognised URLs", () => {
    expect(parsePlayerDeepLink(null)).toBeUndefined();
    expect(parsePlayerDeepLink("")).toBeUndefined();
    expect(parsePlayerDeepLink("duna://auth/callback?code=1")).toBeUndefined();
    expect(
      parsePlayerDeepLink("https://duna.example/events/1"),
    ).toBeUndefined();
    // A live link needs a trailing segment after its kind.
    expect(parsePlayerDeepLink("duna://live/upload")).toBeUndefined();
  });

  it("routes a Vision remote token", () => {
    expect(parsePlayerDeepLink("duna://vision/remote/abc%20123?x=1")).toEqual({
      kind: "vision-remote",
      token: "abc%20123",
    });
  });

  it("routes match details from the app scheme and from web links", () => {
    expect(parsePlayerDeepLink("duna://matches/m_1")).toEqual({
      kind: "match",
      matchId: "m_1",
    });
    expect(parsePlayerDeepLink("duna://matches/m_1?notes=tok")).toEqual({
      kind: "match",
      matchId: "m_1",
      shareToken: "tok",
    });
    expect(
      parsePlayerDeepLink("https://duna.example/matches/m%2F2?notes=tok#top"),
    ).toEqual({ kind: "match", matchId: "m%2F2", shareToken: "tok" });
    expect(parsePlayerDeepLink("http://localhost:3000/matches/m_3")).toEqual({
      kind: "match",
      matchId: "m_3",
    });
  });

  it("routes a match claim before any broader rule", () => {
    expect(parsePlayerDeepLink("duna://join/match/claim%2Btoken")).toEqual({
      kind: "match-claim",
      token: "claim%2Btoken",
    });
  });

  it("keeps the waiver completion query intact", () => {
    expect(
      parsePlayerDeepLink("duna://waiver/complete?token=a&signer=b"),
    ).toEqual({ kind: "waiver", query: "token=a&signer=b" });
    expect(parsePlayerDeepLink("duna://waiver/complete")).toEqual({
      kind: "waiver",
      query: "",
    });
  });

  it("routes a tryout result push and a team's page", () => {
    const result = parsePlayerDeepLink("duna://teams/results/r-30");
    expect(result).toEqual({ kind: "team-result", resultId: "r-30" });
    expect(deepLinkNavigation(result!)).toEqual({
      type: "open",
      route: "teamResult",
      targetId: "r-30",
    });
    const team = parsePlayerDeepLink("duna://teams/t-10");
    expect(team).toEqual({ kind: "team", teamId: "t-10" });
    expect(deepLinkNavigation(team!)).toEqual({
      type: "open",
      route: "team",
      targetId: "t-10",
    });
  });

  it("routes Duna AI", () => {
    expect(parsePlayerDeepLink("duna://ai")).toEqual({ kind: "ai" });
    expect(parsePlayerDeepLink("duna://ai/anything")).toEqual({ kind: "ai" });
  });

  it("routes the inbox, a conversation, and support", () => {
    expect(parsePlayerDeepLink("duna://messages")).toEqual({
      kind: "messages",
    });
    expect(parsePlayerDeepLink("duna://messages/")).toEqual({
      kind: "messages",
    });
    expect(parsePlayerDeepLink("duna://messages/conv%201?from=push")).toEqual({
      kind: "messages",
      conversationId: "conv%201",
    });
    expect(parsePlayerDeepLink("duna://messages/support")).toEqual({
      kind: "messages",
      conversationId: "support",
    });
  });

  it("routes shared-booking notices and invitation links to their sheets", () => {
    const match = parsePlayerDeepLink("duna://match/pickup-ps_1?source=push");
    expect(match).toEqual({ kind: "pickup-match", pickupSessionId: "ps_1" });
    expect(deepLinkNavigation(match!)).toBeNull();
    for (const url of [
      "duna://booking-invite/tok_1",
      "https://duna.coach/app/booking-invite/tok_1?x=1",
    ])
      expect(parsePlayerDeepLink(url)).toEqual({
        kind: "booking-invite",
        token: "tok_1",
      });
    expect(internalPathTarget("/app/booking-invite/tok_2")).toEqual({
      kind: "booking-invite",
      token: "tok_2",
    });
    // A result's link is still a result.
    expect(parsePlayerDeepLink("duna://matches/m_1")?.kind).toBe("match");
  });
  it("routes a booking", () => {
    expect(parsePlayerDeepLink("duna://booking/bk_9?source=push")).toEqual({
      kind: "booking",
      bookingId: "bk_9",
    });
    expect(parsePlayerDeepLink("duna://booking/")).toBeUndefined();
  });

  it("maps Live Activity links to their destination", () => {
    expect(parsePlayerDeepLink("duna://live/upload/v_1")).toEqual({
      kind: "live-activity",
      tab: "video",
    });
    expect(parsePlayerDeepLink("duna://live/upcoming/b_1")).toEqual({
      kind: "live-activity",
      tab: "home",
    });
    expect(parsePlayerDeepLink("duna://live/match/m_1")).toEqual({
      kind: "live-activity",
      tab: "discover",
    });
  });
});

/**
 * Every link the app has shipped (scheme links, Live Activity links, web
 * links) and where it lands in the new shell. "effect" links open a sheet or
 * the in-app browser from the shell instead of navigating.
 */
const SHIPPED_LINKS: readonly [url: string, lands: string][] = [
  ["duna://ai", "window:ai"],
  ["duna://messages", "window:messages"],
  ["duna://messages/conv_1", "window:messages"],
  ["duna://messages/support", "window:messages"],
  ["duna://booking/bk_1", "play:plans"],
  ["duna://live/upload/v_1", "improve:video"],
  ["duna://live/upcoming/b_1", "play:root"],
  ["duna://live/match/m_1", "find:discover"],
  ["duna://matches/m_1", "effect"],
  ["https://duna.coach/matches/m_1?notes=t", "effect"],
  ["duna://join/match/tok", "effect"],
  ["duna://waiver/complete?token=a", "effect"],
  ["duna://vision/remote/tok", "effect"],
];

describe("deep links in the new shell", () => {
  it.each(SHIPPED_LINKS)("%s lands on %s", (url, lands) => {
    const link = parsePlayerDeepLink(url);
    expect(link).toBeDefined();
    const navigation = deepLinkNavigation(link!);
    if (lands === "effect") {
      expect(navigation).toBeNull();
      return;
    }
    expect(navigation).not.toBeNull();
    const state = shellReducer(
      shellReducer(initialShellState("find"), {
        type: "open",
        route: "wallet",
      }),
      navigation!,
    );
    if (lands.startsWith("window:")) {
      expect(`window:${state.window?.entry.key}`).toBe(lands);
      return;
    }
    const [tab, place] = lands.split(":") as [string, string];
    expect(state.tab).toBe(tab);
    if (place === "root") {
      expect(state.stacks.play).toBeNull();
    } else {
      expect(state.stacks[state.tab]?.key).toBe(place);
      expect(ROUTES[place as keyof typeof ROUTES].tab).toBe(tab);
    }
  });

  it("opens the right thread, or support", () => {
    expect(
      deepLinkNavigation(parsePlayerDeepLink("duna://messages/conv%201")!),
    ).toEqual({ type: "open", route: "messages", conversationId: "conv 1" });
  });
});

describe("Duna web paths inside the app", () => {
  it.each([
    ["/events/summer-open", { kind: "event", identifier: "summer-open" }],
    ["https://duna.coach/venues/v%201", { kind: "venue", venueId: "v 1" }],
    ["/clubs/south-bay", { kind: "club", slug: "south-bay" }],
    ["/app/bookings/bk_2", { kind: "booking", bookingId: "bk_2" }],
    ["/booking/bk_3", { kind: "booking", bookingId: "bk_3" }],
    [
      "/matches/m_2?notes=abc",
      { kind: "match", matchId: "m_2", shareToken: "abc" },
    ],
    [
      "/app/matches",
      { kind: "navigate", action: { type: "open", route: "performance" } },
    ],
    [
      "/discover/courts",
      { kind: "navigate", action: { type: "open", route: "discover" } },
    ],
    [
      "/app/play",
      { kind: "navigate", action: { type: "open", route: "plans" } },
    ],
    ["/app", { kind: "navigate", action: { type: "select-tab", tab: "play" } }],
    ["/pricing", { kind: "browser" }],
  ] as const)("%s", (href, target) => {
    expect(internalPathTarget(href)).toEqual(target);
  });
});

describe("preview shell links", () => {
  it("drives tabs, routes, the New sheet and the theme", () => {
    expect(
      parseDevShellUrl(
        "duna://dev/shell?tab=find&route=coaches&theme=dark&sheet=new",
      ),
    ).toEqual({
      actions: [
        { type: "select-tab", tab: "find" },
        { type: "open", route: "coaches" },
        { type: "open-sheet" },
      ],
      theme: "dark",
    });
    expect(parseDevShellUrl("duna://dev/shell?tab=nope&route=nope")).toEqual({
      actions: [],
    });
    expect(parseDevShellUrl("duna://ai")).toBeNull();
  });
});

describe("Find links (M-P1)", () => {
  it("opens a session, a venue's court times and Find itself", () => {
    expect(parsePlayerDeepLink("duna://sessions/occ%201")).toEqual({
      kind: "session",
      sessionId: "occ%201",
    });
    expect(
      deepLinkNavigation({ kind: "session", sessionId: "occ%201" }),
    ).toEqual({ type: "open", route: "session", targetId: "occ 1" });
    expect(parsePlayerDeepLink("duna://courts/v1")).toEqual({
      kind: "court",
      venueId: "v1",
    });
    expect(deepLinkNavigation({ kind: "court", venueId: "v1" })).toEqual({
      type: "open",
      route: "court",
      targetId: "v1",
    });
    expect(parsePlayerDeepLink("duna://find")).toEqual({ kind: "find" });
    expect(deepLinkNavigation({ kind: "find" })).toEqual({
      type: "open",
      route: "discover",
    });
  });

  it("lands the session on the Find tab with its target", () => {
    const state = shellReducer(initialShellState(), {
      type: "open",
      route: "session",
      targetId: "occ-1",
    });
    expect(state.tab).toBe("find");
    expect(state.stacks.find).toMatchObject({
      key: "session",
      targetId: "occ-1",
    });
    expect(ROUTES.session.ownTitle).toBe(true);
  });

  it("drives a detail route with an id in preview builds", () => {
    expect(
      parseDevShellUrl("duna://dev/shell?tab=find&route=session&id=abc"),
    ).toEqual({
      actions: [
        { type: "select-tab", tab: "find" },
        { type: "open", route: "session", targetId: "abc" },
      ],
    });
  });
});

describe("Duna Live notices (M-LIVE)", () => {
  // Every notice (event live, up soon, court changed, time changed, called
  // to court, result and next) carries the same link to the event's day.
  const link = "duna://events/golden-hour-open/my-day";

  it("opens the event day for the event in the link", () => {
    expect(parsePlayerDeepLink(link)).toEqual({
      kind: "event-day",
      slug: "golden-hour-open",
      view: "day",
    });
    expect(deepLinkNavigation(parsePlayerDeepLink(link)!)).toEqual({
      type: "open",
      route: "eventDay",
      targetId: "golden-hour-open",
    });
  });

  it("Back from a notice's day returns to Play when the notice launched the app", () => {
    const navigation = deepLinkNavigation(parsePlayerDeepLink(link)!)!;
    const opened = shellReducer(
      initialShellState("connect"),
      navigation.type === "open"
        ? { ...navigation, origin: "cold" }
        : navigation,
    );
    expect(opened.tab).toBe("play");
    expect(opened.stacks.play?.key).toBe("eventDay");
    const back = shellReducer(opened, { type: "back", tab: "play" });
    expect(back.tab).toBe("play");
    expect(back.stacks.play).toBeNull();
  });

  it("Back from a notice's day returns to where the person was when the app was open", () => {
    const opened = shellReducer(
      initialShellState("connect"),
      deepLinkNavigation(parsePlayerDeepLink(link)!)!,
    );
    expect(opened.tab).toBe("play");
    const back = shellReducer(opened, { type: "back", tab: "play" });
    expect(back.tab).toBe("connect");
    expect(back.stacks.play).toBeNull();
  });

  it("takes the web address too, and the event's player search", () => {
    expect(
      parsePlayerDeepLink("https://duna.coach/events/sunset%20open/my-day?x=1"),
    ).toEqual({ kind: "event-day", slug: "sunset%20open", view: "day" });
    expect(
      deepLinkNavigation(
        parsePlayerDeepLink("duna://events/sunset%20open/players")!,
      ),
    ).toEqual({
      type: "open",
      route: "eventPlayers",
      targetId: "sunset open",
    });
    expect(internalPathTarget("/events/golden-hour-open/my-day")).toEqual({
      kind: "navigate",
      action: {
        type: "open",
        route: "eventDay",
        targetId: "golden-hour-open",
      },
    });
    // The event's own page is still the event.
    expect(internalPathTarget("/events/golden-hour-open")).toEqual({
      kind: "event",
      identifier: "golden-hour-open",
    });
    expect(
      parsePlayerDeepLink("duna://events/golden-hour-open"),
    ).toBeUndefined();
  });

  it("a preview link can open a junior's day in a given state", () => {
    expect(
      parseDevShellUrl(
        "duna://dev/shell?route=eventDay&id=golden-hour-open&person=j1&step=offline",
      )?.actions,
    ).toEqual([
      {
        type: "open",
        route: "eventDay",
        targetId: "golden-hour-open",
        prompt: "offline",
        personId: "j1",
      },
    ]);
  });
});

describe("filming a match as another camera", () => {
  it("opens Film this match on the match, from the app link or the web link", () => {
    for (const url of [
      "duna://events/golden-hour-open/matches/m-42/film",
      "https://duna.coach/events/golden-hour-open/matches/m-42/film",
    ]) {
      const link = parsePlayerDeepLink(url);
      expect(link).toEqual({
        kind: "event-match",
        slug: "golden-hour-open",
        matchId: "m-42",
        view: "film",
      });
      expect(deepLinkNavigation(link!)).toEqual({
        type: "open",
        route: "filmMatch",
        targetId: "golden-hour-open",
        subject: "m-42",
      });
    }
  });

  it("keeps the invitation the link carries", () => {
    expect(
      parsePlayerDeepLink(
        "duna://events/golden-hour-open/matches/m-42/film?join=abc%20123",
      ),
    ).toEqual({
      kind: "event-match",
      slug: "golden-hour-open",
      matchId: "m-42",
      view: "film",
      joinToken: "abc 123",
    });
  });

  it("leaves a plain match link and a score link as they were", () => {
    expect(
      parsePlayerDeepLink("duna://events/golden-hour-open/matches/m-42"),
    ).toEqual({
      kind: "event-match",
      slug: "golden-hour-open",
      matchId: "m-42",
    });
    expect(
      parsePlayerDeepLink("duna://events/golden-hour-open/matches/m-42/score"),
    ).toEqual({
      kind: "event-match",
      slug: "golden-hour-open",
      matchId: "m-42",
      view: "score",
    });
  });
});
