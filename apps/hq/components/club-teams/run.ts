import "server-only";
import { log } from "@duna/observability";
import { revalidatePath } from "next/cache";
import type { MoneyActionResult } from "@/components/money/money-action-result";
import { isNotConfigured } from "@/components/training/training-data";
import { getServerContext } from "@/lib/api";
import { isPermissionDenied } from "@/lib/permission-denied";
import { notSetUpMessage } from "@/lib/setup-message";

/** Errors whose words were written for the person who reads them. */
const plainCodes = new Set([
  "BAD_REQUEST",
  "CONFLICT",
  "FORBIDDEN",
  "PRECONDITION_FAILED",
  "NOT_FOUND",
  "TOO_MANY_REQUESTS",
]);

/** How every change to a club's teams answers: a result, never a throw. */
export async function runClubTeams<T>(
  action: string,
  perform: () => Promise<T>,
  { read = false }: { readonly read?: boolean } = {},
): Promise<MoneyActionResult<T>> {
  const { requestId } = await getServerContext();
  const refused = (
    code: "denied" | "not-configured" | "failed",
    message: string,
  ) => ({ ok: false as const, code, message, reference: requestId });
  try {
    const data = await perform();
    if (!read) revalidatePath("/training/teams", "layout");
    log.info("hq.club_teams.action_succeeded", { action });
    return { ok: true, data };
  } catch (error) {
    if (isPermissionDenied(error)) {
      log.info("hq.club_teams.action_denied", { action });
      return refused("denied", "Your role can't change the club's teams.");
    }
    if (isNotConfigured(error)) {
      return refused(
        "not-configured",
        await notSetUpMessage({ needs: "Duna Database" }),
      );
    }
    const code = (error as { code?: unknown } | null)?.code;
    log.warn("hq.club_teams.action_failed", {
      action,
      code: typeof code === "string" ? code : "unknown",
    });
    return refused(
      "failed",
      typeof code === "string" &&
        plainCodes.has(code) &&
        error instanceof Error &&
        error.message
        ? error.message
        : "Something went wrong on our side. Nothing was changed; try again.",
    );
  }
}
