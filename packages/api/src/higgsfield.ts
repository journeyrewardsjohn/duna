import { randomUUID } from "node:crypto";
import {
  resolveVideoServiceSettings,
  type VideoServiceChecker,
} from "./services/platform-secrets/video-service";

const MAX_REFERENCE_BYTES = 20 * 1024 * 1024;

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
  readonly token: string;
  readonly workspaceId: string;
};

export type HiggsfieldJob = {
  readonly id: string;
  readonly status: string;
  readonly jobType: string;
  readonly resultUrl?: string;
  readonly minResultUrl?: string;
  readonly failureReason?: string;
};

/**
 * The token and workspace in use: what a Super Admin saved in Duna Admin,
 * else the server settings (services/platform-secrets/video-service.ts).
 */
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

/**
 * One read-only call that shows whether the service refuses a token and
 * workspace: it asks for a job that does not exist. Nothing is created,
 * nothing is charged and the answer's body is never read.
 *
 * - 401 or 403: the service refused the credentials.
 * - Any other answer below 500 (in practice "no such job"): it did not
 *   refuse them.
 * - No answer, a time-out, 429 or a 5xx: nothing can be said.
 *
 * Not yet exercised against the live service: if it answers a bad token
 * with something other than 401 / 403, correct this and say so on the page.
 */
