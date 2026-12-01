"use server";

import type { VenueLayoutCourtAssignmentPlan } from "@duna/api";
import { log } from "@duna/observability";
import { revalidatePath } from "next/cache";
import { getServerCaller, getServerContext } from "@/lib/api";
import { isPermissionDenied } from "@/lib/permission-denied";
import { errorCode } from "../setup-data";
import type { SetupResult } from "../setup-result";

/**
 * The place layout studio's changes: making a draft, saving it, creating a
 * court from it, publishing, taking a version back, deleting a draft, and
 * an event's court-assignment settings and plan. Each is a person's own
 * explicit action; each answers a result with the reference support needs
 * instead of throwing. Logs carry the action and its outcome, never names,
 * positions or any other value. The API checks the role and writes the
 * audit record on every call.
 */

type Caller = Awaited<ReturnType<typeof getServerCaller>>;
type Operator = Caller["operator"];
type InputOf<K extends keyof Operator> = Operator[K] extends (
  input: infer I,
) => unknown
  ? Omit<I, "idempotencyKey" | "confirmed">
  : never;

export type CreateLayoutInput = InputOf<"createVenueLayout">;
export type SaveLayoutInput = InputOf<"saveVenueLayout">;
export type CourtFromLayoutInput = InputOf<"createCourtFromVenueLayout">;
export type LayoutEventSettingsInput = InputOf<"saveVenueLayoutEventSettings">;

const plainCodes = new Set([
  "CONFLICT",
  "PRECONDITION_FAILED",
  "NOT_FOUND",
  "TOO_MANY_REQUESTS",
]);

function key(idempotencyKey: string): string {
  return /^[0-9a-f-]{36}$/i.test(idempotencyKey)
    ? idempotencyKey
    : crypto.randomUUID();
}

async function run<T>(
  action: string,
  perform: (caller: Caller) => Promise<T>,
  { read = false }: { readonly read?: boolean } = {},
): Promise<SetupResult<T>> {
  const { requestId } = await getServerContext();
  try {
    const data = await perform(await getServerCaller());
    if (!read) {
      revalidatePath("/setup", "layout");
      revalidatePath("/schedule");
      revalidatePath("/events", "layout");
    }
    log.info("hq.layout.action_succeeded", { action });
    return { ok: true, data };
  } catch (error) {
    const code = errorCode(error);
    if (isPermissionDenied(error)) {
      log.info("hq.layout.action_denied", { action });
      return {
        ok: false,
        code: "denied",
        message:
          "Only an owner or manager of the club can change a place's layout. Nothing was changed.",
        reference: requestId,
      };
    }
    log.warn("hq.layout.action_failed", { action, code: code ?? "unknown" });
    const message = error instanceof Error ? error.message : "";
    return {
      ok: false,
      code:
        code === "TOO_MANY_REQUESTS"
          ? "limit"
          : code === "CONFLICT"
            ? "conflict"
            : code === "BAD_REQUEST"
              ? "invalid"
              : "failed",
      message:
        code === "BAD_REQUEST"
          ? "Something in the layout is not valid: check each element has a name and a size. Nothing was changed."
          : code && plainCodes.has(code) && message
            ? message
            : "Something went wrong on our side. Nothing was changed; try again.",
      reference: requestId,
    };
  }
}

/** Makes a private draft: a place's first layout, or a copy of a version. */
export async function createLayoutAction(
  input: CreateLayoutInput,
  idempotencyKey: string,
): Promise<SetupResult<{ readonly id: string }>> {
  return run("createVenueLayout", async (caller) => {
    const created = await caller.operator.createVenueLayout({
      ...input,
      idempotencyKey: key(idempotencyKey),
    });
    return { id: created.id };
  });
}

/** Saves a draft. Visitors see nothing new until it is published. */
export async function saveLayoutAction(
  input: SaveLayoutInput,
  idempotencyKey: string,
): Promise<SetupResult<{ readonly saved: true }>> {
  return run("saveVenueLayout", async (caller) => {
    await caller.operator.saveVenueLayout({
      ...input,
      idempotencyKey: key(idempotencyKey),
    });
    return { saved: true as const };
  });
}

/** Creates a real court at the place and puts it on the draft. */
export async function createCourtFromLayoutAction(
  input: CourtFromLayoutInput,
  idempotencyKey: string,
): Promise<SetupResult<{ readonly created: true }>> {
  return run("createCourtFromVenueLayout", async (caller) => {
    await caller.operator.createCourtFromVenueLayout({
      ...input,
      idempotencyKey: key(idempotencyKey),
    });
    return { created: true as const };
  });
}

/** Publishes a saved draft, or makes a published version the place's map. */
export async function publishLayoutAction(input: {
  readonly layoutId: string;
  readonly makePrimary: boolean;
  readonly idempotencyKey: string;
}): Promise<SetupResult<{ readonly published: true }>> {
  return run("publishVenueLayout", async (caller) => {
    await caller.operator.publishVenueLayout({
      layoutId: input.layoutId,
      makePrimary: input.makePrimary,
      idempotencyKey: key(input.idempotencyKey),
    });
    return { published: true as const };
  });
}

/** Takes a published version back to a private draft. */
export async function unpublishLayoutAction(input: {
  readonly layoutId: string;
  readonly idempotencyKey: string;
}): Promise<SetupResult<{ readonly unpublished: true }>> {
  return run("unpublishVenueLayout", async (caller) => {
    await caller.operator.unpublishVenueLayout({
      layoutId: input.layoutId,
      idempotencyKey: key(input.idempotencyKey),
    });
    return { unpublished: true as const };
  });
}

/** Deletes a draft that was never published. */
export async function deleteLayoutDraftAction(input: {
  readonly layoutId: string;
  readonly idempotencyKey: string;
}): Promise<SetupResult<{ readonly deleted: true }>> {
  return run("deleteVenueLayoutDraft", async (caller) => {
    await caller.operator.deleteVenueLayoutDraft({
      layoutId: input.layoutId,
      idempotencyKey: key(input.idempotencyKey),
    });
    return { deleted: true as const };
  });
}

/** Saves how an event's matches are given courts. */
export async function saveLayoutEventSettingsAction(
  input: LayoutEventSettingsInput,
  idempotencyKey: string,
): Promise<SetupResult<{ readonly saved: true }>> {
  return run("saveVenueLayoutEventSettings", async (caller) => {
    await caller.operator.saveVenueLayoutEventSettings({
      ...input,
      idempotencyKey: key(idempotencyKey),
    });
    return { saved: true as const };
  });
}

/** Works out a court plan for an event's scheduled matches. Changes nothing. */
export async function previewCourtAssignmentsAction(input: {
  readonly sessionId: string;
}): Promise<SetupResult<VenueLayoutCourtAssignmentPlan>> {
  return run(
    "venueLayoutCourtAssignmentPlan",
    (caller) =>
      caller.operator.venueLayoutCourtAssignmentPlan({
        sessionId: input.sessionId,
      }),
    { read: true },
  );
}

/** Applies the court plan a person has just read and confirmed. */
export async function applyCourtAssignmentsAction(input: {
  readonly sessionId: string;
  readonly idempotencyKey: string;
}): Promise<SetupResult<{ readonly applied: true }>> {
  return run("applyVenueLayoutCourtAssignments", async (caller) => {
    await caller.operator.applyVenueLayoutCourtAssignments({
      sessionId: input.sessionId,
      confirmed: true,
      idempotencyKey: key(input.idempotencyKey),
    });
    return { applied: true as const };
  });
}
