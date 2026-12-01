"use client";

import { Icon } from "@duna/ui/icons";
import {
  Button,
  ConfirmSlot,
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  Field,
  Notice,
  ReferenceLine,
  ScoreStepper,
  SearchField,
  StatusChip,
  Textarea,
  useAsyncSearch,
  useConfirm,
} from "@duna/ui/tideline";
import { useCallback, useEffect, useRef, useState } from "react";
import { deskPlayersAction } from "@/app/(next)/(hq)/events/live-actions";
import {
  assignOfficiatingAction,
  lockScoringAction,
  matchPointsAction,
  overrideScoreAction,
  releaseScoringAction,
  removeScorekeeperAction,
  scoreHeartbeatAction,
  scorePointAction,
  scoreSheetAction,
  takeOverScoringAction,
  type HqScoreSheet,
} from "@/app/(next)/(hq)/events/live-event-actions";
import { unwrap } from "../money/money-action-result";
import {
  matchTitle,
  sideWords,
  versusWords,
  type DeskMatch,
  type DeskPlayer,
} from "./desk-model";
import { failed } from "./event-actions";
import {
  activityWords,
  correctedWords,
  lockConfirm,
  overrideConfirm,
  pointLines,
  removeConfirm,
  scorekeeperView,
  takeOverConfirm,
  type MatchPoints,
} from "./live-words";

const DEVICE_KEY = "duna.hq.scoring-device";

/** This browser's scoring device id: made once, kept in the browser. */
export function scoringDeviceId(): string {
  try {
    const kept = window.localStorage.getItem(DEVICE_KEY);
    if (kept && kept.length >= 3) return kept;
    const made = `hq-${crypto.randomUUID()}`;
    window.localStorage.setItem(DEVICE_KEY, made);
    return made;
  } catch {
    // Storage blocked: the id lasts as long as the page.
    return `hq-${crypto.randomUUID()}`;
  }
}

type ScoringSheet =
  | { readonly kind: "take-over" }
  | { readonly kind: "remove" }
  | { readonly kind: "lock"; readonly locked: boolean }
  | { readonly kind: "override" }
  | { readonly kind: "officiating" };

/** The small mark a corrected match carries wherever HQ shows it. */
export function CorrectedMark({
  corrected,
  timeZone,
}: {
  readonly corrected: NonNullable<DeskMatch["corrected"]>;
  readonly timeZone: string;
}) {
  const words = correctedWords(corrected, timeZone);
  return (
    <span className="ev-corrected" title={words.title}>
      <Icon name="undo" size="chip" />
      {words.label}
      <span className="ev-sr">. {words.title}</span>
    </span>
  );
}

/**
 * Who is keeping score of the court's match, in what capacity, with the
 * point-by-point log, and what the club can do about it: take over, remove
 * the scorekeeper, lock the match to staff, override the score. Each is
 * confirmed in words that say what the other person will see. A role that
 * may not record results reads the line and has no actions.
 */
