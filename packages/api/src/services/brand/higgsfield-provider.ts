/**
 * The real maker of card backgrounds. Two steps, because a loop needs the
 * same picture at both ends: (1) an image job paints the opening frame from
 * Duna's direction and the club's references; (2) a video job animates from
 * that frame back to that frame. The opening frame is therefore exactly the
 * loop's poster.
 *
 * Settings are read only through `providerStatus("imageGeneration")` and the
 * provider module; nothing here reads, prints or logs a credential. Every
 * outbound call goes through `withProviderCall` (ids and timings only).
 */
import {
  createHiggsfieldImage,
  createHiggsfieldVideo,
  getHiggsfieldJob,
  HiggsfieldError,
  uploadHiggsfieldReference,
  type HiggsfieldJob,
} from "../../higgsfield";
import { withProviderCall } from "../../observability";
import { LOGO_IMPROVE_DIRECTION } from "./direction";
import { brandLimits } from "./limits";
import type { LogoImprover } from "./logo";
import type {
  BackgroundStatus,
  CardBackgroundProvider,
  ProviderFile,
  ProviderRef,
} from "./video-provider";

const DEFAULT_VIDEO_MODEL = "seedance1_5";

/** The video model: a name, not a secret. Falls back when unset or malformed. */
function videoModel(): string {
  const chosen = process.env.HIGGSFIELD_CARD_VIDEO_MODEL?.trim() ?? "";
  return /^[a-z0-9_]{2,48}$/.test(chosen) ? chosen : DEFAULT_VIDEO_MODEL;
}

const done = (job: HiggsfieldJob) => job.status.toLowerCase() === "completed";
const failed = (job: HiggsfieldJob) =>
  ["failed", "cancelled", "canceled", "nsfw"].includes(
    job.status.toLowerCase(),
  );

function failureOf(job: HiggsfieldJob): BackgroundStatus {
  const words = `${job.status} ${job.failureReason ?? ""}`.toLowerCase();
  return {
    state: "failed",
    failure: /nsfw|safety|moderat|policy|content/.test(words)
      ? "refused-by-content-check"
      : "service-failed",
  };
}

async function download(url: string, maxBytes: number): Promise<ProviderFile> {
  const response = await fetch(url, {
    redirect: "follow",
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok)
    throw new HiggsfieldError(
      "PROVIDER_REQUEST_FAILED",
      "The finished file could not be fetched.",
    );
  if (Number(response.headers.get("content-length") ?? 0) > maxBytes)
    throw new HiggsfieldError(
      "PROVIDER_RESPONSE_INVALID",
      "The finished file is too large.",
    );
  return {
    bytes: new Uint8Array(await response.arrayBuffer()),
    contentType: response.headers.get("content-type")?.split(";")[0]?.trim(),
  };
}

export function createHiggsfieldCardBackgroundProvider(): CardBackgroundProvider {
  return {
    key: "higgsfield",

    async generateLoopingBackground(request) {
      const referenceIds = await withProviderCall(
        "imageGeneration",
        "cardBackground.references",
        () =>
          Promise.all(
            request.referenceUrls.map((url) => uploadHiggsfieldReference(url)),
          ),
      );
      const frame = await withProviderCall(
        "imageGeneration",
        "cardBackground.frame",
        () =>
          createHiggsfieldImage({
            jobType: "nano_banana_pro",
            prompt: request.composed.prompt,
            imageReferenceIds: referenceIds,
            aspectRatio: "16:9",
            resolution: "1k",
            idempotencyKey: `${request.idempotencyKey}-frame`,
          }),
      );
      return {
        ref: {
          stage: "frame",
          frameJobId: frame.id,
          prompt: request.composed.prompt,
          idempotencyKey: request.idempotencyKey,
        },
      };
    },

    async status(ref): Promise<BackgroundStatus> {
      if (ref.stage === "frame") {
        const frame = await withProviderCall(
          "imageGeneration",
          "cardBackground.frameStatus",
          () => getHiggsfieldJob(String(ref.frameJobId)),
        );
        if (failed(frame)) return failureOf(frame);
        if (!done(frame)) return { state: "making", ref };
        if (!frame.resultUrl)
          return { state: "failed", failure: "result-invalid" };
        const frameUrl = frame.resultUrl;
        // Asking for the loop is the one step that is not a poll. If the
        // service refuses it, say so now instead of waiting out the clock
        // (the request is not counted and the person can try again).
        let video: HiggsfieldJob;
        try {
          video = await withProviderCall(
            "imageGeneration",
            "cardBackground.loop",
            async () => {
              const frameId = await uploadHiggsfieldReference(frameUrl);
              return createHiggsfieldVideo({
                jobType: videoModel(),
                prompt: String(ref.prompt),
                startImageId: frameId,
                endImageId: frameId,
                aspectRatio: "16:9",
                durationSeconds: brandLimits.loopSeconds,
                resolution: "720p",
                idempotencyKey: `${String(ref.idempotencyKey)}-loop`,
              });
            },
          );
        } catch (error) {
          if (error instanceof HiggsfieldError)
            return { state: "failed", failure: "service-failed" };
          throw error;
        }
        return {
          state: "making",
          ref: { stage: "loop", videoJobId: video.id, frameUrl },
        };
      }
      const video = await withProviderCall(
        "imageGeneration",
        "cardBackground.loopStatus",
        () => getHiggsfieldJob(String(ref.videoJobId)),
      );
      if (failed(video)) return failureOf(video);
      if (!done(video)) return { state: "making", ref };
      if (!video.resultUrl)
        return { state: "failed", failure: "result-invalid" };
      return { state: "ready", ref: { ...ref, loopUrl: video.resultUrl } };
    },

    async fetchResult(ref: ProviderRef) {
      return withProviderCall(
        "imageGeneration",
        "cardBackground.fetchResult",
        async () => ({
          loop: await download(String(ref.loopUrl), brandLimits.loopMaxBytes),
          poster: await download(
            String(ref.frameUrl),
            brandLimits.posterMaxBytes,
          ),
        }),
      );
    },
  };
}

/**
 * "Improve it" for a logo: asks the image service for a cleaner copy
 * (background removed, more pixels) and waits up to about two minutes. The
 * result is only ever shown beside the original for the person to accept
 * or reject.
 */
export function createHiggsfieldLogoImprover(): LogoImprover {
  return {
    improve: ({ sourceUrl }) =>
      withProviderCall("imageGeneration", "logo.improve", async () => {
        const reference = await uploadHiggsfieldReference(sourceUrl);
        const job = await createHiggsfieldImage({
          jobType: "nano_banana_pro",
          prompt: LOGO_IMPROVE_DIRECTION,
          imageReferenceIds: [reference],
          aspectRatio: "1:1",
          resolution: "2k",
        });
        for (let attempt = 0; attempt < 48; attempt += 1) {
          await new Promise((resolve) => setTimeout(resolve, 2_500));
          const current = await getHiggsfieldJob(job.id);
          if (done(current) && current.resultUrl)
            return download(
              current.resultUrl,
              brandLimits.inspirationImageMaxBytes,
            );
          if (failed(current)) break;
        }
        throw new HiggsfieldError(
          "PROVIDER_REQUEST_FAILED",
          "The improved logo was not finished.",
        );
      }),
  };
}
