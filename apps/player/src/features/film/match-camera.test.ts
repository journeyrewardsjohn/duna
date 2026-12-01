import { describe, expect, it } from "vitest";
import {
  cameraCodeIsLive,
  cameraJoinNotice,
  createMatchCameraSession,
  parseStoredMatchCamera,
  startCameraCheckIn,
  type MatchCamera,
  type MatchCameraDeps,
} from "./match-camera";

const MATCH = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

function harness(
  answer: (
    matchId: string,
  ) => Awaited<ReturnType<MatchCameraDeps["join"]>> | Error = (matchId) => ({
    joined: true,
    videoId: `video-${matchId.slice(0, 2)}`,
    streamId: `stream-${matchId.slice(0, 2)}`,
    byline: "Second camera, invited by Mara L.",
  }),
) {
  const log = {
    joins: [] as { matchId: string; joinToken?: string }[],
    leaves: [] as string[],
    saved: [] as (MatchCamera | undefined)[],
  };
  let clock = new Date("2026-12-05T17:00:00.000Z");
  let keys = 0;
  const session = createMatchCameraSession({
    join: async (input) => {
      log.joins.push({ matchId: input.matchId, joinToken: input.joinToken });
      const result = answer(input.matchId);
      if (result instanceof Error) throw result;
      return result;
    },
    leave: async ({ videoId }) => {
      log.leaves.push(videoId);
    },
    newKey: () => `key-${++keys}`,
    now: () => clock,
    save: (camera) => log.saved.push(camera),
  });
  return {
    session,
    log,
    advanceHours: (hours: number) => {
      clock = new Date(clock.getTime() + hours * 3_600_000);
    },
  };
}

