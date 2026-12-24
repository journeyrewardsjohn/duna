/**
 * Finds the team pages of a club's website and returns their text. The same
 * checks as club setup: only public addresses, robots.txt first, and a site
 * that asks tools not to read it is read only after the director, whose club
 * it is, said yes. A site that itself refuses the request stays unread.
 */
import {
  isAllowedByRobots,
  parseRobots,
  type RobotsRules,
} from "../setup/discovery";
import {
  setupFailureMessages,
  type SetupFailureReason,
  SetupReadError,
} from "../setup/failure-reasons";
import { type SetupSiteReader, siteStatusFailure } from "../setup/reader";
import {
  checkSetupUrl,
  type HostResolver,
  isSameSite,
  normaliseSetupUrl,
} from "../setup/url-safety";

export interface RosterSitePage {
  readonly path: string;
  readonly title: string;
  readonly text: string;
}
export type RosterSite =
  | { readonly kind: "read"; readonly pages: readonly RosterSitePage[] }
  | { readonly kind: "needs-permission" }
  | { readonly kind: "failed"; readonly message: string };

const PAGES_MAX = 10;
const TEAM_PAGE = /\b(?:teams?|rosters?|squads?|\d{1,2}s?-?u|u-?\d{1,2})\b/i;
const NOT_A_PAGE =
  /\.(?:pdf|jpe?g|png|gif|webp|svg|mp4|zip|docx?|xlsx?|ics|xml|json)$/i;

export function teamPages(
  home: string,
  links: readonly string[],
  robots: RobotsRules | undefined,
): string[] {
  const found = new Map<string, number>();
  for (const link of links) {
    let absolute: string;
    try {
      absolute = new URL(link, home).toString();
    } catch {
      continue;
    }
    const checked = normaliseSetupUrl(absolute);
    if (!checked.ok || !isSameSite(checked.url, home)) continue;
    const url = new URL(checked.url);
    url.search = "";
    const path = decodeURIComponent(url.pathname);
    if (
      path === "/" ||
      NOT_A_PAGE.test(path) ||
      !TEAM_PAGE.test(path.replace(/[/_-]/g, " ")) ||
      (robots && !isAllowedByRobots(robots, url.pathname))
    ) {
      continue;
    }
    const key = url.toString().replace(/\/$/, "");
    if (!found.has(key)) found.set(key, /roster/i.test(path) ? 0 : 1);
  }
  return [...found]
    .sort((left, right) => left[1] - right[1])
    .map(([url]) => url)
    .slice(0, PAGES_MAX - 1);
}

export async function readRosterSite(
  input: { readonly url: string; readonly allowReading: boolean },
  deps: {
    readonly reader: SetupSiteReader;
    readonly resolveHost: HostResolver;
  },
): Promise<RosterSite> {
  const failed = (reason: SetupFailureReason): RosterSite => ({
    kind: "failed",
    message: setupFailureMessages[reason],
  });
  const checked = await checkSetupUrl(input.url, deps.resolveHost);
  if (!checked.ok) return failed(checked.reason);
  const start = new URL(checked.url);
  const robots = parseRobots(await deps.reader.readRobots(start.origin));
  if (!input.allowReading && !isAllowedByRobots(robots, start.pathname)) {
    return { kind: "needs-permission" };
  }
  const page = async (url: string, discover: boolean) => {
    const read = await deps.reader.read(url, { discover });
    const refused = siteStatusFailure(read.statusCode);
    if (refused) throw refused;
    const landed = await checkSetupUrl(read.finalUrl, deps.resolveHost);
    if (!landed.ok) throw new SetupReadError(landed.reason);
    return { ...read, finalUrl: landed.url };
  };
  try {
    const first = await page(checked.url, true);
    const rules = input.allowReading ? undefined : robots;
    const others = await Promise.allSettled(
      teamPages(first.finalUrl, first.links, rules).map((url) =>
        page(url, false),
      ),
    );
    return {
      kind: "read",
      pages: [
        first,
        ...others.flatMap((result) =>
          result.status === "fulfilled" ? [result.value] : [],
        ),
      ].map((read) => ({
        path: new URL(read.finalUrl).pathname,
        title: read.title ?? "",
        text: read.markdown.slice(0, 150_000),
      })),
    };
  } catch (error) {
    if (error instanceof SetupReadError) return failed(error.reason);
    throw error;
  }
}