export const checkHiggsfieldCredentials: VideoServiceChecker = async (
  credentials,
) => {
  try {
    const response = await fetch(
      `${credentials.apiUrl}/developer/v2alpha/jobs/00000000-0000-4000-8000-000000000000`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${credentials.token}`,
          "hf-workspace-id": credentials.workspaceId,
        },
        // The credentials go to the service's own address and nowhere else.
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      },
    );
    await response.body?.cancel().catch(() => undefined);
    if (response.status === 401 || response.status === 403) return "rejected";
    if (response.status === 429 || response.status >= 500) return "unreachable";
    return "accepted";
  } catch {
    return "unreachable";
  }
};

function camelizeJob(
  value: Record<string, unknown>,
  fallbackStatus?: string,
): HiggsfieldJob {
  const id = typeof value.id === "string" ? value.id : undefined;
  const status =
    typeof value.status === "string" ? value.status : fallbackStatus;
  const jobType =
    typeof value.job_type === "string" ? value.job_type : undefined;
  if (!id || !status || !jobType) {
    throw new HiggsfieldError(
      "PROVIDER_RESPONSE_INVALID",
      "Higgsfield returned an incomplete generation job.",
    );
  }
  return {
    id,
    status,
    jobType,
    resultUrl:
      typeof value.result_url === "string" ? value.result_url : undefined,
    minResultUrl:
      typeof value.min_result_url === "string"
        ? value.min_result_url
        : undefined,
    failureReason:
      typeof value.failure_reason === "string"
        ? value.failure_reason
        : typeof value.error === "string"
          ? value.error
          : undefined,
  };
}

async function providerRequest<T>(input: {
  readonly path: string;
  readonly method: "GET" | "POST";
  readonly body?: unknown;
  readonly idempotencyKey?: string;
}): Promise<T> {
  const config = await requireConfig();
  const response = await fetch(`${config.apiUrl}${input.path}`, {
    method: input.method,
    headers: {
      Authorization: `Bearer ${config.token}`,
      "hf-workspace-id": config.workspaceId,
      ...(input.body ? { "Content-Type": "application/json" } : {}),
      ...(input.idempotencyKey
        ? { "Idempotency-Key": input.idempotencyKey }
        : {}),
    },
    ...(input.body ? { body: JSON.stringify(input.body) } : {}),
  });
  const text = await response.text();
  let value: unknown;
  try {
    value = text ? JSON.parse(text) : undefined;
  } catch {
    value = undefined;
  }
  if (!response.ok) {
    const providerMessage =
      value && typeof value === "object" && "detail" in value
        ? String(value.detail)
        : undefined;
    throw new HiggsfieldError(
      "PROVIDER_REQUEST_FAILED",
      providerMessage
        ? `Higgsfield could not complete this request: ${providerMessage}`
        : `Higgsfield could not complete this request (HTTP ${response.status}).`,
    );
  }
  if (!value || typeof value !== "object") {
    throw new HiggsfieldError(
      "PROVIDER_RESPONSE_INVALID",
      "Higgsfield returned an unreadable response.",
    );
  }
  return value as T;
}

function imageContentType(value: string | null): string {
  const type = value?.split(";", 1)[0]?.trim().toLowerCase();
  if (
    type === "image/jpeg" ||
    type === "image/png" ||
    type === "image/webp" ||
    type === "image/avif"
  ) {
    return type;
  }
  throw new HiggsfieldError(
    "SOURCE_IMAGE_INVALID",
    "A supplied artwork reference was not a supported image.",
  );
}

export async function uploadHiggsfieldReference(
  sourceUrl: string,
): Promise<string> {
  const source = await fetch(sourceUrl, { redirect: "follow" });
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
  const slot = await providerRequest<{
    readonly id?: string;
    readonly upload_url?: string;
  }>({
    path: "/developer/v2alpha/media?type=image",
    method: "POST",
    idempotencyKey: randomUUID(),
  });
  if (!slot.id || !slot.upload_url) {
    throw new HiggsfieldError(
      "PROVIDER_RESPONSE_INVALID",
      "Higgsfield did not return an image-upload slot.",
    );
  }
  const upload = await fetch(slot.upload_url, {
    method: "PUT",
    headers: { "Content-Type": contentType },
    body: bytes,
  });
  if (!upload.ok) {
    throw new HiggsfieldError(
      "PROVIDER_REQUEST_FAILED",
      "Higgsfield could not receive an artwork reference.",
    );
  }
  await providerRequest<Record<string, unknown>>({
    path: `/developer/v2alpha/media/${encodeURIComponent(slot.id)}/confirm?type=image`,
    method: "POST",
    idempotencyKey: randomUUID(),
  });
  return slot.id;
}

export async function createHiggsfieldImage(input: {
  readonly jobType: "gpt_image_2" | "nano_banana_pro";
  readonly prompt: string;
  readonly imageReferenceIds: readonly string[];
  readonly aspectRatio: "1:1" | "4:3" | "16:9";
  readonly resolution: "1k" | "2k";
  readonly quality?: "low" | "medium" | "high";
  readonly idempotencyKey?: string;
}): Promise<HiggsfieldJob> {
  const job = await providerRequest<Record<string, unknown>>({
    path: `/developer/v2alpha/images/${input.jobType}/generations`,
    method: "POST",
    idempotencyKey: input.idempotencyKey ?? randomUUID(),
    body: {
      params: {
        prompt: input.prompt,
        aspect_ratio: input.aspectRatio,
        resolution: input.resolution,
        ...(input.quality ? { quality: input.quality } : {}),
        image_references: input.imageReferenceIds.map((id) => ({
          id,
          type: "media_input",
        })),
      },
    },
  });
  // The generation endpoint acknowledges accepted work with an id and job type;
  // detailed lifecycle state is returned by the jobs endpoint.
  return camelizeJob(job, "queued");
}

/**
 * Starts a video job from a start frame. Passing the same image as the end
 * frame makes the result a loop (the model returns to where it began).
 *
 * The path and parameter names follow the image call above and the
 * provider's command-line tool (`<job_type>`, `aspect_ratio`, `duration`,
 * `resolution`, start and end frame). They have not yet been exercised
 * against the live developer API from Duna: watch the first production run.
 */
export async function createHiggsfieldVideo(input: {
  readonly jobType: string;
  readonly prompt: string;
  readonly startImageId: string;
  /** The same id as `startImageId` for a seamless loop. */
  readonly endImageId?: string;
  readonly aspectRatio: "16:9" | "4:3" | "1:1";
  readonly durationSeconds: number;
  readonly resolution: "480p" | "720p";
  readonly idempotencyKey?: string;
}): Promise<HiggsfieldJob> {
  if (!/^[a-z0-9_]{2,48}$/.test(input.jobType)) {
    throw new HiggsfieldError(
      "PROVIDER_REQUEST_FAILED",
      "The video model name is not valid.",
    );
  }
  const reference = (id: string) => ({ id, type: "media_input" });
  const job = await providerRequest<Record<string, unknown>>({
    path: `/developer/v2alpha/videos/${input.jobType}/generations`,
    method: "POST",
    idempotencyKey: input.idempotencyKey ?? randomUUID(),
    body: {
      params: {
        prompt: input.prompt,
        aspect_ratio: input.aspectRatio,
        duration: input.durationSeconds,
        resolution: input.resolution,
        with_sound: false,
        start_image: reference(input.startImageId),
        ...(input.endImageId ? { end_image: reference(input.endImageId) } : {}),
      },
    },
  });
  return camelizeJob(job, "queued");
}

export async function getHiggsfieldJob(id: string): Promise<HiggsfieldJob> {
  const job = await providerRequest<Record<string, unknown>>({
    path: `/developer/v2alpha/jobs/${encodeURIComponent(id)}`,
    method: "GET",
  });
  return camelizeJob(job);
}

export function isHiggsfieldTerminal(status: string): boolean {
  return ["completed", "failed", "cancelled", "canceled"].includes(
    status.toLowerCase(),
  );
}
