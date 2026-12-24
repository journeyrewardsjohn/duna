"use server";

import type { BrandAsset, CardBackground } from "@duna/api";
import { addCardVideo, registerInspiration } from "@duna/api/brand";
import { consumeRateLimit } from "@duna/api/rate-limit";
import { log, report } from "@duna/observability";
import { revalidatePath } from "next/cache";
import {
  errorCode,
  isNotConfiguredAnswer,
} from "@/components/setup/setup-data";
import type { SetupResult } from "@/components/setup/setup-result";
import { getServerCaller, getServerContext } from "@/lib/api";
import { isPermissionDenied } from "@/lib/permission-denied";
import { refreshBrandStudio, type BrandStudioView } from "./brand-data";
import {
  demoDiscard,
  demoPublish,
  demoRequest,
  demoRestore,
  isDemoBrand,
} from "./brand-demo";
import { hostedBrandStorage } from "./brand-storage";
import { brandWriterFromContext } from "./brand-writer";

/**
 * The brand tools' changes. Each is a person's own action from Club setup ›
 * Identity, answers a result instead of throwing (so the screen can say
 * what happened with the reference support needs), and is checked again on
 * the server: only an owner or admin changes a brand. Logs carry ids and
 * outcomes, never a person's words or a file.
 */
const plainCodes = new Set([
  "BAD_REQUEST",
  "CONFLICT",
  "PRECONDITION_FAILED",
  "NOT_FOUND",
  "TOO_MANY_REQUESTS",
]);

async function run<T>(
  action: string,
  perform: () => Promise<T>,
): Promise<SetupResult<T>> {
  const { requestId } = await getServerContext();
  try {
    const data = await perform();
    revalidatePath("/setup", "layout");
    log.info("hq.brand.action_succeeded", { action });
    return { ok: true, data };
  } catch (error) {
    const code = errorCode(error);
    if (isPermissionDenied(error)) {
      log.info("hq.brand.action_denied", { action });
      return {
        ok: false,
        code: "denied",
        message:
          "Only an owner or admin of the club can change its brand. Nothing was changed.",
        reference: requestId,
      };
    }
    if (isNotConfiguredAnswer(error)) {
      return {
        ok: false,
        code: "not-configured",
        message: "Card backgrounds aren't set up yet. Nothing was changed.",
        reference: requestId,
      };
    }
    if (code && plainCodes.has(code) && error instanceof Error) {
      log.info("hq.brand.action_refused", { action, code });
      return {
        ok: false,
        code:
          code === "TOO_MANY_REQUESTS"
            ? "limit"
            : code === "CONFLICT"
              ? "conflict"
              : "invalid",
        message: error.message,
        reference: requestId,
      };
    }
    const reference = report(error, {
      event: "hq.brand.action_failed",
      tags: { action },
    });
    return {
      ok: false,
      code: "failed",
      message: "That didn't go through. Nothing was changed.",
      reference,
    };
  }
}

const key = (value: string) =>
  /^[0-9a-f-]{36}$/i.test(value) ? value : crypto.randomUUID();

export async function requestCardBackgroundAction(input: {
  readonly prompt?: string;
  readonly inspirationAssetIds: readonly string[];
  readonly idempotencyKey: string;
}): Promise<SetupResult<{ readonly queued: true }>> {
  return run("requestCardBackground", async () => {
    if (isDemoBrand()) {
      await demoRequest(input);
      return { queued: true as const };
    }
    const caller = await getServerCaller();
    await caller.operator.brand.requestCardBackground({
      prompt: input.prompt,
      inspirationAssetIds: [...input.inspirationAssetIds],
      confirmed: true,
      idempotencyKey: key(input.idempotencyKey),
    });
    return { queued: true as const };
  });
}

