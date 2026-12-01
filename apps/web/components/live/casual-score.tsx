"use client";

/**
 * Point-by-point scoring of a match outside an event (`/app/score/live?match=`),
 * on the parts of the event score sheet. Each tap is saved on this device
 * first and sent in order; when the signal drops the count keeps going and
 * the entries are sent when it returns. The server's score is the score.
 */
import type { MatchScoringState, ScoreEventEnvelope } from "@duna/api";
import {
  createUndoEvent,
  foldScore,
  standardBeachFormat,
  type ScoreEvent,
} from "@duna/league-engine";
import { Icon } from "@duna/ui/icons";
import { Button, Notice, NumberRoll, StatusChip } from "@duna/ui/tideline";
import { useEffect, useMemo, useRef, useState } from "react";
import { appendMatchEventsAction } from "@/app/(next)/(app)/app/score/live/actions";
import { AppLink } from "@/components/app-shell/navigation";

const now = () => new Date().toISOString();

export function CasualScore({
  initialMatch,
}: {
  readonly initialMatch: MatchScoringState;
}) {
  const [match, setMatch] = useState(initialMatch);
  const [events, setEvents] = useState<readonly ScoreEvent[]>(
    initialMatch.events,
  );
  const [offline, setOffline] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [error, setError] = useState<string>();
  const pendingRef = useRef<ScoreEventEnvelope[]>([]);
  const sequenceRef = useRef(initialMatch.nextSequence ?? 2);
  const counterRef = useRef(initialMatch.nextMonotonicCounter ?? 2);
  const syncingRef = useRef(false);
  const flushRef = useRef<() => Promise<void>>(async () => undefined);
  const score = useMemo(
    () => foldScore(events, match.format ?? standardBeachFormat),
    [events, match.format],
  );
  const current = score.sets[score.setIndex] ?? { a: 0, b: 0 };
  const storageKey = `duna-score-pending:${match.matchId}`;

  const persistPending = () => {
    try {
      if (pendingRef.current.length === 0) {
        window.localStorage.removeItem(storageKey);
      } else {
        window.localStorage.setItem(
          storageKey,
          JSON.stringify(pendingRef.current),
        );
      }
    } catch {
      // Storage is unavailable: the entries stay in memory on this page.
    }
    setPendingCount(pendingRef.current.length);
  };

  flushRef.current = async () => {
    if (
      syncingRef.current ||
      pendingRef.current.length === 0 ||
      !navigator.onLine
    ) {
      if (!navigator.onLine) setOffline(true);
      return;
    }
    syncingRef.current = true;
    const batch = [...pendingRef.current];
    const response = await appendMatchEventsAction({
      matchId: match.matchId,
      deviceId: match.deviceId,
      events: batch,
    });
    if (response.ok) {
      const sentIds = new Set(batch.map((envelope) => envelope.event.id));
      pendingRef.current = pendingRef.current.filter(
        (envelope) => !sentIds.has(envelope.event.id),
      );
      const remainingEvents = pendingRef.current.map(
        (envelope) => envelope.event,
      );
      const stored = response.result.scoring.events;
      setMatch(response.result.scoring);
      setEvents([
        ...stored,
        ...remainingEvents.filter(
          (event) => !stored.some((saved) => saved.id === event.id),
        ),
      ]);
      setError(undefined);
      setOffline(false);
      persistPending();
    } else {
      setError(response.error);
      setOffline(true);
    }
    syncingRef.current = false;
    if (response.ok && pendingRef.current.length > 0 && navigator.onLine) {
      window.setTimeout(() => void flushRef.current(), 0);
    }
  };

  useEffect(() => {
    sequenceRef.current = match.nextSequence;
    counterRef.current = match.nextMonotonicCounter;
    const stored = (() => {
      try {
        return window.localStorage.getItem(storageKey);
      } catch {
        return null;
      }
    })();
    if (stored) {
      try {
        const parsed = JSON.parse(stored) as ScoreEventEnvelope[];
        const pending = parsed
          .filter(
            (envelope) =>
              envelope.sequence >= match.nextSequence &&
              typeof envelope.event?.id === "string",
          )
          .sort((a, b) => a.sequence - b.sequence);
        pendingRef.current = pending;
        if (pending.length > 0) {
          sequenceRef.current =
            Math.max(...pending.map((envelope) => envelope.sequence)) + 1;
          counterRef.current =
            Math.max(...pending.map((envelope) => envelope.monotonicCounter)) +
            1;
          setEvents([
            ...match.events,
            ...pending
              .map((envelope) => envelope.event)
              .filter(
                (event) =>
                  !match.events.some(
                    (storedEvent) => storedEvent.id === event.id,
                  ),
              ),
          ]);
          setPendingCount(pending.length);
          void flushRef.current();
        }
      } catch {
        window.localStorage.removeItem(storageKey);
      }
    }
    const online = () => {
      setOffline(false);
      void flushRef.current();
    };
    const offlineHandler = () => setOffline(true);
    window.addEventListener("online", online);
    window.addEventListener("offline", offlineHandler);
    setOffline(!navigator.onLine);
    return () => {
      window.removeEventListener("online", online);
      window.removeEventListener("offline", offlineHandler);
    };
    // Runs once per match: later answers update the refs in the flush.
  }, [match.matchId, storageKey]);

  const queueEvent = (event: ScoreEvent) => {
    if (match.status !== "live") return;
    const envelope: ScoreEventEnvelope = {
      sequence: sequenceRef.current,
      monotonicCounter: counterRef.current,
      event,
    };
    sequenceRef.current += 1;
    counterRef.current += 1;
    pendingRef.current = [...pendingRef.current, envelope];
    setEvents((currentEvents) => [...currentEvents, event]);
    persistPending();
    void flushRef.current();
  };

  const scoringOpen = match.status === "live" && score.status === "live";
  const activeServer = [...match.teamA.people, ...match.teamB.people].find(
    (person) => person.id === score.serverPersonId,
  );
  const teams = [
    { side: "A" as const, team: match.teamA, points: current.a },
    { side: "B" as const, team: match.teamB, points: current.b },
  ];
  const stateWords =
    match.status === "pending-verification"
      ? "Awaiting confirmation"
      : match.status === "verified"
        ? "Verified"
        : match.status === "disputed"
          ? "Disputed"
          : score.status === "live"
            ? `Set ${score.setIndex + 1}`
            : "Final";

  return (
    <div className="live-sheet" data-mode={scoringOpen ? "scoring" : "closed"}>
      <header className="live-sheet__head">
        <AppLink className="live-sheet__back" href="/app/matches">
          <Icon name="chevron-left" size="inline" />
          Results
        </AppLink>
        <h1 className="td-display live-sheet__title">Keep score</h1>
        <p className="live-meta">
          {match.teamA.name} and {match.teamB.name}
          {match.venueName ? `, ${match.venueName}` : ""}
        </p>
      </header>

      <section aria-label="Score" className="live-sheet__board">
        <p className="live-sheet__set">
          <StatusChip tone={scoringOpen ? "live" : "neutral"}>
            {stateWords}
          </StatusChip>
          <span className="td-num">
            {match.format.scoringSystem === "rally" ? "Rally" : "Sideout"} ·
            best of 3 · to {match.format.pointTargets[score.setIndex] ?? 21}
          </span>
        </p>

        {(score.sideSwitchDue || score.technicalTimeoutDue) && (
          <Notice
            role="status"
            title={
              score.technicalTimeoutDue ? "Technical timeout" : "Switch sides"
            }
            tone="info"
          >
            {score.technicalTimeoutDue
              ? "Tap when both teams are ready."
              : "Side-switch checkpoint reached."}
            {score.technicalTimeoutDue ? (
              <div className="pp-row-actions">
                <Button
                  disabled={!scoringOpen}
                  onClick={() =>
                    queueEvent({
                      id: crypto.randomUUID(),
                      type: "technical-timeout-completed",
                      setIndex: score.setIndex,
                      occurredAt: now(),
                    })
                  }
                  size="sm"
                  variant="secondary"
                >
                  Both teams are ready
                </Button>
              </div>
            ) : null}
          </Notice>
        )}

        <div className="live-sheet__targets">
          {teams.map(({ side, team, points }) => (
            <button
              aria-label={`Point for ${team.name}. Now ${points}.`}
              className="live-sheet__target"
              data-serving={score.serving === side ? "" : undefined}
              data-side={side}
              disabled={!scoringOpen}
              key={side}
              onClick={() =>
                queueEvent({
                  id: crypto.randomUUID(),
                  type: "rally-won",
                  winner: side,
                  occurredAt: now(),
                })
              }
              type="button"
            >
              <span className="live-sheet__name">
                {team.name}
                <span className="live-sheet__serving">
                  {score.serving === side
                    ? `Serving${activeServer ? ` · ${activeServer.displayName.split(" ")[0]}` : ""}`
                    : "Receiving"}
                </span>
              </span>
              <NumberRoll
                announce
                className="live-sheet__points"
                label={team.name}
                value={points}
              />
              <span aria-hidden="true" className="live-sheet__plus">
                {scoringOpen ? (
                  <>
                    <Icon name="plus" size="inline" />
                    Point
                  </>
                ) : (
                  "Scoring closed"
                )}
              </span>
            </button>
          ))}
        </div>

        <ul aria-label="Sets" className="cs-sets">
          {score.sets.map((set, index) => (
            <li key={index}>
              <span
                className="td-num"
                data-current={index === score.setIndex ? "" : undefined}
              >
                Set {index + 1}: {set.a}–{set.b}
              </span>
            </li>
          ))}
        </ul>

        <p
          className="live-sheet__waiting"
          data-waiting={pendingCount}
          role="status"
        >
          <Icon
            name={pendingCount === 0 && !offline ? "success" : "clock"}
            size="inline"
          />
          <span>
            {offline ? "Saved on this device. " : "Synced. "}
            {pendingCount > 0
              ? `${pendingCount} ${pendingCount === 1 ? "entry" : "entries"} waiting to send.`
              : "Server and device agree."}
          </span>
        </p>
        {error ? (
          <Notice
            role="alert"
            title="The score isn’t reaching Duna yet"
            tone="warning"
          >
            {error} Your entries are kept on this device and are sent again when
            you tap Send now or the connection returns.
            <div className="pp-row-actions">
              <Button
                onClick={() => void flushRef.current()}
                size="sm"
                variant="secondary"
              >
                Send now
              </Button>
            </div>
          </Notice>
        ) : null}
      </section>

      <section aria-label="Scoring actions" className="live-sheet__actions">
        <Button
          disabled={!scoringOpen || events.length <= 1}
          onClick={() => {
            const event = createUndoEvent(events, {
              id: crypto.randomUUID(),
              occurredAt: now(),
            });
            if (event) queueEvent(event);
          }}
          size="lg"
          variant="secondary"
        >
          <Icon name="undo" />
          Undo
        </Button>
        <Button href={`/live/${match.matchId}`} size="lg" variant="secondary">
          Public live view
        </Button>
        {!scoringOpen ? (
          <Button
            href={`/app/matches/${match.matchId}`}
            size="lg"
            variant="primary"
          >
            Open the result
          </Button>
        ) : null}
      </section>
    </div>
  );
}
