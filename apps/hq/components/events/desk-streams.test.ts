import { describe, expect, it } from "vitest";
import {
  streamHiddenWords,
  streamReportWords,
  streamSettingWords,
  streamTitle,
  streamWatch,
  withDeskChanges,
  type DeskStream,
  type EventStreams,
} from "./live-words";

const stream = (values: Partial<DeskStream> = {}): DeskStream => ({
  id: "a",
  matchId: "m1",
  source: "link",
  relation: "fan",
  fan: true,
  invited: false,
  byline: "Fan video from Noel Achterberg",
  addedBy: { personId: "p", name: "Noel Achterberg" },
  service: "YouTube",
  link: "https://www.youtube.com/watch?v=DunaDemo003",
  status: "live",
  hidden: false,
  serviceAccepted: true,
  showing: true,
  addedAt: "2026-12-01T10:00:00.000Z",
  reports: { open: 0, reasons: [] },
  ...values,
});
const reported = stream({
  hidden: true,
  showing: false,
  reports: {
    open: 3,
    reasons: [
      { reason: "not_this_match", count: 2 },
      { reason: "inappropriate", count: 1 },
    ],
  },
});
const server: EventStreams = {
  setting: "on",
  services: ["YouTube"],
  limits: { perMatch: 8, perPerson: 2, labelMaximum: 40, reportsToHide: 3 },
  matches: [{ matchId: "m1", streams: [reported] }],
  reports: [reported],
};

describe("streams on the desk, in words", () => {
  it("names a stream, its reports and why viewers do not see it", () => {
    expect(streamTitle(stream())).toBe("YouTube stream");
    expect(streamTitle(stream({ label: "Baseline" }))).toBe("Baseline");
    expect(streamReportWords(reported)).toBe(
      "3 reports: isn't this match (2), shows something it shouldn't (1)",
    );
    expect(streamHiddenWords(stream(), "on")).toBeUndefined();
    expect(streamHiddenWords(reported, "on")).toBe(
      "Hidden from viewers until you keep or remove it",
    );
    expect(
      streamHiddenWords(
        stream({ serviceAccepted: false, showing: false }),
        "on",
      ),
    ).toBe("Not showing: its service is no longer accepted");
    expect(streamHiddenWords(stream({ showing: false }), "club_only")).toBe(
      "Not showing: only the club's streams show at this event",
    );
    expect(streamSettingWords("club_only")).toBe("Club only");
  });
});

describe("what Watch does", () => {
  it("plays a camera or an accepted link here, else opens the service", () => {
    const url = "https://www.youtube.com/watch?v=DunaDemo003";
    const embedUrl = "https://www.youtube-nocookie.com/embed/DunaDemo003";
    expect(
      streamWatch(stream({ play: { mode: "duna_capture", videoId: "v1" } })),
    ).toEqual({ kind: "camera", videoId: "v1" });
    expect(
      streamWatch(stream({ play: { mode: "embed", embedUrl, url } })),
    ).toEqual({ kind: "embed", src: embedUrl, url, service: "YouTube" });
    expect(
      streamWatch(stream({ play: { mode: "open-outside", url } })),
    ).toEqual({ kind: "outside", url, service: "YouTube" });
    // Its service is no longer accepted: the server sends nothing to play.
    expect(streamWatch(stream())).toBeUndefined();
  });
});

describe("what the person just did, over the server's answer", () => {
  const none = { added: [], removed: [], kept: [] };
  it("keeps a reported stream: it shows again and leaves the queue", () => {
    const view = withDeskChanges(server, { ...none, kept: ["a"] });
    expect(view.reports).toEqual([]);
    expect(view.matches[0]!.streams[0]).toMatchObject({
      hidden: false,
      showing: true,
      reports: { open: 0 },
    });
  });

  it("removes a stream everywhere, adds the club's own first, and takes the server's copy once it has one", () => {
    const mine = stream({ id: "b", matchId: "m2", fan: false });
    const view = withDeskChanges(server, {
      added: [mine],
      removed: ["a"],
      kept: [],
      setting: "club_only",
    });
    expect(view.setting).toBe("club_only");
    expect(view.reports).toEqual([]);
    expect(view.matches).toEqual([
      { matchId: "m1", streams: [] },
      { matchId: "m2", streams: [mine] },
    ]);
    const held = stream({ id: "b", matchId: "m2", byline: "From the club" });
    const later = withDeskChanges(
      { ...server, matches: [{ matchId: "m2", streams: [held] }] },
      { ...none, added: [mine] },
    );
    expect(later.matches).toEqual([{ matchId: "m2", streams: [held] }]);
  });
});