describe("this phone as a camera on a match", () => {
  it("joins with the scanned code and remembers the reserved video", async () => {
    const { session, log } = harness();
    const outcome = await session.join({
      matchId: MATCH,
      title: "Court 1",
      joinToken: "code",
    });
    expect(outcome.kind).toBe("joined");
    expect(log.joins).toEqual([{ matchId: MATCH, joinToken: "code" }]);
    expect(session.current()?.videoId).toBe("video-11");
    expect(log.saved.at(-1)?.matchId).toBe(MATCH);
  });

  it("does not join the same match twice, even when asked at the same moment", async () => {
    const { session, log } = harness();
    const [first, second] = await Promise.all([
      session.join({ matchId: MATCH, title: "Court 1", joinToken: "code" }),
      session.join({ matchId: MATCH, title: "Court 1" }),
    ]);
    await session.join({ matchId: MATCH, title: "Court 1" });
    expect(first.kind).toBe("joined");
    expect(second.kind).toBe("joined");
    expect(log.joins).toHaveLength(1);
  });

  it("hands the reserved video to the upload for that match, once", async () => {
    const { session, log } = harness();
    await session.join({ matchId: MATCH, title: "Court 1" });
    expect(session.take(MATCH)).toBe("video-11");
    expect(session.take(MATCH)).toBeUndefined();
    expect(session.current()).toBeUndefined();
    expect(log.leaves).toEqual([]);
    expect(log.saved.at(-1)).toBeUndefined();
  });

  it("leaves the match when the recording went to a different match or none", async () => {
    const first = harness();
    await first.session.join({ matchId: MATCH, title: "Court 1" });
    expect(first.session.take(OTHER)).toBeUndefined();
    expect(first.log.leaves).toEqual(["video-11"]);

    const second = harness();
    await second.session.join({ matchId: MATCH, title: "Court 1" });
    expect(second.session.take(undefined)).toBeUndefined();
    expect(second.log.leaves).toEqual(["video-11"]);
  });

  it("leaves the first match when it joins another", async () => {
    const { session, log } = harness();
    await session.join({ matchId: MATCH, title: "Court 1" });
    await session.join({ matchId: OTHER, title: "Court 2" });
    expect(log.leaves).toEqual(["video-11"]);
    expect(session.current()?.matchId).toBe(OTHER);
  });

  it("leaving with nothing joined does nothing, and a failed leave is swallowed", async () => {
    const { session, log } = harness();
    session.leave();
    expect(log.leaves).toEqual([]);

    const failing = createMatchCameraSession({
      join: async () => ({
        joined: true,
        videoId: "v",
        streamId: "s",
        byline: "",
      }),
      leave: async () => {
        throw new Error("offline");
      },
      newKey: () => "k",
      now: () => new Date("2026-12-05T17:00:00.000Z"),
      save: () => undefined,
    });
    await failing.join({ matchId: MATCH, title: "Court 1" });
    expect(() => failing.leave()).not.toThrow();
    expect(failing.current()).toBeUndefined();
  });

  it("a refusal or a failure leaves this phone off the match and never throws", async () => {
    const refused = harness(() => ({
      joined: false,
      message: "That code is no longer valid.",
    }));
    const outcome = await refused.session.join({
      matchId: MATCH,
      title: "Court 1",
      joinToken: "old",
    });
    expect(outcome).toEqual({
      kind: "refused",
      message: "That code is no longer valid.",
    });
    expect(refused.session.current()).toBeUndefined();
    expect(refused.session.take(MATCH)).toBeUndefined();

    const failed = harness(() => new Error("offline"));
    expect(
      await failed.session.join({ matchId: MATCH, title: "Court 1" }),
    ).toEqual({ kind: "failed" });
  });

  it("gives back a reservation that arrives after the recording was already queued", async () => {
    let answerJoin: (() => void) | undefined;
    const leaves: string[] = [];
    const session = createMatchCameraSession({
      join: () =>
        new Promise((resolve) => {
          answerJoin = () =>
            resolve({
              joined: true,
              videoId: "late-video",
              streamId: "late-stream",
              byline: "",
            });
        }),
      leave: async ({ videoId }) => {
        leaves.push(videoId);
      },
      newKey: () => "k",
      now: () => new Date("2026-12-05T17:00:00.000Z"),
      save: () => undefined,
    });
    // Recording starts with no signal; the join is still on its way.
    const joining = session.join({ matchId: MATCH, title: "Court 1" });
    // The recording is queued for upload before the answer arrives.
    expect(session.take(MATCH)).toBeUndefined();
    answerJoin?.();
    expect(await joining).toEqual({ kind: "failed" });
    expect(leaves).toEqual(["late-video"]);
    expect(session.current()).toBeUndefined();
  });

  it("forgets a reservation from a recording that is long over", async () => {
    const { session, advanceHours, log } = harness();
    await session.join({ matchId: MATCH, title: "Court 1" });
    advanceHours(13);
    expect(session.current()).toBeUndefined();
    expect(session.take(MATCH)).toBeUndefined();
    expect(log.leaves).toEqual([]);
  });

  it("picks a stored reservation back up after a restart, if it is recent", async () => {
    const now = new Date("2026-12-05T18:00:00.000Z");
    const stored = JSON.stringify({
      matchId: MATCH,
      videoId: "video-11",
      streamId: "stream-11",
      byline: "Second camera",
      joinedAt: "2026-12-05T17:00:00.000Z",
    });
    expect(parseStoredMatchCamera(stored, now)?.videoId).toBe("video-11");
    expect(
      parseStoredMatchCamera(stored, new Date("2026-12-06T09:00:00.000Z")),
    ).toBeUndefined();
    expect(parseStoredMatchCamera("{not json", now)).toBeUndefined();
    expect(parseStoredMatchCamera('{"matchId":1}', now)).toBeUndefined();
    expect(parseStoredMatchCamera(null, now)).toBeUndefined();

    const { session } = harness();
    session.restore(parseStoredMatchCamera(stored, now));
    expect(session.take(MATCH)).toBe("video-11");
  });
});

describe("what the person is told", () => {
  const camera: MatchCamera = {
    matchId: MATCH,
    videoId: "v",
    streamId: "s",
    byline: "Second camera, invited by Mara L.",
    joinedAt: "2026-12-05T17:00:00.000Z",
  };

  it("an invited camera hears that it joined, and by whom", () => {
    expect(cameraJoinNotice({ kind: "joined", camera }, true)).toContain(
      "invited by Mara L.",
    );
  });

  it("a refusal says why and that recording still works", () => {
    const notice = cameraJoinNotice(
      { kind: "refused", message: "That code is no longer valid." },
      true,
    );
    expect(notice).toContain("That code is no longer valid.");
    expect(notice).toContain("saved to your own Film");
    expect(cameraJoinNotice({ kind: "failed" }, true)).toContain(
      "saved to your own Film",
    );
  });

  it("the phone that started filming on its own is told nothing", () => {
    expect(cameraJoinNotice({ kind: "joined", camera }, false)).toBeUndefined();
    expect(
      cameraJoinNotice({ kind: "refused", message: "Premium" }, false),
    ).toBeUndefined();
  });
});

describe("the code the first phone shows", () => {
  it("is live only until it expires", () => {
    const code = {
      kind: "ready" as const,
      token: "t",
      expiresAt: "2026-12-05T17:15:00.000Z",
    };
    expect(cameraCodeIsLive(code, new Date("2026-12-05T17:14:59.000Z"))).toBe(
      true,
    );
    expect(cameraCodeIsLive(code, new Date("2026-12-05T17:15:00.000Z"))).toBe(
      false,
    );
    expect(cameraCodeIsLive({ kind: "none" }, new Date())).toBe(false);
  });
});

