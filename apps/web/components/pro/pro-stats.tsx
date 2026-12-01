import type { PublicProEvent } from "@duna/api";
import { Surface } from "@duna/ui/tideline";
import Link from "@/components/site/site-link";
import { More } from "./pro-parts";
import { statisticValue } from "./pro-model";

type Statistics = NonNullable<PublicProEvent["tournamentStatistics"]>;
type Insights = PublicProEvent["tournamentInsights"];

const PREVIEW = 5;

/**
 * The tournament's read: the model's verified analysis when the server has
 * one, otherwise an evidence summary built only from the official
 * aggregates (and it says which it is).
 */
function narrative(statistics: Statistics, insights: Insights) {
  if (insights) {
    return {
      headline: insights.headline,
      summary: insights.summary,
      findings: insights.findings,
      model: true,
    };
  }
  const lead = statistics.standouts[0];
  return {
    headline: lead
      ? `${lead.teamName} is setting the current statistical pace.`
      : "The tournament picture is still taking shape.",
    summary: `Official box scores are available for ${statistics.coverage.matchesWithStatistics} of ${statistics.coverage.totalMatches} matches. Duna compares every available team on the same per-set basis, so early leaders are easier to read without mistaking a partial sample for a final verdict.`,
    findings: statistics.standouts.slice(0, 3).map((standout) => ({
      metric: standout.metric,
      title: `${standout.label}: ${standout.teamName}`,
      explanation: `${statisticValue(standout.value, standout.metric)} across ${standout.matches} ${standout.matches === 1 ? "match" : "matches"}, ${statisticValue(standout.delta, standout.metric)} above this field's current average.`,
    })),
    model: false,
  };
}

function TeamRow({ team }: { readonly team: Statistics["teams"][number] }) {
  return (
    <tr>
      <th scope="row">
        {team.teamNo ? (
          <Link href={`/pro/teams/${team.teamNo}`} prefetch={false}>
            {team.name}
          </Link>
        ) : (
          team.name
        )}
      </th>
      <td className="td-num">
        {statisticValue(team.hittingEfficiency, "hittingEfficiency")}
      </td>
      <td className="td-num">{statisticValue(team.acesPerSet)}</td>
      <td className="td-num">{statisticValue(team.blocksPerSet)}</td>
      <td className="td-num">{statisticValue(team.digsPerSet)}</td>
    </tr>
  );
}

function PlayerRow({
  player,
}: {
  readonly player: Statistics["players"][number];
}) {
  return (
    <tr>
      <th scope="row">
        {player.publicPath ? (
          <Link href={player.publicPath} prefetch={false}>
            {player.name}
          </Link>
        ) : (
          player.name
        )}
      </th>
      <td className="td-num">{player.points}</td>
      <td className="td-num">
        {statisticValue(player.hittingEfficiency, "hittingEfficiency")}
      </td>
      <td className="td-num">{player.aces}</td>
      <td className="td-num">{player.digs}</td>
    </tr>
  );
}

