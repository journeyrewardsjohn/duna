/**
 * The one seam between Duna and whatever makes a card background. Duna asks
 * for a looping background, asks how it is going, and fetches the finished
 * files; it then copies them into its own storage and never links to the
 * maker. Product copy never names the maker.
 *
 * Two implementations: the real one (./higgsfield-provider.ts) and the fake
 * below, which drives every test and the demo and makes no network call.
 */
import { isVideoServiceConfigured } from "../platform-secrets/video-service";
import type { ComposedCardBackgroundRequest } from "./direction";
import { encodePng } from "./png";

/** The maker's own handle on a piece of work. Opaque to Duna; stored as JSON. */
export type ProviderRef = Readonly<Record<string, unknown>>;

export interface LoopingBackgroundRequest {
  readonly composed: ComposedCardBackgroundRequest;
  /** Reference images (the club's logo first), by address in Duna's storage. */
  readonly referenceUrls: readonly string[];
  /** Stable for one request, so a retried call cannot start a second job. */
  readonly idempotencyKey: string;
}

/** Why a background could not be made; each has plain words for people. */
export type BackgroundFailure =
  "refused-by-content-check" | "service-failed" | "result-invalid";

export type BackgroundStatus =
  | { readonly state: "making"; readonly ref: ProviderRef }
  | { readonly state: "ready"; readonly ref: ProviderRef }
  | { readonly state: "failed"; readonly failure: BackgroundFailure };

export interface ProviderFile {
  readonly bytes: Uint8Array;
  /** As the maker declared it; Duna checks the bytes itself. */
  readonly contentType?: string;
}

export interface BackgroundResult {
  readonly loop: ProviderFile;
  /** The loop's first frame. */
  readonly poster: ProviderFile;
  /** A lighter still for reduced motion, when the maker has one. */
  readonly still?: ProviderFile;
}

export interface CardBackgroundProvider {
  /** Stored with the request; never shown to people. */
  readonly key: string;
  /** Starts the work and returns at once. */
  generateLoopingBackground(
    request: LoopingBackgroundRequest,
  ): Promise<{ readonly ref: ProviderRef }>;
  /** How the work is going. May return a new ref to store. */
  status(ref: ProviderRef): Promise<BackgroundStatus>;
  /** The finished files. Only called after `status` said ready. */
  fetchResult(ref: ProviderRef): Promise<BackgroundResult>;
}

// ------------------------------------------------------------------ the fake

/** A valid, tiny MP4 header: enough for Duna's own type check. Not playable. */
export const FAKE_LOOP_BYTES = Uint8Array.from([
  0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 2, 0, 0x69,
  0x73, 0x6f, 0x6d, 0x69, 0x73, 0x6f, 0x32,
]);

/** A small poster painted in code: a soft diagonal field in the given colour. */
export function fakePosterPng(color = "#1f6f78"): Uint8Array {
  const width = 96;
  const height = 60;
  const [r, g, b] = [1, 3, 5].map((at) =>
    Number.parseInt(color.slice(at, at + 2), 16),
  ) as [number, number, number];
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const light = 0.35 + 0.5 * ((x / width) * 0.7 + (1 - y / height) * 0.3);
      const at = (y * width + x) * 4;
      data[at] = Math.round(r * light);
      data[at + 1] = Math.round(g * light);
      data[at + 2] = Math.round(b * light);
      data[at + 3] = 255;
    }
  }
  return encodePng({ width, height, data });
}

export interface FakeProviderOptions {
  /** `status` answers "making" this many times before the outcome. */
  readonly makingPolls?: number;
  readonly outcome?: "ready" | BackgroundFailure;
  /** Overrides the files (to test Duna's own checks on a bad result). */
  readonly result?: Partial<BackgroundResult>;
}

/**
 * The fake maker. It records every request it was given (so a test can read
 * exactly what Duna would have sent) and walks queued → making → ready, or
 * to a failure, without a network.
 */
export function createFakeCardBackgroundProvider(
  options: FakeProviderOptions = {},
): CardBackgroundProvider & {
  readonly requests: LoopingBackgroundRequest[];
  readonly calls: string[];
} {
  const requests: LoopingBackgroundRequest[] = [];
  const calls: string[] = [];
  const polls = new Map<string, number>();
  return {
    key: "fake",
    requests,
    calls,
    async generateLoopingBackground(request) {
      calls.push("generateLoopingBackground");
      requests.push(request);
      const job = `fake-${request.idempotencyKey}`;
      polls.set(job, 0);
      return { ref: { job } };
    },
    async status(ref) {
      calls.push("status");
      const job = String(ref.job);
      const seen = (polls.get(job) ?? 0) + 1;
      polls.set(job, seen);
      if (seen <= (options.makingPolls ?? 1)) return { state: "making", ref };
      const outcome = options.outcome ?? "ready";
      return outcome === "ready"
        ? { state: "ready", ref: { ...ref, finished: true } }
        : { state: "failed", failure: outcome };
    },
    async fetchResult() {
      calls.push("fetchResult");
      return {
        loop: { bytes: FAKE_LOOP_BYTES, contentType: "video/mp4" },
        poster: { bytes: fakePosterPng(), contentType: "image/png" },
        ...options.result,
      };
    },
  };
}

/**
 * Is the video service set up here? What a Super Admin saved in Duna Admin
 * (Video service), else the server settings `HIGGSFIELD_API_TOKEN` and
 * `HIGGSFIELD_WORKSPACE_ID`; resolved in one place
 * (../platform-secrets/video-service.ts). Never returns a value.
 */
export function isCardBackgroundServiceConfigured(): Promise<boolean> {
  return isVideoServiceConfigured();
}
