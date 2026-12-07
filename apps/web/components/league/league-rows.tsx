import type { LeagueSeasonSummary } from "@duna/api";
import { Chip } from "@duna/ui/tideline";
import Link from "@/components/site/site-link";
import {
  nightsLine,
  priceLine,
  seasonStatusLine,
  seasonStatusWords,
} from "./league-words";

/** A club's league seasons on its page: one row each, linking to the season. */
export function LeagueRows({
  leagues,
  slug,
}: {
  readonly leagues: readonly LeagueSeasonSummary[];
  readonly slug: string;
}) {
  return (
    <ul className="lgw-cards">
      {leagues.map((season) => {
        const status = seasonStatusWords[season.status];
        return (
          <li className="lgw-card" key={season.id}>
            <Link
              className="lgw-card__name"
              href={`/clubs/${slug}/leagues/${season.slug}`}
            >
              {season.name}
            </Link>
            <span className="lgw-quiet">
              {[
                nightsLine(season.nights),
                `${season.weeks} weeks`,
                priceLine(season),
              ].join(" · ")}
            </span>
            <Chip tone={status.tone}>{seasonStatusLine(season)}</Chip>
          </li>
        );
      })}
    </ul>
  );
}
