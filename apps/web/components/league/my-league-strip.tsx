import type { LeagueMySeasons } from "@duna/api";
import { Chip } from "@duna/ui/tideline";
import { AppLink } from "@/components/app-shell/navigation";
import {
  dateLine,
  seasonStatusLine,
  seasonStatusWords,
  timeLine,
} from "./league-words";

/** Play: the leagues I am in, each with its next match. */
export function MyLeagueStrip({
  seasons,
}: {
  readonly seasons: LeagueMySeasons["seasons"];
}) {
  const active = seasons.filter(
    (entry) =>
      entry.season.status !== "completed" &&
      entry.season.status !== "cancelled",
  );
  if (active.length === 0) return null;
  return (
    <section aria-labelledby="my-leagues" className="lgw-section">
      <h2 className="lgw-h2" id="my-leagues">
        <AppLink href="/app/leagues">Your leagues</AppLink>
      </h2>
      <ul className="lgw-cards">
        {active.map((entry) => {
          const status = seasonStatusWords[entry.season.status];
          const next = entry.thisWeek;
          return (
            <li className="lgw-card" key={entry.season.id}>
              <AppLink
                className="lgw-card__name"
                href={`/app/leagues/${entry.season.id}`}
              >
                {entry.teamName
                  ? `${entry.season.name} · ${entry.teamName}`
                  : entry.season.name}
              </AppLink>
              {next ? (
                <span className="lgw-quiet">
                  {`Next: ${next.teamAName ?? "TBD"} v ${next.teamBName ?? "TBD"}${next.startsAt ? `, ${dateLine(next.startsAt.slice(0, 10))} ${timeLine(next.startsAt, entry.season.timezone)}` : ""}${next.courtLabel ? `, ${next.courtLabel}` : ""}`}
                </span>
              ) : null}
              <Chip tone={status.tone}>{seasonStatusLine(entry.season)}</Chip>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