export function CourtScoring({
  match,
  eventId,
  timeZone,
  nowMs,
  canScore,
  canAssign,
  onDone,
}: {
  readonly match: DeskMatch;
  readonly eventId: string;
  readonly timeZone: string;
  readonly nowMs: number | null;
  /** May take over, remove, lock and override (records results). */
  readonly canScore: boolean;
  /** May assign the officiating team (changes the event). */
  readonly canAssign: boolean;
  readonly onDone: (words: string) => Promise<void>;
}) {
  const [sheet, setSheet] = useState<ScoringSheet | null>(null);
  const keeper = match.scorekeeper
    ? scorekeeperView(match.scorekeeper, timeZone, nowMs ?? undefined)
    : undefined;
  const inPlay = match.state === "live" || match.state === "stopped";
  const playable =
    Boolean(match.sideA.team && match.sideB.team) &&
    !match.heat &&
    (inPlay || match.state === "ready" || match.state === "called");
  const hq =
    match.scorekeeper?.surface === "hq" &&
    match.scorekeeper.capacity === "staff";

  return (
    <section aria-label="Scoring" className="ev-scoring">
      <h3 className="ev-desk__h">
        <span>Scoring</span>
        {match.scoringLockedToStaff ? (
          <StatusChip size="sm">Locked to staff</StatusChip>
        ) : null}
      </h3>
      {keeper ? (
        <p className="ev-scoring__who" data-quiet={keeper.quiet || undefined}>
          <Icon name="whistle" size="inline" />
          <span>
            <strong>{keeper.line}</strong>
            {keeper.detail ? (
              <span className="ev-desk__quiet"> {keeper.detail}</span>
            ) : null}
          </span>
        </p>
      ) : (
        <p className="ev-desk__quiet">
          {inPlay
            ? "Nobody is keeping score right now."
            : "Nobody is keeping score yet. The first person who may claims the match when it starts."}
        </p>
      )}
      {match.activity ? (
        <p className="ev-desk__quiet">
          {activityWords(match.activity, timeZone)}
        </p>
      ) : null}
      {match.corrected ? (
        <CorrectedMark corrected={match.corrected} timeZone={timeZone} />
      ) : null}

      <p className="ev-desk__quiet">
        Officiating team:{" "}
        {match.officiatingTeam ? (
          <strong>{match.officiatingTeam.name}</strong>
        ) : (
          "none assigned"
        )}
        .{" "}
        {canAssign && playable ? (
          <button
            className="ev-linkish"
            onClick={() => setSheet({ kind: "officiating" })}
            type="button"
          >
            {match.officiatingTeam ? "Change" : "Assign one"}
          </button>
        ) : null}
      </p>

      {inPlay ? <PointLog match={match} timeZone={timeZone} /> : null}

      {hq && canScore ? (
        <HqScoreSheetPanel eventId={eventId} match={match} onDone={onDone} />
      ) : null}

      {canScore && playable ? (
        <div className="ev-desk__row ev-scoring__acts">
          <Button
            onClick={() => setSheet({ kind: "take-over" })}
            size="sm"
            variant="secondary"
          >
            Take over scoring
          </Button>
          {keeper ? (
            <Button
              onClick={() => setSheet({ kind: "remove" })}
              size="sm"
              variant="ghost"
            >
              Remove scorekeeper
            </Button>
          ) : null}
          <Button
            onClick={() =>
              setSheet({ kind: "lock", locked: !match.scoringLockedToStaff })
            }
            size="sm"
            variant="ghost"
          >
            {match.scoringLockedToStaff
              ? "Remove the staff lock"
              : "Lock to staff"}
          </Button>
          {inPlay ? (
            <Button
              onClick={() => setSheet({ kind: "override" })}
              size="sm"
              variant="ghost"
            >
              Override score
            </Button>
          ) : null}
        </div>
      ) : null}

      <ScoringDialog
        eventId={eventId}
        match={match}
        onClose={() => setSheet(null)}
        onDone={onDone}
        sheet={sheet}
        timeZone={timeZone}
      />
    </section>
  );
}

/** The last points won, newest first. Loaded when opened, again on each point. */
function PointLog({
  match,
  timeZone,
}: {
  readonly match: DeskMatch;
  readonly timeZone: string;
}) {
  const [open, setOpen] = useState(false);
  const [points, setPoints] = useState<MatchPoints>();
  const [failure, setFailure] = useState<{
    readonly message: string;
    readonly reference?: string;
  }>();
  const entries = match.points?.entries ?? 0;
  const load = useCallback(async () => {
    try {
      const answer = await matchPointsAction({ matchId: match.id });
      if (answer.ok) {
        setPoints(answer.data);
        setFailure(undefined);
      } else
        setFailure({ message: answer.message, reference: answer.reference });
    } catch {
      setFailure({ message: "We couldn't reach Duna." });
    }
  }, [match.id]);
  useEffect(() => {
    if (open) void load();
  }, [open, load, entries]);
  const set = match.score?.sets.at(-1);
  const lines = points ? pointLines(points, match, timeZone) : [];
  return (
    <details
      className="ev-scoring__log"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        <span>Point by point</span>
        {match.points && set ? (
          <span className="ev-num">
            Set {match.points.setIndex + 1}: {set[0]}–{set[1]}
          </span>
        ) : null}
      </summary>
      {match.points ? (
        <p className="ev-desk__quiet">
          {sideWords(match.points.serving === "A" ? match.sideA : match.sideB)}{" "}
          serving. Sets won {match.points.setsWon[0]}–{match.points.setsWon[1]}.{" "}
          {entries} {entries === 1 ? "entry" : "entries"} in the point log.
        </p>
      ) : null}
      {failure ? (
        <Notice
          action={
            <Button onClick={() => void load()} size="sm" variant="secondary">
              Try again
            </Button>
          }
          role="status"
          tone="attention"
        >
          The point log didn&apos;t load.
          {failure.reference ? (
            <ReferenceLine reference={failure.reference} />
          ) : null}
        </Notice>
      ) : points === undefined ? (
        <p aria-busy className="ev-desk__quiet">
          Loading the last points
        </p>
      ) : lines.length === 0 ? (
        <p className="ev-desk__quiet">
          No point has been entered yet. Points appear here as the scorekeeper
          enters them.
        </p>
      ) : (
        <ol
          aria-label="Last points, newest first"
          className="ev-scoring__points"
        >
          {lines.map((line) => (
            <li key={line.key}>{line.words}</li>
          ))}
        </ol>
      )}
    </details>
  );
}

