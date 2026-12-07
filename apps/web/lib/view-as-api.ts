/**
 * Viewing as a demo member (app/api/demo/view-as): the API routes the browser
 * may still call. tRPC holds every procedure to the demo club (`viewAsGate`
 * in packages/api/src/auth.ts), but several route handlers resolve their own
 * actor (WorkOS session, bearer or anonymous), so inside a view-as frame
 * they would run as the real person behind it. While the cookie is present
 * the proxy refuses every `/api/*` route except these. Webhooks and crons
 * never carry the cookie, so they are unaffected.
 */

/** Any method: view-as itself, tRPC (gated), error reports, voice (checks view-as). */
const ANY_METHOD = [
  "/api/demo/",
  "/api/trpc/",
  "/api/observability/",
  "/api/livekit/",
];

/** Reads of public data, the same for everyone. */
const PUBLIC_READS = [
  "/api/live/",
  "/api/matches/live",
  "/api/pro-matches/",
  "/api/search",
  "/api/places/",
  "/api/mapbox/",
  "/api/site-navigation",
  "/api/public-markdown",
  "/api/health",
  "/api/video/playback",
  "/api/og/",
];

export const VIEW_AS_API_REFUSAL = {
  error: "Not available in demo.",
  code: "VIEW_AS_REFUSED",
} as const;

const under = (pathname: string, prefix: string) =>
  prefix.endsWith("/")
    ? pathname.startsWith(prefix)
    : pathname === prefix || pathname.startsWith(`${prefix}/`);

export function viewAsApiAllowed(pathname: string, method: string): boolean {
  if (!pathname.startsWith("/api/")) return true;
  if (ANY_METHOD.some((prefix) => under(pathname, prefix))) return true;
  const read = method === "GET" || method === "HEAD";
  return read && PUBLIC_READS.some((prefix) => under(pathname, prefix));
}
