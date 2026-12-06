"use client";

import { Icon } from "@duna/ui/icons";
import {
  BracketMatch,
  BracketTree,
  Button,
  CourtCard,
  CourtMap,
  DayTimeline,
  EmptyState,
  Glass,
  PoolTable,
  StatusChip,
  Surface,
  SyncStatus,
  TimelineRow,
  type StatusTone,
} from "@duna/ui/tideline";
import Link from "@/components/site/site-link";
import type { LiveMatchCard } from "@duna/api";
import type { ComponentProps } from "react";
import {
  bracketSections,
  clock,
  correctedWords,
  matchHref,
  scorekeeperLine,
  servingWords,
  courtLabel,
  courtsShown,
  liveMatches,
  matchData,
  matchIsOver,
  matchNote,
  matchTeams,
  poolNote,
  poolRows,
  setsWords,
  sideName,
  teamNameOf,
  teamPathMatches,
  whereWhen,
  type LiveDivisionView,
} from "./live-model";
import { useLive, type LiveFollow, type LiveSync } from "./live-provider";
import { BoardLine, PointTrail, useMatchTrail, type TrailData } from "./points";

/**
 * The page's data state in words, under content that stays on screen:
 * "Updating", "Offline. Showing 10:32 AM", "Could not load" with a reference
 * and one "Try again". Nothing while all is well. It keeps its line, so the
 * page never moves when it speaks.
 */
export function LiveSyncNote({
  sync,
  what = "the latest scores",
}: {
  readonly sync: LiveSync;
  readonly what?: string;
}) {
  return (
    <p className="live-sync" data-state={sync.state}>
      <SyncStatus
        action={
          sync.state === "failed" ? (
            <Button onClick={sync.retry} size="sm" variant="secondary">
              Try again
            </Button>
          ) : undefined
        }
        asOf={sync.asOf}
        failedText={`We couldn't reach ${what}.`}
        reference={sync.reference}
        state={sync.state}
      />
    </p>
  );
}

/** `LiveSyncNote` for the event's shared snapshot. */
export function EventSyncNote() {
  const { sync } = useLive();
  return <LiveSyncNote sync={sync} />;
}

/** The small mark of a corrected result, with its time. Never a reason. */
export function CorrectedMark({
  match,
  timeZone,
}: {
  readonly match: Pick<LiveMatchCard, "corrected">;
  readonly timeZone: string;
}) {
  const words = correctedWords(match, timeZone);
  if (!words) return null;
  return (
    <span className="live-corrected">
      <Icon name="info" size="chip" />
      {words}
    </span>
  );
}

function useDivision(
  divisionId: string | undefined,
): LiveDivisionView | undefined {
  const { snapshot } = useLive();
  return (
    snapshot.divisions.find((division) => division.id === divisionId) ??
    snapshot.divisions[0]
  );
}

/**
 * Follow or pin a team. Signed in, the follow is stored and brings the
 * team's court and result notices; signed out, the team is pinned on this
 * device and nothing is sent. The words under the button say which.
 */
export function FollowControl({
  follow,
  teamId,
  teamName,
}: {
  readonly follow: LiveFollow;
  readonly teamId: string;
  readonly teamName: string;
}) {
  if (follow.own.has(teamId)) {
    return <p className="live-follow__note">This is your team.</p>;
  }
  const on = follow.isFollowing(teamId);
  const verb = follow.signedIn ? "Follow" : "Pin";
  const done = follow.signedIn ? "Following" : "Pinned";
  return (
    <div className="live-follow">
      <Button
        aria-label={on ? `${done}: ${teamName}` : `${verb} ${teamName}`}
        aria-pressed={on}
        disabled={follow.pending}
        onClick={() => void follow.toggle(teamId)}
        size="sm"
        variant="secondary"
      >
        {on ? <Icon name="check" size="inline" /> : null}
        {on ? done : `${verb} this team`}
      </Button>
      <p className="live-follow__note" role="status">
        {follow.signedIn
          ? on
            ? "You'll get this team's court, time and result notices."
            : "Follow to get this team's court, time and result notices."
          : on
            ? "Pinned on this device. Nothing is saved to an account."
            : "Pins stay on this device: no account, and no notices."}
      </p>
      {follow.error ? (
        <p className="live-follow__error" role="alert">
          {follow.error.message}
          {follow.error.reference ? ` Reference ${follow.error.reference}` : ""}
        </p>
      ) : null}
    </div>
  );
}

