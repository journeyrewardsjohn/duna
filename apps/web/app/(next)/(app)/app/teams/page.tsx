import "@/components/player/player.css";
import "@/components/player/teams/teams.css";

import { Button, Card, EmptyState, Icon } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { sessionsFor, sessionsWaiting } from "@duna/core";
import { teamCount } from "@/components/club-entry/entry-model";
import { eventLine } from "@/components/club-entry/event-words";
import { ReadFailed } from "@/components/player/states";
import { ComingList } from "@/components/player/teams/coming-list";
import { NoticeList } from "@/components/player/teams/notice-list";
import { loadTeamsHub } from "@/components/player/teams/teams-data";
import {
  noticesFor,
  publishedLine,
  type ResultCard,
  resultCardLine,
  resultPath,
  resultsFor,
  teamPath,
} from "@/components/player/teams/teams-model";
import { TryoutList } from "@/components/player/teams/tryout-list";

export const metadata: Metadata = {
  title: "Tryouts and teams",
  description: "Tryouts to sign up for, your results and your team.",
};

function first(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value)
    ? value
    : undefined;
}

/**
 * Tryouts and teams (`/app/teams`, TEAMS-WEB): results first (a sealed one is
 * the page's one main action), then the notices, then the tryouts open to the
 * person and the juniors they act for (`?program=` narrows it to one
 * program). Acting for a junior shows only the junior's.
 */
