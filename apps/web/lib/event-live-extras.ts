import type { EventLiveMarkdownExtras } from "./public-markdown";

/** The three public Duna Live reads a caller needs for an event's extras. */
interface LiveExtrasCaller {
  readonly public: {
    readonly live: {
      entryAccess(input: {
        slug: string;
      }): Promise<NonNullable<EventLiveMarkdownExtras["access"]>>;
      prizes(input: {
        slug: string;
      }): Promise<NonNullable<EventLiveMarkdownExtras["prizes"]>>;
      finalResults(input: {
        slug: string;
      }): Promise<
        | { changed: false }
        | ({ changed: true } & NonNullable<EventLiveMarkdownExtras["results"]>)
      >;
    };
  };
}

/**
 * Entry access, prize money and final placings for an event's Markdown
 * companion. A read that fails leaves its part out: nothing is assumed.
 */
export async function loadEventLiveExtras(
  caller: LiveExtrasCaller,
  slug: string,
): Promise<EventLiveMarkdownExtras> {
  const [access, prizes, results] = await Promise.all([
    caller.public.live.entryAccess({ slug }).catch(() => undefined),
    caller.public.live.prizes({ slug }).catch(() => undefined),
    caller.public.live.finalResults({ slug }).catch(() => undefined),
  ]);
  return {
    ...(access ? { access } : {}),
    ...(prizes ? { prizes } : {}),
    ...(results?.changed
      ? {
          results: {
            phase: results.phase,
            resultsVersion: results.resultsVersion,
            ...(results.confirmedAt
              ? { confirmedAt: results.confirmedAt }
              : {}),
            divisions: results.divisions,
          },
        }
      : {}),
  };
}
