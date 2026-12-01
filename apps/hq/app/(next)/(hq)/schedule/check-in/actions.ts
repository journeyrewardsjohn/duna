"use server";

import type {
  CheckInConfirm,
  CheckInPerson,
  CheckInResolve,
  CheckInSettings,
  CheckInTarget,
  CheckInToday,
} from "@duna/api";
import { log } from "@duna/observability";
import type { MoneyActionResult } from "@/components/money/money-action-result";
import { getServerCaller, getServerContext } from "@/lib/api";
import { isPermissionDenied } from "@/lib/permission-denied";

/**
 * The scan station's calls (CHECKIN, docs/product/check-in.md). Each answers
 * a result instead of throwing, so the card can say what happened and give
 * the reference. The server decides who the pass belongs to, what they can
 * be checked in to and what this role may see; nothing here adds to that.
 * No code, name or id is logged.
 */

type Result<T> = MoneyActionResult<T>;

const plainCodes = new Set(["BAD_REQUEST", "CONFLICT", "NOT_FOUND"]);

async function run<T>(
  action: string,
  perform: () => Promise<T>,
): Promise<Result<T>> {
  const { requestId } = await getServerContext();
  try {
    const data = await perform();
    log.info("hq.checkIn.action.succeeded", { action });
    return { ok: true, data };
  } catch (error) {
    if (isPermissionDenied(error)) {
      log.info("hq.checkIn.action.denied", { action });
      return {
        ok: false,
        code: "denied",
        message:
          error instanceof Error && /can't/.test(error.message)
            ? error.message
            : "Your role can't check people in. The front desk or the session's coach can.",
        reference: requestId,
      };
    }
    const code = (error as { code?: unknown } | null)?.code;
    log.warn("hq.checkIn.action.failed", {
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
          ? error.message
          : "Something went wrong on our side. Nobody was checked in; try again.",
      reference: requestId,
    };
  }
}

export interface ResolveInput {
  readonly code?: string;
  readonly personId?: string;
  readonly placeId?: string;
  readonly at: string;
}

export async function resolveCheckInAction(
  input: ResolveInput,
): Promise<Result<CheckInResolve>> {
  return run("resolve", async () =>
    (await getServerCaller()).operator.checkIn.resolve(input),
  );
}

export interface ConfirmInput {
  readonly personId: string;
  readonly target: CheckInTarget;
  readonly overrideReason?: string;
  readonly placeId?: string;
  readonly at: string;
  readonly method: "scanner" | "camera" | "search" | "typed-code";
  readonly idempotencyKey: string;
}

export async function confirmCheckInAction(
  input: ConfirmInput,
): Promise<Result<CheckInConfirm>> {
  return run("confirm", async () =>
    (await getServerCaller()).operator.checkIn.confirm({
      personId: input.personId,
      target: input.target,
      ...(input.overrideReason
        ? { override: { reason: input.overrideReason } }
        : {}),
      ...(input.placeId ? { placeId: input.placeId } : {}),
      at: input.at,
      surface: "desk",
      method: input.method,
      idempotencyKey: input.idempotencyKey,
    }),
  );
}

export async function checkInTodayAction(): Promise<Result<CheckInToday>> {
  return run("today", async () =>
    (await getServerCaller()).operator.checkIn.today({
      at: new Date().toISOString(),
      limit: 60,
    }),
  );
}

export async function searchCheckInPeopleAction(
  query: string,
): Promise<Result<readonly CheckInPerson[]>> {
  return run(
    "search",
    async () =>
      (await (await getServerCaller()).operator.checkIn.search({ query }))
        .people,
  );
}

export async function saveCheckInSettingsAction(input: {
  readonly autoConfirm?: boolean;
  /** Members' own phones check them in when at the club (ARRIVAL). */
  readonly arrivalCheckIn?: boolean;
  /** Members check in from their phone with a tap, no location. */
  readonly selfCheckIn?: boolean;
  readonly idempotencyKey: string;
}): Promise<Result<CheckInSettings>> {
  return run("settings", async () =>
    (await getServerCaller()).operator.checkIn.setSettings(input),
  );
}
