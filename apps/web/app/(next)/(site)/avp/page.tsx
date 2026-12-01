import "@/components/live/live.css";
import "@/components/public/public.css";
import "@/components/pro/pro.css";

import {
  BracketTree,
  type BracketMatchData,
  type BracketRoundData,
  Icon,
  SectionHeadline,
  StatusChip,
  Surface,
} from "@duna/ui/tideline";
import type { Metadata } from "next";
import { EventShelf, coverageMatchRow } from "@/components/pro/pro-event-card";
import { MatchRows, OutLink } from "@/components/pro/pro-parts";
import { setsWon, shortStamp } from "@/components/pro/pro-model";
import { ProfileSection } from "@/components/public/section";
import { LinkButton } from "@/components/site/link-button";
import { SiteFab } from "@/components/site/site-fab";
import Link from "@/components/site/site-link";
import {
  avpBracketRound,
  isAvpChampionship,
  selectOfficialAvpCoverage,
  type AvpEvent,
  type AvpMatch,
} from "@/lib/avp";
import { createPublicCaller } from "@/lib/public-api";
import { absolutePublicUrl, serializeJsonLd } from "@/lib/pro-seo";

const officialAvpUrl = "https://avp.com/";
const officialLeagueUrl = "https://avp.com/league/";

export const revalidate = 120;

const description =
  "Follow official AVP.com events, AVP League championships, brackets, live matches, and results on Duna.";

export const metadata: Metadata = {
  title: "AVP beach volleyball events, brackets, and results",
  description,
  alternates: { canonical: absolutePublicUrl("/avp") },
  openGraph: {
    title: "Official AVP coverage on Duna",
    description:
      "AVP events, championship brackets, live matches, and results from official AVP sources.",
    type: "website",
    url: absolutePublicUrl("/avp"),
  },
};

function matchTime(match: AvpMatch): number {
  const value = match.scheduledAt ?? match.playedAt;
  const parsed = value ? Date.parse(value) : Number.NaN;
  return Number.isNaN(parsed) ? 0 : parsed;
}

function lastSync(events: readonly AvpEvent[]): string | undefined {
  const latest = events
    .map((event) => Date.parse(event.lastSyncedAt))
    .filter(Number.isFinite)
    .sort((a, b) => b - a)[0];
  return latest ? shortStamp(new Date(latest).toISOString()) : undefined;
}

function championshipRounds(matches: readonly AvpMatch[]): BracketRoundData[] {
  return (["Quarterfinals", "Semifinals", "Final"] as const)
    .map((round) => ({
      id: round,
      name: round,
      matches: matches
        .filter((match) => avpBracketRound(match) === round)
        .toSorted((a, b) => matchTime(a) - matchTime(b))
        .map((match): BracketMatchData => {
          const row = coverageMatchRow(match);
          return {
            id: match.id,
            status:
              row.status === "completed"
                ? "final"
                : row.status === "live"
                  ? "live"
                  : "scheduled",
            href: match.canonicalPath,
            meta: row.when,
            teams: [
              {
                name: match.teamA.label,
                score: row.sets.length ? setsWon(row.sets, "A") : undefined,
                winner: row.winner === "A",
              },
              {
                name: match.teamB.label,
                score: row.sets.length ? setsWon(row.sets, "B") : undefined,
                winner: row.winner === "B",
              },
            ],
          };
        }),
    }))
    .filter((round) => round.matches.length > 0);
}

/**
 * Official AVP coverage (`/avp`): AVP League championships as brackets,
 * events now and next, the latest results and the season archive, from
 * the professional feeds AVP.com publishes, and nothing else.
 */