/** `FollowControl` inside the event's `LiveProvider`. */
export function FollowButton(props: {
  readonly teamId: string;
  readonly teamName: string;
}) {
  const { follow } = useLive();
  return <FollowControl follow={follow} {...props} />;
}

/**
 * Event day: the Night court panel under the photograph, with the match in
 * play on glass. The only Solar on the page is its "Live" chip. Rendered on
 * the server with the score at request time; the digits roll as points land.
 */
export function LiveNowPanel({
  initialTrail,
}: {
  /** The lead match's run of play as the server rendered it. */
  readonly initialTrail?: {
    readonly matchId: string;
    readonly trail: TrailData;
  };
}) {
  const { snapshot, slug, timeZone } = useLive();
  const playing = liveMatches(snapshot);
  const lead = playing[0];
  const trail = useMatchTrail(lead?.id, lead?.points?.entries, initialTrail);
  if (!lead) return null;
  const keeper = scorekeeperLine(lead.scorekeeper);
  const next = snapshot.divisions
    .find((division) => division.id === lead.divisionId)
    ?.matches.filter((match) => match.bracket !== "pool" && !matchIsOver(match))
    .at(-1);
  // STREAMS: the lead match's stream, else another match in play with one.
  const watchable = lead.streams
    ? lead
    : playing.find((match) => match.streams);
  return (
    <Surface
      aria-label="Live now"
      as="section"
      className="live-now"
      id="live"
      variant="night-court"
    >
      <div className="live-now__copy">
        <StatusChip tone="live">
          {lead.court ? `Live on ${lead.court.name}` : "Live now"}
        </StatusChip>
        <h2 className="live-now__title">
          {lead.divisionName}, {lead.label.toLowerCase()}
        </h2>
        <p className="live-now__lead">
          Scores update as points are called.
          {playing.length > 1 ? ` ${playing.length} matches are in play.` : ""}
        </p>
        <p className="live-now__links">
          {watchable ? (
            <Link
              className="live-now__link"
              data-watch={watchable.id}
              href={`${matchHref(slug, watchable.id)}#watch`}
              prefetch={false}
            >
              <Icon name="media-play" size="inline" />
              {watchable.id === lead.id
                ? "Watch"
                : `Watch ${watchable.court?.name ?? matchTeams(watchable)}`}
            </Link>
          ) : null}
          <Link
            className="live-now__link"
            href={matchHref(slug, lead.id)}
            prefetch={false}
          >
            Point by point
            <Icon name="chevron-right" size="inline" />
          </Link>
          <Link
            className="live-now__link"
            href={`/events/${slug}/courts`}
            prefetch={false}
          >
            {courtsShown(snapshot) ? "All courts" : "All matches"}
            <Icon name="chevron-right" size="inline" />
          </Link>
        </p>
      </div>
      <Glass className="live-now__score" data-match={lead.id}>
        <BoardLine index={0} match={lead} />
        <BoardLine index={1} match={lead} />
        <PointTrail
          data={trail}
          names={[sideName(lead.sideA), sideName(lead.sideB)]}
        />
        <p className="live-now__note">{matchNote(lead)}</p>
        {keeper ? (
          <p className="live-now__note" data-scorekeeper>
            {keeper}
          </p>
        ) : null}
      </Glass>
      {next && next.id !== lead.id ? (
        <Glass className="live-now__next">
          <p className="live-now__next-label">{next.label}</p>
          <p className="live-now__next-teams">
            {sideName(next.sideA)}
            <span aria-hidden="true"> · </span>
            <span className="td-sr"> against </span>
            {sideName(next.sideB)}
          </p>
          {whereWhen(next, timeZone) ? (
            <p className="live-now__note">{whereWhen(next, timeZone)}</p>
          ) : null}
        </Glass>
      ) : null}
    </Surface>
  );
}

/** A bracket match's link: a client navigation, fetched on the press. */
export function MatchLink(props: ComponentProps<typeof Link>) {
  return <Link {...props} prefetch={false} />;
}

