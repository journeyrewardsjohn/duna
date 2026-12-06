import { describe, expect, it } from "vitest";
import { previewDesk } from "../preview-desk";
import { viewerForRole, type RoleSlug } from "./event-roles";
import {
  previewAdd,
  previewKeep,
  previewNoStreams,
  previewRemove,
  previewSetting,
  previewStreams,
  previewToken,
} from "./preview-streams";
import {
  cameraLink,
  codeState,
  codeUses,
  deskMatches,
  linkWorthChecking,
  matchChoices,
  matchTitle,
  reportState,
  reportWords,
  settingChangeWords,
  settingWords,
  addRoute,
  streamActions,
  streamChips,
  streamCredit,
  streamName,
  streamsCount,
} from "./streams-model";

const NOW = Date.parse("2026-12-01T15:00:00.000Z");
const all = () => previewStreams(NOW).matches.flatMap((entry) => entry.streams);
const byId = (id: string) => all().find((stream) => stream.id === id)!;

describe("who changes streams, role by role", () => {
  // Each viewer as the server answers it (`viewerForRole` mirrors
  // role-scopes.ts: sessions:write is owner, director, manager, front desk).
  const roles: readonly [RoleSlug, boolean][] = [
    ["owner", true],
    ["director", true],
    ["manager", true],
    ["front_desk", true],
    ["coach", false],
    ["scorekeeper", false],
    ["accountant", false],
  ];
  it.each(roles)("%s: reads, adds by link, moderates %s", (role, manage) => {
    const actions = streamActions(viewerForRole(role, "live"));
    // Every active staff member of the club adds as the club (the server's
    // `isStreamStaff`); only `sessions:write` moderates.
    expect(actions).toEqual({ view: true, add: true, manage });
    // A moderator adds through the desk; the rest through the add every
    // signed-in person has, where the server names them club staff.
    expect(addRoute(actions)).toBe(manage ? "desk" : "staff");
  });

  it("a person offered nothing has no way to add", () => {
    expect(addRoute({ view: true, add: false, manage: false })).toBeNull();
  });

  it("a coach or a scorekeeper moderates nothing even if an answer said they could", () => {
    const can = viewerForRole("director", "live").can;
    for (const role of ["coach", "Scorer"]) {
      const actions = streamActions({ can, role });
      expect(actions.manage).toBe(false);
      expect(actions.add).toBe(true);
      expect(addRoute(actions)).toBe("staff");
    }
  });

  it("an unknown role follows what the server answered", () => {
    expect(
      streamActions({ can: viewerForRole("director", "live").can }).manage,
    ).toBe(true);
    expect(
      streamActions({ can: viewerForRole("coach", "live").can }).manage,
    ).toBe(false);
  });
});

describe("a stream on the desk", () => {
  it("is named by its label, its camera, or its service", () => {
    expect(streamName(byId("pv-stream-club"))).toBe("Court 1 camera");
    expect(streamName(byId("pv-stream-second"))).toBe("Second camera");
    expect(streamName(byId("pv-stream-reported"))).toBe("YouTube stream");
  });

  it("says who added it, with the staff byline", () => {
    expect(streamCredit(byId("pv-stream-club"))).toBe(
      "From the club (Dana Okafor) · YouTube",
    );
    expect(streamCredit(byId("pv-stream-second"))).toBe(
      "Second camera, invited by the club (Dana Okafor)",
    );
  });

  it("carries live or ended, then what stops it showing, then Fan video", () => {
    expect(streamChips(byId("pv-stream-club"))).toEqual([
      { text: "Live", tone: "live" },
    ]);
    expect(
      streamChips({ ...byId("pv-stream-club"), status: "lost" })[0],
    ).toEqual({ text: "Camera lost signal", tone: "warn" });
    expect(streamChips(byId("pv-stream-reported")).map((c) => c.text)).toEqual([
      "Live",
      "Hidden",
      "Fan video",
    ]);
    expect(
      streamChips({
        ...byId("pv-stream-club"),
        status: "ended",
        serviceAccepted: false,
        showing: false,
      }).map((chip) => chip.text),
    ).toEqual(["Ended", "Service not accepted"]);
    expect(
      streamChips({ ...byId("pv-stream-fan"), showing: false }).map(
        (chip) => chip.text,
      ),
    ).toEqual(["Live", "Not showing", "Fan video"]);
  });

  it("puts a report in words, with no reporter", () => {
    const reported = byId("pv-stream-reported");
    expect(reportWords(reported)).toBe(
      "3 reports: it isn't this match (2), it shows something it shouldn't",
    );
    expect(reportState(reported, 3)).toContain("Hidden from viewers");
    expect(reportState({ ...reported, hidden: false }, 3)).toContain(
      "3 reports hide it",
    );
    expect(streamsCount(1)).toBe("1 stream");
    expect(streamsCount(2)).toBe("2 streams");
  });
});

describe("the setting", () => {
  it("says who adds streams, the club's staff included", () => {
    expect(settingWords("on")).toBe(
      "Streams are added by the club and its staff, players in this match, their families and Duna Premium members.",
    );
    expect(settingWords("club_only")).toContain("Only the club and its staff");
    expect(settingWords("off")).toContain("the club's own included");
    expect(settingChangeWords("off")).toContain("Nothing is deleted");
  });
});

