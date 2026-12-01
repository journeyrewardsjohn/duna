import "server-only";

import { report } from "@duna/observability";
import { rateLimitRetryAfterSeconds } from "@/lib/server-read";

const PRIVATE = { "cache-control": "private, no-store" } as const;

/** A poll answer: never cached, so a venue full of phones sees the same court. */
export function pollJson(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: PRIVATE });
}

/**
 * A poll that could not be answered: "not found" and "slow down" as they
 * are, anything else reported once with a reference the page can show.
 */
export function pollFailure(error: unknown, event: string): Response {
  const code = (error as { code?: unknown })?.code;
  if (code === "NOT_FOUND") return pollJson({ error: "not-found" }, 404);
  if (code === "UNAUTHORIZED" || code === "FORBIDDEN") {
    return pollJson({ error: "refused" }, 403);
  }
  if (code === "BAD_REQUEST") return pollJson({ error: "bad-request" }, 400);
  const seconds = rateLimitRetryAfterSeconds(error);
  if (seconds !== undefined) {
    return Response.json(
      { error: "busy" },
      {
        status: 429,
        headers: { ...PRIVATE, "retry-after": String(Math.max(1, seconds)) },
      },
    );
  }
  const reference = report(error, { event });
  return pollJson({ error: "failed", reference }, 500);
}