export async function publishCardBackgroundAction(input: {
  readonly id: string;
  readonly contrast?: {
    readonly text: "salt" | "night";
    readonly scrim: string;
    readonly glow: string;
    readonly top: number;
    readonly bottom: number;
    readonly ratio: number;
  };
  readonly idempotencyKey: string;
}): Promise<SetupResult<{ readonly published: true }>> {
  return run("publishCardBackground", async () => {
    if (isDemoBrand()) {
      await demoPublish(input.id);
      return { published: true as const };
    }
    const caller = await getServerCaller();
    await caller.operator.brand.publishCardBackground({
      id: input.id,
      contrast: input.contrast,
      confirmed: true,
      idempotencyKey: key(input.idempotencyKey),
    });
    return { published: true as const };
  });
}

export async function discardCardBackgroundAction(
  id: string,
  idempotencyKey: string,
): Promise<SetupResult<{ readonly discarded: true }>> {
  return run("discardCardBackground", async () => {
    if (isDemoBrand()) {
      await demoDiscard(id);
      return { discarded: true as const };
    }
    const caller = await getServerCaller();
    await caller.operator.brand.discardCardBackground({
      id,
      confirmed: true,
      idempotencyKey: key(idempotencyKey),
    });
    return { discarded: true as const };
  });
}

export async function restoreCardBackgroundAction(
  to: "previous" | "none",
  idempotencyKey: string,
): Promise<SetupResult<{ readonly restored: true }>> {
  return run("restoreCardBackground", async () => {
    if (isDemoBrand()) {
      await demoRestore(to);
      return { restored: true as const };
    }
    const caller = await getServerCaller();
    await caller.operator.brand.restoreCardBackground({
      to,
      confirmed: true,
      idempotencyKey: key(idempotencyKey),
    });
    return { restored: true as const };
  });
}

/** Records an image or video the club just uploaded to Duna as inspiration. */
export async function registerInspirationAction(input: {
  readonly url: string;
  readonly frameUrl?: string;
}): Promise<SetupResult<BrandAsset>> {
  return run("registerInspiration", async () => {
    const context = await getServerContext();
    return registerInspiration({
      writer: brandWriterFromContext(context),
      storage: hostedBrandStorage,
      url: input.url,
      ...(input.frameUrl ? { frameUrl: input.frameUrl } : {}),
    });
  });
}

/** Adds a finished video the club just uploaded; it waits to be published. */
export async function addCardVideoAction(input: {
  readonly url: string;
  readonly posterUrl: string;
  readonly idempotencyKey: string;
}): Promise<SetupResult<CardBackground>> {
  return run("addCardVideo", async () => {
    const writer = brandWriterFromContext(await getServerContext());
    const limit = await consumeRateLimit({
      key: `hq-brand-card-video:${writer.organizationId}`,
      capacity: 10,
      refillPerMinute: 1,
      now: new Date(),
    });
    if (!limit.allowed)
      throw Object.assign(
        new Error("That's a lot of videos at once. Try again in a minute."),
        { code: "TOO_MANY_REQUESTS" },
      );
    return addCardVideo({
      writer,
      storage: hostedBrandStorage,
      id: key(input.idempotencyKey),
      url: input.url,
      posterUrl: input.posterUrl,
    });
  });
}

export async function removeInspirationAction(
  id: string,
  idempotencyKey: string,
): Promise<SetupResult<{ readonly removed: boolean }>> {
  return run("removeInspiration", async () => {
    const caller = await getServerCaller();
    return caller.operator.brand.removeInspiration({
      id,
      confirmed: true,
      idempotencyKey: key(idempotencyKey),
    });
  });
}

/** The studio again, after giving this club's request a turn of the job. */
export async function refreshBrandStudioAction(): Promise<
  SetupResult<BrandStudioView>
> {
  const { requestId } = await getServerContext();
  try {
    const loaded = await refreshBrandStudio();
    if (loaded.state === "ok") return { ok: true, data: loaded.data };
    return {
      ok: false,
      code: loaded.state === "denied" ? "denied" : "failed",
      message: "Duna couldn't check on your card background just now.",
      reference: loaded.state === "error" ? loaded.reference : requestId,
    };
  } catch (error) {
    return {
      ok: false,
      code: "failed",
      message: "Duna couldn't check on your card background just now.",
      reference: report(error, { event: "hq.brand.refresh_failed" }),
    };
  }
}