/**
 * A division's bracket. Each match whose teams are known opens its match
 * page. Wide: the tree, the followed team outlined and the
 * match in play ringed. Narrow: the followed team's path first, then one
 * round at a time (the kit's `BracketTree` switches by its own width).
 */
export function LiveBracket({
  divisionId,
}: {
  readonly divisionId: string | undefined;
}) {
  const { snapshot, slug, timeZone, follow } = useLive();
  const division = useDivision(divisionId);
  if (!division) return null;
  const sections = bracketSections(division, timeZone, follow.followed, slug);
  if (sections.length === 0) {
    return (
      <EmptyState
        description={
          division.matches.some((match) => match.heat)
            ? "This division plays in heats. The schedule lists every heat and who goes through."
            : division.pools.length
              ? "This division is in pool play. The bracket fills in when the pools finish."
              : "The draw for this division hasn't been published yet."
        }
        title="No bracket yet"
      />
    );
  }
  const paths = [...follow.followed]
    .map((teamId) => ({
      teamId,
      name: teamNameOf(snapshot, teamId),
      matches: teamPathMatches(division, teamId),
    }))
    .filter((path) => path.matches.length > 0);
  return (
    <div className="live-bracket">
      {paths.map((path) => (
        <section
          aria-label={
            follow.own.has(path.teamId) ? "Your path" : `${path.name}'s path`
          }
          className="live-path"
          data-path={path.teamId}
          key={path.teamId}
        >
          <h3 className="live-h3">
            {follow.own.has(path.teamId) ? "Your path" : `${path.name}'s path`}
          </h3>
          <ol className="live-path__list">
            {path.matches.map((match) => (
              <BracketMatch
                as="li"
                key={match.id}
                linkAs={MatchLink}
                match={{
                  ...matchData(match, timeZone, follow.followed, slug),
                  meta: [
                    match.label,
                    whereWhen(match, timeZone, !matchIsOver(match)),
                  ]
                    .filter(Boolean)
                    .join(", "),
                }}
                roundName={match.label}
              />
            ))}
          </ol>
        </section>
      ))}
      {sections.map((section) => (
        <section
          aria-label={`${division.name} ${section.title.toLowerCase()}`}
          className="live-bracket__section"
          key={section.key}
        >
          {sections.length > 1 ? (
            <h3 className="live-h3">{section.title}</h3>
          ) : null}
          <BracketTree
            label={`${division.name} ${section.title.toLowerCase()}`}
            linkAs={MatchLink}
            mode={section.tree ? "auto" : "list"}
            rounds={section.rounds}
          />
        </section>
      ))}
    </div>
  );
}

/** A division's pools: each table with who advances, re-sorting in place. */
export function LivePools({
  divisionId,
}: {
  readonly divisionId: string | undefined;
}) {
  const { follow } = useLive();
  const division = useDivision(divisionId);
  if (!division) return null;
  if (division.pools.length === 0) {
    return (
      <EmptyState
        description="This division goes straight into its bracket."
        title="No pools in this division"
      />
    );
  }
  return (
    <div className="live-pools">
      {division.pools.map((pool) => (
        <section
          aria-label={`Pool ${pool.key}`}
          className="live-pool"
          key={pool.key}
        >
          <h3 className="live-h3">
            {pool.key === "all" ? "Standings" : `Pool ${pool.key}`}
          </h3>
          <PoolTable
            advance={pool.advanceCount}
            caption={`${division.name}, ${pool.key === "all" ? "standings" : `Pool ${pool.key}`}`}
            rows={poolRows(pool, follow.followed)}
          />
          <p className="live-meta">{poolNote(pool)}</p>
        </section>
      ))}
    </div>
  );
}

function courtStatus(
  now: LiveMatchCard | undefined,
  next: LiveMatchCard | undefined,
  timeZone: string,
): { tone: StatusTone; label: string } {
  if (now?.state === "live") {
    return {
      tone: "live",
      label: `Live, ${(matchNote(now) ?? "in play").toLowerCase()}`,
    };
  }
  if (now) return { tone: "warn", label: matchNote(now) ?? "On court" };
  if (next) {
    const at = clock(next.scheduledAt, timeZone);
    return { tone: "neutral", label: at ? `Next ${at}` : "Up next" };
  }
  return { tone: "neutral", label: "Open" };
}

