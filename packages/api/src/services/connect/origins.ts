/**
 * Duna Connect (CONNECT): the pure rules for a club website's origin and a
 * sign-in `redirect_uri`. No clock, network or database here.
 *
 * An origin is exactly `scheme://host[:port]`: `https` only, except
 * `http://localhost:<port>` and `http://127.0.0.1:<port>` for a club's own
 * development; never a Duna host; no wildcards, paths, user info, query,
 * fragment or trailing-dot host. A `redirect_uri` is accepted only when its
 * parsed origin is EXACTLY one the organization listed; it is compared, never
 * matched by prefix or substring.
 */

export const DUNA_HOSTS = ["duna.coach"] as const;

export type OriginRefusal =
  "malformed" | "scheme" | "credentials" | "path" | "duna-host" | "host";

export type OriginCheck =
  | { readonly ok: true; readonly origin: string }
  | { readonly ok: false; readonly reason: OriginRefusal };

/** Anything a browser could reinterpret: whitespace, controls, backslashes. */
function hasUnsafeCharacter(value: string): boolean {
  for (const character of value) {
    const code = character.charCodeAt(0);
    if (code <= 0x20 || code === 0x7f || character === "\\") return true;
  }
  return false;
}

function isLoopback(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1";
}

export function isDunaHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return DUNA_HOSTS.some((duna) => host === duna || host.endsWith(`.${duna}`));
}

/** The URL's host is something a club could own and a browser will load. */
function hostRefusal(url: URL): OriginRefusal | undefined {
  const host = url.hostname;
  if (!host || host.endsWith(".") || host.includes("*")) return "host";
  if (isDunaHost(host)) return "duna-host";
  if (url.protocol === "http:") {
    return isLoopback(host) && url.port ? undefined : "scheme";
  }
  if (url.protocol !== "https:") return "scheme";
  // A bare IP address is never a club's website (except loopback over http).
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || host.startsWith("[")) return "host";
  if (!host.includes(".") && host !== "localhost") return "host";
  return undefined;
}

function parse(raw: string): URL | undefined {
  if (raw.length === 0 || raw.length > 2048 || hasUnsafeCharacter(raw)) {
    return undefined;
  }
  try {
    return new URL(raw);
  } catch {
    return undefined;
  }
}

/**
 * A club owner's typed origin, normalized. `https://BeachElite.org/` becomes
 * `https://beachelite.org`; anything with a path, query or fragment beyond
 * a single trailing slash is refused rather than trimmed.
 */
export function normalizeSiteOrigin(input: string): OriginCheck {
  const raw = input.trim();
  const url = parse(raw);
  if (!url) return { ok: false, reason: "malformed" };
  if (url.username || url.password || /@/.test(raw.split("//")[1] ?? "")) {
    return { ok: false, reason: "credentials" };
  }
  if ((url.pathname !== "/" && url.pathname !== "") || url.search || url.hash) {
    return { ok: false, reason: "path" };
  }
  if (raw.endsWith("?") || raw.endsWith("#"))
    return { ok: false, reason: "path" };
  const refusal = hostRefusal(url);
  if (refusal) return { ok: false, reason: refusal };
  return { ok: true, origin: url.origin.toLowerCase() };
}

export type RedirectCheck =
  | { readonly ok: true; readonly origin: string; readonly href: string }
  | { readonly ok: false; readonly reason: OriginRefusal };

/**
 * A `redirect_uri` from an authorize request or a token request. It may have
 * a path and query (the site's own callback) but no fragment, no user info
 * and nothing a browser could reinterpret; its origin is returned for the
 * exact comparison with the organization's list.
 */
export function parseRedirectUri(input: string): RedirectCheck {
  const url = parse(input);
  if (!url) return { ok: false, reason: "malformed" };
  if (
    url.username ||
    url.password ||
    /@/.test(input.split("//")[1]?.split("/")[0] ?? "")
  ) {
    return { ok: false, reason: "credentials" };
  }
  if (url.hash || input.includes("#")) return { ok: false, reason: "path" };
  const refusal = hostRefusal(url);
  if (refusal) return { ok: false, reason: refusal };
  return { ok: true, origin: url.origin.toLowerCase(), href: url.href };
}

/** True only when `candidate` parses to exactly one of `origins`. */
export function redirectUriMatches(
  candidate: string,
  origins: readonly string[],
): boolean {
  const parsed = parseRedirectUri(candidate);
  return parsed.ok && origins.includes(parsed.origin);
}

/** A URL (card return page) on exactly this origin; anything else is false. */
export function isUrlOnOrigin(candidate: string, origin: string): boolean {
  const parsed = parseRedirectUri(candidate);
  return parsed.ok && parsed.origin === origin;
}

/** `https://beachelite.org` → `beachelite.org`; with its port when it has one. */
export function originHost(origin: string): string {
  try {
    return new URL(origin).host;
  } catch {
    return origin;
  }
}

/** The redirect with `code`/`error` and `state` added, keeping its own query. */
export function redirectWith(
  redirectUri: string,
  params: Readonly<Record<string, string>>,
): string {
  const url = new URL(redirectUri);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  return url.toString();
}
