/**
 * The Higgsfield API client (https://docs.higgsfield.ai). Server-side only.
 *
 * - Auth: `Authorization: Key <api key>`, the key exactly as copied from the
 *   console. There is no workspace id.
 * - Submit: `POST <api>/<model endpoint>` returns a `request_id`.
 * - Poll: `GET <api>/requests/<id>/status` until `completed`, `failed`,
 *   `nsfw` or `canceled`; a completed request carries `images[].url` or
 *   `video.url`.
 * - Cancel: `POST <api>/requests/<id>/cancel`, only while still queued.
 * - References: `POST <api>/files/generate-upload-url`, PUT the bytes to the
 *   signed URL with the returned headers (never the API key), then use the
 *   `public_url`.
 *
 * Settings come only from services/platform-secrets/video-service.ts. No
 * credential or signed upload URL is ever logged or returned.
 */
import { randomUUID } from "node:crypto";
import {
  resolveVideoServiceSettings,
  type VideoServiceChecker,
  type VideoServiceModel,
} from "./services/platform-secrets/video-service";

const MAX_REFERENCE_BYTES = 20 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 30_000;

/** The image model for frames, cutouts, posters, logos and covers. */
export const HIGGSFIELD_IMAGE_MODEL = "marketing-studio/image/flare";

export class HiggsfieldError extends Error {
  constructor(
    readonly code:
      | "NOT_CONFIGURED"
      | "SOURCE_IMAGE_INVALID"
      | "SOURCE_IMAGE_TOO_LARGE"
      | "PROVIDER_REQUEST_FAILED"
      | "PROVIDER_RESPONSE_INVALID",
    message: string,
  ) {
    super(message);
  }
}

type HiggsfieldConfig = {
  readonly apiUrl: string;
  readonly apiKey: string;
};

/** One generation request, as Duna reads it. */
export type HiggsfieldJob = {
  /** The service's `request_id`. */
  readonly id: string;
  /** `queued`, `in_progress`, `completed`, `failed`, `nsfw` or `canceled`. */
  readonly status: string;
  /** The first image's URL, or the video's. */
  readonly resultUrl?: string;
  readonly failureReason?: string;
};

/** Is a key saved in Duna Admin, or set on the server? */
export async function isHiggsfieldConfigured(): Promise<boolean> {
  return Boolean(await resolveVideoServiceSettings());
}

async function requireConfig(): Promise<HiggsfieldConfig> {
  const value = await resolveVideoServiceSettings();
  if (!value) {
    throw new HiggsfieldError(
      "NOT_CONFIGURED",
      "Higgsfield generation is not configured for this environment.",
    );
  }
  return value;
}

const authorization = (apiKey: string) => `Key ${apiKey}`;

/**
 * One read-only call that shows whether the service refuses a key: it asks
 * for the status of a request that does not exist. Nothing is created and
 * nothing is charged.
 *
 * - 401: the service refused the key (documented).
 * - Any other answer below 500 (in practice 404, "no such request"): it
 *   did not refuse it.
 * - No answer, a time-out, 429 or a 5xx: nothing can be said.
 */
export const checkHiggsfieldCredentials: VideoServiceChecker = async (
  credentials,
) => {
  try {
    const response = await fetch(
      `${credentials.apiUrl}/requests/00000000-0000-4000-8000-000000000000/status`,
      {
        method: "GET",
        headers: { Authorization: authorization(credentials.apiKey) },
        // The key goes to the service's own address and nowhere else.
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      },
    );
    await response.body?.cancel().catch(() => undefined);
    if (response.status === 401) return "rejected";
    if (response.status === 429 || response.status >= 500) return "unreachable";
    return "accepted";
  } catch {
    return "unreachable";
  }
};

function detailOf(value: unknown): string | undefined {
  if (!value || typeof value !== "object" || !("detail" in value)) return;
  const detail = (value as { detail: unknown }).detail;
  if (typeof detail === "string") return detail.slice(0, 300);
  if (Array.isArray(detail)) {
    const first = detail[0] as { msg?: unknown } | undefined;
    if (typeof first?.msg === "string") return first.msg.slice(0, 300);
  }
  return undefined;
}

