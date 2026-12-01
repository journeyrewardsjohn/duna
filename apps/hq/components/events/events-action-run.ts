import { log } from "@duna/observability";
import { revalidatePath } from "next/cache";
import type { MoneyActionResult } from "@/components/money/money-action-result";
import { isNotConfiguredAnswer } from "@/components/money/money-data";
import { getHqSession } from "@/components/shell/hq-session";
import { getServerContext } from "@/lib/api";
import { isPermissionDenied } from "@/lib/permission-denied";

/**
 * How every Events change answers (H-EVENTS, H-LIVE): a result instead of a
 * throw, so the screen can say what happened and give the reference. Shared
 * by the event workspace's actions and the event-day desk's.
 */

export type EventActionResult<T> = MoneyActionResult<T>;

export function codeOf(error: unknown): string | undefined {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : undefined;
}

const plainCodes = new Set([
  "BAD_REQUEST",
  "CONFLICT",
  "PRECONDITION_FAILED",
  "NOT_FOUND",
  "TOO_MANY_REQUESTS",
]);

const deniedWords = {
  change:
    "Your role can't change this event. Nothing was changed; the club's owner or a director can.",
  money:
    "Your role can't return money. Nothing was changed; the club's owner can.",
  read: "Your role can't see this. Nothing was changed; the club's owner can.",
} as const;

/** A change the API cannot make yet, or the demo club cannot keep. */
export class NotAvailableYet extends Error {}

export async function runEventAction<T>(
  action: string,
  sessionId: string | undefined,
  perform: () => Promise<T>,
  options: {
    readonly read?: boolean;
    readonly denied?: keyof typeof deniedWords;
  } = {},
): Promise<EventActionResult<T>> {
  const { requestId } = await getServerContext();
  try {
    const data = await perform();
    if (!options.read) {
      revalidatePath("/events");
      if (sessionId) revalidatePath(`/events/${sessionId}`, "layout");
    }
    log.info(
      options.read ? "hq.events.read_succeeded" : "hq.events.action_succeeded",
      { action },
    );
    return { ok: true, data };
  } catch (error) {
    if (error instanceof NotAvailableYet) {
      return {
        ok: false,
        code: "not-configured",
        message: error.message,
        reference: requestId,
      };
    }
    if (isPermissionDenied(error)) {
      log.info("hq.events.action_denied", { action });
      return {
        ok: false,
        code: "denied",
        message:
          deniedWords[options.denied ?? (options.read ? "read" : "change")],
        reference: requestId,
      };
    }
    if (isNotConfiguredAnswer(error)) {
      return {
        ok: false,
        code: "not-configured",
        message:
          "This isn't set up in this environment yet. Nothing was changed.",
        reference: requestId,
      };
    }
    const code = codeOf(error);
    log.warn("hq.events.action_failed", { action, code: code ?? "unknown" });
    const said =
      code && plainCodes.has(code) && error instanceof Error && error.message
        ? error.message
        : undefined;
    return {
      ok: false,
      code: "failed",
      message: said
        ? /Nothing was/.test(said)
          ? said
          : `${said} Nothing was changed.`
        : "Something went wrong on our side. Nothing was changed; try again.",
      reference: requestId,
    };
  }
}

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const eventKey = (value: string) =>
  uuidPattern.test(value) ? value : crypto.randomUUID();


export async function isDemoClub() {
  return (await getHqSession()).demo;
}

/** An error whose words the person sees as they are. */
export function plainError(code: string, message: string): Error {
  return Object.assign(new Error(message), { code });
}
