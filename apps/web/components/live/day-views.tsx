"use client";

import { Icon } from "@duna/ui/icons";
import {
  BracketMatch,
  CourtMap,
  DayTimeline,
  EmptyState,
  FloatingAction,
  Glass,
  NoticePill,
  NumberRoll,
  PathBranch,
  PathBranches,
  PoolTable,
  StatusChip,
  Surface,
  TimelineRow,
} from "@duna/ui/tideline";
import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "@/components/site/site-link";
import {
  clock,
  correctionSentence,
  courtLabel,
  dayRows,
  matchData,
  matchNote,
  matchesAhead,
  opponentOf,
  pathView,
  poolNote,
  poolRows,
  recentCourtChange,
  sideName,
  upInWords,
  type LiveDay,
  type LiveDayEntry,
  type LivePlayerDay,
  type LiveSnapshot,
} from "./live-model";
import { useLivePoll, useTeamFollow } from "./live-provider";
import { FollowControl, LiveSyncNote, MatchLink } from "./live-views";

function teamIdsOf(day: LiveDay): string[] {
  return day.entries.flatMap((entry) => (entry.team ? [entry.team.id] : []));
}

function poolOf(snapshot: LiveSnapshot, entry: LiveDayEntry) {
  const key = entry.path?.pool?.key;
  if (!key) return undefined;
  return snapshot.divisions
    .find((division) => division.id === entry.division.id)
    ?.pools.find((pool) => pool.key === key);
}

function Paths({
  entry,
  timeZone,
  who,
}: {
  readonly entry: LiveDayEntry;
  readonly timeZone: string;
  readonly who: "you" | "they";
}) {
  const view = pathView(entry.path, timeZone, who);
  if (!view.summary && view.branches.length === 0) return null;
  return (
    <>
      {view.summary ? <p className="live-lead">{view.summary}</p> : null}
      {view.branches.length ? (
        <PathBranches label="What happens next">
          {view.branches.map((branch) => (
            <PathBranch
              condition={branch.condition}
              detail={branch.detail}
              key={branch.condition}
              lead={branch.lead}
              outcome={branch.outcome}
              then={branch.then}
            />
          ))}
        </PathBranches>
      ) : null}
    </>
  );
}

/**
 * What a corrected result changed for this team, in one sentence. The
 * reason is the club's own and is never shown.
 */
function CorrectionNote({
  day,
  timeZone,
  who,
}: {
  readonly day: LiveDay;
  readonly timeZone: string;
  readonly who: "you" | "they";
}) {
  const sentence = correctionSentence(day, timeZone, who);
  if (!sentence) return null;
  return (
    <p className="live-corrected-note" data-correction>
      <Icon name="info" size="inline" />
      <span>{sentence}</span>
    </p>
  );
}

function Timeline({
  day,
  timeZone,
  label,
}: {
  readonly day: LiveDay;
  readonly timeZone: string;
  readonly label: string;
}) {
  const rows = dayRows(day, timeZone);
  if (rows.length === 0) {
    return (
      <EmptyState
        description="Matches appear here when the organiser publishes the draw."
        title="No matches yet"
      />
    );
  }
  return (
    <DayTimeline label={label}>
      {rows.map((row) => (
        <TimelineRow
          data-match={row.id}
          detail={row.detail}
          key={row.id}
          state={row.state}
          status={
            <StatusChip tone={row.status.tone}>{row.status.words}</StatusChip>
          }
          time={row.time}
          title={row.title}
        />
      ))}
    </DayTimeline>
  );
}

interface DayData {
  readonly day: LiveDay;
  readonly snapshot: LiveSnapshot;
}

/**
 * A player's or a team's public day: where they are right now, today in
 * order, what the format guarantees next, and results. Every name and court
 * is the server's own; a junior reads "First L." here because that is what
 * was returned.
 */