export default async function AvpPage() {
  const caller = createPublicCaller();
  const coverage = await caller.public.proCoverage().catch(() => undefined);
  const avp = selectOfficialAvpCoverage(coverage);
  const championships = avp.events.filter(isAvpChampionship);
  const active = avp.events.filter(
    (event) => event.status === "live" || event.status === "upcoming",
  );
  const finished = avp.events.filter((event) => event.status === "completed");
  const rows = avp.matches.map((match) => ({
    match,
    row: coverageMatchRow(match),
  }));
  const completed = rows.filter(({ row }) => row.status === "completed");
  const latest = completed
    .toSorted((a, b) => matchTime(b.match) - matchTime(a.match))
    .slice(0, 10)
    .map(({ row }) => row);
  const liveCount = rows.filter(({ row }) => row.status === "live").length;
  const synced = lastSync(avp.events);
  // Without the feed the counts are unknown, not zero.
  const count = (value: number) => (coverage ? value : "—");
  const structuredData = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    "@id": `${absolutePublicUrl("/avp")}#webpage`,
    url: absolutePublicUrl("/avp"),
    name: "Official AVP beach volleyball coverage",
    description,
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: avp.events.length,
      itemListElement: avp.events.map((event, index) => ({
        "@type": "ListItem",
        position: index + 1,
        name: event.name,
        url: absolutePublicUrl(`/events/${event.slug}`),
      })),
    },
  };

  return (
    <main
      className="pub-page pro-page"
      data-zone={liveCount > 0 ? "live" : "athletic"}
      id="main"
      tabIndex={-1}
    >
      <script
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(structuredData) }}
        type="application/ld+json"
      />
      <section aria-labelledby="avp-title" className="site-wrap pub-hero">
        <div className="pub-hero__copy td-rise">
          {liveCount > 0 ? (
            <StatusChip tone="live">
              {`${liveCount} live ${liveCount === 1 ? "match" : "matches"}`}
            </StatusChip>
          ) : null}
          <SectionHeadline id="avp-title" level={1}>
            Every official AVP event. One clear bracket.
          </SectionHeadline>
          <p className="site-lead">
            AVP League championships, Heritage events, scheduled matchups and
            final scores. Only professional events published by AVP.com: not AVP
            America or third-party listings.
          </p>
          <div className="site-actions">
            <LinkButton
              className="site-wide-only"
              href="/pro?tour=avp"
              variant="primary"
            >
              AVP on the Pro Tour
            </LinkButton>
            <OutLink href={officialLeagueUrl}>Official AVP League</OutLink>
          </div>
        </div>
        <dl className="pub-figures pro-avp-figures td-rise">
          <div>
            <dt>Official events</dt>
            <dd>
              <span className="pub-figures__value td-num">
                {count(avp.events.length)}
              </span>
            </dd>
          </div>
          <div>
            <dt>Match results</dt>
            <dd>
              <span className="pub-figures__value td-num">
                {count(completed.length)}
              </span>
            </dd>
          </div>
          <div>
            <dt>Championships</dt>
            <dd>
              <span className="pub-figures__value td-num">
                {count(championships.length)}
              </span>
            </dd>
          </div>
          <div>
            <dt>Last Duna sync</dt>
            <dd>
              <span className="pub-figures__value td-num">
                {synced ?? "Waiting"}
              </span>
              {synced ? <span className="site-meta">UTC</span> : null}
            </dd>
          </div>
        </dl>
      </section>

      <ProfileSection
        id="championships-title"
        lead="Quarterfinals advance into the semifinals and the championship match as official AVP results update."
        title="Brackets and outcomes"
      >
        {championships.length > 0 ? (
          championships.map((event) => {
            const rounds = championshipRounds(
              avp.matches.filter(
                (match) => match.externalEventId === event.externalEventId,
              ),
            );
            return (
              <section
                aria-label={event.name}
                className="pro-block"
                key={event.id}
              >
                <h3 className="site-h4">
                  {event.name}{" "}
                  <span className="site-meta">
                    {event.genderCategory}
                    {event.location ? ` · ${event.location}` : ""}
                  </span>
                </h3>
                {rounds.length > 0 ? (
                  <div className="live-bracket">
                    <BracketTree
                      label={`${event.name} bracket`}
                      linkAs={Link}
                      rounds={rounds}
                    />
                  </div>
                ) : (
                  <p className="site-meta">
                    The matchups are pending from the official bracket.
                  </p>
                )}
                <Link
                  className="site-link"
                  href={`/events/${event.slug}`}
                  prefetch={false}
                >
                  <span>The full event</span>
                  <Icon name="chevron-right" size="inline" />
                </Link>
              </section>
            );
          })
        ) : (
          <Surface className="pub-empty" radius="panel" variant="first-light">
            <p>
              The current championship bracket is waiting for its next official
              AVP sync.
            </p>
          </Surface>
        )}
      </ProfileSection>

      {active.length > 0 ? (
        <ProfileSection id="active-title" title="AVP events now and next">
          <EventShelf
            events={active}
            id="avp-active"
            title="Live and scheduled"
          />
        </ProfileSection>
      ) : null}

      <ProfileSection id="results-title" title="Latest AVP results">
        {latest.length > 0 ? (
          <MatchRows label="Latest AVP results" matches={latest} />
        ) : (
          <p className="pro-quiet">
            Official AVP results appear after the next completed match sync.
          </p>
        )}
      </ProfileSection>

      {finished.length > 0 ? (
        <ProfileSection id="archive-title" title="Season archive">
          <EventShelf
            events={finished}
            id="avp-finished"
            title="Completed official events"
          />
        </ProfileSection>
      ) : null}

      <section className="site-wrap pub-sec">
        <p className="site-meta">
          Event identity, brackets, schedules and results come only from the AVP
          League and professional tournament feeds published by AVP.com.{" "}
          <a href={officialAvpUrl} rel="noreferrer" target="_blank">
            AVP.com
            <span className="td-sr"> (opens in a new tab)</span>
          </a>
        </p>
      </section>
      <SiteFab href="/pro?tour=avp" label="AVP on the Pro Tour" />
    </main>
  );
}
