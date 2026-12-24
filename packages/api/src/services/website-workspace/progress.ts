/**
 * What the person sees while Duna's editor works: the step it is on in plain
 * words, and which words of the page it is changing, so the editor on the
 * site can put a skeleton over exactly that part.
 */
import type { WebsiteJobDoing } from "@duna/db";
import type { SiteManifest } from "./harness/manifest";

const PLACES = 6;

/** Words a visitor would read in a piece of a page's code, longest first. */
export function wordsIn(code: string): string[] {
  const found = [
    ...code.matchAll(/>([^<>{}]+)</g),
    ...code.matchAll(/"([^"\n]+ [^"\n]+)"/g),
    // A whole piece of plain text has no tags around it.
    ...(/[<>{}="]/.test(code) ? [] : [[code, code] as const]),
  ]
    .map((match) =>
      match[1]!
        .replaceAll("&apos;", "'")
        .replaceAll("&rsquo;", "’")
        .replaceAll("&quot;", '"')
        .replaceAll("&amp;", "&")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter((text) => text.length >= 6 && /\p{L}{3}/u.test(text));
  return [...new Set(found)]
    .sort((a, b) => b.length - a.length)
    .slice(0, PLACES)
    .map((text) => text.slice(0, 160));
}

export function watchProgress(
  manifest: SiteManifest,
  tell: ((doing: WebsiteJobDoing) => Promise<void>) | undefined,
) {
  let was: string[] = [];
  let now: string[] = [];
  let last = "";
  const pageOf = (path: string) =>
    manifest.pages.find((page) => page.file === path)?.title;
  const say = async (words: string) => {
    if (words === last) return;
    last = words;
    await tell?.({ say: words, was, now });
  };
  const add = (places: string[], more: string[]) =>
    [...new Set([...more, ...places])].slice(0, PLACES);
  return {
    say,
    reading: (path: string) => {
      const page = pageOf(path);
      return say(page ? `Reading the ${page} page` : "Reading your site");
    },
    changing: (path: string, before: string, after: string) => {
      const [old, fresh] = [wordsIn(before), wordsIn(after)];
      was = add(was, old);
      // What stayed the same says where, when nothing new was written.
      const written = fresh.filter((text) => !old.includes(text));
      now = add(now, written.length ? written : fresh);
      last = "";
      const page = pageOf(path);
      return say(page ? `Changing the ${page} page` : "Changing your site");
    },
  };
}
