/**
 * The pure parts of the club-themed hosted steps (CONNECT, Part 3).
 *
 * The "Back to <site>" link is only ever an origin the club listed AND the
 * request was validated against: `backLinkFor` answers nothing for any
 * other value, so no request parameter can choose where the link goes.
 */
export interface HostedBackLink {
  readonly href: string;
  readonly host: string;
}

export function backLinkFor(
  origin: string | undefined,
  listed: readonly string[],
): HostedBackLink | undefined {
  if (!origin || !listed.includes(origin)) return undefined;
  try {
    const url = new URL(origin);
    if (url.origin !== origin) return undefined;
    return { href: `${origin}/`, host: url.host };
  } catch {
    return undefined;
  }
}

export type HostedClubRoute =
  | { readonly kind: "member"; readonly slug: string }
  | {
      readonly kind: "connect";
      readonly slug: string;
      readonly redirectUri: string;
    };

const SLUG = /^[A-Za-z0-9-]{1,64}$/;

/**
 * Which club a sign-in page is for, read from its own `returnTo` (a path on
 * duna.coach that was already made safe). Only two places carry a club:
 * the member link and the Connect authorize page. Theming adds no parameter.
 */
export function hostedClubRoute(returnTo: string): HostedClubRoute | undefined {
  let url: URL;
  try {
    url = new URL(returnTo, "https://duna.invalid");
  } catch {
    return undefined;
  }
  if (url.origin !== "https://duna.invalid") return undefined;
  const member = /^\/clubs\/([^/]+)\/member\/?$/.exec(url.pathname);
  if (member && SLUG.test(member[1]!)) {
    return { kind: "member", slug: member[1]! };
  }
  if (url.pathname === "/connect/authorize") {
    const slug = url.searchParams.get("organization") ?? "";
    const redirectUri = url.searchParams.get("redirect_uri") ?? "";
    if (SLUG.test(slug) && redirectUri) {
      return { kind: "connect", slug, redirectUri };
    }
  }
  return undefined;
}
