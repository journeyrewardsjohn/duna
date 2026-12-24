/**
 * What pages of other sites may add when the club's own website says too
 * little. They are read under the same rules as any page, their robots.txt
 * included (the club can only allow reading its own site), must name the
 * club, and may only fill the gaps below. Every item says where it was
 * found, so the director knows it is not their own word.
 */
import { normaliseSetupUrl, isSameSite } from "./url-safety";
import { setupLimits } from "./limits";
import { normaliseKey, type SetupFact } from "./validate";

const NEVER =
  /(?:^|\.)(?:facebook|instagram|tiktok|x|twitter|linkedin|youtube|reddit|pinterest|snapchat|threads|whitepages|spokeo|beenverified|google|bing)\.[a-z.]+$/i;

const FILLS = new Set(["team.squad", "team.member"]);

export function outsidePages(
  urls: readonly string[],
  homeUrl: string,
): string[] {
  const chosen = new Map<string, string>();
  for (const value of urls) {
    const checked = normaliseSetupUrl(value);
    if (!checked.ok || isSameSite(checked.url, homeUrl)) continue;
    const { hostname } = new URL(checked.url);
    // One page per site: three views, not one site three times.
    if (NEVER.test(hostname) || chosen.has(hostname)) continue;
    chosen.set(hostname, checked.url);
  }
  return [...chosen.values()].slice(0, setupLimits.maxOutsidePages);
}

export const namesClub = (text: string, clubName: string): boolean => {
  const name = normaliseKey(clubName);
  return name.length >= 4 && normaliseKey(text).includes(name);
};

export function outsideFacts(
  facts: readonly SetupFact[],
  url: string,
): SetupFact[] {
  const { hostname, pathname } = new URL(url);
  const host = hostname.replace(/^www\./, "");
  return facts
    .filter((fact) => FILLS.has(fact.fieldKey))
    .map((fact) => ({
      ...fact,
      quote: { ...fact.quote, page: `${host}${pathname}`.slice(0, 200) },
      confidence: "inferred",
      checks: [`Found on ${host}, not on your website`, ...fact.checks],
    }));
}
