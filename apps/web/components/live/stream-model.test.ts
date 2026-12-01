import { describe, expect, it } from "vitest";
import {
  NO_LOCAL_CHANGES,
  STREAM_FRAME_SOURCES,
  streamStatusWords,
  captureState,
  captureWords,
  selectedStream,
  settingWords,
  streamCredit,
  streamName,
  streamView,
  streamsCount,
  withLocalChanges,
  type LiveStream,
} from "./stream-model";
import { isStreamPage, streamFramePolicy } from "./stream-frame-policy";

const stream = (values: Partial<LiveStream> = {}): LiveStream => ({
  id: "a",
  matchId: "m",
  source: "link",
  relation: "club",
  fan: false,
  invited: false,
  byline: "From the club",
  service: "YouTube",
  status: "live",
  addedAt: "2026-12-01T10:00:00.000Z",
  play: {
    mode: "embed",
    embedUrl: "https://www.youtube-nocookie.com/embed/DunaDemo001",
    url: "https://www.youtube.com/watch?v=DunaDemo001",
  },
  ...values,
});

describe("how a stream is offered", () => {
  it("frames only what the page's frame rule allows; anything else opens outside", () => {
    expect(streamView(stream()).kind).toBe("embed");
    expect(
      streamView(
        stream({
          play: {
            mode: "embed",
            embedUrl: "https://player.new-service.example/embed/1",
            url: "https://new-service.example/1",
          },
        }),
      ),
    ).toEqual({ kind: "outside", url: "https://new-service.example/1" });
    expect(
      streamView(
        stream({
          play: { mode: "open-outside", url: "https://www.avp.com/x" },
        }),
      ).kind,
    ).toBe("outside");
    expect(
      streamView(
        stream({
          source: "duna_capture",
          play: {
            mode: "duna_capture",
            videoId: "11111111-1111-4111-8111-111111111111",
          },
        }),
      ).kind,
    ).toBe("duna");
  });

  it("the match page's frame rule lists the accepted players and no wildcard", () => {
    expect(streamFramePolicy()).toBe(
      `frame-src 'self' ${STREAM_FRAME_SOURCES.join(" ")}`,
    );
    expect(STREAM_FRAME_SOURCES).toContain("https://www.youtube-nocookie.com");
    expect(streamFramePolicy()).not.toMatch(/ \*( |$)| https:( |$)/);
    expect(isStreamPage("/events/golden-hour-open/matches/abc")).toBe(true);
    expect(isStreamPage("/events/golden-hour-open")).toBe(false);
    expect(isStreamPage("/app/events/x/score/abc")).toBe(false);
  });

  it("names a stream by its label, else its service", () => {
    expect(streamName(stream({ label: "Baseline" }))).toBe("Baseline");
    expect(streamName(stream())).toBe("YouTube stream");
    expect(streamCredit(stream())).toBe("From the club · YouTube");
    expect(streamsCount(1)).toBe("1 stream");
    expect(streamsCount(3)).toBe("3 streams");
    expect(settingWords("club_only")).toBe(
      "Only the club adds streams at this event.",
    );
  });
});

describe("this browser's own changes", () => {
  const club = stream();
  const fan = stream({ id: "b", fan: true, relation: "fan" });
  it("show at once and give way to the server's list", () => {
    const mine = stream({ id: "c" });
    expect(withLocalChanges([club, fan], NO_LOCAL_CHANGES)).toEqual([
      club,
      fan,
    ]);
    const local = { added: [mine], removed: ["b"], ended: ["a"] };
    expect(
      withLocalChanges([club, fan], local).map((s) => [s.id, s.status]),
    ).toEqual([
      ["c", "live"],
      ["a", "ended"],
    ]);
    // The server now holds the added stream: it is not doubled.
    expect(withLocalChanges([club, mine], local).map((s) => s.id)).toEqual([
      "c",
      "a",
    ]);
  });

  it("the player shows the chosen stream while it exists, else the first", () => {
    expect(selectedStream([club, fan], "b")).toBe(fan);
    expect(selectedStream([club, fan], "gone")).toBe(club);
    expect(selectedStream([], "b")).toBeUndefined();
  });
});

describe("a Duna camera's recording", () => {
  it("plays when the server lets this visitor watch it, and otherwise says why not", () => {
    expect(captureState("ended", { kind: "ready", playable: true })).toBe(
      "play",
    );
    expect(captureState("ended", { kind: "ready", playable: false })).toBe(
      "on-its-way",
    );
    expect(captureState("ended", { kind: "not_ready" })).toBe("on-its-way");
    // Still filming: the recording is on the phone until it is uploaded.
    expect(captureState("live", { kind: "refused" })).toBe("on-its-way");
    expect(captureState("ended", { kind: "refused" })).toBe("private");
    expect(captureState("live", { kind: "failed" })).toBe("failed");
    expect(captureWords("private", "ended").title).toBe(
      "Recording kept private",
    );
    expect(captureWords("on-its-way", "live")).toMatchObject({
      title: "Recording on its way",
    });
    expect(captureWords("on-its-way", "live").note).toContain("filming now");
    expect(captureWords("on-its-way", "ended").note).toContain(
      "still being prepared",
    );
  });
});

describe("a Duna camera that lost its signal", () => {
  it("is labelled so, apart from a recording", () => {
    expect(streamStatusWords("lost")).toBe("Camera lost signal");
    expect(streamStatusWords("ended")).toBe("Ended");
    expect(streamStatusWords("live")).toBeUndefined();
  });
});
