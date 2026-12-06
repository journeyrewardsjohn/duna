/**
 * Shared court bookings, join requests and open-match court holds
 * (docs/product/shared-bookings.md).
 */
import { log } from "@duna/observability";
import { expireJoinRequests } from "./join-requests";
import { deliverDueSharedNotices } from "./notices";
import { processOpenMatches } from "./open-match";
import { queueOwnerSummaries, settleDueSharedBookings } from "./settlement";

export * from "./errors";
export * from "./join-requests";
export * from "./notices";
export * from "./open-match";
export * from "./settlement";
export * from "./status";
export * from "./terms";

/**
 * The domain's job (every five minutes). Each part is idempotent and they
 * are independent: one failing does not stop the others. Counts only.
 */
export async function runSharedBookingJobs(input: { readonly now: Date }) {
  const part = async <T>(name: string, run: () => Promise<T>) => {
    try {
      return await run();
    } catch (error) {
      log.error("shared-bookings.job_failed", {
        part: name,
        error: error instanceof Error ? error.name : "unknown",
      });
      return undefined;
    }
  };
  const settlement = await part("settlement", () =>
    settleDueSharedBookings(input),
  );
  const openMatches = await part("open-matches", () =>
    processOpenMatches(input),
  );
  const expiredRequests = await part("join-requests", () =>
    expireJoinRequests(input),
  );
  const summaries = await part("owner-summaries", () =>
    queueOwnerSummaries(input),
  );
  const notices = await part("notices", () => deliverDueSharedNotices(input));
  return { settlement, openMatches, expiredRequests, summaries, notices };
}
