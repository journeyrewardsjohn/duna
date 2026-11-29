"use server";

import { log } from "@duna/observability";
import { revalidatePath } from "next/cache";
import { getServerCaller, getServerContext } from "@/lib/api";
import { isPermissionDenied } from "@/lib/permission-denied";
import { errorCode } from "./setup-data";
import type { SetupResult } from "./setup-result";

/**
 * Places and courts' changes (H-LAST): creating and editing a place, its
 * courts, their weekly hours, closures, booking rules and court prices.
 * Each is a person's own explicit action from a Club setup screen; each
 * answers a result instead of throwing, so the screen can say what happened
 * with the reference support needs. Logs carry the action and its outcome,
 * never the values.
 */

type Caller = Awaited<ReturnType<typeof getServerCaller>>;
type Operator = Caller["operator"];
type InputOf<K extends keyof Operator> = Operator[K] extends (
  input: infer I,
) => unknown
  ? Omit<I, "idempotencyKey" | "confirmed">
  : never;

export type CreatePlaceInput = InputOf<"createVenue">;
export type UpdatePlaceInput = InputOf<"updateVenueProfile">;
export type CreateCourtInput = InputOf<"createCourt">;
export type UpdateCourtInput = InputOf<"updateCourtBookingConfiguration">;
export type CourtScheduleInput = InputOf<"replaceCourtSchedule">;
export type BlockCourtInput = InputOf<"blockCourtTime">;
export type CreateRatePlanInput = InputOf<"createRatePlan">;

/** Codes whose message the API writes for people. */
const plainCodes = new Set([
  "BAD_REQUEST",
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

/** A validation failure from the API, said as the field that needs attention. */
function validationMessage(message: string): string | undefined {
  try {
    const issues = JSON.parse(message) as unknown;
    if (!Array.isArray(issues) || issues.length === 0) return undefined;
    const fields = new Set(
      issues.flatMap((issue: { path?: unknown }) =>
        Array.isArray(issue.path) ? issue.path.map(String) : [],
      ),
    );
    if (
      ["addressLine1", "locality", "administrativeArea", "postalCode"].some(
        (field) => fields.has(field),
      )
    ) {
      return "The address needs its street, city, state or region and postal code.";
    }
    return "Some details are missing or not valid. Check the form and try again.";
  } catch {
    return undefined;
  }
}

async function run<T>(
  action: string,
  perform: (caller: Caller) => Promise<T>,
): Promise<SetupResult<T>> {
  const { requestId } = await getServerContext();
  try {
    const data = await perform(await getServerCaller());
    revalidatePath("/setup", "layout");
    revalidatePath("/schedule");
    log.info("hq.places.action_succeeded", { action });
    return { ok: true, data };
  } catch (error) {
    const code = errorCode(error);
    if (isPermissionDenied(error)) {
      log.info("hq.places.action_denied", { action });
      return {
        ok: false,
        code: "denied",
        message:
          "Only an owner or manager of the club can change its places and courts. Nothing was changed.",
        reference: requestId,
      };
    }
    log.warn("hq.places.action_failed", { action, code: code ?? "unknown" });
    const message = error instanceof Error ? error.message : "";
    const plain =
      (code === "BAD_REQUEST" && validationMessage(message)) ||
      (code && plainCodes.has(code) && message ? message : undefined);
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
        plain ||
        "Something went wrong on our side. Nothing was changed; try again.",
      reference: requestId,
    };
  }
}

/** Creates a place as a private draft. */
export async function createPlaceAction(
  input: CreatePlaceInput,
  idempotencyKey: string,
): Promise<SetupResult<{ readonly id: string }>> {
  return run("createVenue", async (caller) => {
    const created = await caller.operator.createVenue({
      ...input,
      idempotencyKey: key(idempotencyKey),
    });
    return { id: created.id };
  });
}

/** Saves a place's details, address, picture and arrival features. */
export async function updatePlaceAction(
  input: UpdatePlaceInput,
  idempotencyKey: string,
): Promise<SetupResult<{ readonly id: string }>> {
  return run("updateVenueProfile", async (caller) => {
    await caller.operator.updateVenueProfile({
      ...input,
      idempotencyKey: key(idempotencyKey),
    });
    return { id: input.venueId };
  });
}

/** Adds a court to a place as a draft. */
export async function createCourtAction(
  input: CreateCourtInput,
  idempotencyKey: string,
): Promise<SetupResult<{ readonly id: string }>> {
  return run("createCourt", async (caller) => {
    const created = await caller.operator.createCourt({
      ...input,
      idempotencyKey: key(idempotencyKey),
    });
    return { id: created.id };
  });
}

/** Saves a court's identity, pricing and booking rules (reviewed by the person). */
export async function updateCourtAction(
  input: UpdateCourtInput,
  idempotencyKey: string,
): Promise<SetupResult<{ readonly id: string }>> {
  return run("updateCourtBookingConfiguration", async (caller) => {
    await caller.operator.updateCourtBookingConfiguration({
      ...input,
      confirmed: true,
      idempotencyKey: key(idempotencyKey),
    });
    return { id: input.courtId };
  });
}

/** Replaces a court's weekly hours (existing bookings are kept). */
export async function saveCourtHoursAction(
  input: CourtScheduleInput,
  idempotencyKey: string,
): Promise<SetupResult<{ readonly id: string }>> {
  return run("replaceCourtSchedule", async (caller) => {
    await caller.operator.replaceCourtSchedule({
      ...input,
      confirmed: true,
      idempotencyKey: key(idempotencyKey),
    });
    return { id: input.courtId };
  });
}

/** Closes a court to new bookings for a time (maintenance, an event). */
export async function blockCourtTimeAction(
  input: BlockCourtInput,
  idempotencyKey: string,
): Promise<SetupResult<{ readonly id: string }>> {
  return run("blockCourtTime", async (caller) => {
    await caller.operator.blockCourtTime({
      ...input,
      confirmed: true,
      idempotencyKey: key(idempotencyKey),
    });
    return { id: input.courtId };
  });
}

/** Makes a draft court bookable for its audience. */
export async function activateCourtAction(input: {
  readonly courtId: string;
  readonly idempotencyKey: string;
}): Promise<SetupResult<{ readonly id: string }>> {
  return run("activateCourt", async (caller) => {
    await caller.operator.activateCourt({
      courtId: input.courtId,
      confirmed: true,
      idempotencyKey: key(input.idempotencyKey),
    });
    return { id: input.courtId };
  });
}

/** Adds a court price (rate plan); the lowest price a player qualifies for wins. */
export async function createRatePlanAction(
  input: CreateRatePlanInput,
  idempotencyKey: string,
): Promise<SetupResult<{ readonly id: string }>> {
  return run("createRatePlan", async (caller) => {
    const created = (await caller.operator.createRatePlan({
      ...input,
      confirmed: true,
      idempotencyKey: key(idempotencyKey),
    })) as { readonly id?: string } | undefined;
    return { id: created?.id ?? "" };
  });
}
