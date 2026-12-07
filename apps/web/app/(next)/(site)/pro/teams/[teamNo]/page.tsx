import "@/components/public/public.css";
import "@/components/pro/pro.css";

import type { PublicProfessionalTeam } from "@duna/api";
import {
  Avatar,
  Icon,
  SectionHeadline,
  StatusChip,
  Surface,
} from "@duna/ui/tideline";
import { ProfileSection } from "@/components/public/section";
import { CountryChip, Quiet } from "@/components/pro/pro-parts";
import type { Metadata } from "next";
import Link from "@/components/site/site-link";
import { notFound } from "next/navigation";
import { TeamTrend } from "@/components/site/pro/team-trend";
import { getServerCaller } from "@/lib/api";
import { professionalTeamJsonLd, serializeJsonLd } from "@/lib/pro-seo";

async function loadTeam(
  teamNo: string,
): Promise<PublicProfessionalTeam | undefined> {
  const parsed = Number.parseInt(teamNo, 10);
  if (!Number.isInteger(parsed) || parsed < 1) return undefined;
  const caller = await getServerCaller();
  return caller.public.proTeam({ teamNo: parsed }).catch(() => undefined);
}

export async function generateMetadata({
  params,
}: {
  readonly params: Promise<{ teamNo: string }>;
}): Promise<Metadata> {
  const { teamNo } = await params;
  const team = await loadTeam(teamNo);
  if (!team) return { title: "Professional team not found" };
  const description = `${team.name} professional beach volleyball statistics, players, match history, hitting efficiency, aces, blocks and digs per set.`;
  const canonical = `/pro/teams/${team.teamNo}`;
  return {
    title: { absolute: `${team.name} · Pro Tour · Duna` },
    description,
    alternates: {
      canonical,
      types: { "text/markdown": `${canonical}.md` },
    },
    openGraph: {
      title: `${team.name} · Duna Pro Tour`,
      description,
      type: "profile",
      url: canonical,
      siteName: "Duna",
    },
    robots: { index: true, follow: true },
  };
}

function matchDate(value: string) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(value));
}

/**
 * A professional team (`/pro/teams/[teamNo]`), same address and data as
 * before (`public.proTeam`): the record, the official box-score numbers,
 * their trend over the season, the roster with Duna profiles and Sand
 * Ratings where they exist, and the match archive. Missing numbers read
 * "—", never zero.
 */
export default async function ProfessionalTeamPage({
  params,
}: {
  readonly params: Promise<{ teamNo: string }>;
}) {
  const { teamNo } = await params;
  const team = await loadTeam(teamNo);
  if (!team) notFound();
  const stats = team.statistics;
  const figures = [
    [
      "Hitting efficiency",
      stats?.hittingEfficiency !== undefined
        ? `${stats.hittingEfficiency.toFixed(1)}%`
        : "—",
      `${stats?.attackAttempts ?? "—"} recorded attacks`,
    ],
    [
      "Aces / set",
      stats ? stats.acesPerSet.toFixed(2) : "—",
      `${stats?.aces ?? "—"} aces in all`,
    ],
    [
      "Blocks / set",
      stats ? stats.blocksPerSet.toFixed(2) : "—",
      `${stats?.blocks ?? "—"} blocks in all`,
    ],
    [
      "Digs / set",
      stats ? stats.digsPerSet.toFixed(2) : "—",
      `${stats?.digs ?? "—"} digs in all`,
    ],
  ] as const;
  return (
    <main
      className="pub-page pro-page"
      data-zone="athletic"
      id="main"
      tabIndex={-1}
    >
      <script
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(professionalTeamJsonLd(team)),
        }}
        type="application/ld+json"
      />
      <section aria-labelledby="team-title" className="site-wrap pub-hero">
        <div className="pub-hero__copy td-rise">
          <SectionHeadline id="team-title" level={1}>
            {team.name}
          </SectionHeadline>
          <ul aria-label="About this team" className="pub-chips">
            <li>
              <StatusChip tone="neutral">Official FIVB team</StatusChip>
            </li>
            {team.countryCode ? (
              <li>
                <CountryChip code={team.countryCode} />
              </li>
            ) : null}
          </ul>
          <p className="site-lead">
            This partnership’s official box scores, form, roster and Duna match
            record in one place.
          </p>
          <div className="site-actions">
            <Link className="site-link" href="/pro">
              <Icon name="chevron-left" size="inline" />
              <span>Pro Tour</span>
            </Link>
          </div>
        </div>
        <Surface
          as="section"
          aria-label="Record"
          className="pro-record td-rise"
          variant="night-court"
        >
          <p className="pro-record__label">Record</p>
          <p className="pro-record__value td-num">
            {team.record.wins}–{team.record.losses}
          </p>
          <p className="pro-record__meta td-num">
            {team.record.matches} official matches
          </p>
        </Surface>
      </section>

      <ProfileSection id="numbers-title" title="The numbers">
        <dl className="pub-figures">
          {figures.map(([label, value, detail]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>
                <span className="pub-figures__value td-num">{value}</span>
                <span className="site-meta td-num">{detail}</span>
              </dd>
            </div>
          ))}
        </dl>
        {team.trends.length > 0 ? <TeamTrend points={team.trends} /> : null}
      </ProfileSection>

      <ProfileSection id="roster-title" title="The players behind the numbers">
        <ul aria-label="Roster" className="pub-rows">
          {team.players.map((player) => {
            const body = (
              <>
                <span className="pro-cell-team">
                  <Avatar name={player.name} size="md" src={player.avatarUrl} />
                  <span className="pub-row__main">
                    <b>{player.name}</b>
                    {player.publicPath ? (
                      <span className="site-meta">Duna profile</span>
                    ) : null}
                  </span>
                </span>
                <span className="pub-row__fig">
                  <small>Duna Rating</small>
                  <span className="td-num">
                    {player.dunaRating !== undefined
                      ? player.dunaRating.toFixed(2)
                      : "—"}
                  </span>
                </span>
              </>
            );
            return (
              <li key={player.personId ?? player.name}>
                {player.publicPath ? (
                  <Link
                    className="pub-row pub-row--link"
                    href={player.publicPath}
                  >
                    {body}
                  </Link>
                ) : (
                  <div className="pub-row">{body}</div>
                )}
              </li>
            );
          })}
        </ul>
      </ProfileSection>

      <ProfileSection id="archive-title" title="Official results">
        {team.matches.length === 0 ? (
          <Quiet>No official results yet.</Quiet>
        ) : (
          <ul aria-label="Official results" className="pub-rows">
            {team.matches.map((match) => {
              const body = (
                <>
                  <span className="pub-row__main">
                    <b>vs {match.opponent}</b>
                    <span className="site-meta">
                      <span className="td-num">
                        {matchDate(match.occurredAt)}
                      </span>{" "}
                      · {match.eventName}
                    </span>
                  </span>
                  <span className="pub-row__fig">
                    <small>
                      {match.result === "win"
                        ? "Win"
                        : match.result === "loss"
                          ? "Loss"
                          : "Final"}
                    </small>
                    <span className="td-num">
                      {match.sets.map((set) => `${set.a}–${set.b}`).join(", ")}
                    </span>
                  </span>
                </>
              );
              return (
                <li key={match.matchId}>
                  {match.canonicalPath ? (
                    <Link
                      className="pub-row pub-row--link"
                      href={match.canonicalPath}
                    >
                      {body}
                    </Link>
                  ) : (
                    <div className="pub-row">{body}</div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </ProfileSection>
    </main>
  );
}