async function providerRequest<T>(input: {
  readonly path: string;
  readonly method: "GET" | "POST";
  readonly body?: unknown;
  readonly idempotencyKey?: string;
  /** Statuses that are an answer, not a failure. */
  readonly accept?: readonly number[];
}): Promise<{ readonly status: number; readonly value: T | undefined }> {
  const config = await requireConfig();
  let response: Response;
  try {
    response = await fetch(`${config.apiUrl}${input.path}`, {
      method: input.method,
      headers: {
        Authorization: authorization(config.apiKey),
        ...(input.body ? { "Content-Type": "application/json" } : {}),
        ...(input.idempotencyKey
          ? { "Idempotency-Key": input.idempotencyKey }
          : {}),
      },
      ...(input.body ? { body: JSON.stringify(input.body) } : {}),
      redirect: "error",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new HiggsfieldError(
      "PROVIDER_REQUEST_FAILED",
      "Higgsfield did not answer. Try again in a minute.",
    );
  }
  const text = await response.text();
  let value: unknown;
  try {
    value = text ? JSON.parse(text) : undefined;
  } catch {
    value = undefined;
  }
  if (!response.ok && !input.accept?.includes(response.status)) {
    const providerMessage = detailOf(value);
    throw new HiggsfieldError(
      "PROVIDER_REQUEST_FAILED",
      response.status === 401
        ? "Higgsfield refused the saved API key. Replace it in Duna Admin › Video service."
        : providerMessage
          ? `Higgsfield could not complete this request: ${providerMessage}`
          : `Higgsfield could not complete this request (HTTP ${response.status}).`,
    );
  }
  return { status: response.status, value: value as T | undefined };
}

function jobOf(value: unknown): HiggsfieldJob {
  const record =
    value && typeof value === "object"
      ? (value as Record<string, unknown>)
      : {};
  const id =
    typeof record.request_id === "string" ? record.request_id : undefined;
  const status = typeof record.status === "string" ? record.status : undefined;
  if (!id || !status) {
    throw new HiggsfieldError(
      "PROVIDER_RESPONSE_INVALID",
      "Higgsfield returned an incomplete generation request.",
    );
  }
  const url = (media: unknown) =>
    media &&
    typeof media === "object" &&
    typeof (media as { url?: unknown }).url === "string"
      ? (media as { url: string }).url
      : undefined;
  const images = Array.isArray(record.images) ? record.images : [];
  return {
    id,
    status,
    resultUrl: url(images[0]) ?? url(record.video),
    failureReason:
      typeof record.error === "string"
        ? record.error
        : status === "nsfw"
          ? "The content check refused this request."
          : undefined,
  };
}

/** Submits one generation. The same idempotency key never makes two. */
async function submit(
  endpoint: string,
  body: Record<string, unknown>,
  idempotencyKey: string,
): Promise<HiggsfieldJob> {
  const { value } = await providerRequest<unknown>({
    path: `/${endpoint}`,
    method: "POST",
    idempotencyKey,
    body,
  });
  return jobOf(value);
}

function imageContentType(value: string | null): string {
  const type = value?.split(";", 1)[0]?.trim().toLowerCase();
  if (
    type === "image/jpeg" ||
    type === "image/png" ||
    type === "image/webp" ||
    type === "image/gif"
  ) {
    return type;
  }
  throw new HiggsfieldError(
    "SOURCE_IMAGE_INVALID",
    "A supplied artwork reference was not a supported image (JPEG, PNG, WebP or GIF).",
  );
}

/**
 * Copies one reference image to the service's storage and returns the
 * public URL models accept. The signed upload URL is used once and never
 * kept or logged; the API key never goes to it.
 */
export async function uploadHiggsfieldReference(
  sourceUrl: string,
): Promise<string> {
  const source = await fetch(sourceUrl, {
    redirect: "follow",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!source.ok) {
    throw new HiggsfieldError(
      "SOURCE_IMAGE_INVALID",
      "Duna could not retrieve one of the supplied artwork references.",
    );
  }
  const contentType = imageContentType(source.headers.get("content-type"));
  const declaredLength = Number(source.headers.get("content-length") ?? 0);
  if (declaredLength > MAX_REFERENCE_BYTES) {
    throw new HiggsfieldError(
      "SOURCE_IMAGE_TOO_LARGE",
      "Each artwork reference must be smaller than 20 MB.",
    );
  }
  const bytes = new Uint8Array(await source.arrayBuffer());
  if (bytes.byteLength === 0) {
    throw new HiggsfieldError(
      "SOURCE_IMAGE_INVALID",
      "One of the artwork references was empty.",
    );
  }
  if (bytes.byteLength > MAX_REFERENCE_BYTES) {
    throw new HiggsfieldError(
      "SOURCE_IMAGE_TOO_LARGE",
      "Each artwork reference must be smaller than 20 MB.",
    );
  }
  const { value: slot } = await providerRequest<{
    readonly upload_url?: unknown;
    readonly upload_headers?: unknown;
    readonly public_url?: unknown;
  }>({
    path: "/files/generate-upload-url",
    method: "POST",
    body: { content_type: contentType },
  });
  if (
    !slot ||
    typeof slot.upload_url !== "string" ||
    typeof slot.public_url !== "string"
  ) {
    throw new HiggsfieldError(
      "PROVIDER_RESPONSE_INVALID",
      "Higgsfield did not return an image-upload slot.",
    );
  }
  const headers: Record<string, string> = { "Content-Type": contentType };
  if (slot.upload_headers && typeof slot.upload_headers === "object") {
    for (const [name, value] of Object.entries(slot.upload_headers)) {
      if (typeof value === "string") headers[name] = value;
    }
  }
  const upload = await fetch(slot.upload_url, {
    method: "PUT",
    headers,
    body: bytes,
    credentials: "omit",
    signal: AbortSignal.timeout(60_000),
  });
  if (!upload.ok) {
    throw new HiggsfieldError(
      "PROVIDER_REQUEST_FAILED",
      "Higgsfield could not receive an artwork reference.",
    );
  }
  return slot.public_url;
}

/** Starts one image, from a prompt and up to 16 public reference URLs. */
export async function createHiggsfieldImage(input: {
  readonly prompt: string;
  readonly referenceUrls: readonly string[];
  readonly aspectRatio: "1:1" | "4:3" | "16:9";
  readonly resolution: "1k" | "2k";
  readonly quality?: "low" | "medium" | "high";
  readonly idempotencyKey?: string;
}): Promise<HiggsfieldJob> {
  return submit(
    HIGGSFIELD_IMAGE_MODEL,
    {
      prompt: input.prompt.slice(0, 5_000),
      ...(input.referenceUrls.length
        ? { image_urls: input.referenceUrls.slice(0, 16) }
        : {}),
      aspect_ratio: input.aspectRatio,
      resolution: input.resolution,
      quality: input.quality ?? "high",
      enhance_prompt: false,
    },
    input.idempotencyKey ?? randomUUID(),
  );
}

/**
 * Starts a video from a start frame. Passing the same image as the end
 * frame makes the result a loop. Each supported model's documented input
 * is used; no sound.
 */
export async function createHiggsfieldVideo(input: {
  readonly model: VideoServiceModel;
  readonly prompt: string;
  readonly startImageUrl: string;
  /** The same URL as `startImageUrl` for a seamless loop. */
  readonly endImageUrl?: string;
  readonly durationSeconds: number;
  readonly resolution: "480p" | "720p";
  readonly idempotencyKey?: string;
}): Promise<HiggsfieldJob> {
  const prompt = input.prompt.trim() || undefined;
  const idempotencyKey = input.idempotencyKey ?? randomUUID();
  if (input.model === "kling-video/o3/first-last-frame") {
    return submit(
      input.model,
      {
        ...(prompt ? { prompt: prompt.slice(0, 2_500) } : {}),
        first_frame_url: input.startImageUrl,
        ...(input.endImageUrl ? { last_frame_url: input.endImageUrl } : {}),
        duration: Math.min(15, Math.max(3, input.durationSeconds)),
        sound: "off",
      },
      idempotencyKey,
    );
  }
  return submit(
    input.model,
    {
      ...(prompt ? { prompt } : {}),
      image_url: input.startImageUrl,
      ...(input.endImageUrl ? { end_image_url: input.endImageUrl } : {}),
      duration: Math.min(15, Math.max(4, input.durationSeconds)),
      resolution: input.resolution,
      generate_audio: false,
    },
    idempotencyKey,
  );
}

export async function getHiggsfieldJob(id: string): Promise<HiggsfieldJob> {
  const { value } = await providerRequest<unknown>({
    path: `/requests/${encodeURIComponent(id)}/status`,
    method: "GET",
  });
  return jobOf(value);
}

/**
 * Asks the service to cancel a request. True when it was cancelled; false
 * when it had already started (the service then finishes it).
 */
export async function cancelHiggsfieldJob(id: string): Promise<boolean> {
  const { status } = await providerRequest<unknown>({
    path: `/requests/${encodeURIComponent(id)}/cancel`,
    method: "POST",
    accept: [400],
  });
  return status !== 400;
}

export function isHiggsfieldTerminal(status: string): boolean {
  return ["completed", "failed", "nsfw", "canceled", "cancelled"].includes(
    status.toLowerCase(),
  );
}

/**
 * Waits for one request with the documented backoff (2 s rising to 10 s).
 * On timeout it asks the service to cancel, so nothing keeps running
 * unseen, and returns the last state.
 */
export async function waitForHiggsfieldJob(
  id: string,
  timeoutMs: number,
): Promise<HiggsfieldJob> {
  const deadline = Date.now() + timeoutMs;
  let delay = 2_000;
  for (;;) {
    await new Promise((resolve) =>
      setTimeout(resolve, delay + Math.random() * 500),
    );
    const job = await getHiggsfieldJob(id);
    if (isHiggsfieldTerminal(job.status)) return job;
    if (Date.now() + delay > deadline) {
      await cancelHiggsfieldJob(id).catch(() => false);
      return job;
    }
    delay = Math.min(delay * 1.5, 10_000);
  }
}