export default async function TeamsPage({
  searchParams,
}: {
  readonly searchParams: Promise<
    Readonly<Record<string, string | string[] | undefined>>
  >;
}) {
  const programId = first((await searchParams).program);
  const [hub, viewerTimeZone] = await Promise.all([
    loadTeamsHub(programId),
    headers().then(
      (list) => list.get("x-vercel-ip-timezone") ?? "America/Los_Angeles",
    ),
  ]);
  const acting = hub.session.actingFor;
  const actingId = acting?.personId ?? null;
  const results = hub.results.ok ? resultsFor(hub.results.value, actingId) : [];
  const notices = hub.notices.ok ? noticesFor(hub.notices.value, actingId) : [];
  const coming = hub.coming.ok ? sessionsFor(hub.coming.value, actingId) : [];
  const waiting = sessionsWaiting(coming);
  const firstSealed = results.find((card) => card.state === "sealed");

  return (
    <div className="pp tm-hub">
      <header className="pp-head">
        <div className="pp-head__text">
          <h1 className="td-display pp-title">
            {acting
              ? `${acting.firstName}’s tryouts and teams`
              : "Tryouts and teams"}
          </h1>
          <p className="td-lead">
            Say if you’re coming to practice, sign up for a club’s tryout, and
            open your result when it’s out.
          </p>
        </div>
      </header>

      {!hub.results.ok ? (
        <ReadFailed
          busy={hub.results.busy}
          reference={hub.results.reference}
          what="Your results"
        />
      ) : results.length ? (
        <section aria-labelledby="tm-results" className="tm-section">
          <h2 className="td-heading" id="tm-results">
            Results
          </h2>
          <ul className="tm-list">
            {results.map((card) => (
              <li key={card.resultId}>
                <ResultRow
                  card={card}
                  primary={card === firstSealed}
                  viewerTimeZone={viewerTimeZone}
                />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {acting ? null : !hub.entries.ok ? (
        <ReadFailed
          busy={hub.entries.busy}
          reference={hub.entries.reference}
          what="Your club’s tournaments"
        />
      ) : hub.entries.value.length ? (
        <section aria-labelledby="tm-entries" className="tm-section">
          <h2 className="td-heading" id="tm-entries">
            Your club’s tournaments
          </h2>
          <ul className="tm-list">
            {hub.entries.value.map((entry) => (
              <li key={entry.id}>
                <Card className="tm-result">
                  <span aria-hidden="true" className="tm-result__icon">
                    <Icon name="trophy" size="control" />
                  </span>
                  <div className="tm-result__text">
                    <h3 className="td-title">{entry.event.title}</h3>
                    <p className="td-meta">{eventLine(entry.event)}</p>
                    <p>
                      {entry.clubName} · {teamCount(entry)}
                    </p>
                  </div>
                  <div className="pp-row-actions tm-result__actions">
                    <Button
                      href={`/club-entries/${entry.id}`}
                      variant="secondary"
                    >
                      {entry.payment === "waiting"
                        ? "Finish the payment"
                        : "Open the entry"}
                    </Button>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {!hub.coming.ok ? (
        <ReadFailed
          busy={hub.coming.busy}
          reference={hub.coming.reference}
          what="Your practices"
        />
      ) : coming.length ? (
        <section aria-labelledby="tm-coming" className="tm-section">
          <h2 className="td-heading" id="tm-coming">
            Coming up
            {waiting ? (
              <span className="td-meta td-num"> · {waiting} to answer</span>
            ) : null}
          </h2>
          <ComingList label="Coming up" sessions={coming} />
        </section>
      ) : null}

      {!hub.notices.ok ? (
        <ReadFailed
          busy={hub.notices.busy}
          reference={hub.notices.reference}
          what="Your notices"
        />
      ) : notices.length ? (
        <section aria-labelledby="tm-notices" className="tm-section">
          <h2 className="td-heading" id="tm-notices">
            Notices
          </h2>
          <NoticeList notices={notices} viewerTimeZone={viewerTimeZone} />
        </section>
      ) : null}

      <section aria-labelledby="tm-tryouts" className="tm-section">
        <h2 className="td-heading" id="tm-tryouts">
          {programId ? "Tryouts for this program" : "Tryouts open to you"}
        </h2>
        {!hub.tryouts.ok ? (
          <ReadFailed
            busy={hub.tryouts.busy}
            reference={hub.tryouts.reference}
            what="Tryouts"
          />
        ) : hub.tryouts.value.length ? (
          <TryoutList
            actingForPersonId={actingId}
            tryouts={hub.tryouts.value}
          />
        ) : (
          <EmptyState
            actions={
              programId ? (
                <Button href="/app/teams" variant="secondary">
                  See every tryout
                </Button>
              ) : (
                <Button href="/app/discover" variant="secondary">
                  Find a club
                </Button>
              )
            }
            description={
              acting
                ? `When one of ${acting.firstName}’s clubs opens a tryout, it shows here and you can sign ${acting.firstName} up.`
                : "When one of your clubs opens a tryout, it shows here with the day, time and place, and you can sign up."
            }
            icon="users"
            title="No tryouts open right now"
          />
        )}
      </section>
    </div>
  );
}

function ResultRow({
  card,
  primary,
  viewerTimeZone,
}: {
  readonly card: ResultCard;
  readonly primary: boolean;
  readonly viewerTimeZone: string;
}) {
  return (
    <Card className="tm-result">
      <span aria-hidden="true" className="tm-result__icon">
        <Icon name="league" size="control" />
      </span>
      <div className="tm-result__text">
        <h3 className="td-title">
          {card.programTitle}
          {card.actingAsGuardian ? ` · ${card.person.displayName}` : ""}
        </h3>
        <p className="td-meta">
          {card.organizationName} ·{" "}
          <span className="td-num">
            {publishedLine(
              card.publishedAt,
              card.timezone ?? viewerTimeZone,
              viewerTimeZone,
            )}
          </span>
        </p>
        <p>{resultCardLine(card)}</p>
      </div>
      <div className="pp-row-actions tm-result__actions">
        {card.state === "sealed" ? (
          <Button
            href={resultPath(card.resultId)}
            variant={primary ? "primary" : "secondary"}
          >
            Open your result
          </Button>
        ) : card.state === "opened" && card.teamId ? (
          <>
            {card.answer === "pending" ? (
              <Button
                href={resultPath(card.resultId)}
                variant={primary ? "primary" : "secondary"}
              >
                Answer the club
              </Button>
            ) : (
              <Button
                href={teamPath(card.teamId, card.person.personId)}
                variant="secondary"
              >
                See the team
              </Button>
            )}
            <Button
              href={`${resultPath(card.resultId)}?replay=1`}
              variant="ghost"
            >
              Replay the reveal
            </Button>
          </>
        ) : (
          <Button href={resultPath(card.resultId)} variant="secondary">
            Read the result
          </Button>
        )}
      </div>
    </Card>
  );
}
