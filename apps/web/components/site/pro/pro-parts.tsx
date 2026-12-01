import type { PublicProCoverage } from "@duna/api";
import { CountryChip } from "@/components/pro/pro-parts";
import Link from "@/components/site/site-link";
import { dayLabel, proHref, type ProTourFilter, tourFilters } from "./pro-data";

/** The tour filter and this week's days, as links: they work with no script. */
export function TourNav({
  tour,
  date,
  days,
}: {
  readonly tour: ProTourFilter;
  readonly date?: string;
  readonly days: readonly string[];
}) {
  return (
    <div className="pro-filters">
      <nav aria-label="Filter by tour" className="pro-filter">
        {tourFilters.map((filter) => (
          <Link
            aria-current={tour === filter.value ? "page" : undefined}
            href={proHref(filter.value, date)}
            key={filter.value}
            scroll={false}
          >
            {filter.label}
          </Link>
        ))}
      </nav>
      <nav aria-label="Filter by day" className="pro-filter pro-filter--days">
        <Link
          aria-current={!date ? "page" : undefined}
          href={proHref(tour)}
          scroll={false}
        >
          Any day
        </Link>
        {days.map((day) => (
          <Link
            aria-current={date === day ? "page" : undefined}
            href={proHref(tour, day)}
            key={day}
            scroll={false}
          >
            {dayLabel(day, "short")}
          </Link>
        ))}
      </nav>
    </div>
  );
}

type Ranking = PublicProCoverage["rankings"][number];

export function WorldRankings({
  rankings,
  date,
}: {
  readonly rankings: readonly Ranking[];
  readonly date?: string | null;
}) {
  const groups = (["men", "women"] as const).map((gender) => ({
    gender,
    rows: rankings
      .filter((ranking) => ranking.genderCategory === gender)
      .slice(0, 10),
  }));
  if (groups.every((group) => group.rows.length === 0)) {
    return (
      <p className="pro-quiet">
        The ranking snapshot has not been refreshed yet.
      </p>
    );
  }
  return (
    <div className="pub-two">
      {groups.map((group) => (
        <div className="pro-table-wrap" key={group.gender}>
          <table className="pro-table">
            <caption>
              {group.gender === "men" ? "Men" : "Women"}
              {date ? ` · snapshot ${date}` : ""}
            </caption>
            <thead>
              <tr>
                <th scope="col">Rank</th>
                <th scope="col">Team</th>
                <th scope="col">Points</th>
                <th scope="col">Before</th>
              </tr>
            </thead>
            <tbody>
              {group.rows.map((ranking) => (
                <tr key={ranking.id}>
                  <td className="td-num">{ranking.rank}</td>
                  <th scope="row">
                    <span className="pro-cell-team">
                      <CountryChip code={ranking.countryCode} />
                      {ranking.displayName}
                    </span>
                  </th>
                  <td className="td-num">{ranking.points.toFixed(0)}</td>
                  <td className="td-num">
                    {ranking.previousRank ?? (
                      <>
                        <span aria-hidden="true">—</span>
                        <span className="td-sr">No earlier snapshot</span>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}