describe("telling the match this camera is still filming", () => {
  function clock() {
    let tick: (() => void) | undefined;
    let cancelled = 0;
    return {
      every: (run: () => void, ms: number) => {
        expect(ms).toBe(60_000);
        tick = run;
        return "timer";
      },
      cancel: () => {
        cancelled += 1;
        tick = undefined;
      },
      minute: async () => {
        tick?.();
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
      },
      cancelled: () => cancelled,
      running: () => tick !== undefined,
    };
  }

  it("checks in every minute while the camera is live", async () => {
    const time = clock();
    const touched: string[] = [];
    startCameraCheckIn("video-1", {
      touch: async ({ videoId }) => {
        touched.push(videoId);
        return { touched: true, status: "live" };
      },
      every: time.every,
      cancel: time.cancel,
    });
    expect(touched).toEqual([]);
    await time.minute();
    await time.minute();
    expect(touched).toEqual(["video-1", "video-1"]);
    expect(time.running()).toBe(true);
  });

  it("stops by itself once the match says the angle is no longer live", async () => {
    const time = clock();
    const gone: string[] = [];
    let calls = 0;
    startCameraCheckIn("video-1", {
      touch: async () => {
        calls += 1;
        return { touched: false, status: "ended" };
      },
      every: time.every,
      cancel: time.cancel,
      onGone: (status) => gone.push(status),
    });
    await time.minute();
    await time.minute();
    expect(calls).toBe(1);
    expect(gone).toEqual(["ended"]);
    expect(time.running()).toBe(false);
  });

  it("keeps checking in after the match noticed a quiet spell, so the camera comes back", async () => {
    const time = clock();
    const gone: string[] = [];
    const answers = [
      { touched: false, status: "lost-signal" },
      { touched: true, status: "live" },
      { touched: false, status: "removed" },
    ];
    let calls = 0;
    startCameraCheckIn("video-1", {
      touch: async () => answers[calls++]!,
      every: time.every,
      cancel: time.cancel,
      onGone: (status) => gone.push(status),
    });
    await time.minute();
    expect(time.running()).toBe(true);
    await time.minute();
    expect(time.running()).toBe(true);
    await time.minute();
    expect(calls).toBe(3);
    expect(gone).toEqual(["removed"]);
    expect(time.running()).toBe(false);
  });

  it("keeps trying after a failed call, and never throws", async () => {
    const time = clock();
    let calls = 0;
    startCameraCheckIn("video-1", {
      touch: async () => {
        calls += 1;
        if (calls === 1) throw new Error("no signal");
        return { touched: true, status: "live" };
      },
      every: time.every,
      cancel: time.cancel,
    });
    await time.minute();
    await time.minute();
    expect(calls).toBe(2);
    expect(time.running()).toBe(true);
  });

  it("does not pile up calls when one is slow, and stops when told", async () => {
    const time = clock();
    let calls = 0;
    const stop = startCameraCheckIn("video-1", {
      touch: () => {
        calls += 1;
        return new Promise(() => undefined);
      },
      every: time.every,
      cancel: time.cancel,
    });
    await time.minute();
    await time.minute();
    expect(calls).toBe(1);
    stop();
    stop();
    expect(time.cancelled()).toBe(1);
  });

  it("runs from joining a match until the recording is queued, and not for a restored reservation", async () => {
    const running = new Set<string>();
    const deps = {
      join: async () => ({
        joined: true as const,
        videoId: "video-1",
        streamId: "stream-1",
        byline: "",
      }),
      leave: async () => undefined,
      newKey: () => "k",
      now: () => new Date("2026-12-05T17:00:00.000Z"),
      save: () => undefined,
      checkIn: (videoId: string) => {
        running.add(videoId);
        return () => running.delete(videoId);
      },
    };
    const session = createMatchCameraSession(deps);
    await session.join({ matchId: MATCH, title: "Court 1" });
    expect([...running]).toEqual(["video-1"]);
    session.take(MATCH);
    expect([...running]).toEqual([]);

    await session.join({ matchId: MATCH, title: "Court 1" });
    session.leave();
    expect([...running]).toEqual([]);

    const restarted = createMatchCameraSession(deps);
    restarted.restore({
      matchId: MATCH,
      videoId: "video-9",
      streamId: "stream-9",
      byline: "",
      joinedAt: "2026-12-05T16:30:00.000Z",
    });
    expect([...running]).toEqual([]);
    expect(restarted.take(MATCH)).toBe("video-9");
  });
});
