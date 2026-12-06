"use server";

/**
 * Shared bookings in HQ: a person's confirmed changes (settings, a share
 * paid at the desk, a balance waived) and the read behind a booking's split.
 * The API checks the permission again (`payments:write` for settings and
 * waiving, `payments:collect` for a desk share) and decides what money a
 * role may see. Every write carries the idempotency key the confirming
 * control created and answers a result instead of throwing; a refusal shows
 * the server's own words. Logs carry the action and outcome only.
 */
import { demoSharedIds } from "@duna/core/demo/shared-bookings";
import { log } from "@duna/observability";
import { revalidatePath } from "next/cache";
import { getServerCaller, getServerContext } from "@/lib/api";
import { isPermissionDenied } from "@/lib/permission-denied";
import type { MoneyActionResult } from "../money/money-action-result";
import {
  mayHaveSplit,
  type DeskMethod,
  type DeskShareQuote,
  type SharedSettings,
  type SplitStatus,
} from "./shared-model";

const plainCodes = new Set([
  "BAD_REQUEST",
  "CONFLICT",
  "PRECONDITION_FAILED",
  "NOT_FOUND",
  "TOO_MANY_REQUESTS",
]);

const isUuid = (value: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const key = (value: string) => (isUuid(value) ? value : crypto.randomUUID());

async function run<T>(
  action: string,
  perform: () => Promise<T>,
  paths: readonly string[],
): Promise<MoneyActionResult<T>> {
  const { requestId } = await getServerContext();
  try {
    const data = await perform();
    for (const path of paths) revalidatePath(path, "layout");
    log.info("hq.shared_bookings.action_succeeded", { action });
    return { ok: true, data };
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    if (isPermissionDenied(error)) {
      log.info("hq.shared_bookings.action_denied", { action });
      return {
        ok: false,
        code: "denied",
        message:
          "Your role can’t do this. Nothing was changed. An owner of the club can.",
        reference: requestId,
      };
    }
    log.warn("hq.shared_bookings.action_failed", {
      action,
      code: typeof code === "string" ? code : "unknown",
    });
    return {
      ok: false,
      code: "failed",
      message:
        typeof code === "string" &&
        plainCodes.has(code) &&
        error instanceof Error &&
        error.message
          ? `${error.message} Nothing was changed.`
          : "Something went wrong on our side. Nothing was changed; try again.",
      reference: requestId,
    };
  }
}

/** Saves what changed in the club's shared-booking settings. */
export async function saveSharedSettingsAction(input: {
  readonly changes: {
    readonly sharedPaymentEnabled?: boolean;
    readonly graceHours?: number;
    readonly halfHoldHours?: number;
    readonly lastSeatHoldHours?: number;
    readonly autoCancelHours?: number;
  };
  readonly idempotencyKey: string;
}): Promise<MoneyActionResult<SharedSettings>> {
  return run(
    "set_settings",
    async () =>
      (await getServerCaller()).operator.sharedBookings.setSettings({
        ...input.changes,
        idempotencyKey: key(input.idempotencyKey),
      }),
    ["/settings"],
  );
}

/**
 * The schedule's demo court hire stands for the demo's shared booking
 * (`@duna/core/demo/shared-bookings`); every other item is asked for by its
 * own id, and one that is not a booking id has no split.
 */
function splitBookingId(input: {
  readonly id: string;
  readonly source: string;
}): string | undefined {
  if (!mayHaveSplit(input)) return undefined;
  return input.source === "demo" ? demoSharedIds.ownerBooking : input.id;
}

/**
 * A court booking's split, exactly as the server answers it for this role
 * (amounts, paid state or names only). `null` when the booking is not shared.
 */
export async function loadBookingSplitAction(input: {
  readonly id: string;
  readonly source: string;
}): Promise<MoneyActionResult<SplitStatus | null>> {
  const bookingId = splitBookingId(input);
  if (!bookingId) return { ok: true, data: null };
  try {
    const status = await (
      await getServerCaller()
    ).operator.sharedBookings.booking({ bookingId });
    return { ok: true, data: status.rule === "full" ? null : status };
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    // Not a shared booking, or not this role's to see: the panel stays as it was.
    if (code === "NOT_FOUND" || isPermissionDenied(error)) {
      return { ok: true, data: null };
    }
    const { requestId } = await getServerContext();
    log.warn("hq.shared_bookings.split_failed", {
      code: typeof code === "string" ? code : "unknown",
    });
    return {
      ok: false,
      code: "failed",
      message: "The shared payment for this booking didn’t load.",
      reference: requestId,
    };
  }
}

/**
 * The amount of the one share about to be recorded at the desk, for the
 * person collecting it (`payments:collect`). Asked when the desk form opens.
 */
export async function deskShareQuoteAction(input: {
  readonly bookingId: string;
  readonly participantId: string;
}): Promise<MoneyActionResult<DeskShareQuote>> {
  return run(
    "desk_share_quote",
    async () =>
      (await getServerCaller()).operator.sharedBookings.deskShareQuote(input),
    [],
  );
}

/** Records a share paid at the desk; answers the split as it is now. */
export async function recordDeskShareAction(input: {
  readonly bookingId: string;
  readonly participantId: string;
  readonly method: DeskMethod;
  readonly note?: string;
  readonly idempotencyKey: string;
}): Promise<
  MoneyActionResult<{
    readonly amountMinor: number;
    readonly currency: string;
    readonly status: SplitStatus;
  }>
> {
  return run(
    "record_desk_share",
    async () => {
      const caller = await getServerCaller();
      const note = input.note?.trim();
      const recorded = await caller.operator.sharedBookings.recordDeskShare({
        bookingId: input.bookingId,
        participantId: input.participantId,
        method: input.method,
        ...(note ? { note } : {}),
        idempotencyKey: key(input.idempotencyKey),
      });
      const status = await caller.operator.sharedBookings.booking({
        bookingId: input.bookingId,
      });
      return {
        amountMinor: recorded.amountMinor,
        currency: recorded.currency,
        status,
      };
    },
    ["/schedule", "/money"],
  );
}

/** Waives a balance owed, with the reason kept on record. */
export async function waiveBalanceAction(input: {
  readonly bookingId: string;
  readonly reason: string;
  readonly idempotencyKey: string;
}): Promise<
  MoneyActionResult<{ readonly amountMinor: number; readonly currency: string }>
> {
  return run(
    "waive_balance",
    async () => {
      const waived = await (
        await getServerCaller()
      ).operator.sharedBookings.waiveBalance({
        bookingId: input.bookingId,
        reason: input.reason.trim(),
        idempotencyKey: key(input.idempotencyKey),
      });
      return { amountMinor: waived.amountMinor, currency: waived.currency };
    },
    ["/money"],
  );
}
