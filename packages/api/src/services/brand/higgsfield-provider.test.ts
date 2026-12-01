/**
 * The real maker's two steps (opening frame, then a loop from that frame
 * back to that frame) with the provider module replaced: no network, no
 * credentials.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const provider = vi.hoisted(() => ({
  uploadHiggsfieldReference: vi.fn(),
  createHiggsfieldImage: vi.fn(),
  createHiggsfieldVideo: vi.fn(),
  getHiggsfieldJob: vi.fn(),
}));
vi.mock("../../higgsfield", () => ({
  ...provider,
  HiggsfieldError: class HiggsfieldError extends Error {},
}));

import { composeCardBackgroundRequest } from "./direction";
import { createHiggsfieldCardBackgroundProvider } from "./higgsfield-provider";
import { isCardBackgroundServiceConfigured } from "./video-provider";

const composed = composeCardBackgroundRequest({
  motionStyle: "sand-drift",
  colors: ["#102030"],
  referenceCount: 1,
  hasLogo: true,
});

beforeEach(() => {
  // No database here: the settings resolve from the server settings alone.
  vi.stubEnv("DATABASE_URL", "");
  provider.uploadHiggsfieldReference.mockImplementation(
    async (url: string) => `media:${url}`,
  );
  provider.createHiggsfieldImage.mockResolvedValue({
    id: "frame-1",
    status: "queued",
  });
  provider.createHiggsfieldVideo.mockResolvedValue({
    id: "video-1",
    status: "queued",
  });
});
afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("the card background maker", () => {
  it("is configured only when both settings hold a value", async () => {
    vi.stubEnv("HIGGSFIELD_API_TOKEN", "");
    vi.stubEnv("HIGGSFIELD_WORKSPACE_ID", "");
    expect(await isCardBackgroundServiceConfigured()).toBe(false);
    vi.stubEnv("HIGGSFIELD_API_TOKEN", "set");
    expect(await isCardBackgroundServiceConfigured()).toBe(false);
    vi.stubEnv("HIGGSFIELD_WORKSPACE_ID", "set");
    expect(await isCardBackgroundServiceConfigured()).toBe(true);
  });

  it("paints the opening frame, then loops from that frame back to it", async () => {
    const maker = createHiggsfieldCardBackgroundProvider();
    const { ref } = await maker.generateLoopingBackground({
      composed,
      referenceUrls: ["https://storage.duna.test/brand/logo.png"],
      idempotencyKey: "request-1",
    });
    expect(provider.createHiggsfieldImage).toHaveBeenCalledWith(
      expect.objectContaining({
        prompt: composed.prompt,
        aspectRatio: "16:9",
        imageReferenceIds: ["media:https://storage.duna.test/brand/logo.png"],
        idempotencyKey: "request-1-frame",
      }),
    );

    provider.getHiggsfieldJob.mockResolvedValueOnce({
      id: "frame-1",
      status: "in_progress",
    });
    expect(await maker.status(ref)).toEqual({ state: "making", ref });

    provider.getHiggsfieldJob.mockResolvedValueOnce({
      id: "frame-1",
      status: "completed",
      resultUrl: "https://maker.test/frame.png",
    });
    const looping = await maker.status(ref);
    expect(looping.state).toBe("making");
    expect(provider.createHiggsfieldVideo).toHaveBeenCalledWith({
      jobType: "seedance1_5",
      prompt: composed.prompt,
      startImageId: "media:https://maker.test/frame.png",
      endImageId: "media:https://maker.test/frame.png",
      aspectRatio: "16:9",
      durationSeconds: 4,
      resolution: "720p",
      idempotencyKey: "request-1-loop",
    });
    if (looping.state !== "making") return;

    provider.getHiggsfieldJob.mockResolvedValueOnce({
      id: "video-1",
      status: "completed",
      resultUrl: "https://maker.test/loop.mp4",
    });
    const ready = await maker.status(looping.ref);
    expect(ready).toMatchObject({ state: "ready" });
    if (ready.state !== "ready") return;

    const fetched = vi.fn(
      async (url: string) =>
        new Response(new TextEncoder().encode(url), {
          headers: {
            "content-type": url.endsWith("mp4") ? "video/mp4" : "image/png",
          },
        }),
    );
    vi.stubGlobal("fetch", fetched);
    const result = await maker.fetchResult(ready.ref);
    expect(new TextDecoder().decode(result.loop.bytes)).toBe(
      "https://maker.test/loop.mp4",
    );
    expect(new TextDecoder().decode(result.poster.bytes)).toBe(
      "https://maker.test/frame.png",
    );
  });

  it("names a refusal by the content check, and any other failure", async () => {
    const maker = createHiggsfieldCardBackgroundProvider();
    provider.getHiggsfieldJob.mockResolvedValueOnce({
      id: "frame-1",
      status: "nsfw",
    });
    expect(
      await maker.status({ stage: "frame", frameJobId: "frame-1" }),
    ).toEqual({
      state: "failed",
      failure: "refused-by-content-check",
    });
    provider.getHiggsfieldJob.mockResolvedValueOnce({
      id: "video-1",
      status: "failed",
      failureReason: "out of capacity",
    });
    expect(
      await maker.status({ stage: "loop", videoJobId: "video-1" }),
    ).toEqual({
      state: "failed",
      failure: "service-failed",
    });
  });

  it("fails at once, in plain terms, when the service refuses the loop job", async () => {
    const { HiggsfieldError } = await import("../../higgsfield");
    const maker = createHiggsfieldCardBackgroundProvider();
    provider.getHiggsfieldJob.mockResolvedValueOnce({
      id: "frame-1",
      status: "completed",
      resultUrl: "https://maker.test/frame.png",
    });
    provider.createHiggsfieldVideo.mockRejectedValueOnce(
      new (HiggsfieldError as new (...args: unknown[]) => Error)(
        "PROVIDER_REQUEST_FAILED",
        "HTTP 404",
      ),
    );
    expect(
      await maker.status({
        stage: "frame",
        frameJobId: "frame-1",
        prompt: "p",
        idempotencyKey: "k",
      }),
    ).toEqual({ state: "failed", failure: "service-failed" });
  });

  it("uses the named model only when it looks like a model name", async () => {
    vi.stubEnv("HIGGSFIELD_CARD_VIDEO_MODEL", "../../etc/passwd");
    const maker = createHiggsfieldCardBackgroundProvider();
    provider.getHiggsfieldJob.mockResolvedValue({
      id: "frame-1",
      status: "completed",
      resultUrl: "https://maker.test/frame.png",
    });
    await maker.status({
      stage: "frame",
      frameJobId: "frame-1",
      prompt: "p",
      idempotencyKey: "k",
    });
    expect(provider.createHiggsfieldVideo.mock.calls[0]?.[0].jobType).toBe(
      "seedance1_5",
    );
    vi.stubEnv("HIGGSFIELD_CARD_VIDEO_MODEL", "seedance_2_0");
    await maker.status({
      stage: "frame",
      frameJobId: "frame-1",
      prompt: "p",
      idempotencyKey: "k",
    });
    expect(provider.createHiggsfieldVideo.mock.calls[1]?.[0].jobType).toBe(
      "seedance_2_0",
    );
  });
});
