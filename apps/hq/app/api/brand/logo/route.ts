import {
  brandLimits,
  createHiggsfieldLogoImprover,
  createInlineBrandStorage,
  improveLogo,
  isCardBackgroundServiceConfigured,
  saveLogoOriginal,
  saveLogoSet,
  type LogoSlotInput,
} from "@duna/api/brand";
import { CLUB_LOGO_SLOTS, type ClubLogoSlot } from "@duna/tideline-core";
import { consumeRateLimit } from "@duna/api/rate-limit";
import { log, report } from "@duna/observability";
import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { isDemoBrand } from "@/components/brand/brand-demo";
import {
  hostedBrandStorage,
  isBrandStorageConfigured,
} from "@/components/brand/brand-storage";
import { brandWriterFromContext } from "@/components/brand/brand-writer";
import { getServerContext } from "@/lib/api";
import { isPermissionDenied } from "@/lib/permission-denied";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * The club's logos: keep an upload (`intent=original`), save all four slots
 * at once and have Duna make every size (`intent=save`), or ask for an
 * improved copy to compare (`intent=improve`). The signed-in person's club
 * is the only club touched; only an owner or admin may (checked in the
 * service); files are read as bytes and never run. In the demo nothing is
 * stored: the same code makes the sizes and hands them back to the page.
 */
const grounds = new Set(["transparent", "light", "dark"]);

const answer = (
  status: number,
  code: string,
  message: string,
  reference?: string,
) =>
  NextResponse.json(
    { ok: false, code, message, ...(reference ? { reference } : {}) },
    { status, headers: { "cache-control": "no-store" } },
  );

async function fileBytes(value: FormDataEntryValue | null, maxBytes: number) {
  if (!(value instanceof File) || value.size === 0) return undefined;
  if (value.size > maxBytes) return "too-large" as const;
  return new Uint8Array(await value.arrayBuffer());
}

export async function POST(request: Request) {
  const context = await getServerContext();
  try {
    const writer = brandWriterFromContext(context);
    const demo = isDemoBrand();
    if (!demo && !isBrandStorageConfigured()) {
      return answer(
        200,
        "not-configured",
        "Logo upload isn't set up yet. Nothing was changed.",
        context.requestId,
      );
    }
    const limit = await consumeRateLimit({
      key: `hq-brand-logo:${writer.organizationId}`,
      capacity: 40,
      refillPerMinute: 4,
      now: new Date(),
    });
    if (!limit.allowed) {
      return answer(
        429,
        "limit",
        "That's a lot of logo changes at once. Try again in a few minutes.",
        context.requestId,
      );
    }
    const form = await request.formData();
    const intent = form.get("intent");
    const storage = demo ? createInlineBrandStorage() : hostedBrandStorage;

    if (intent === "original") {
      const bytes = await fileBytes(form.get("file"), brandLimits.logoMaxBytes);
      if (bytes === "too-large")
        return answer(
          400,
          "invalid",
          "That file is too large. Use a logo under 4 MB.",
        );
      if (!bytes)
        return answer(400, "invalid", "Choose a logo file to upload.");
      const saved = await saveLogoOriginal({
        writer,
        storage,
        bytes,
        persist: !demo,
      });
      return NextResponse.json({ ok: true, data: saved });
    }

    if (intent === "save") {
      // Every slot in one request: "keep", a new logo, or absent (automatic).
      let wanted: Record<string, unknown>;
      try {
        wanted = JSON.parse(String(form.get("slots") ?? "{}")) as Record<
          string,
          unknown
        >;
      } catch {
        return answer(400, "invalid", "Choose your logos again, then save.");
      }
      const slots: Partial<Record<ClubLogoSlot, LogoSlotInput>> = {};
      for (const slot of CLUB_LOGO_SLOTS) {
        const value = wanted[slot];
        if (value === undefined || value === null) continue;
        if (value === "keep") {
          slots[slot] = { keep: true };
          continue;
        }
        const chosen = value as {
          assetId?: unknown;
          backing?: unknown;
          vector?: unknown;
        };
        const master = await fileBytes(
          form.get(`master:${slot}`),
          brandLimits.masterMaxBytes,
        );
        if (
          !master ||
          master === "too-large" ||
          typeof chosen.assetId !== "string" ||
          !/^[0-9a-f-]{36}$/i.test(chosen.assetId) ||
          typeof chosen.backing !== "string" ||
          !grounds.has(chosen.backing)
        )
          return answer(400, "invalid", "Choose your logos again, then save.");
        slots[slot] = {
          assetId: chosen.assetId,
          backing: chosen.backing as "transparent" | "light" | "dark",
          master,
          vector: chosen.vector === true,
        };
      }
      const saved = await saveLogoSet({
        writer,
        storage,
        slots,
        persist: !demo,
      });
      revalidatePath("/", "layout");
      return NextResponse.json({ ok: true, data: saved });
    }

    if (intent === "improve") {
      if (demo || !(await isCardBackgroundServiceConfigured()))
        return answer(
          200,
          "not-configured",
          "Improving a logo isn't set up yet. Your logo is unchanged.",
        );
      const assetId = String(form.get("assetId") ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(assetId))
        return answer(400, "invalid", "Upload your logo again, then try.");
      const asset = await improveLogo({
        writer,
        storage,
        improver: createHiggsfieldLogoImprover(),
        assetId,
      });
      return NextResponse.json({ ok: true, data: { asset } });
    }
    return answer(400, "invalid", "That request wasn't understood.");
  } catch (error) {
    const code = (error as { code?: unknown })?.code;
    if (isPermissionDenied(error)) {
      log.info("hq.brand.logo_denied", {});
      return answer(
        403,
        "denied",
        "Only an owner or admin of the club can change its brand. Nothing was changed.",
        context.requestId,
      );
    }
    if (code === "UNAUTHORIZED")
      return answer(401, "denied", "Sign in again to change your logo.");
    if (code === "BAD_REQUEST" && error instanceof Error)
      return answer(400, "invalid", error.message, context.requestId);
    const reference = report(error, { event: "hq.brand.logo_failed" });
    return answer(
      500,
      "failed",
      "That didn't go through. Your logo is unchanged.",
      reference,
    );
  }
}
