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
  RadioGroup,
  RadioOption,
  ReferenceLine,
  ScoreStepper,
  SearchField,
  StatusChip,
  Textarea,
  useAsyncSearch,
  useConfirm,
} from "@duna/ui/tideline";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { deskPlayersAction } from "@/app/(next)/(hq)/events/live-actions";
import {
  assignOfficiatingAction,
  claimScoringAction,
  endMatchAction,
  endMatchPreviewAction,
  lockScoringAction,
  matchPointsAction,
  overrideScoreAction,
  releaseScoringAction,
  removeScorekeeperAction,
  scoreHeartbeatAction,
  scorePointAction,
  scoreSheetAction,
  takeOverScoringAction,
  type HqScoreEntry,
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
import { failed, Lines } from "./event-actions";
import {
  activityWords,
  correctedWords,
  endMatchWords,
  entrySaid,
  lockConfirm,
  overrideConfirm,
  pointLines,
  removeConfirm,
  scorekeeperView,
  takeOverConfirm,
  timeoutWords,
  type EndMatchHow,
  type EndMatchPreview,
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

export type ScoringSheet =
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

/** The match can be scored: both teams known, and it is ready or in play. */
const isInPlay = (match: DeskMatch) =>
  match.state === "live" || match.state === "stopped";
const isPlayable = (match: DeskMatch) =>
  Boolean(match.sideA.team && match.sideB.team) &&
  !match.heat &&
  (isInPlay(match) || match.state === "ready" || match.state === "called");

/** The scoring actions a person needs now and then: the court's More menu. */
export function scoringMenu(
  match: DeskMatch,
  can: { readonly score: boolean; readonly assign: boolean },
): readonly { readonly label: string; readonly sheet: ScoringSheet }[] {
  if (!isPlayable(match)) return [];
  return [
    ...(can.assign
      ? [
          {
            label: match.officiatingTeam
              ? "Change officiating team"
              : "Assign officiating team",
            sheet: { kind: "officiating" } as const,
          },
        ]
      : []),
    ...(can.score && isInPlay(match)
      ? [{ label: "Override score", sheet: { kind: "override" } as const }]
      : []),
    ...(can.score && match.scorekeeper
      ? [{ label: "Remove scorekeeper", sheet: { kind: "remove" } as const }]
      : []),
    ...(can.score
      ? [
          {
            label: match.scoringLockedToStaff
              ? "Remove the staff lock"
              : "Lock to staff",
            sheet: {
              kind: "lock",
              locked: !match.scoringLockedToStaff,
            } as const,
          },
        ]
      : []),
  ];
}

/**
 * Who is keeping score of the court's match, in what capacity, with the
 * point-by-point log, and what the club can do about it: take over, remove
 * the scorekeeper, lock the match to staff, override the score. Each is
 * confirmed in words that say what the other person will see. A role that
 * may not record results reads the line and has no actions.
 *
 * LIVE-FINISH: when nobody keeps score, "Keep score here" claims the match
 * for this browser as club staff, with no takeover; the score sheet below
 * then takes points, timeouts, undo, the end of a set and the end of the
 * match. While someone else keeps score, Take over stays the way in.
 */
export function CourtScoring({
  match,
  eventId,
  timeZone,
  nowMs,
  canScore,
  sheet: given,
  onSheet,
  actions,
  onDone,
  onKeeping,
}: {
  readonly match: DeskMatch;
  readonly eventId: string;
  readonly timeZone: string;
  readonly nowMs: number | null;
  /** Told when this browser starts or stops keeping the score point by point. */
  readonly onKeeping?: (keeping: boolean) => void;
  /** May take over, remove, lock and override (records results). */
  readonly canScore: boolean;
  /** The scoring dialog that is open: the court's More menu opens it too. */
  readonly sheet?: ScoringSheet | null;
  readonly onSheet?: (sheet: ScoringSheet | null) => void;
  /** The court's other main buttons, in the same row. */
  readonly actions?: ReactNode;
  readonly onDone: (words: string) => Promise<void>;
}) {
  const [own, setOwn] = useState<ScoringSheet | null>(null);
  const sheet = onSheet ? (given ?? null) : own;
  const setSheet = onSheet ?? setOwn;
  // This browser claimed or took over the match on this page. The desk's
  // next answer says so too; the demo club's desk never changes.
  const [claimedHere, setClaimedHere] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [refused, setRefused] = useState<{
    readonly message: string;
    readonly reference?: string;
  }>();
  const keeper = match.scorekeeper
    ? scorekeeperView(match.scorekeeper, timeZone, nowMs ?? undefined)
    : undefined;
  const inPlay = isInPlay(match);
  const playable = isPlayable(match);
  const hq =
    match.scorekeeper?.surface === "hq" &&
    match.scorekeeper.capacity === "staff";
  const keepHere = async () => {
    if (claiming) return;
    setClaiming(true);
    setRefused(undefined);
    try {
      const answer = await claimScoringAction({
        sessionId: eventId,
        matchId: match.id,
        deviceId: scoringDeviceId(),
        idempotencyKey: crypto.randomUUID(),
      });
      if (answer.ok) {
        setClaimedHere(true);
        await onDone(
          `You are keeping score of ${match.label} from this browser.`,
        );
      } else
        setRefused({ message: answer.message, reference: answer.reference });
    } catch {
      setRefused({
        message:
          "We couldn't reach Duna, so nobody was made scorekeeper. Check your connection and try again.",
      });
    } finally {
      setClaiming(false);
    }
  };

  return (
    <section aria-label="Scoring" className="ev-scoring">
      {match.scoringLockedToStaff ? (
        <StatusChip size="sm">Scoring locked to staff</StatusChip>
      ) : null}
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
      ) : claimedHere ? null : (
        <p className="ev-desk__quiet">
          {inPlay
            ? "Nobody is keeping score right now."
            : "Nobody is keeping score yet."}
        </p>
      )}
      {match.activity &&
      !(keeper && match.activity.kind === "scorekeeper-started") ? (
        <p className="ev-desk__quiet">
          {activityWords(match.activity, timeZone)}
        </p>
      ) : null}
      {match.corrected ? (
        <CorrectedMark corrected={match.corrected} timeZone={timeZone} />
      ) : null}

      {match.officiatingTeam ? (
        <p className="ev-desk__quiet">
          Officiating: <strong>{match.officiatingTeam.name}</strong>
        </p>
      ) : null}

      {(hq || claimedHere) && canScore ? (
        <HqScoreSheetPanel
          claimedHere={claimedHere}
          eventId={eventId}
          match={match}
          onDone={onDone}
          onEnded={() => setClaimedHere(false)}
          onKeeping={onKeeping}
        />
      ) : null}

      {refused ? (
        <Notice role="alert" tone="attention">
          {refused.message}
          {refused.reference ? (
            <ReferenceLine reference={refused.reference} />
          ) : null}
        </Notice>
      ) : null}

      {actions || (canScore && playable && !claimedHere) ? (
        <div className="ev-desk__row ev-scoring__acts">
          {actions}
          {!canScore || !playable || claimedHere ? null : keeper ? (
            <Button
              onClick={() => setSheet({ kind: "take-over" })}
              size="sm"
              variant="ghost"
            >
              Take over scoring
            </Button>
          ) : (
            <Button
              disabled={claiming}
              onClick={() => void keepHere()}
              size="sm"
              variant="secondary"
            >
              {claiming ? "Claiming the match" : "Keep score here"}
            </Button>
          )}
        </div>
      ) : null}

      {inPlay ? <PointLog match={match} timeZone={timeZone} /> : null}

      <ScoringDialog
        eventId={eventId}
        match={match}
        onClose={() => setSheet(null)}
        onDone={onDone}
        onTookOver={() => setClaimedHere(true)}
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

/** How a match kept point by point is being ended, and what the server said. */
type EndReview =
  | { readonly step: "choose" }
  | {
      readonly step: "review";
      readonly how: EndMatchHow;
      readonly preview: EndMatchPreview;
      /** The point that ends it, recorded once reviewed. */
      readonly point?: Extract<HqScoreEntry, { kind: "point" }>;
    };

/**
 * Keeping score from HQ, point by point (after "Keep score here" or a
 * takeover): one large button per team, a timeout per team, undo, the end
 * of the set, the end of the match and stopping. Shown only while this
 * browser is the match's scoring device. Every tap is one entry in the
 * point log, and the score shown is always the server's answer.
 *
 * A point that would end the match, and End match, first show the server's
 * preview (the final score and who advances) and ask once. While the sheet
 * is open it says "still here" every 30 seconds; leaving the court gives
 * the match back, so someone the event allows can claim it.
 */
function HqScoreSheetPanel({
  match,
  eventId,
  claimedHere,
  onDone,
  onEnded,
  onKeeping,
}: {
  readonly match: DeskMatch;
  readonly eventId: string;
  readonly onKeeping?: (keeping: boolean) => void;
  /** Claimed or taken over on this page, before the desk's answer says so. */
  readonly claimedHere: boolean;
  readonly onDone: (words: string) => Promise<void>;
  /** This browser's turn is over. */
  readonly onEnded: () => void;
}) {
  const [sheet, setSheet] = useState<HqScoreSheet>();
  const [said, setSaid] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState<EndReview | null>(null);
  const [how, setHow] = useState<"set" | "A" | "B">("set");
  const device = useRef<string>("");
  const confirm = useConfirm();
  const inline = useConfirm({ presentation: "inline" });
  const nameA = sideWords(match.sideA);
  const nameB = sideWords(match.sideB);

  const load = useCallback(async () => {
    device.current ||= scoringDeviceId();
    try {
      const answer = await scoreSheetAction({
        matchId: match.id,
        deviceId: device.current,
      });
      if (answer.ok) {
        setSheet(answer.data);
        if (answer.data.ended) {
          setSaid(answer.data.ended);
          onEnded();
        }
      } else setSaid(answer.message);
    } catch {
      // Offline: the sheet keeps what it had; the desk says it is offline.
    }
    // `onEnded` only clears this page's own claim.
  }, [match.id]);

  useEffect(() => {
    void load();
  }, [load, match.points?.entries]);

  // This browser holds the turn: the server says so, or it was claimed on
  // this page and the server has not said the turn ended.
  const mine = Boolean(
    sheet && !sheet.matchEnded && (sheet.scorekeeper || claimedHere),
  );

  // The heartbeat: a scorekeeper silent for three minutes can be replaced.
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
            onEnded();
            void load();
          }
        })
        .catch(() => undefined);
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [mine, match.id, load]);

  useEffect(() => {
    onKeeping?.(mine);
    return () => onKeeping?.(false);
    // The court's panel only shows or hides its final-score entry.
  }, [mine]);

  // Leaving the court gives the match back. Asked once, as the panel goes.
  const holding = useRef(false);
  holding.current = mine;
  useEffect(
    () => () => {
      if (!holding.current) return;
      holding.current = false;
      void releaseScoringAction({
        sessionId: eventId,
        matchId: match.id,
        idempotencyKey: crypto.randomUUID(),
      }).catch(() => undefined);
    },
    [eventId, match.id],
  );

  if (!sheet || !mine) {
    return said ? (
      <Notice role="status" tone="info">
        {said} Anything not sent from this browser can only be put aside.
      </Notice>
    ) : null;
  }

  const index = Math.max(0, sheet.sets.length - 1);
  const set = sheet.sets[index] ?? ([0, 0] as const);
  const allowed = sheet.timeoutsAllowed;

  /** Sends one entry; a point that would end the match opens the review. */
  const enter = async (
    entry:
      | { kind: "point"; winner: "A" | "B"; endsMatchReviewed?: boolean }
      | { kind: "timeout"; team: "A" | "B" }
      | { kind: "undo" }
      | { kind: "end-set" },
  ) => {
    if (busy) return false;
    setBusy(true);
    try {
      const numbers = {
        sequence: sheet.nextSequence,
        monotonicCounter: sheet.nextMonotonicCounter,
      };
      const sent: HqScoreEntry =
        entry.kind === "point" || entry.kind === "timeout"
          ? { ...entry, ...numbers }
          : entry;
      const answer = await scorePointAction({
        sessionId: eventId,
        matchId: match.id,
        deviceId: device.current,
        entry: sent,
        idempotencyKey: crypto.randomUUID(),
      });
      if (!answer.ok) {
        setSaid(answer.message);
        await load();
        return false;
      }
      if (answer.data.kind === "ends-match") {
        if (sent.kind === "point")
          setReview({
            step: "review",
            how: { kind: "point", winner: sent.winner },
            preview: answer.data.preview,
            point: sent,
          });
        return false;
      }
      const write = {
        sets: answer.data.sets,
        timeoutsTaken: answer.data.timeoutsTaken,
        nextSequence: answer.data.nextSequence,
        nextMonotonicCounter: answer.data.nextMonotonicCounter,
        matchEnded: answer.data.matchEnded,
      };
      setSheet({ ...sheet, ...write });
      setSaid(
        entrySaid(
          entry.kind === "point"
            ? { kind: "point", team: entry.winner === "A" ? nameA : nameB }
            : entry.kind === "timeout"
              ? { kind: "timeout", team: entry.team === "A" ? nameA : nameB }
              : entry,
          write.sets,
        ),
      );
      if (write.matchEnded)
        await onDone(`${match.label} has ended. The bracket moved.`);
      return true;
    } catch {
      setSaid(
        "That entry didn't reach Duna, so it was not recorded. Check your connection and enter it again.",
      );
      return false;
    } finally {
      setBusy(false);
    }
  };

  /** Asks the server what ending the match this way would do. */
  const preview = async (next: EndMatchHow) => {
    if (busy) return;
    setBusy(true);
    try {
      const answer = await endMatchPreviewAction({
        matchId: match.id,
        how: next,
      });
      if (answer.ok)
        setReview({ step: "review", how: next, preview: answer.data });
      else {
        setReview(null);
        setSaid(answer.message);
      }
    } catch {
      setSaid("We couldn't reach Duna. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  const endSet = () =>
    void confirm
      .run({
        tier: "confirm",
        title: `Close set ${index + 1} at ${set[0]}–${set[1]}?`,
        description: `${nameA} ${set[0]}, ${nameB} ${set[1]}. The set ends at this score for the team ahead, as at a time cap. If that decides the match, you see who advances before anything is recorded.`,
        affected:
          "It goes in the point log in your name. Nobody is sent a message; the public score shows the set as finished.",
        verb: "Close the set",
        cancelLabel: "Keep playing",
        agentConfirm: `Closes set ${index + 1} of ${match.label} at ${set[0]}–${set[1]}`,
        perform: async () => {
          const ends = await endMatchPreviewAction({
            matchId: match.id,
            how: { kind: "set" },
          });
          if (ends.ok && ends.data.endsMatch) return ends.data;
          const done = await enter({ kind: "end-set" });
          if (!done) throw new Error("The set was not closed.");
          return undefined;
        },
        report: failed("hq.events.desk_end_set_failed"),
      })
      .then((outcome) => {
        if (outcome.status === "done" && outcome.result)
          setReview({
            step: "review",
            how: { kind: "set" },
            preview: outcome.result,
          });
      });

  const reviewed = review?.step === "review" ? review : undefined;
  const words = reviewed ? endMatchWords(reviewed.preview, match) : undefined;
  const howWords = (value: EndMatchHow) =>
    value.kind === "set"
      ? "the set in play closed at its score"
      : value.kind === "retirement"
        ? `${value.side === "A" ? nameA : nameB} stopping`
        : `a point for ${value.winner === "A" ? nameA : nameB}`;

  return (
    <div className="ev-scoring__sheet" data-testid="hq-score-sheet">
      <p className="ev-scoring__who">
        <Icon name="check" size="inline" />
        <span>
          <strong>You are keeping score from this browser.</strong>
          <span className="ev-desk__quiet">
            {" "}
            Set {index + 1}. Leaving this court gives the match back.
          </span>
        </span>
      </p>
      <div className="ev-scoring__points-in">
        {(["A", "B"] as const).map((side) => (
          <Button
            aria-label={`Point for ${side === "A" ? nameA : nameB}, now ${set[side === "A" ? 0 : 1]}`}
            className="ev-scoring__point"
            disabled={busy || sheet.matchEnded}
            key={side}
            onClick={() => void enter({ kind: "point", winner: side })}
            variant="secondary"
          >
            <span className="ev-scoring__team">
              {side === "A" ? nameA : nameB}
            </span>
            <span className="ev-num ev-scoring__figure">
              {set[side === "A" ? 0 : 1]}
            </span>
            <span className="ev-scoring__hint">Point</span>
          </Button>
        ))}
      </div>
      {allowed > 0 ? (
        <div className="ev-scoring__points-in ev-scoring__timeouts">
          {(["A", "B"] as const).map((side) => {
            const taken = sheet.timeoutsTaken[side === "A" ? 0 : 1];
            return (
              <Button
                aria-label={`Timeout for ${side === "A" ? nameA : nameB}, ${timeoutWords(taken, allowed)}`}
                className="ev-scoring__point ev-scoring__timeout"
                disabled={busy || sheet.matchEnded || taken >= allowed}
                key={side}
                onClick={() => void enter({ kind: "timeout", team: side })}
                size="sm"
                variant="ghost"
              >
                <span className="ev-scoring__team">
                  Timeout {side === "A" ? nameA : nameB}
                </span>
                <span className="ev-scoring__hint">
                  {timeoutWords(taken, allowed)}
                </span>
              </Button>
            );
          })}
        </div>
      ) : null}
      <div className="ev-desk__row">
        <Button
          disabled={busy}
          onClick={() => void enter({ kind: "undo" })}
          size="sm"
          variant="ghost"
        >
          Undo the last entry
        </Button>
        <Button
          disabled={busy || sheet.matchEnded || set[0] === set[1]}
          onClick={endSet}
          size="sm"
          title={
            set[0] === set[1]
              ? "A level set has no team ahead to close it for"
              : undefined
          }
          variant="ghost"
        >
          End set
        </Button>
        <Button
          disabled={busy || sheet.matchEnded}
          onClick={() => {
            setHow("set");
            setReview({ step: "choose" });
          }}
          size="sm"
          variant="ghost"
        >
          End match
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
                if (outcome.status !== "done") return;
                holding.current = false;
                onEnded();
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

      <Dialog
        {...inline.hostProps}
        onOpenChange={(open) => {
          if (!open) setReview(null);
        }}
        open={review !== null}
      >
        {review?.step === "choose" ? (
          <DialogContent
            description={`${matchTitle(match)}: ${versusWords(match)}. You see the final score and who advances before anything is recorded.`}
            title="End match"
          >
            <div className="ev-form">
              <RadioGroup
                aria-label="How the match ends"
                onValueChange={(value) => setHow(value as "set" | "A" | "B")}
                value={how}
              >
                <RadioOption
                  description={`Set ${index + 1} ends at ${set[0]}–${set[1]} for the team ahead, as at a time cap.`}
                  label="Close the set in play at its score"
                  value="set"
                />
                <RadioOption
                  description={`${nameB} win.`}
                  label={`${nameA} stop playing`}
                  value="A"
                />
                <RadioOption
                  description={`${nameA} win.`}
                  label={`${nameB} stop playing`}
                  value="B"
                />
              </RadioGroup>
            </div>
            <DialogActions>
              <DialogClose>Keep playing</DialogClose>
              <Button
                disabled={busy}
                onClick={() =>
                  void preview(
                    how === "set"
                      ? { kind: "set" }
                      : { kind: "retirement", side: how },
                  )
                }
                variant="primary"
              >
                {busy ? "Checking what advances" : "See what advances"}
              </Button>
            </DialogActions>
          </DialogContent>
        ) : reviewed && words ? (
          <DialogContent
            description={`${matchTitle(match)}: ${versusWords(match)}. Ended by ${howWords(reviewed.how)}.`}
            title="End this match"
          >
            <ConfirmSlot confirm={inline}>
              <div className="ev-form ev-desk__preview">
                <p className="ev-desk__final">
                  {words.score ? (
                    <span className="ev-num">{words.score}</span>
                  ) : null}
                  <strong>{words.headline}</strong>
                </p>
                {reviewed.preview.endsMatch ? (
                  <>
                    <div>
                      <h3 className="ev-desk__h">What advances</h3>
                      {words.advances.length ? (
                        <ul className="ev-desk__lines">
                          {words.advances.map((line) => (
                            <li key={line}>{line}</li>
                          ))}
                        </ul>
                      ) : (
                        <p className="ev-desk__quiet">
                          No later match changes.
                        </p>
                      )}
                    </div>
                    {words.blocked.length ? (
                      <Notice
                        title="A later match has already moved on"
                        tone="warning"
                      >
                        <ul className="ev-desk__lines">
                          {words.blocked.map((line) => (
                            <li key={line}>{line}</li>
                          ))}
                        </ul>
                      </Notice>
                    ) : null}
                    <p className="ev-desk__quiet">{words.stands}</p>
                  </>
                ) : (
                  <p className="ev-desk__quiet">
                    At this score the match is not decided, so nothing would
                    advance. Use End set to close the set and play on, or choose
                    the team that stops playing.
                  </p>
                )}
              </div>
              <DialogActions>
                <DialogClose>
                  {reviewed.preview.endsMatch ? "Keep playing" : "Close"}
                </DialogClose>
                {reviewed.preview.endsMatch ? (
                  <Button
                    onClick={() =>
                      void inline
                        .run({
                          tier: "confirm",
                          title: `End ${match.label}${words.score ? ` at ${words.score}` : ""}?`,
                          description: (
                            <>
                              {words.headline}
                              <Lines items={words.advances} />
                            </>
                          ),
                          affected: reviewed.preview.standsAtOnce
                            ? "Both teams are told the result and their next match, final place or wait. The public bracket updates."
                            : "The other team is asked to confirm the score; the bracket moves once they do or the desk records it.",
                          verb: "End match",
                          cancelLabel: "Go back",
                          agentConfirm: `Ends ${match.label} and advances the bracket`,
                          perform: async ({ idempotencyKey }) => {
                            if (reviewed.point) {
                              const done = await enter({
                                kind: "point",
                                winner: reviewed.point.winner,
                                endsMatchReviewed: true,
                              });
                              if (!done)
                                throw new Error(
                                  "The point was not recorded. Nothing was changed.",
                                );
                              return true;
                            }
                            if (reviewed.how.kind === "point") return false;
                            const saved = unwrap(
                              await endMatchAction({
                                sessionId: eventId,
                                matchId: match.id,
                                deviceId: device.current,
                                how: reviewed.how,
                                idempotencyKey,
                              }),
                            );
                            setSheet({ ...sheet, ...saved });
                            return true;
                          },
                          success: `${match.label} has ended`,
                          report: failed("hq.events.desk_end_match_failed"),
                        })
                        .then((outcome) => {
                          if (outcome.status !== "done") return;
                          setReview(null);
                          if (!reviewed.point)
                            void onDone(
                              `${match.label} has ended. The bracket moved.`,
                            );
                        })
                    }
                    variant="primary"
                  >
                    Review and end
                  </Button>
                ) : null}
              </DialogActions>
            </ConfirmSlot>
          </DialogContent>
        ) : null}
      </Dialog>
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
  onTookOver,
}: {
  readonly sheet: ScoringSheet | null;
  readonly match: DeskMatch;
  readonly eventId: string;
  readonly timeZone: string;
  readonly onClose: () => void;
  readonly onDone: (words: string) => Promise<void>;
  /** The takeover went through: this browser keeps the score now. */
  readonly onTookOver: () => void;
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
                  .then((outcome) => {
                    if (outcome.status === "done") onTookOver();
                    finish(
                      `You are keeping score of ${match.label} from this browser.`,
                    )(outcome);
                  })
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
