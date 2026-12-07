/**
 * View as a demo member: the names both web runtimes (the edge proxy and the
 * Node server) need. No imports, so the proxy can read it.
 */

/** The cookie that carries a view-as grant on duna.coach. */
export const VIEW_AS_COOKIE = "duna-view-as";
/** How long a grant lives from the moment HQ starts it. */
export const VIEW_AS_SECONDS = 2 * 60 * 60;
/** The message HQ posts to the phone preview after a change in the demo club. */
export const VIEW_AS_REFRESH_MESSAGE = "duna-demo:refresh";

/**
 * The cookie's attributes. `SameSite=None` and `Partitioned` (CHIPS) let it
 * work inside HQ's phone preview, an iframe on another origin; HttpOnly and
 * Secure keep it out of scripts and off plain HTTP.
 */
export function viewAsCookieHeader(value: string, maxAgeSeconds: number) {
  return [
    `${VIEW_AS_COOKIE}=${value}`,
    "Path=/",
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
    "HttpOnly",
    "Secure",
    "SameSite=None",
    "Partitioned",
  ].join("; ");
}

/** The grant from a Cookie header, unverified. */
export function viewAsTokenFromCookie(
  cookieHeader: string | null | undefined,
): string | undefined {
  const value = cookieHeader
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${VIEW_AS_COOKIE}=`))
    ?.slice(VIEW_AS_COOKIE.length + 1);
  return value || undefined;
}