export function SubjectDay({
  slug,
  subjectId,
  initial,
  version,
  live,
  viewer,
}: {
  readonly slug: string;
  /** The page's address id (`playerKey`, or `team.<id>`). */
  readonly subjectId: string;
  readonly initial: DayData;
  readonly version: string;
  readonly live: boolean;
  readonly viewer: {
    readonly signedIn: boolean;
    readonly ownTeamIds: readonly string[];
    readonly followedTeamIds: readonly string[];
  };
}) {
  const [data, setData] = useState(initial);
  const { day, snapshot } = data;
  const timeZone = day.event.timezone;
  const sync = useLivePoll<DayData>({
    url: `/api/live/${encodeURIComponent(slug)}/day?subject=${encodeURIComponent(subjectId)}`,
    version,
    timeZone,
    intervalMs: live ? 5_000 : 30_000,
    onData: setData,
  });
  const follow = useTeamFollow({
    slug,
    sessionId: day.event.id,
    signedIn: viewer.signedIn,
    ownTeamIds: viewer.ownTeamIds,
    followedTeamIds: viewer.followedTeamIds,
  });
  const next = day.next;
  const nextEntry = day.entries.find((entry) =>
    entry.matches.some((match) => match.id === next?.id),
  );
  const against = next ? opponentOf(next, nextEntry?.team?.id) : undefined;
  const ahead = next ? matchesAhead(snapshot, next) : undefined;
  const results = day.entries
    .flatMap((entry) =>
      entry.matches
        .filter((match) => match.state === "decided")
        .map((match) => ({ match, teamId: entry.team?.id })),
    )
    .sort(
      (left, right) =>
        Date.parse(right.match.completedAt ?? right.match.scheduledAt ?? "") -
        Date.parse(left.match.completedAt ?? left.match.scheduledAt ?? ""),
    );
  const subjectTeams = new Set(teamIdsOf(day));
  return (
    <div className="live-subject">
      <Surface
        aria-label="Right now"
        as="section"
        className="live-rightnow"
        variant="first-light"
      >
        <h2 className="live-h3">Right now</h2>
        {next ? (
          <>
            <p className="live-rightnow__answer">
              {next.state === "live" ? (
                <StatusChip tone="live">
                  {next.court
                    ? `Playing now on ${next.court.name}`
                    : "Playing now"}
                </StatusChip>
              ) : (
                <StatusChip tone={next.state === "called" ? "warn" : "neutral"}>
                  {next.state === "called"
                    ? "Called to court"
                    : (upInWords(ahead, "They're") ?? "Next match")}
                </StatusChip>
              )}
            </p>
            <p className="live-rightnow__where">
              {next.court ? (
                <span className="live-rightnow__court">
                  Court{" "}
                  <NumberRoll
                    announce
                    label="Court"
                    value={courtLabel(next.court.name)}
                  />
                </span>
              ) : null}
              <span>
                {[
                  clock(next.scheduledAt, timeZone),
                  against ? `against ${sideName(against)}` : next.label,
                ]
                  .filter(Boolean)
                  .join(", ")}
              </span>
            </p>
            <p className="live-meta">
              {next.divisionName}, {next.label}
              {next.state === "live" && matchNote(next)
                ? `. ${matchNote(next)}`
                : ""}
            </p>
          </>
        ) : (
          <p className="live-lead">
            {day.entries.some((entry) => entry.matches.length)
              ? "No more matches to play today."
              : "No matches yet. They appear here when the draw is published."}
          </p>
        )}
        <LiveSyncNote sync={sync} what="this player's day" />
      </Surface>
      <CorrectionNote day={day} timeZone={timeZone} who="they" />

      {day.entries.map((entry) =>
        entry.team ? (
          <section
            aria-label={`${entry.team.name}, ${entry.division.name}`}
            className="live-subject__team"
            key={entry.division.id}
          >
            <p className="live-subject__teamline">
              <span>
                <strong>{entry.team.name}</strong>
                <span className="live-meta"> {entry.division.name}</span>
              </span>
            </p>
            <FollowControl
              follow={follow}
              teamId={entry.team.id}
              teamName={entry.team.name}
            />
          </section>
        ) : null,
      )}

      <section aria-labelledby="live-today" className="live-block">
        <h2 className="live-h2" id="live-today">
          Today
        </h2>
        <Timeline day={day} label="Today's matches" timeZone={timeZone} />
      </section>

      {day.entries.some(
        (entry) =>
          pathView(entry.path, timeZone).branches.length ||
          pathView(entry.path, timeZone).summary,
      ) ? (
        <section aria-labelledby="live-next" className="live-block">
          <h2 className="live-h2" id="live-next">
            What happens next
          </h2>
          <p className="live-meta">
            Only what the format guarantees. No predictions.
          </p>
          {day.entries.map((entry) => (
            <div className="live-block__entry" key={entry.division.id}>
              {day.entries.length > 1 ? (
                <h3 className="live-h3">{entry.division.name}</h3>
              ) : null}
              <Paths entry={entry} timeZone={timeZone} who="they" />
              {poolOf(snapshot, entry) ? (
                <>
                  <PoolTable
                    advance={poolOf(snapshot, entry)!.advanceCount}
                    caption={`${entry.division.name}, Pool ${entry.path!.pool!.key}`}
                    rows={poolRows(poolOf(snapshot, entry)!, subjectTeams)}
                    showCaption
                  />
                  <p className="live-meta">
                    {poolNote(poolOf(snapshot, entry)!)}
                  </p>
                </>
              ) : null}
            </div>
          ))}
        </section>
      ) : null}

      <section aria-labelledby="live-results" className="live-block">
        <h2 className="live-h2" id="live-results">
          Results
        </h2>
        {results.length ? (
          <ol className="live-path__list">
            {results.map(({ match }) => (
              <BracketMatch
                as="li"
                key={match.id}
                linkAs={MatchLink}
                match={{
                  ...matchData(match, timeZone, subjectTeams, slug),
                  meta: [match.label, match.court?.name]
                    .filter(Boolean)
                    .join(", "),
                }}
                roundName={match.label}
              />
            ))}
          </ol>
        ) : (
          <p className="live-lead">No results yet.</p>
        )}
      </section>
      <p className="live-meta">
        <Link href={`/events/${slug}/players`} prefetch={false}>
          Find another player
        </Link>
      </p>
    </div>
  );
}