/**
 * Every court with what is on it now and what is next. With a venue layout
 * (`layoutOrder`: the layout's courts in its own order) the court map leads;
 * without one it is the list alone. When the organiser keeps courts for the
 * players, the server sends none and the page says so.
 */
export function LiveCourts({
  layoutOrder,
}: {
  /** Court ids in the venue layout's order, when the venue has a layout. */
  readonly layoutOrder?: readonly string[];
}) {
  const { snapshot, slug, timeZone, follow } = useLive();
  if (!courtsShown(snapshot)) {
    const playing = liveMatches(snapshot);
    return (
      <div className="live-courts">
        <p className="live-lead">
          The organiser shows court numbers to the players in this event.
          Matches in play are listed here; players see their court in Duna.
        </p>
        {playing.length ? (
          <ul className="live-path__list" aria-label="Matches in play">
            {playing.map((match) => (
              <BracketMatch
                as="li"
                key={match.id}
                linkAs={MatchLink}
                match={{
                  ...matchData(match, timeZone, follow.followed, slug),
                  meta: `${match.divisionName}, ${match.label}`,
                }}
                roundName={match.label}
              />
            ))}
          </ul>
        ) : (
          <EmptyState
            description="Matches appear here as they go live."
            title="Nothing in play right now"
          />
        )}
      </div>
    );
  }
  const order = new Map((layoutOrder ?? []).map((id, index) => [id, index]));
  const courts = layoutOrder?.length
    ? [...snapshot.courts].sort(
        (left, right) =>
          (order.get(left.court.id) ?? Number.MAX_SAFE_INTEGER) -
          (order.get(right.court.id) ?? Number.MAX_SAFE_INTEGER),
      )
    : snapshot.courts;
  const mine = courts.find((entry) =>
    [entry.now, entry.next].some(
      (match) =>
        match &&
        [match.sideA.team?.id, match.sideB.team?.id].some(
          (id) => id && follow.followed.has(id),
        ),
    ),
  );
  return (
    <div className="live-courts">
      {courts.length > 1 ? (
        <Surface className="live-courts__map" variant="night-court">
          <Glass>
            <CourtMap
              caption={
                // Without a published venue layout the courts are drawn in
                // number order, and the page says so rather than implying
                // where each court stands.
                `${
                  mine
                    ? `${follow.own.size ? "Your" : "Your team's"} court is lit.`
                    : "Courts with a dot are in play."
                }${layoutOrder?.length ? "" : " Shown in number order, not as the venue is laid out."}`
              }
              columns={Math.min(8, Math.max(1, courts.length))}
              courts={courts.map((entry) => courtLabel(entry.court.name))}
              live={courts
                .filter((entry) => entry.now?.state === "live")
                .map((entry) => courtLabel(entry.court.name))}
              mine={mine ? courtLabel(mine.court.name) : undefined}
            />
          </Glass>
        </Surface>
      ) : null}
      <ul className="live-courts__grid" aria-label="Courts">
        {courts.map((entry) => {
          const on = entry.now;
          const sets = on?.score?.sets ?? [];
          const points = sets.at(-1);
          return (
            <li key={entry.court.id}>
              <CourtCard
                court={courtLabel(entry.court.name)}
                look={on ? "default" : "open"}
                note={
                  on ? (
                    <>
                      {`${on.divisionName}, ${on.label}`}
                      {[servingWords(on), scorekeeperLine(on.scorekeeper)]
                        .filter(Boolean)
                        .map((words) => (
                          <span className="live-courts__line" key={words}>
                            {words}
                          </span>
                        ))}
                      {entry.next ? (
                        <span className="live-courts__line">
                          Next: {matchTeams(entry.next)}
                        </span>
                      ) : null}
                      {on.streams ? (
                        <Link
                          className="live-courts__line"
                          data-watch={on.id}
                          href={`${matchHref(slug, on.id)}#watch`}
                          prefetch={false}
                        >
                          Watch
                          <span className="td-sr">
                            {`: ${matchTeams(on)}, ${entry.court.name}`}
                          </span>
                        </Link>
                      ) : null}
                      <Link
                        className="live-courts__line"
                        href={matchHref(slug, on.id)}
                        prefetch={false}
                      >
                        {on.state === "live" ? "Point by point" : "Match"}
                        <span className="td-sr">
                          {`: ${matchTeams(on)}, ${entry.court.name}`}
                        </span>
                      </Link>
                    </>
                  ) : entry.next ? (
                    `${matchTeams(entry.next)}. ${entry.next.divisionName}, ${entry.next.label}`
                  ) : (
                    "Nothing planned here yet"
                  )
                }
                status={courtStatus(on, entry.next, timeZone)}
                teams={
                  on
                    ? [
                        { name: sideName(on.sideA), score: points?.[0] },
                        { name: sideName(on.sideB), score: points?.[1] },
                      ]
                    : []
                }
              />
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** The division's matches in playing order: time, who, where, and the state in words. */
export function LiveSchedule({
  divisionId,
}: {
  readonly divisionId: string | undefined;
}) {
  const { slug, timeZone, follow } = useLive();
  const division = useDivision(divisionId);
  if (!division) return null;
  const matches = division.matches
    .filter((match) => match.state !== "not-needed")
    .map((match, index) => ({ match, index }))
    .sort(
      (left, right) =>
        (Date.parse(left.match.scheduledAt ?? "") || Number.MAX_SAFE_INTEGER) -
          (Date.parse(right.match.scheduledAt ?? "") ||
            Number.MAX_SAFE_INTEGER) || left.index - right.index,
    )
    .map(({ match }) => match);
  if (matches.length === 0) {
    return (
      <EmptyState
        description="Match times appear here when the organiser publishes the draw."
        title="No schedule yet"
      />
    );
  }
  const firstUpcoming = matches.find(
    (match) => !matchIsOver(match) && match.state !== "live",
  )?.id;
  return (
    <DayTimeline className="live-schedule" label={`${division.name} schedule`}>
      {matches.map((match) => {
        const over = matchIsOver(match);
        const live = match.state === "live";
        const mine = [match.sideA.team?.id, match.sideB.team?.id].some(
          (id) => id && follow.followed.has(id),
        );
        const sets = match.score?.sets ?? [];
        const tone: StatusTone = live
          ? "live"
          : match.state === "called" ||
              match.state === "stopped" ||
              match.state === "result-pending" ||
              match.delayedMinutes
            ? "warn"
            : "neutral";
        const words = live
          ? `Live, ${(matchNote(match) ?? "in play").toLowerCase()}`
          : match.state === "decided"
            ? match.score?.forfeit
              ? "Forfeit"
              : sets.length
                ? setsWords(sets)
                : "Final"
            : (matchNote(match) ??
              (match.id === firstUpcoming ? "Up next" : "Later"));
        return (
          <TimelineRow
            className={mine ? "live-schedule__mine" : undefined}
            data-match={match.id}
            detail={
              <>
                {[match.court?.name, match.label].filter(Boolean).join(", ")}
                {(live
                  ? [servingWords(match), scorekeeperLine(match.scorekeeper)]
                  : []
                )
                  .filter(Boolean)
                  .map((words) => (
                    <span className="live-schedule__line" key={words}>
                      {words}
                    </span>
                  ))}
                {match.corrected ? (
                  <span className="live-schedule__line" data-corrected>
                    <CorrectedMark match={match} timeZone={timeZone} />
                  </span>
                ) : null}
              </>
            }
            id={`match-${match.id}`}
            key={match.id}
            state={over ? "done" : live ? "now" : "upcoming"}
            status={<StatusChip tone={tone}>{words}</StatusChip>}
            time={clock(match.scheduledAt, timeZone) || "To be set"}
            title={
              match.heat ? (
                matchTeams(match)
              ) : (
                <Link
                  className="live-schedule__match"
                  href={matchHref(slug, match.id)}
                  prefetch={false}
                >
                  {sideName(match.sideA)}
                  <span className="live-schedule__v"> v </span>
                  {sideName(match.sideB)}
                </Link>
              )
            }
          />
        );
      })}
    </DayTimeline>
  );
}
