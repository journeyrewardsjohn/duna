import { describe, expect, it } from "vitest";
import {
  errorMessage,
  filmMeta,
  noteKind,
  scoreSentence,
  shareWords,
  verificationWord,
  voiceLabel,
  weatherLine,
} from "./details-model";

describe("the film and notes words", () => {
  it("writes the recorded weather in imperial units", () => {
    expect(
      weatherLine({
        weather: {
          temperatureC: 25,
          condition: "Clear",
          windSpeedKph: 16,
          uvIndex: 7.4,
        },
      } as Parameters<typeof weatherLine>[0]),
    ).toBe("77°F · Clear · 10 mph wind · UV 7");
    expect(weatherLine({ weather: undefined })).toBeUndefined();
  });

  it("says pending only while a match waits for verification", () => {
    expect(verificationWord("pending-verification")).toBe("Pending");
    expect(verificationWord("verified")).toBe("Verified");
    expect(verificationWord(undefined)).toBe("Verified");
  });

  it("reads the score as one sentence", () => {
    const person = (displayName: string) => ({ displayName });
    expect(
      scoreSentence({
        teamA: [person("Ana Ruiz"), person("Cam Ortega")],
        teamB: [person("Dee Chen"), person("Eli Park")],
        score: [
          [21, 18],
          [21, 19],
        ],
      } as unknown as Parameters<typeof scoreSentence>[0]),
    ).toBe(
      "Ana Ruiz / Cam Ortega versus Dee Chen / Eli Park. 21 to 18, 21 to 19",
    );
  });

  it("describes a film without inventing a length", () => {
    expect(filmMeta({ source: "upload", durationSeconds: 2520 })).toBe(
      "Match recording · 42 min",
    );
    expect(filmMeta({ source: "live" })).toBe("Livestream");
  });

  it("names a note, a share and the voice button's state", () => {
    expect(noteKind("voice")).toBe("Voice note");
    expect(noteKind("typed")).toBe("Match note");
    expect(shareWords({}).name).toBe("Invite waiting to be accepted");
    expect(shareWords({ claimedBy: { displayName: "Bo Lim" } })).toEqual({
      name: "Bo Lim",
      meta: "Can view this match journal",
    });
    expect(
      voiceLabel({ transcribing: false, recording: true, durationMillis: 400 }),
    ).toBe("Finish recording, 1s");
    expect(
      voiceLabel({ transcribing: true, recording: true, durationMillis: 0 }),
    ).toBe("Transcribing…");
  });

  it("falls back when an error has no message", () => {
    expect(errorMessage(new Error("Too long"), "Nope")).toBe("Too long");
    expect(errorMessage("x", "Nope")).toBe("Nope");
  });
});