/**
 * My day at an event (`/app/events/[slug]`): the court as the answer, the
 * courts with mine lit, how many matches until I am up, the day in order,
 * what each result leads to and my pool. A court change turns the number
 * over once and floats one notice; offline keeps the last answer with its
 * time.
 */
export function MyDay({
  slug,
  initial,
  version,
  live,
  who,
  directionsHref,
  keepScore,
  placing,
}: {
  readonly slug: string;
  readonly initial: {
    readonly day: LivePlayerDay;
    readonly snapshot: LiveSnapshot;
  };
  readonly version: string;
  readonly live: boolean;
  /** "you", or the junior's first name when a guardian is acting for them. */
  readonly who:
    | { readonly kind: "you" }
    | { readonly kind: "junior"; readonly name: string };
  /** Directions to the venue, when the event has a place. */
  readonly directionsHref?: string;
  /**
   * "Keep score" for one match (or why not), as the server decided when
   * the page was rendered. Shown only while that match is still the next.
   */
  readonly keepScore?: { readonly matchId: string; readonly offer: ReactNode };
  /** Shown under the day once results are confirmed: the final placing. */
  readonly placing?: ReactNode;
}) {
  const [data, setData] = useState(initial);
  const { day, snapshot } = data;
  const timeZone = day.event.timezone;
  const sync = useLivePoll<typeof initial>({
    url: `/api/live/${encodeURIComponent(slug)}/day?mine=1`,
    version,
    timeZone,
    intervalMs: live ? 5_000 : 30_000,
    onData: setData,
  });
  const next = day.next;
  const nextEntry = day.entries.find((entry) =>
    entry.matches.some((match) => match.id === next?.id),
  );
  const against = next ? opponentOf(next, nextEntry?.team?.id) : undefined;
  const ahead = next ? matchesAhead(snapshot, next) : undefined;
  const mineTeams = new Set(teamIdsOf(day));
  const subject = who.kind === "you" ? "You're" : `${who.name} is`;
  const possessive = who.kind === "you" ? "Your" : `${who.name}'s`;

  // A court that changes while the page is open is said once, for a while.
  const court = next?.court?.name;
  const lastCourt = useRef(court);
  const [moved, setMoved] = useState<string | undefined>(() =>
    recentCourtChange(next, Date.now()),
  );
  useEffect(() => {
    const before = lastCourt.current;
    lastCourt.current = court;
    if (!before || !court || before === court) return;
    setMoved(`Court changed: ${courtLabel(before)} to ${courtLabel(court)}`);
  }, [court]);
  useEffect(() => {
    if (!moved) return;
    const timer = window.setTimeout(() => setMoved(undefined), 20_000);
    return () => window.clearTimeout(timer);
  }, [moved]);

  const courts = snapshot.courts.map((entry) => courtLabel(entry.court.name));
  const inPlay = snapshot.courts
    .filter((entry) => entry.now?.state === "live")
    .map((entry) => courtLabel(entry.court.name));
  const up =
    next?.state === "called"
      ? `Go to ${next.court?.name ?? "your court"} now`
      : next?.state === "live"
        ? `${subject} playing now`
        : upInWords(ahead, subject);
  const pool = nextEntry
    ? poolOf(snapshot, nextEntry)
    : day.entries.map((entry) => poolOf(snapshot, entry)).find(Boolean);
  const poolEntry = nextEntry?.path?.pool
    ? nextEntry
    : day.entries.find((entry) => entry.path?.pool);

  return (
    <div className="live-myday" data-state={sync.state}>
      <Surface
        aria-labelledby="myday-title"
        as="section"
        className="live-myday__hero"
        variant="night-court"
      >
        <div className="live-myday__answer">
          <p className="live-myday__event">
            {day.event.title}
            {nextEntry ? `, ${nextEntry.division.name}` : ""}
          </p>
          <h1 className="live-myday__title" id="myday-title">
            {next ? `${possessive} next match` : `${possessive} day`}
          </h1>
          {next ? (
            <>
              <p className="live-myday__court">
                {next.court ? (
                  <>
                    Court{" "}
                    <NumberRoll
                      announce
                      label="Court"
                      value={courtLabel(next.court.name)}
                    />
                  </>
                ) : (
                  "Court to be set"
                )}
              </p>
              <p className="live-myday__when">
                {[
                  clock(next.scheduledAt, timeZone),
                  against ? `against ${sideName(against)}` : next.label,
                ]
                  .filter(Boolean)
                  .join(", ")}
              </p>
              <div className="live-myday__chips">
                {up ? (
                  <Glass className="live-myday__up" variant="compact">
                    {next.state === "live" ? (
                      <StatusChip tone="live">{up}</StatusChip>
                    ) : (
                      up
                    )}
                  </Glass>
                ) : null}
              </div>
              {keepScore && keepScore.matchId === next.id
                ? keepScore.offer
                : null}
            </>
          ) : placing ? (
            placing
          ) : (
            <p className="live-myday__when">
              {day.entries.some((entry) => entry.matches.length)
                ? "No more matches to play today."
                : "Your matches appear here when the draw is published."}
            </p>
          )}
          <LiveSyncNote sync={sync} what="your day" />
        </div>
        {courts.length ? (
          <Glass className="live-myday__map">
            <CourtMap
              caption={
                next?.court
                  ? `${next.court.name} is lit. Courts with a dot are in play.`
                  : "Courts with a dot are in play."
              }
              columns={Math.min(8, courts.length)}
              courts={courts}
              live={inPlay}
              mine={next?.court ? courtLabel(next.court.name) : undefined}
            />
          </Glass>
        ) : null}
      </Surface>

      <CorrectionNote
        day={day}
        timeZone={timeZone}
        who={who.kind === "you" ? "you" : "they"}
      />
      <div className="live-myday__body">
        <section aria-labelledby="myday-day" className="live-block">
          <h2 className="live-h2" id="myday-day">
            {possessive} day
          </h2>
          <Timeline
            day={day}
            label={`${possessive} matches in order`}
            timeZone={timeZone}
          />
        </section>
        <div className="live-myday__side">
          {day.entries.some(
            (entry) =>
              pathView(entry.path, timeZone).branches.length ||
              pathView(entry.path, timeZone).summary,
          ) ? (
            <section aria-labelledby="myday-next" className="live-block">
              <h2 className="live-h2" id="myday-next">
                What happens next
              </h2>
              {day.entries.map((entry) => (
                <div className="live-block__entry" key={entry.division.id}>
                  {day.entries.length > 1 ? (
                    <h3 className="live-h3">{entry.division.name}</h3>
                  ) : null}
                  <Paths
                    entry={entry}
                    timeZone={timeZone}
                    who={who.kind === "you" ? "you" : "they"}
                  />
                </div>
              ))}
            </section>
          ) : null}
          {pool && poolEntry ? (
            <section aria-labelledby="myday-pool" className="live-block">
              <h2 className="live-h2" id="myday-pool">
                Pool {pool.key}
              </h2>
              <PoolTable
                advance={pool.advanceCount}
                caption={`${poolEntry.division.name}, Pool ${pool.key}`}
                rows={poolRows(pool, mineTeams)}
              />
              <p className="live-meta">{poolNote(pool)}</p>
            </section>
          ) : null}
          <p className="live-meta">
            <Link href={`/events/${slug}/bracket`} prefetch={false}>
              Bracket and pools
            </Link>
            {" · "}
            <Link href={`/events/${slug}/players`} prefetch={false}>
              Find a player
            </Link>
          </p>
        </div>
      </div>
      {moved ? (
        <NoticePill
          aboveBar
          className="live-myday__notice"
          icon={<Icon name="pin" size="inline" />}
        >
          {moved}
        </NoticePill>
      ) : null}
      {directionsHref ? (
        <FloatingAction
          aboveBar
          className="live-fab"
          href={directionsHref}
          icon={<Icon name="directions" />}
          label="Take me there"
          rel="noreferrer"
          target="_blank"
        />
      ) : null}
    </div>
  );
}
