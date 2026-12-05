"use client";

import { Icon } from "@duna/ui/icons";
import {
  Button,
  NumberRoll,
  Segmented,
  StatusChip,
  useConfirm,
  useOnline,
} from "@duna/ui/tideline";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppLink } from "@/components/app-shell/navigation";
import { unwrap } from "@/components/player/action-result";
import {
  endedWords,
  matchHref,
  refusalWords,
  scorekeeperLine,
  sideName,
} from "./live-model";
import { useLivePoll } from "./live-provider";
import type { LiveEndPreview, LiveScoreSheet } from "./live-types";
import { LiveSyncNote } from "./live-views";
import { PointTrail } from "./points";
import {
  addPoint,
  addTimeout,
  addUndo,
  advanceWords,
  deviceId as readDeviceId,
  EMPTY_SHEET,
  pointEndsMatch,
  readLocal,
  reconcile,
  scoreWords,
  sheetEvents,
  sheetMode,
  timeoutWords,
  sheetScore,
  waitingWords,
  writeLocal,
  type LocalSheet,
} from "./score-sheet-model";
import {
  claimScoringAction,
  endMatchAction,
  endMatchPreviewAction,
  endSetAction,
  recordPointsAction,
  releaseScoringAction,
  scoringHeartbeatAction,
} from "./scoring-actions";

const RETRY_MS = [2_000, 5_000, 10_000, 30_000, 60_000] as const;

type Side = "A" | "B";

/**
 * Keep score of an event match from a browser (`player.live.scoring.*`, as
 * the `web` surface): two large targets, Undo, End set, End match with who
 * advances, and Stop. Every entry is written on this device before it is
 * sent, sent oldest first, and stays until the server holds it: a reload or
 * a dead signal loses nothing, and the page always says how many entries
 * are waiting. Only the server makes someone the scorekeeper; when it ends
 * the turn the page says why in its words and unsent entries can only be
 * put aside.
 */
