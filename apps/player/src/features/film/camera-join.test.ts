import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cameraInvitationFor,
  onFilmMatchRequest,
  rememberCameraInvitation,
  requestFilmMatch,
  secondCameraLink,
  takeFilmMatchRequest,
} from "./camera-join";

afterEach(() => {
  takeFilmMatchRequest();
});

describe("the link a second camera's code carries", () => {
  it("is the match's own page on the web, at /film", () => {
    expect(
      secondCameraLink({
        webUrl: "https://duna.coach/",
        slug: "golden-hour-open",
        matchId: "3b1f0a52-6d2e-4c8a-9a52-2f8a7d1c9e10",
      }),
    ).toBe(
      "https://duna.coach/events/golden-hour-open/matches/3b1f0a52-6d2e-4c8a-9a52-2f8a7d1c9e10/film",
    );
  });

  it("carries the invitation when there is one, safely encoded", () => {
    expect(
      secondCameraLink({
        webUrl: "https://duna.coach",
        slug: "sunset open",
        matchId: "m1",
        joinToken: "a b&c",
      }),
    ).toBe(
      "https://duna.coach/events/sunset%20open/matches/m1/film?join=a%20b%26c",
    );
  });
});

describe("the invitation a link brought", () => {
  it("is kept per match and replaced by a newer one", () => {
    rememberCameraInvitation("m1", "first");
    rememberCameraInvitation("m2", "other");
    rememberCameraInvitation("m1", "second");
    expect(cameraInvitationFor("m1")).toBe("second");
    expect(cameraInvitationFor("m2")).toBe("other");
  });

  it("is forgotten when a later link for the match carries none", () => {
    rememberCameraInvitation("m3", "token");
    rememberCameraInvitation("m3", undefined);
    expect(cameraInvitationFor("m3")).toBeUndefined();
  });
});

describe("asking the Film screen to open on a match", () => {
  it("tells whoever is listening, and hands the request over once", () => {
    const listener = vi.fn();
    const stop = onFilmMatchRequest(listener);
    requestFilmMatch({ slug: "open", matchId: "m1", joinToken: "t" });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(takeFilmMatchRequest()).toEqual({
      slug: "open",
      matchId: "m1",
      joinToken: "t",
    });
    expect(takeFilmMatchRequest()).toBeUndefined();
    stop();
    requestFilmMatch({ slug: "open", matchId: "m2" });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("keeps a request made before anyone is listening", () => {
    requestFilmMatch({ slug: "open", matchId: "m9" });
    expect(takeFilmMatchRequest()?.matchId).toBe("m9");
  });
});
