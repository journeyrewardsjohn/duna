/**
 * Makes one short video with Higgsfield's official SDK and prints its URL.
 * Every run is a billed generation.
 *
 *   1. Put HF_CREDENTIALS=key-id:key-secret in `.env.local` at the root of
 *      the repository (git-ignored). Never commit or paste the key.
 *   2. pnpm --filter @duna/api example:higgsfield
 *
 * The app itself doesn't use this file: it calls Higgsfield through
 * ../../src/higgsfield.ts, with the key saved in Duna Admin.
 */
import { randomUUID } from "node:crypto";
import { createHiggsfieldClient } from "@higgsfield/client/v2";

const API_URL = "https://api.higgsfield.ai";
const MODEL = "bytedance/seedance-2.5/text-to-video";
const MAX_WAIT_MS = 15 * 60_000;

const credentials = process.env.HF_CREDENTIALS?.trim();

type RequestStatus = {
  readonly status: string;
  readonly video?: { readonly url: string };
};

async function readStatus(requestId: string): Promise<RequestStatus> {
  const response = await fetch(
    `${API_URL}/requests/${encodeURIComponent(requestId)}/status`,
    {
      headers: { Authorization: `Key ${credentials}` },
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
    },
  );
  if (!response.ok) throw new Error(`Status check: HTTP ${response.status}.`);
  return (await response.json()) as RequestStatus;
}

/**
 * Waits here rather than with the SDK's `withPolling`, which (0.2.6) doesn't
 * stop on `canceled` and doesn't give back the request id on a time-out.
 */
async function waitForVideo(requestId: string): Promise<RequestStatus> {
  const deadline = Date.now() + MAX_WAIT_MS;
  let delay = 2_000;
  let misses = 0;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, delay));
    delay = Math.min(delay * 1.5, 10_000);
    try {
      const current = await readStatus(requestId);
      misses = 0;
      if (current.status !== "queued" && current.status !== "in_progress") {
        return current;
      }
    } catch (error) {
      if (++misses >= 5) throw error;
    }
  }
  throw new Error(
    `No result after ${MAX_WAIT_MS / 60_000} minutes. The request may still finish.`,
  );
}

async function main(): Promise<void> {
  if (!credentials) {
    throw new Error(
      "HF_CREDENTIALS is not set. Add it to .env.local as key-id:key-secret.",
    );
  }
  const client = createHiggsfieldClient({
    credentials,
    baseURL: API_URL,
    // The SDK repeats a submit after a network error: with one key per run,
    // a repeat never makes (or bills) a second video.
    headers: { "Idempotency-Key": randomUUID() },
  });
  const request = await client.subscribe(MODEL, {
    input: {
      prompt: "A cinematic scene at sunset",
      duration: 5,
      resolution: "720p",
      aspect_ratio: "16:9",
    },
    withPolling: false,
  });
  if (!request.request_id) throw new Error("Higgsfield gave no request id.");
  console.log(`Request ${request.request_id} was accepted. Waiting…`);

  const result = await waitForVideo(request.request_id);
  switch (result.status) {
    case "completed":
      if (!result.video?.url) {
        throw new Error("The request completed without a video URL.");
      }
      console.log(result.video.url);
      return;
    case "nsfw":
      throw new Error("The content check refused this request. No video.");
    case "canceled":
      throw new Error("The request was canceled. No video.");
    case "failed":
      throw new Error("The generation failed. No video.");
    default:
      throw new Error(`Unexpected status "${result.status}". No video.`);
  }
}

main().catch((error: unknown) => {
  // The message only: the SDK's error objects carry the request's headers.
  console.error(error instanceof Error ? error.message : "Unknown error.");
  process.exitCode = 1;
});
