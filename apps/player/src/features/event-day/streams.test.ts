import { describe, expect, it } from "vitest";
import {
  CAPTURE_ENTRY_BUILT,
  streamStatusWords,
  captureAnswerOf,
  captureState,
  captureWords,
  NO_LOCAL_CHANGES,
  isOpenable,
  previewMatchStreams,
  selectedStream,
  settingWords,
  streamCredit,
  streamName,
  streamOpen,
  streamsHeading,
  withLocalChanges,
  type MatchStream,
} from "./streams-model";

const [club, fan] = previewMatchStreams("m").items as [
  MatchStream,
  MatchStream,
];

describe("streams on an event match", () => {
  it("names a stream and who added it; a Fan video says so in its byline", () => {
    expect(streamName(club)).toBe("Court camera");
    expect(streamName({ ...club, label: undefined })).toBe("YouTube stream");
    expect(streamCredit(club)).toBe("From the club · YouTube");
    expect(fan.fan).toBe(true);
    expect(streamCredit(fan)).toBe("Fan video from Rosa I. · YouTube");
    expect(streamsHeading(1)).toBe("1 stream");
    expect(streamsHeading(2)).toBe("2 streams");
  });

  it("play opens the stream's own page, by its service, and only an https address", () => {
    expect(streamOpen(club)).toEqual({
      kind: "open",
      url: "https://www.youtube.com/watch?v=DunaDemo001",
      label: "Watch on YouTube",
    });
    expect(streamOpen({ ...club, status: "ended" })).toMatchObject({
      label: "Play the recording on YouTube",
    });
    expect(
      streamOpen({
        ...club,
        service: "AVP",
        play: { mode: "open-outside", url: "https://www.avp.com/watch/x" },
      }),
    ).toMatchObject({
      url: "https://www.avp.com/watch/x",
      label: "Watch on AVP",
    });
    expect(isOpenable("https://www.youtube.com/watch?v=DunaDemo001")).toBe(
      true,
    );
    for (const bad of ["http://www.youtube.com/x", "javascript:alert(1)", ""])
      expect(isOpenable(bad)).toBe(false);
  });

  it("lists a Duna camera without playing it: filming is another package's", () => {
    expect(CAPTURE_ENTRY_BUILT).toBe(false);
    const camera: MatchStream = {
      ...club,
      source: "duna_capture",
      service: undefined,
      label: undefined,
      deviceLabel: "Second camera",
      play: {
        mode: "duna_capture",
        videoId: "11111111-1111-4111-8111-111111111111",
      },
    };
    expect(streamName(camera)).toBe("Second camera");
    expect(streamOpen(camera).kind).toBe("duna");
  });

  it("says who adds streams at the event", () => {
    expect(settingWords("on")).toContain("Duna Premium members");
    expect(settingWords("club_only")).toBe(
      "Only the club adds streams at this event.",
    );
    expect(settingWords("off")).toBe("Streams are off for this event.");
  });

  it("lays this phone's own changes over the server's list until it agrees", () => {
    const mine: MatchStream = { ...club, id: "mine" };
    expect(withLocalChanges([club, fan], NO_LOCAL_CHANGES)).toEqual([
      club,
      fan,
    ]);
    const local = { added: [mine], removed: [fan.id], ended: [club.id] };
    expect(
      withLocalChanges([club, fan], local).map((s) => [s.id, s.status]),
    ).toEqual([
      ["mine", "live"],
      [club.id, "ended"],
    ]);
    expect(withLocalChanges([club, mine], local).map((s) => s.id)).toEqual([
      "mine",
      club.id,
    ]);
    expect(selectedStream([club, fan], fan.id)).toBe(fan);
    expect(selectedStream([club, fan], "gone")).toBe(club);
    expect(selectedStream([], undefined)).toBeUndefined();
  });
});

describe("a Duna camera's recording", () => {
  it("plays when the server answers, and otherwise says why there is nothing to play", () => {
    expect(captureState("ended", "ready")).toBe("play");
    expect(captureState("ended", "not_ready")).toBe("on-its-way");
    // Still filming: the recording is on the phone until it is uploaded.
    expect(captureState("live", "refused")).toBe("on-its-way");
    expect(captureState("ended", "refused")).toBe("private");
    expect(captureState("live", "failed")).toBe("failed");
    expect(captureWords("private", "ended").title).toBe(
      "Recording kept private",
    );
    expect(captureWords("on-its-way", "live").title).toBe(
      "Recording on its way",
    );
    expect(captureWords("on-its-way", "live").note).toContain("filming now");
    expect(captureWords("on-its-way", "ended").note).toContain(
      "still being prepared",
    );
  });

  it("reads the server's refusal from the error's code, and a lost request as a failure", () => {
    expect(captureAnswerOf({ data: { code: "PRECONDITION_FAILED" } })).toBe(
      "not_ready",
    );
    expect(captureAnswerOf({ data: { code: "FORBIDDEN" } })).toBe("refused");
    expect(captureAnswerOf({ data: { code: "NOT_FOUND" } })).toBe("refused");
    expect(captureAnswerOf(new Error("Network request failed"))).toBe("failed");
  });

  it("is offered with Play, like a link, and the preview has an invited second camera", () => {
    const camera = previewMatchStreams("m").items.find(
      (stream) => stream.source === "duna_capture",
    )!;
    expect(camera.byline).toBe("Second camera, invited by Mara L.");
    expect(streamOpen(camera)).toMatchObject({ kind: "duna", label: "Play" });
    expect(streamOpen({ ...camera, status: "ended" })).toMatchObject({
      label: "Play the recording",
    });
  });
});

describe("a Duna camera that lost its signal", () => {
  it("is labelled, offers nothing to play, and is a Duna camera again when it is back", () => {
    const camera = previewMatchStreams("m").items.find(
      (stream) => stream.source === "duna_capture",
    )!;
    const lost = { ...camera, status: "lost" as const };
    expect(streamStatusWords("lost")).toBe("Camera lost signal");
    expect(streamStatusWords("ended")).toBe("Ended");
    expect(streamStatusWords("live")).toBeUndefined();
    expect(streamOpen(lost).kind).toBe("lost");
    expect(streamOpen(camera).kind).toBe("duna");
  });

  it("is in the preview streams, so the state can be seen", () => {
    const shown = previewMatchStreams("m").items.find(
      (stream) => stream.status === "lost",
    )!;
    expect(shown.id).toBe("pv-stream-lost");
    expect(streamStatusWords(shown.status)).toBe("Camera lost signal");
    expect(streamOpen(shown).kind).toBe("lost");
  });
});