/**
 * Keeping score from HQ after a takeover: a point for either team, take the
 * last entry back, or stop keeping score. Shown only while this browser is
 * the match's scoring device. Every tap is one entry in the point log.
 */
function HqScoreSheetPanel({
  match,
  eventId,
  onDone,
}: {
  readonly match: DeskMatch;
  readonly eventId: string;
  readonly onDone: (words: string) => Promise<void>;
}) {
  const [sheet, setSheet] = useState<HqScoreSheet>();
  const [said, setSaid] = useState<string>();
  const [busy, setBusy] = useState(false);
  const device = useRef<string>("");
  const confirm = useConfirm();

  const load = useCallback(async () => {
    device.current ||= scoringDeviceId();
    try {
      const answer = await scoreSheetAction({
        matchId: match.id,
        deviceId: device.current,
      });
      if (answer.ok) {
        setSheet(answer.data);
        if (answer.data.ended) setSaid(answer.data.ended);
      } else setSaid(answer.message);
    } catch {
      // Offline: the sheet keeps what it had; the desk says it is offline.
    }
  }, [match.id]);

  useEffect(() => {
    void load();
  }, [load, match.points?.entries]);

  // The heartbeat: a scorekeeper silent for three minutes can be replaced.
  const mine = Boolean(sheet?.scorekeeper && !sheet.matchEnded);
  useEffect(() => {
    if (!mine) return;
    const timer = window.setInterval(() => {
      void scoreHeartbeatAction({
        matchId: match.id,
        deviceId: device.current,
      })
        .then((beat) => {
          if (beat.ok && !beat.data.scorekeeper) {
            setSaid(beat.data.ended ?? "Your turn ended.");
            void load();
          }
        })
        .catch(() => undefined);
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [mine, match.id, load]);

  if (!sheet?.scorekeeper) {
    return said ? (
      <Notice role="status" tone="info">
        {said} Anything not sent from this browser can only be put aside.
      </Notice>
    ) : null;
  }

  const enter = async (
    entry: { kind: "point"; winner: "A" | "B" } | { kind: "undo" },
  ) => {
    if (busy) return;
    setBusy(true);
    try {
      const answer = await scorePointAction({
        sessionId: eventId,
        matchId: match.id,
        deviceId: device.current,
        entry:
          entry.kind === "point"
            ? {
                kind: "point",
                winner: entry.winner,
                sequence: sheet.nextSequence,
                monotonicCounter: sheet.nextMonotonicCounter,
              }
            : entry,
        idempotencyKey: crypto.randomUUID(),
      });
      if (answer.ok) {
        setSheet({ ...sheet, ...answer.data });
        setSaid(undefined);
        if (answer.data.matchEnded)
          await onDone("That point ended the match. The bracket moved.");
      } else {
        setSaid(answer.message);
        await load();
      }
    } catch {
      setSaid(
        "That entry didn't reach Duna, so it was not recorded. Check your connection and enter it again.",
      );
    } finally {
      setBusy(false);
    }
  };
  const set = sheet.sets.at(-1) ?? ([0, 0] as const);

  return (
    <div className="ev-scoring__sheet">
      <p className="ev-scoring__who">
        <Icon name="check" size="inline" />
        <strong>You are keeping score from this browser.</strong>
      </p>
      <div className="ev-scoring__points-in">
        {(["A", "B"] as const).map((side) => (
          <Button
            disabled={busy || sheet.matchEnded}
            key={side}
            onClick={() => void enter({ kind: "point", winner: side })}
            variant="secondary"
          >
            Point for {sideWords(side === "A" ? match.sideA : match.sideB)}
            <span className="ev-num"> {set[side === "A" ? 0 : 1]}</span>
          </Button>
        ))}
      </div>
      <div className="ev-desk__row">
        <Button
          disabled={busy}
          onClick={() => void enter({ kind: "undo" })}
          size="sm"
          variant="ghost"
        >
          Take back the last entry
        </Button>
        <Button
          onClick={() =>
            void confirm
              .run({
                tier: "confirm",
                title: `Stop keeping score of ${match.label}?`,
                description:
                  "The match stays in play at its score. Nobody keeps score until someone who may claims it.",
                affected:
                  "Nobody is sent a message. Anyone the event allows can claim the match from their app.",
                verb: "Stop keeping score",
                cancelLabel: "Keep scoring",
                agentConfirm: `Stops keeping score of ${match.label} from HQ`,
                perform: async ({ idempotencyKey }) =>
                  unwrap(
                    await releaseScoringAction({
                      sessionId: eventId,
                      matchId: match.id,
                      idempotencyKey,
                    }),
                  ),
                success: "You stopped keeping score",
                report: failed("hq.events.desk_release_failed"),
              })
              .then((outcome) => {
                if (outcome.status === "done")
                  void onDone("You stopped keeping score of this match.");
              })
          }
          size="sm"
          variant="ghost"
        >
          Stop keeping score
        </Button>
      </div>
      {said ? (
        <p className="ev-desk__quiet" role="status">
          {said}
        </p>
      ) : null}
      {confirm.dialog}
    </div>
  );
}

function ScoringDialog({
  sheet,
  match,
  eventId,
  timeZone,
  onClose,
  onDone,
}: {
  readonly sheet: ScoringSheet | null;
  readonly match: DeskMatch;
  readonly eventId: string;
  readonly timeZone: string;
  readonly onClose: () => void;
  readonly onDone: (words: string) => Promise<void>;
}) {
  const inline = useConfirm({ presentation: "inline" });
  const [reason, setReason] = useState("");
  const last = match.score?.sets.at(-1);
  const [score, setScore] = useState<readonly [number, number]>([
    last?.[0] ?? 0,
    last?.[1] ?? 0,
  ]);
  const kind = sheet?.kind;
  useEffect(() => {
    setReason("");
    setScore([last?.[0] ?? 0, last?.[1] ?? 0]);
    // Reset when another sheet opens; the score in play is read at that moment.
  }, [kind, match.id]);
  const reasonOk = reason.trim().length >= 3;
  const finish = (words: string) => (outcome: { status: string }) => {
    if (outcome.status === "done") {
      onClose();
      void onDone(words);
    }
  };
  const why = (hint: string, optional = false) => (
    <Field hint={hint} label="Why" optional={optional}>
      <Textarea
        maxLength={280}
        onChange={(event) => setReason(event.target.value)}
        rows={2}
        value={reason}
      />
    </Field>
  );
  const title = `${matchTitle(match)}: ${versusWords(match)}.`;
  let content = null;

  if (sheet?.kind === "take-over") {
    const words = takeOverConfirm(match, timeZone);
    content = (
      <DialogContent description={title} title="Take over scoring">
        <ConfirmSlot confirm={inline}>
          <div className="ev-form">
            <p className="ev-quiet">{words.affected}</p>
            {why("Kept in the audit log. Not shown to players.", true)}
          </div>
          <DialogActions>
            <DialogClose>Not now</DialogClose>
            <Button
              onClick={() =>
                void inline
                  .run({
                    tier: "confirm",
                    ...words,
                    cancelLabel: "Go back",
                    agentConfirm: `Takes over scoring of ${match.label} from HQ`,
                    perform: async ({ idempotencyKey }) =>
                      unwrap(
                        await takeOverScoringAction({
                          sessionId: eventId,
                          matchId: match.id,
                          deviceId: scoringDeviceId(),
                          reason,
                          idempotencyKey,
                        }),
                      ),
                    success: "You are keeping score",
                    report: failed("hq.events.desk_take_over_failed"),
                  })
                  .then(
                    finish(
                      `You are keeping score of ${match.label} from this browser.`,
                    ),
                  )
              }
              variant="primary"
            >
              Review
            </Button>
          </DialogActions>
        </ConfirmSlot>
      </DialogContent>
    );
  } else if (sheet?.kind === "remove") {
    const words = removeConfirm(match, timeZone);
    content = (
      <DialogContent description={title} title="Remove the scorekeeper">
        <ConfirmSlot confirm={inline}>
          <div className="ev-form">
            <p className="ev-quiet">{words.affected}</p>
            {why("Kept in the audit log. Not shown to players.")}
          </div>
          <DialogActions>
            <DialogClose>Not now</DialogClose>
            <Button
              disabled={!reasonOk}
              onClick={() =>
                void inline
                  .run({
                    tier: "confirm",
                    ...words,
                    cancelLabel: "Go back",
                    agentConfirm: `Removes the scorekeeper of ${match.label}`,
                    perform: async ({ idempotencyKey }) =>
                      unwrap(
                        await removeScorekeeperAction({
                          sessionId: eventId,
                          matchId: match.id,
                          reason,
                          idempotencyKey,
                        }),
                      ),
                    success: "Scorekeeper removed",
                    report: failed("hq.events.desk_remove_keeper_failed"),
                  })
                  .then(
                    finish(
                      `Nobody is keeping score of ${match.label} now. The scorekeeper was told.`,
                    ),
                  )
              }
              variant="primary"
            >
              Review
            </Button>
          </DialogActions>
        </ConfirmSlot>
      </DialogContent>
    );
  } else if (sheet?.kind === "lock") {
    const words = lockConfirm(match, sheet.locked, timeZone);
    content = (
      <DialogContent
        description={title}
        title={sheet.locked ? "Lock to staff" : "Remove the staff lock"}
      >
        <ConfirmSlot confirm={inline}>
          <div className="ev-form">
            <p className="ev-quiet">{words.affected}</p>
            {why("Kept in the audit log. Not shown to players.")}
          </div>
          <DialogActions>
            <DialogClose>Not now</DialogClose>
            <Button
              disabled={!reasonOk}
              onClick={() =>
                void inline
                  .run({
                    tier: "confirm",
                    ...words,
                    cancelLabel: "Go back",
                    agentConfirm: `${sheet.locked ? "Locks" : "Unlocks"} scoring of ${match.label}`,
                    perform: async ({ idempotencyKey }) =>
                      unwrap(
                        await lockScoringAction({
                          sessionId: eventId,
                          matchId: match.id,
                          locked: sheet.locked,
                          reason,
                          idempotencyKey,
                        }),
                      ),
                    success: sheet.locked
                      ? "Locked to staff"
                      : "The lock is removed",
                    report: failed("hq.events.desk_lock_failed"),
                  })
                  .then(
                    finish(
                      sheet.locked
                        ? `Only club staff keep score of ${match.label} now.`
                        : `${match.label} follows the event's scorekeeping rule again.`,
                    ),
                  )
              }
              variant="primary"
            >
              Review
            </Button>
          </DialogActions>
        </ConfirmSlot>
      </DialogContent>
    );
  } else if (sheet?.kind === "override") {
    const words = overrideConfirm(match, score, timeZone);
    content = (
      <DialogContent
        description={`${title} Sets the points of the set in play.`}
        title="Override score"
      >
        <ConfirmSlot confirm={inline}>
          <div className="ev-form">
            <div className="ev-desk__score">
              <ScoreStepper
                max={99}
                onChange={(value) => setScore([value, score[1]])}
                team={sideWords(match.sideA)}
                value={score[0]}
              />
              <ScoreStepper
                max={99}
                onChange={(value) => setScore([score[0], value])}
                team={sideWords(match.sideB)}
                value={score[1]}
              />
            </div>
            <p className="ev-quiet">{words.affected}</p>
            {why("Kept in the audit log with the entry. Not shown to players.")}
          </div>
          <DialogActions>
            <DialogClose>Not now</DialogClose>
            <Button
              disabled={!reasonOk}
              onClick={() =>
                void inline
                  .run({
                    tier: "confirm",
                    ...words,
                    cancelLabel: "Go back",
                    agentConfirm: `Sets the set in play of ${match.label} to ${score[0]}–${score[1]}`,
                    perform: async ({ idempotencyKey }) =>
                      unwrap(
                        await overrideScoreAction({
                          sessionId: eventId,
                          matchId: match.id,
                          a: score[0],
                          b: score[1],
                          reason,
                          idempotencyKey,
                        }),
                      ),
                    success: "Score changed",
                    report: failed("hq.events.desk_override_failed"),
                  })
                  .then(
                    finish(
                      `The set in play of ${match.label} is ${score[0]}–${score[1]}.`,
                    ),
                  )
              }
              variant="primary"
            >
              Review
            </Button>
          </DialogActions>
        </ConfirmSlot>
      </DialogContent>
    );
  } else if (sheet?.kind === "officiating") {
    content = (
      <OfficiatingContent
        eventId={eventId}
        match={match}
        onSaved={(words) => {
          onClose();
          void onDone(words);
        }}
      />
    );
  }

  return (
    <Dialog
      {...inline.hostProps}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      open={sheet !== null}
    >
      {content}
    </Dialog>
  );
}

/** Pick the team that officiates a match: found by a player's or a team's name. */
function OfficiatingContent({
  match,
  eventId,
  onSaved,
}: {
  readonly match: DeskMatch;
  readonly eventId: string;
  readonly onSaved: (words: string) => void;
}) {
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const search = useAsyncSearch<DeskPlayer>({
    minLength: 2,
    debounceMs: 200,
    getKey: (player) => player.personId,
    search: async (query) =>
      unwrap(
        await deskPlayersAction({ sessionId: eventId, query }),
      ) as DeskPlayer[],
  });
  const playing = new Set(
    [match.sideA.team?.id, match.sideB.team?.id].filter(Boolean),
  );
  const teams = [
    ...new Map(
      search.results
        .filter((player) => !playing.has(player.team.id))
        .map((player) => [
          player.team.id,
          { ...player.team, division: player.division.name },
        ]),
    ).values(),
  ];
  const assign = async (team?: { id: string; name: string }) => {
    setBusy(true);
    setFailure(undefined);
    const answer = await assignOfficiatingAction({
      sessionId: eventId,
      matchId: match.id,
      ...(team ? { teamId: team.id } : {}),
      idempotencyKey: crypto.randomUUID(),
    });
    setBusy(false);
    if (answer.ok)
      onSaved(
        team
          ? `${team.name} officiate ${match.label}. Their players can keep its score as the officiating team.`
          : `${match.label} has no officiating team.`,
      );
    else setFailure(answer.message);
  };
  return (
    <DialogContent
      description={`${matchTitle(match)}: ${versusWords(match)}. The officiating team's players can keep this match's score, and their final score stands at once. Nobody is sent a message.`}
      title="Officiating team"
    >
      <div className="ev-form">
        {match.officiatingTeam ? (
          <p>
            Now: <strong>{match.officiatingTeam.name}</strong>
          </p>
        ) : null}
        <SearchField
          label="Find a team"
          messages={{ empty: () => "No team in this event matches." }}
          onSubmit={search.submit}
          onValueChange={search.setQuery}
          placeholder="A team or one of its players"
          resultCount={teams.length}
          stale={search.stale}
          status={search.status}
          value={search.query}
        >
          {teams.length > 0 ? (
            <ul aria-label="Teams" className="ev-desk__found">
              {teams.map((team) => (
                <li className="ev-desk__hit" key={team.id}>
                  <span className="ev-desk__who">
                    <strong>{team.name}</strong>
                    <span className="ev-desk__quiet">{team.division}</span>
                  </span>
                  <Button
                    disabled={busy}
                    onClick={() => void assign(team)}
                    size="sm"
                    variant="secondary"
                  >
                    Assign {team.name}
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
        </SearchField>
        {failure ? (
          <Notice role="alert" tone="attention">
            {failure}
          </Notice>
        ) : null}
      </div>
      <DialogActions>
        <DialogClose>Close</DialogClose>
        {match.officiatingTeam ? (
          <Button
            disabled={busy}
            onClick={() => void assign()}
            variant="secondary"
          >
            Clear the officiating team
          </Button>
        ) : null}
      </DialogActions>
    </DialogContent>
  );
}