function TeamTable({
  teams,
  caption,
}: {
  readonly teams: readonly Statistics["teams"][number][];
  readonly caption: string;
}) {
  return (
    <div className="pro-table-wrap">
      <table className="pro-table">
        <caption className="td-sr">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Team</th>
            <th scope="col">Hitting</th>
            <th scope="col">Aces / set</th>
            <th scope="col">Blocks / set</th>
            <th scope="col">Digs / set</th>
          </tr>
        </thead>
        <tbody>
          {teams.map((team) => (
            <TeamRow key={team.key} team={team} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PlayerTable({
  players,
  caption,
}: {
  readonly players: readonly Statistics["players"][number][];
  readonly caption: string;
}) {
  return (
    <div className="pro-table-wrap">
      <table className="pro-table">
        <caption className="td-sr">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Player</th>
            <th scope="col">Points</th>
            <th scope="col">Hitting</th>
            <th scope="col">Aces</th>
            <th scope="col">Digs</th>
          </tr>
        </thead>
        <tbody>
          {players.map((player) => (
            <PlayerRow key={player.externalPlayerId} player={player} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Tournament statistics: the read (on First light, the section's one
 * colour), the field's averages, the defence context, the standouts and
 * the team and player leaders. Official aggregates only; a missing number
 * is "—".
 */
export function TournamentStatistics({
  statistics,
  insights,
}: {
  readonly statistics: Statistics;
  readonly insights: Insights;
}) {
  const read = narrative(statistics, insights);
  const correlation =
    statistics.correlations.digsPerSetVsOpponentHittingEfficiency;
  const correlationWords = correlation
    ? correlation.direction === "negative"
      ? "As opponent hitting efficiency rose, recorded digs per set generally fell in this field."
      : correlation.direction === "positive"
        ? "Teams recorded more digs per set against higher-efficiency opponents in this field."
        : "Digs per set and opponent hitting efficiency have not shown a meaningful linear relationship yet."
    : "More completed matches are needed before Duna reports a stable relationship between defence and opponent attack efficiency.";
  return (
    <div className="pro-stats">
      <Surface as="article" className="pro-stats__read" variant="first-light">
        <p className="site-meta">
          {read.model ? "Duna AI tournament read" : "Duna tournament read"}
          {" · "}
          <span className="td-num">
            {statistics.coverage.matchesWithStatistics} of{" "}
            {statistics.coverage.totalMatches}
          </span>{" "}
          matches with official box scores
        </p>
        <h3 className="pro-stats__headline">{read.headline}</h3>
        <p>{read.summary}</p>
        {read.findings.length > 0 ? (
          <ul className="pro-stats__findings">
            {read.findings.map((finding) => (
              <li key={`${finding.metric}-${finding.title}`}>
                <b>{finding.title}</b>
                <span>{finding.explanation}</span>
              </li>
            ))}
          </ul>
        ) : null}
        <p className="site-meta">
          {read.model
            ? "AI-generated from official aggregate match statistics; no tactical cause is inferred."
            : "Evidence summary from official aggregate match statistics. A verified AI analysis appears here when one is available."}
        </p>
      </Surface>

      <dl className="pub-figures">
        <div>
          <dt>Hitting efficiency</dt>
          <dd>
            <span className="pub-figures__value td-num">
              {statisticValue(
                statistics.averages.hittingEfficiency,
                "hittingEfficiency",
              )}
            </span>
            <span className="site-meta">Tournament average</span>
          </dd>
        </div>
        <div>
          <dt>Aces / set</dt>
          <dd>
            <span className="pub-figures__value td-num">
              {statisticValue(statistics.averages.acesPerSet)}
            </span>
            <span className="site-meta">Across both sides</span>
          </dd>
        </div>
        <div>
          <dt>Blocks / set</dt>
          <dd>
            <span className="pub-figures__value td-num">
              {statisticValue(statistics.averages.blocksPerSet)}
            </span>
            <span className="site-meta">Across both sides</span>
          </dd>
        </div>
        <div>
          <dt>Digs / set</dt>
          <dd>
            <span className="pub-figures__value td-num">
              {statisticValue(statistics.averages.digsPerSet)}
            </span>
            <span className="site-meta">Successful digs</span>
          </dd>
        </div>
        <div>
          <dt>Defence context</dt>
          <dd>
            <span className="pub-figures__value td-num">
              {correlation
                ? `${correlation.coefficient > 0 ? "+" : ""}${correlation.coefficient.toFixed(2)}`
                : "Building"}
            </span>
            <span className="site-meta">
              {correlation
                ? `${correlation.sampleSize} team-match observations; a description, not a cause.`
                : "Updates as official match statistics arrive."}
            </span>
          </dd>
        </div>
      </dl>
      <p className="site-meta pro-stats__context">{correlationWords}</p>

      {statistics.standouts.length > 0 ? (
        <ul className="pro-standouts">
          {statistics.standouts.map((standout) => (
            <li key={standout.metric}>
              <span className="site-meta">{standout.label}</span>
              <b>{standout.teamName}</b>
              <span className="pro-standouts__value td-num">
                {statisticValue(standout.value, standout.metric)}
              </span>
              <span className="site-meta td-num">
                {standout.delta >= 0 ? "+" : ""}
                {statisticValue(standout.delta, standout.metric)} on the field ·{" "}
                {standout.matches}{" "}
                {standout.matches === 1 ? "match" : "matches"}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="pub-two">
        <section aria-labelledby="stat-teams" className="pro-block">
          <h3 className="site-h4" id="stat-teams">
            Team leaders
          </h3>
          <TeamTable
            caption="Team leaders, per-set rates"
            teams={statistics.teams.slice(0, PREVIEW)}
          />
          {statistics.teams.length > PREVIEW ? (
            <More summary={`See all ${statistics.teams.length} teams`}>
              <TeamTable
                caption="More teams, per-set rates"
                teams={statistics.teams.slice(PREVIEW)}
              />
            </More>
          ) : null}
        </section>
        <section aria-labelledby="stat-players" className="pro-block">
          <h3 className="site-h4" id="stat-players">
            Player leaders
          </h3>
          <PlayerTable
            caption="Player leaders from official box scores"
            players={statistics.players.slice(0, PREVIEW)}
          />
          {statistics.players.length > PREVIEW ? (
            <More summary={`See all ${statistics.players.length} players`}>
              <PlayerTable
                caption="More players from official box scores"
                players={statistics.players.slice(PREVIEW)}
              />
            </More>
          ) : null}
        </section>
      </div>
      <p className="site-meta">
        Official box scores. Averages and leaders recalculate whenever a match
        is reconciled.
      </p>
    </div>
  );
}