export function ScoreSheet({
  slug,
  initial,
  version,
  backHref,
}: {
  readonly slug: string;
  readonly initial: LiveScoreSheet;
  readonly version: string;
  /** Where "back" goes: the person's day at the event. */
  readonly backHref: string;
}) {
  const [sheet, setSheet] = useState(initial);
  const { match, format } = sheet;
  const matchId = match.id;
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const online = useOnline();
  const confirm = useConfirm();

  // This device's record. Read after mount: the server cannot know it.
  const [local, setLocalState] = useState<LocalSheet>(EMPTY_SHEET);
  const [ready, setReady] = useState(false);
  const [kept, setKept] = useState(true);
  const localRef = useRef(local);
  const device = useRef("");
  const setLocal = useCallback(
    (next: LocalSheet) => {
      localRef.current = next;
      setLocalState(next);
      setKept(writeLocal(window.localStorage, matchId, next));
    },
    [matchId],
  );
  useEffect(() => {
    device.current = readDeviceId(window.localStorage);
    const stored = reconcile(initial, readLocal(window.localStorage, matchId));
    localRef.current = stored;
    setLocalState(stored);
    setReady(true);
    // The first render's log only: later logs arrive through the poll.
  }, [matchId]);

  const [claimedHere, setClaimedHere] = useState(false);
  const claimedRef = useRef(false);
  /** When this page last claimed the match (0: it has not). */
  const claimedAt = useRef(0);
  /** The server refused this device's entries: nothing more is sent. */
  const refusedRef = useRef(false);
  const [ended, setEnded] = useState<string | undefined>(() =>
    initial.you.ended &&
    initial.you.ended.reason !== "released" &&
    !initial.you.scorekeeper
      ? endedWords(initial.you.ended.reason, initial.staleAfterMinutes)
      : undefined,
  );
  const [refused, setRefused] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [busy, setBusy] = useState<"claim" | "end" | "stop">();
  const [firstServer, setFirstServer] = useState<Side>("A");
  const [sendError, setSendError] = useState<string>();

  const sync = useLivePoll<LiveScoreSheet>({
    url: `/api/live/match/${matchId}/sheet`,
    version,
    timeZone,
    onData: (next) => {
      setSheet(next);
      setLocal(reconcile(next, localRef.current));
      if (next.you.scorekeeper) {
        setEnded(undefined);
      } else if (
        next.you.ended &&
        next.you.ended.reason !== "released" &&
        // An answer worked out before this page's claim describes the turn
        // before it: the heartbeat and the next entry catch a later end.
        Date.parse(next.you.ended.at) > claimedAt.current - 60_000
      ) {
        claimedRef.current = false;
        setClaimedHere(false);
        setEnded(endedWords(next.you.ended.reason, next.staleAfterMinutes));
      }
    },
  });

  const mode = ended ? "ended" : sheetMode(sheet, local, claimedHere);
  const scoring = ready && mode === "scoring" && !refused;

  const score = useMemo(
    () => sheetScore(sheet.events, local, format),
    [sheet.events, local, format],
  );
  const names = [sideName(match.sideA), sideName(match.sideB)] as const;
  const set = score.sets[score.setIndex] ?? { a: 0, b: 0 };
  const complete = score.status === "complete" || score.status === "forfeit";
  const waiting = local.queue.length;

  // ---- Sending: one request at a time, oldest first, again after a failure.
  const sending = useRef(false);
  const failures = useRef(0);
  const timer = useRef<number | undefined>(undefined);
  const flush = useCallback(async (): Promise<boolean> => {
    if (sending.current || refusedRef.current) return false;
    const entries = localRef.current.queue;
    if (entries.length === 0) return true;
    if (!navigator.onLine) return false;
    sending.current = true;
    window.clearTimeout(timer.current);
    try {
      const result = await recordPointsAction({
        matchId,
        deviceId: device.current,
        entries,
        idempotencyKey: crypto.randomUUID(),
      });
      if (result.ok) {
        failures.current = 0;
        setSendError(undefined);
        const sentIds = new Set(entries.map((entry) => entry.event.id));
        const now = localRef.current;
        setLocal({
          ...now,
          queue: now.queue.filter((entry) => !sentIds.has(entry.event.id)),
          sent: [...now.sent, ...entries],
        });
        return true;
      }
      if (result.busy || result.reference) {
        // Our side, or asked to slow down: the entries wait and go again.
        setSendError(
          result.reference
            ? `${result.message} Reference ${result.reference}`
            : result.message,
        );
        throw new Error("retry");
      }
      // The server refuses this device's entries, in its words. They stay
      // on the device until a person puts them aside.
      refusedRef.current = true;
      setRefused(result.message);
      return false;
    } catch {
      failures.current += 1;
      const wait =
        RETRY_MS[Math.min(failures.current - 1, RETRY_MS.length - 1)]!;
      timer.current = window.setTimeout(() => void flushRef.current(), wait);
      return false;
    } finally {
      sending.current = false;
      if (
        localRef.current.queue.length > 0 &&
        failures.current === 0 &&
        !refusedRef.current
      ) {
        void flushRef.current();
      }
    }
  }, [matchId, setLocal]);
  const flushRef = useRef(flush);
  useEffect(() => {
    flushRef.current = flush;
  }, [flush]);

  useEffect(() => {
    if (!scoring) return;
    const wake = () => {
      failures.current = 0;
      void flushRef.current();
    };
    window.addEventListener("online", wake);
    void flushRef.current();
    return () => {
      window.removeEventListener("online", wake);
      window.clearTimeout(timer.current);
    };
  }, [scoring]);

  // Entries are waiting: closing the tab asks first.
  useEffect(() => {
    if (waiting === 0) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [waiting]);

  // ---- "Still here", while the sheet is open and in view.
  useEffect(() => {
    if (!scoring) return;
    const beat = async () => {
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      const result = await scoringHeartbeatAction({
        matchId,
        deviceId: device.current,
      }).catch(() => undefined);
      if (result?.ok && !result.value.scorekeeper) {
        claimedRef.current = false;
        setClaimedHere(false);
        setEnded(
          endedWords(
            result.value.ended?.reason ?? "taken_over",
            result.value.staleAfterMinutes,
          ),
        );
      }
    };
    const every = window.setInterval(
      () => void beat(),
      sheet.heartbeatSeconds * 1_000,
    );
    document.addEventListener("visibilitychange", beat);
    return () => {
      window.clearInterval(every);
      document.removeEventListener("visibilitychange", beat);
    };
  }, [scoring, matchId, sheet.heartbeatSeconds]);

  const haptic = () => {
    try {
      navigator.vibrate?.(12);
    } catch {
      // Not every browser has it; the digits still roll.
    }
  };

  const claim = async () => {
    setBusy("claim");
    setNotice(undefined);
    try {
      const result = await claimScoringAction({
        matchId,
        deviceId: device.current,
        ...(match.state === "live" ? {} : { initialServer: firstServer }),
        idempotencyKey: crypto.randomUUID(),
      });
      if (!result.ok) {
        setNotice(
          result.reference
            ? `${result.message} Reference ${result.reference}`
            : result.message,
        );
        sync.retry();
        return;
      }
      claimedRef.current = true;
      claimedAt.current = Date.now();
      refusedRef.current = false;
      setClaimedHere(true);
      setEnded(undefined);
      setRefused(undefined);
      setLocal({ ...localRef.current, holding: true });
      sync.retry();
    } catch {
      setNotice(
        "That didn't reach Duna. Check your connection and press Keep score again.",
      );
    } finally {
      setBusy(undefined);
    }
  };

  const preview = async (
    how: Parameters<typeof endMatchPreviewAction>[0]["how"],
  ): Promise<LiveEndPreview | undefined> => {
    // The server previews its own log: send what is waiting first.
    if (!(await flushRef.current())) return undefined;
    const result = await endMatchPreviewAction({ matchId, how }).catch(
      () => undefined,
    );
    return result?.ok ? result.value : undefined;
  };

  const endDescription = (
    answer: LiveEndPreview | undefined,
    fallback: string,
  ) => {
    if (!answer) {
      return `${fallback} We couldn't check who advances right now; the entry is kept on this device and sent as soon as it can be.`;
    }
    const final = scoreWords(answer.score);
    return `${final ? `Final score ${final}. ` : ""}${
      answer.standsAtOnce
        ? "The result stands at once and the draw moves on."
        : "The result waits for the other team or the club to confirm it."
    }`;
  };

  const point = async (winner: Side) => {
    if (!scoring || complete) return;
    const add = () => {
      setLocal(
        addPoint(sheet, localRef.current, {
          id: crypto.randomUUID(),
          winner,
          occurredAt: new Date().toISOString(),
        }),
      );
      haptic();
      void flushRef.current();
    };
    if (!pointEndsMatch(sheet.events, localRef.current, format, winner)) {
      add();
      return;
    }
    setBusy("end");
    const answer = await preview({ kind: "point", winner });
    setBusy(undefined);
    const team = winner === "A" ? names[0] : names[1];
    const advances = answer ? advanceWords(answer) : [];
    await confirm.run({
      tier: "confirm",
      title: `Match point: ${team} win?`,
      description: endDescription(
        answer,
        `This point ends the match for ${team}.`,
      ),
      ...(advances.length ? { affected: advances.join(" ") } : {}),
      verb: `End the match: ${team} win`,
      cancelLabel: "Not yet",
      agentConfirm: `Records the winning point for ${team} and ends the match`,
      perform: async () => add(),
    });
  };

  const timeout = (team: Side) => {
    if (!scoring || complete || score.status !== "live") return;
    if (score.timeouts[team] >= format.timeoutsPerTeamPerSet) return;
    setLocal(
      addTimeout(sheet, localRef.current, {
        id: crypto.randomUUID(),
        team,
        occurredAt: new Date().toISOString(),
      }),
    );
    haptic();
    void flushRef.current();
  };

  const undo = () => {
    if (!scoring) return;
    const next = addUndo(sheet, localRef.current, {
      id: crypto.randomUUID(),
      occurredAt: new Date().toISOString(),
    });
    if (!next) return;
    setLocal(next);
    haptic();
    void flushRef.current();
  };

  const serverEntry = () => ({
    matchId,
    deviceId: device.current,
    eventId: crypto.randomUUID(),
    occurredAt: new Date().toISOString(),
    idempotencyKey: crypto.randomUUID(),
  });

  const afterServerEntry = () => {
    sync.retry();
  };

  const endSet = async () => {
    if (!scoring) return;
    setBusy("end");
    const answer = await preview({ kind: "set" });
    setBusy(undefined);
    if (!answer) {
      setNotice(
        "Ending a set needs a connection. Your points are kept; try again when you are back online.",
      );
      return;
    }
    setNotice(undefined);
    const ahead =
      set.a === set.b ? undefined : set.a > set.b ? names[0] : names[1];
    if (!ahead) {
      setNotice("The set is level. Play the next point before ending it.");
      return;
    }
    const advances = answer.endsMatch ? advanceWords(answer) : [];
    await confirm.run({
      tier: "confirm",
      title: answer.endsMatch
        ? `End the match at ${set.a}–${set.b}?`
        : `End set ${score.setIndex + 1} at ${set.a}–${set.b}?`,
      description: answer.endsMatch
        ? endDescription(answer, "")
        : `The set goes to ${ahead} at this score (a time cap). The next set starts at 0–0.`,
      ...(advances.length ? { affected: advances.join(" ") } : {}),
      verb: answer.endsMatch
        ? `End the match: ${ahead} win`
        : `End the set for ${ahead}`,
      cancelLabel: "Keep playing",
      agentConfirm: answer.endsMatch
        ? `Closes the last set at ${set.a}–${set.b} and ends the match`
        : `Closes set ${score.setIndex + 1} at ${set.a}–${set.b}`,
      perform: async () => {
        unwrap(
          answer.endsMatch
            ? await endMatchAction({ ...serverEntry(), how: { kind: "set" } })
            : await endSetAction(serverEntry()),
        );
        afterServerEntry();
      },
      success: answer.endsMatch ? "Match ended" : "Set ended",
      errorMessage: "That did not save. The score is as it was.",
    });
  };

  const retire = async (side: Side) => {
    if (!scoring) return;
    setBusy("end");
    const answer = await preview({ kind: "retirement", side });
    setBusy(undefined);
    if (!answer) {
      setNotice(
        "Ending the match needs a connection. Your points are kept; try again when you are back online.",
      );
      return;
    }
    setNotice(undefined);
    const stops = side === "A" ? names[0] : names[1];
    const wins = side === "A" ? names[1] : names[0];
    const advances = advanceWords(answer);
    await confirm.run({
      tier: "confirm",
      title: `${stops} cannot continue?`,
      description: `${wins} win the match. ${endDescription(answer, "")}`,
      ...(advances.length ? { affected: advances.join(" ") } : {}),
      verb: `End the match: ${wins} win`,
      cancelLabel: "Keep playing",
      agentConfirm: `Ends the match as a retirement by ${stops}; ${wins} win`,
      perform: async () => {
        unwrap(
          await endMatchAction({
            ...serverEntry(),
            how: { kind: "retirement", side },
          }),
        );
        afterServerEntry();
      },
      success: "Match ended",
      errorMessage: "That did not save. The score is as it was.",
    });
  };

  const stop = async () => {
    if (waiting > 0 && !(await flushRef.current())) {
      setNotice(
        `${waitingWords(waiting, online, initial.staleAfterMinutes)} Stay on this page until they are sent, then stop.`,
      );
      return;
    }
    await confirm.run({
      tier: "confirm",
      title: "Stop keeping score?",
      description:
        "The match stays in play and someone else can keep its score. Every point you called is saved.",
      verb: "Stop keeping score",
      cancelLabel: "Keep scoring",
      agentConfirm: "Releases this match so another person can keep score",
      perform: async () => {
        unwrap(
          await releaseScoringAction({
            matchId,
            idempotencyKey: crypto.randomUUID(),
          }),
        );
        claimedRef.current = false;
        setClaimedHere(false);
        setLocal({ ...localRef.current, holding: false });
        sync.retry();
      },
      success: "You stopped keeping score",
      errorMessage: "That did not save. You are still the scorekeeper.",
    });
  };

  const putAside = async () => {
    await confirm.run({
      tier: "confirm",
      destructive: true,
      title:
        waiting === 1
          ? "Put 1 unsent entry aside?"
          : `Put ${waiting} unsent entries aside?`,
      description:
        "They were not sent and will not count. The score the club has stands.",
      verb: waiting === 1 ? "Put it aside" : "Put them aside",
      cancelLabel: "Keep them here",
      agentConfirm:
        "Discards this device's unsent score entries for this match",
      perform: async () => {
        setLocal(EMPTY_SHEET);
        refusedRef.current = false;
        setRefused(undefined);
        sync.retry();
      },
    });
  };

  const trail = useMemo(() => {
    const events = sheetEvents(sheet.events, local);
    const undone = new Set(
      events.flatMap((event) =>
        event.type === "undo" ? [event.targetEventId] : [],
      ),
    );
    return events.flatMap((event) =>
      event.type === "rally-won" && !undone.has(event.id)
        ? [{ winner: event.winner }]
        : [],
    );
  }, [sheet.events, local]);

  const heldBy = scorekeeperLine(sheet.claim.heldBy);
  const stopped = ended ?? refused;

  return (
    <div
      className="live-sheet"
      data-mode={ready ? (refused ? "refused-entries" : mode) : "loading"}
      data-waiting={waiting}
    >
      <header className="live-sheet__head">
        <AppLink className="live-sheet__back" href={backHref}>
          <Icon name="chevron-left" size="inline" />
          My day
        </AppLink>
        <h1 className="td-display live-sheet__title">Keep score</h1>
        <p className="live-meta">
          {match.divisionName}, {match.label}
          {match.court ? `, ${match.court.name}` : ""}
        </p>
      </header>

      <section aria-label="Score" className="live-sheet__board">
        <p className="live-sheet__set">
          {complete ? (
            <StatusChip tone="ok">Final</StatusChip>
          ) : score.status === "live" ? (
            <StatusChip tone="live">Set {score.setIndex + 1}</StatusChip>
          ) : (
            <StatusChip tone="neutral">Not started</StatusChip>
          )}
          <span className="td-num">
            Sets {score.setsWon.A}–{score.setsWon.B}
          </span>
        </p>
        <div className="live-sheet__targets">
          {(["A", "B"] as const).map((side, index) => (
            <button
              aria-label={`Point for ${names[index]}. Now ${index === 0 ? set.a : set.b}.`}
              className="live-sheet__target"
              data-serving={
                score.status === "live" && score.serving === side
                  ? ""
                  : undefined
              }
              data-side={side}
              disabled={!scoring || complete || busy !== undefined}
              key={side}
              onClick={() => void point(side)}
              type="button"
            >
              <span className="live-sheet__name">
                {names[index]}
                {score.status === "live" && score.serving === side ? (
                  <span className="live-sheet__serving">Serving</span>
                ) : null}
              </span>
              <NumberRoll
                announce
                className="live-sheet__points"
                label={names[index]!}
                value={index === 0 ? set.a : set.b}
              />
              {scoring && !complete ? (
                <span aria-hidden="true" className="live-sheet__plus">
                  <Icon name="plus" size="inline" />
                  Point
                </span>
              ) : null}
            </button>
          ))}
        </div>
        {scoring &&
        !complete &&
        score.status === "live" &&
        format.timeoutsPerTeamPerSet > 0 ? (
          <div className="live-sheet__timeouts">
            {(["A", "B"] as const).map((side, index) => {
              const words = timeoutWords(
                score.timeouts[side],
                format.timeoutsPerTeamPerSet,
              );
              return (
                <Button
                  aria-label={`Timeout for ${names[index]}. ${words}.`}
                  data-timeout={side}
                  disabled={
                    busy !== undefined ||
                    score.timeouts[side] >= format.timeoutsPerTeamPerSet
                  }
                  key={side}
                  onClick={() => timeout(side)}
                  variant="secondary"
                >
                  <Icon name="clock" />
                  <span>
                    Timeout
                    <span className="live-sheet__timeout-count td-num">
                      {words}
                    </span>
                  </span>
                </Button>
              );
            })}
          </div>
        ) : null}
        <PointTrail
          className="live-sheet__trail"
          data={{ points: trail, set }}
          names={names}
        />
        {scoring ? (
          <p
            className="live-sheet__waiting"
            data-waiting={waiting}
            role="status"
          >
            <Icon
              name={waiting === 0 ? "success" : online ? "clock" : "alert"}
              size="inline"
            />
            <span>
              {waitingWords(waiting, online, initial.staleAfterMinutes)}
              {sendError && waiting > 0 ? ` ${sendError}` : ""}
              {!kept
                ? " This browser is not saving entries: keep this page open until they are sent."
                : ""}
            </span>
          </p>
        ) : null}
        <LiveSyncNote sync={sync} what="the score sheet" />
      </section>

      {scoring ? (
        <section aria-label="Scoring actions" className="live-sheet__actions">
          <Button
            disabled={
              (trail.length === 0 &&
                score.timeouts.A + score.timeouts.B === 0) ||
              complete ||
              busy !== undefined
            }
            onClick={undo}
            size="lg"
            variant="secondary"
          >
            <Icon name="undo" />
            Undo
          </Button>
          <Button
            disabled={complete || !online || busy !== undefined}
            onClick={() => void endSet()}
            size="lg"
            variant="secondary"
          >
            End set
          </Button>
          <details className="live-sheet__more">
            <summary>End match or stop</summary>
            <div className="live-sheet__more-body">
              {(["A", "B"] as const).map((side, index) => (
                <Button
                  disabled={complete || !online || busy !== undefined}
                  key={side}
                  onClick={() => void retire(side)}
                  size="lg"
                  variant="secondary"
                >
                  {names[index]} cannot continue
                </Button>
              ))}
              <Button
                disabled={busy !== undefined}
                onClick={() => void stop()}
                size="lg"
                variant="ghost"
              >
                Stop keeping score
              </Button>
            </div>
          </details>
        </section>
      ) : null}

      {ready && !scoring ? (
        <section
          aria-label="Scorekeeper"
          aria-live="polite"
          className="live-sheet__gate"
        >
          {stopped ? (
            <>
              <p className="live-sheet__words" data-ended>
                <Icon name="info" size="inline" />
                <span>{stopped}</span>
              </p>
              {waiting > 0 ? (
                <Button onClick={() => void putAside()} size="lg">
                  {waiting === 1
                    ? "Put 1 unsent entry aside"
                    : `Put ${waiting} unsent entries aside`}
                </Button>
              ) : null}
            </>
          ) : null}
          {(stopped ? waiting === 0 && sheet.claim.allowed : false) ||
          (!stopped && (mode === "offer" || mode === "elsewhere")) ? (
            <>
              {mode === "elsewhere" ? (
                <p className="live-sheet__words">
                  You are keeping score of this match on another device. That
                  device's score stands; keeping score here moves your turn to
                  this one.
                </p>
              ) : waiting > 0 ? (
                <p className="live-sheet__words">
                  {waiting === 1
                    ? "1 entry from before is saved on this device."
                    : `${waiting} entries from before are saved on this device.`}{" "}
                  Keep score to send them.
                </p>
              ) : null}
              {match.state !== "live" ? (
                <Segmented
                  aria-label="Who serves first?"
                  onValueChange={(value) => setFirstServer(value as Side)}
                  options={[
                    { value: "A", label: names[0] },
                    { value: "B", label: names[1] },
                  ]}
                  value={firstServer}
                />
              ) : null}
              <Button
                className="live-sheet__claim"
                disabled={busy !== undefined || !online}
                onClick={() => void claim()}
                size="lg"
              >
                <Icon name="score" />
                {mode === "elsewhere"
                  ? "Keep score on this device"
                  : "Keep score"}
              </Button>
              {!online ? (
                <p className="live-meta">
                  You are offline. Keeping score starts with a connection; after
                  that, points are saved here whenever the signal drops.
                </p>
              ) : null}
            </>
          ) : stopped ? null : (
            <p className="live-sheet__words" data-refused>
              <Icon name="info" size="inline" />
              <span>
                {refusalWords(sheet.claim) ??
                  "This match cannot be scored from here right now."}
              </span>
            </p>
          )}
          {notice ? (
            <p className="live-sheet__notice" role="alert">
              {notice}
            </p>
          ) : null}
          {heldBy && mode === "refused" ? (
            <p className="live-meta" data-scorekeeper>
              {heldBy}
            </p>
          ) : null}
        </section>
      ) : notice ? (
        <p className="live-sheet__notice" role="alert">
          {notice}
        </p>
      ) : null}

      <p className="live-meta">
        <AppLink href={matchHref(slug, matchId)}>
          The match page, as everyone sees it
        </AppLink>
      </p>
      {confirm.dialog}
    </div>
  );
}