describe("matches a stream or a code can be made for", () => {
  const desk = previewDesk("director", NOW);
  it("lists each undecided match once, courts first", () => {
    const matches = deskMatches(desk);
    expect(new Set(matches.map((match) => match.id)).size).toBe(matches.length);
    const choices = matchChoices(desk);
    expect(choices[0]).toEqual({
      matchId: "pv-m1",
      title: "Court 1 · Semi-final 1",
      text: "Ortega / Lim v Haas / Brandt",
    });
    expect(
      choices.every(
        (choice) =>
          matches.find((match) => match.id === choice.matchId)?.state !==
          "decided",
      ),
    ).toBe(true);
  });

  it("names a match the desk no longer holds without inventing one", () => {
    expect(matchTitle(desk, "gone").title).toBe("A match not on a court now");
    expect(matchTitle(desk, "pv-m4").title).toBe("Court 4 · Pool B, match 4");
  });
});

describe("a camera code", () => {
  it("builds the link the Player app builds", () => {
    expect(
      cameraLink({
        webUrl: "https://duna.coach/",
        slug: "golden-hour-open",
        matchId: "m 1",
        joinToken: "a+b/c",
      }),
    ).toBe(
      "https://duna.coach/events/golden-hour-open/matches/m%201/film?join=a%2Bb%2Fc",
    );
  });

  it("says until when it works, then that it expired or was withdrawn", () => {
    const token = previewToken("pv-m1", NOW);
    expect(codeState(token, "UTC", NOW)).toEqual({
      open: true,
      words: "Works until 3:15 PM",
    });
    expect(codeState(token, "UTC", NOW + 16 * 60_000)).toEqual({
      open: false,
      words: "Expired 3:15 PM",
    });
    expect(
      codeState(
        { ...token, open: false, revokedAt: "2026-12-01T15:05:00.000Z" },
        "UTC",
        NOW,
      ),
    ).toEqual({ open: false, words: "Withdrawn 3:05 PM" });
    expect(codeUses(0)).toBe("No camera has joined with it yet");
    expect(codeUses(1)).toBe("1 camera joined with it");
    expect(codeUses(3)).toBe("3 cameras joined with it");
  });

  it("only asks the server about something shaped like a link", () => {
    expect(linkWorthChecking("https://youtu.be/abc")).toBe(true);
    expect(linkWorthChecking("youtube")).toBe(false);
    expect(linkWorthChecking("  ")).toBe(false);
  });
});

describe("the example streams answer a change as the server would", () => {
  const answer = previewStreams(NOW);
  it("holds a link, an invited camera, a Fan video, a camera that lost signal and a hidden report", () => {
    expect(all().map((stream) => stream.id)).toEqual([
      "pv-stream-club",
      "pv-stream-second",
      "pv-stream-fan",
      "pv-stream-lost",
      "pv-stream-reported",
    ]);
    expect(streamChips(byId("pv-stream-lost"))).toEqual([
      { text: "Camera lost signal", tone: "warn" },
    ]);
    expect(byId("pv-stream-second").invited).toBe(true);
    expect(byId("pv-stream-second").service).toBeUndefined();
    expect(answer.reports.map((stream) => stream.id)).toEqual([
      "pv-stream-reported",
    ]);
    expect(previewNoStreams(NOW).matches).toEqual([]);
  });

  it("remove takes it off the list and out of the reports", () => {
    const next = previewRemove(answer, "pv-stream-reported");
    expect(next.reports).toEqual([]);
    expect(next.matches.map((entry) => entry.matchId)).toEqual([
      "pv-m1",
      "pv-m4",
    ]);
  });

  it("keep closes the reports and shows it again", () => {
    const next = previewKeep(answer, "pv-stream-reported");
    expect(next.reports).toEqual([]);
    const kept = next.matches
      .flatMap((entry) => entry.streams)
      .find((stream) => stream.id === "pv-stream-reported")!;
    expect(kept.hidden).toBe(false);
    expect(kept.showing).toBe(true);
  });

  it("club only stops other people's streams showing and keeps them", () => {
    const next = previewSetting(answer, "club_only");
    const showing = next.matches
      .flatMap((entry) => entry.streams)
      .filter((stream) => stream.showing)
      .map((stream) => stream.id);
    expect(next.setting).toBe("club_only");
    expect(showing).toEqual(["pv-stream-club", "pv-stream-second"]);
    expect(next.matches.flatMap((entry) => entry.streams)).toHaveLength(5);
  });

  it("an added stream is the club's, first on its match", () => {
    const next = previewAdd(
      answer,
      { matchId: "pv-m3", url: "https://vimeo.com/1", label: "Baseline" },
      NOW,
    );
    const added = next.matches.find((entry) => entry.matchId === "pv-m3")!;
    expect(added.streams[0]).toMatchObject({
      relation: "club",
      label: "Baseline",
      byline: "From the club (Dana Okafor)",
    });
  });
});
