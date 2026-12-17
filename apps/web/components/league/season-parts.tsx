import type { LeagueFixture, LeaguePublicSeason } from "@duna/api";
import { Chip } from "@duna/ui/tideline";
import {
  dateLine,
  fixtureWords,
  nightsLine,
  priceLine,
  scoreLine,
  timeLine,
} from "./league-words";

/**
 * A league season's public parts: its facts, the weekly schedule, the
 * standings and the playoffs. Team names only, never people. Nothing
 * renders a table or a podium before a result exists.
 */
type Season = LeaguePublicSeason;

export function SeasonFacts({ season }: { readonly season: Season }) {
  return (
    <dl className="lgw-facts">
      <dt>When</dt>
      <dd>{`${nightsLine(season.nights)}, ${season.weeks} ${season.weeks === 1 ? "week" : "weeks"} from ${dateLine(season.startsOn)}`}</dd>
      {season.courts.length > 0 ? (
        <>
          <dt>Courts</dt>
          <dd>{season.courts.join(", ")}</dd>
        </>
      ) : null}
      <dt>Teams</dt>
      <dd>
        {season.format === "fixed-teams"
          ? `Enter as a team of ${season.teamSize}, or join a team with its code`
          : `Sign up on your own; the club forms teams of ${season.teamSize}`}
      </dd>
      <dt>Price</dt>
      <dd>{priceLine(season)}</dd>
      <dt>Playoffs</dt>
      <dd>
        {season.playoff
          ? `Top ${season.playoff.teams} of each division`
          : "None: the table decides"}
      </dd>
      <dt>Divisions</dt>
      <dd>
        {season.divisions
          .map(
            (division) =>
              `${division.name}: ${division.teams}${division.maxTeams ? ` of ${division.maxTeams}` : ""} teams${division.championTeamName ? `, champions ${division.championTeamName}` : ""}`,
          )
          .join("; ")}
      </dd>
    </dl>
  );
}

export function FixtureLine({
  fixture,
  timeZone,
  highlight,
}: {
  readonly fixture: LeagueFixture;
  readonly timeZone: string;
  readonly highlight?: string | null;
}) {
  if (fixture.status === "bye") {
    return (
      <li className="lgw-fixture lgw-fixture--quiet">
        {`${fixture.teamAName ?? "A team"} has a bye`}
      </li>
    );
  }
  const words = fixtureWords[fixture.status];
  const mine =
    highlight &&
    (fixture.teamAId === highlight || fixture.teamBId === highlight);
  return (
    <li className="lgw-fixture" data-mine={mine || undefined}>
      <span className="lgw-fixture__teams">
        {`${fixture.teamAName ?? "To be decided"} v ${fixture.teamBName ?? "To be decided"}`}
      </span>
      <span className="lgw-fixture__meta">
        {[
          fixture.bracketLabel,
          timeLine(fixture.startsAt, timeZone),
          fixture.courtLabel,
          scoreLine(fixture),
        ]
          .filter(Boolean)
          .join(" · ")}
      </span>
      <Chip tone={words.tone}>{words.label}</Chip>
    </li>
  );
}

export function SeasonSchedule({
  season,
  highlight,
}: {
  readonly season: Season;
  readonly highlight?: string | null;
}) {
  const weeks = season.schedule.filter((week) => week.phase === "regular");
  if (weeks.length === 0) {
    return (
      <p className="lgw-quiet">
        The schedule is published once registration closes.
      </p>
    );
  }
  return (
    <ol className="lgw-weeks">
      {weeks.map((week) => {
        const fixtures = week.fixtures.filter(
          (fixture) =>
            !highlight ||
            fixture.teamAId === highlight ||
            fixture.teamBId === highlight,
        );
        return (
          <li className="lgw-week" key={week.id}>
            <h3 className="lgw-week__title">
              {`Week ${week.weekNumber} · ${dateLine(week.playOn)}`}
              {season.status === "in-season" &&
              week.weekNumber === season.currentWeek ? (
                <Chip tone="live">This week</Chip>
              ) : null}
            </h3>
            {week.originalPlayOn ? (
              <p className="lgw-quiet">
                {`Moved from ${dateLine(week.originalPlayOn)}${week.note ? `: ${week.note}` : ""}`}
              </p>
            ) : null}
            <ul className="lgw-fixtures">
              {fixtures.map((fixture) => (
                <FixtureLine
                  fixture={fixture}
                  highlight={highlight}
                  key={fixture.id}
                  timeZone={season.timezone}
                />
              ))}
            </ul>
          </li>
        );
      })}
    </ol>
  );
}

export function SeasonStandings({
  season,
  highlight,
}: {
  readonly season: Season;
  readonly highlight?: string | null;
}) {
  const played = season.standings.some((division) =>
    division.rows.some((row) => row.played > 0),
  );
  if (!played)
    return <p className="lgw-quiet">The table fills in as results come in.</p>;
  const names = Object.fromEntries(
    season.divisions.map((division) => [division.id, division.name]),
  );
  return (
    <div className="lgw-stack">
      {season.standings.map((division) => (
        <table className="lgw-table" key={division.divisionId}>
          <caption>{names[division.divisionId] ?? "Standings"}</caption>
          <thead>
            <tr>
              <th scope="col">#</th>
              <th scope="col">Team</th>
              <th scope="col">Played</th>
              <th scope="col">Won</th>
              <th scope="col">Lost</th>
              <th scope="col">Sets</th>
            </tr>
          </thead>
          <tbody>
            {division.rows.map((row) => (
              <tr
                data-mine={row.teamId === highlight || undefined}
                key={row.teamId}
              >
                <td className="lgw-num">{row.rank}</td>
                <th scope="row">{row.teamName}</th>
                <td className="lgw-num">{row.played}</td>
                <td className="lgw-num">{row.wins}</td>
                <td className="lgw-num">{row.losses}</td>
                <td className="lgw-num">{`${row.setsFor}–${row.setsAgainst}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </div>
  );
}

export function SeasonPlayoffs({
  season,
  highlight,
}: {
  readonly season: Season;
  readonly highlight?: string | null;
}) {
  if (season.playoffs.length === 0) return null;
  const divisions = Object.fromEntries(
    season.divisions.map((division) => [division.id, division.name]),
  );
  const teams = Object.fromEntries(
    season.teams.map((team) => [team.id, team.name]),
  );
  return (
    <div className="lgw-stack">
      {season.playoffs.map((division) => (
        <div className="lgw-week" key={division.divisionId}>
          <h3 className="lgw-week__title">
            {divisions[division.divisionId] ?? "Playoffs"}
            {season.status === "completed" && division.championTeamId ? (
              <Chip tone="positive">{`Champions: ${teams[division.championTeamId] ?? ""}`}</Chip>
            ) : null}
          </h3>
          <ul className="lgw-fixtures">
            {division.fixtures.map((fixture) => (
              <FixtureLine
                fixture={fixture}
                highlight={highlight}
                key={fixture.id}
                timeZone={season.timezone}
              />
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
