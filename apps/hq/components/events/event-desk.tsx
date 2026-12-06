"use client";

import { Icon } from "@duna/ui/icons";
import {
  Button,
  Checkbox,
  ConfirmSlot,
  CourtCard,
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  EmptyState,
  ErrorState,
  Field,
  LiveFrame,
  Notice,
  NumberInput,
  RadioGroup,
  RadioOption,
  ScoreStepper,
  SearchField,
  Select,
  Skeleton,
  StatusChip,
  Surface,
  Switch,
  Textarea,
  useAsyncSearch,
  useConfirm,
  useOnline,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  applyProposalsAction,
  assignCourtAction,
  callTeamsAction,
  delayMatchAction,
  deskAction,
  deskCheckInAction,
  deskPlayersAction,
  deskPollAction,
  recordLiveResultAction,
  resultPreviewAction,
  setAutoAssignAction,
} from "@/app/(next)/(hq)/events/live-actions";
import { MoneyActionError, unwrap } from "../money/money-action-result";
import { DeskArrivals } from "./desk-arrivals";
import { NonMemberEntry } from "./desk-members";
import { CourtScoring } from "./desk-scoring";
import {
  CourtStreams,
  DeskStreams,
  useDeskStreams,
  type DeskStreamsState,
} from "./desk-streams";
import { failed, Lines } from "./event-actions";
import { DeskResults } from "./event-correction";
import { SpectatorCourtsSwitch } from "./event-publish";
import { PHASE_WORDS, scorekeeperView } from "./live-words";
import {
  callAffected,
  callOpenedWords,
  callSummary,
  callable,
  canEnd,
  courtCounts,
  courtView,
  deskControls,
  deskSync,
  draftSets,
  matchStatus,
  matchTitle,
  minutesBehind,
  playedSets,
  playerStatusWords,
  previewWords,
  proposalViews,
  proposalsAffected,
  queueWords,
  scoreWords,
  setsWords,
  sideWords,
  timeWords,
  versusWords,
  type CourtView,
  type DeskData,
  type DeskMatch,
  type DeskPlayer,
  type DeskPreview,
  type DeskResultInput,
  type SetScore,
} from "./desk-model";

const POLL_MS = 5_000;
/** A poll shorter than this never shows the updating line. */
const UPDATING_AFTER_MS = 500;

export interface DeskLoad {
  readonly desk?: DeskData;
  readonly failure?: { readonly message: string; readonly reference?: string };
  readonly denied?: boolean;
}

type Sheet =
  | { readonly kind: "move"; readonly match: DeskMatch }
  | { readonly kind: "delay"; readonly match: DeskMatch }
  | { readonly kind: "forfeit"; readonly match: DeskMatch }
  | {
      readonly kind: "end";
      readonly match: DeskMatch;
      readonly result: DeskResultInput;
      readonly preview: DeskPreview;
    };

/** Cmd on a Mac, Ctrl elsewhere: either works everywhere. */
const mod = (event: KeyboardEvent) => event.metaKey || event.ctrlKey;

/**
 * The event-day desk (H-LIVE, the approved board's three columns): who is
 * waiting for a court, what is on every court, and what to do about the one
 * picked. It asks the server every few seconds whether anything changed and
 * redraws only when it has; offline it keeps the last answer on screen with
 * its time. Every change is confirmed and says who is told. No money is on
 * this screen for any role, and a scorer sees only their own court.
 *
 * H-LIVE-2: every court says who is keeping score and in what capacity; the
 * court's panel has the point-by-point log and the club's actions (take
 * over, remove, lock to staff, override); decided matches are listed with
 * "Correct result" and the corrections log; a non-member can be let in by
 * hand.
 */
export function EventDesk({
  eventId,
  slug,
  title,
  timeZone,
  initial,
  demo,
  poll = true,
}: {
  readonly eventId: string;
  readonly slug: string;
  readonly title: string;
  readonly timeZone: string;
  readonly initial: DeskLoad;
  readonly demo: boolean;
  /** Off only in the component gallery, whose day is a fixture. */
  readonly poll?: boolean;
}) {
  const router = useRouter();
  const online = useOnline();
  const [desk, setDesk] = useState(initial.desk);
  const [failure, setFailure] = useState(initial.failure);
  const [asOf, setAsOf] = useState<number | null>(null);
  const [now, setNow] = useState<number | null>(null);
  const [slow, setSlow] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const version = useRef(initial.desk?.version);
  const busy = useRef(false);
  const findRef = useRef<HTMLDivElement>(null);
  const confirm = useConfirm();
  // STREAMS: every stream of the event, read again when the desk moves.
  const streams = useDeskStreams({
    eventId,
    version: desk?.version,
    enabled: poll && !initial.denied,
  });

  // The clock and "showing 3:12 PM" are the browser's, so they start after
  // hydration: the server and the first paint agree.
  useEffect(() => {
    setNow(Date.now());
    if (initial.desk) setAsOf(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [initial.desk]);

  const accept = useCallback((next: DeskData) => {
    version.current = next.version;
    setDesk(next);
    setFailure(undefined);
    setAsOf(Date.now());
  }, []);

  const reload = useCallback(async () => {
    if (!poll) return;
    const answer = await deskAction({ sessionId: eventId });
    if (answer.ok) accept(answer.data);
    else setFailure({ message: answer.message, reference: answer.reference });
  }, [accept, eventId, poll]);

  // The poll: one cheap question by version; the desk again only on change.
  useEffect(() => {
    if (!online || initial.denied || !poll) return;
    let stopped = false;
    const tick = async () => {
      if (busy.current || document.visibilityState === "hidden") return;
      busy.current = true;
      const slowTimer = window.setTimeout(
        () => setSlow(true),
        UPDATING_AFTER_MS,
      );
      try {
        if (!version.current) {
          await reload();
        } else {
          const answer = await deskPollAction({
            sessionId: eventId,
            slug,
            version: version.current,
          });
          if (stopped) return;
          if (!answer.ok)
            setFailure({
              message: answer.message,
              reference: answer.reference,
            });
          else if (answer.data.changed) accept(answer.data.desk);
          else {
            setFailure(undefined);
            setAsOf(Date.now());
          }
        }
      } catch {
        // The request itself did not arrive: the last answer stays.
        if (!stopped)
          setFailure({ message: "We couldn't reach the desk. Try again." });
      } finally {
        window.clearTimeout(slowTimer);
        setSlow(false);
        busy.current = false;
      }
    };
    const timer = window.setInterval(() => void tick(), POLL_MS);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [accept, eventId, initial.denied, online, poll, reload, slug]);

  const courts = useMemo(
    () => (desk?.courts ?? []).map((court) => courtView(court, timeZone)),
    [desk, timeZone],
  );
  const controls = desk ? deskControls(desk) : undefined;
  const proposals = useMemo(() => (desk ? proposalViews(desk) : []), [desk]);
  const proposalKey = proposals
    .map((proposal) => `${proposal.matchId}:${proposal.courtId}`)
    .join("|");
  const toCall = useMemo(() => (desk ? callable(desk) : []), [desk]);
  const picked = courts.find((court) => court.id === selected);

  // On a wide screen a court is always open, as on the board; on a phone
  // the list comes first and a court opens when it is picked.
  useEffect(() => {
    if (selected || courts.length === 0) return;
    if (!window.matchMedia("(min-width: 60rem)").matches) return;
    setSelected(
      (courts.find((court) => court.look === "live") ?? courts[0])?.id ?? null,
    );
  }, [courts, selected]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (mod(event) && event.shiftKey && event.key.toLowerCase() === "f") {
        event.preventDefault();
        findRef.current?.querySelector("input")?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const done = useCallback(
    async (words: string) => {
      setSaid(words);
      await reload();
      router.refresh();
    },
    [reload, router],
  );

  const callMatches = (matches: readonly DeskMatch[]) =>
    void confirm
      .run({
        tier: "confirm",
        title:
          matches.length === 1
            ? `Call ${versusWords(matches[0]!)} to ${matches[0]!.court?.name ?? "court"}?`
            : `Call the next ${matches.length} matches to their courts?`,
        description:
          matches.length === 1
            ? matchTitle(matches[0]!)
            : matches
                .map((match) => `${match.court?.name}: ${versusWords(match)}`)
                .join(". "),
        affected: callAffected(matches),
        verb: matches.length === 1 ? "Call to court" : "Call them",
        cancelLabel: "Not yet",
        agentConfirm: `Calls the teams of ${matches.length} ${matches.length === 1 ? "match" : "matches"} to court`,
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await callTeamsAction({
              sessionId: eventId,
              matchIds: matches.map((match) => match.id),
              idempotencyKey,
            }),
          ),
        success: (calls) => callSummary(calls),
        report: failed("hq.events.desk_call_failed"),
      })
      .then((outcome) => {
        if (outcome.status === "done") void done(callSummary(outcome.result));
      });

  const assign = (match: DeskMatch, court: { id: string; name: string }) =>
    void confirm
      .run({
        tier: "confirm",
        title: `Send ${match.label} to ${court.name}?`,
        description: `${matchTitle(match)}: ${versusWords(match)}.`,
        affected: `Both teams are told "${match.court && match.court.id !== court.id ? `Court changed: ${match.court.name} to ${court.name}` : `You're on ${court.name}`}", and the verified guardian of each junior.`,
        verb: `Assign to ${court.name}`,
        cancelLabel: "Not yet",
        agentConfirm: `Sends ${match.label} to ${court.name} and tells both teams`,
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await assignCourtAction({
              sessionId: eventId,
              matchId: match.id,
              courtId: court.id,
              reason: `Director sent ${match.label} to ${court.name} from the desk.`,
              idempotencyKey,
            }),
          ),
        success: `${match.label} is on ${court.name}`,
        report: failed("hq.events.desk_assign_failed"),
      })
      .then((outcome) => {
        if (outcome.status === "done")
          void done(
            `${match.label} is on ${court.name}. Both teams were told.`,
          );
      });

  const approve = () =>
    void confirm
      .run({
        tier: "confirm",
        title:
          proposals.length === 1
            ? "Approve this move?"
            : `Approve these ${proposals.length} moves?`,
        description: (
          <Lines items={proposals.map((proposal) => proposal.words)} />
        ),
        affected: proposalsAffected(proposals),
        verb: "Approve",
        cancelLabel: "Not now",
        agentConfirm: `Applies ${proposals.length} court proposals and tells the teams`,
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await applyProposalsAction({
              sessionId: eventId,
              proposals: proposals.map(({ matchId, courtId }) => ({
                matchId,
                courtId,
              })),
              idempotencyKey,
            }),
          ),
        success: "Courts assigned",
        report: failed("hq.events.desk_proposals_failed"),
      })
      .then((outcome) => {
        if (outcome.status === "done")
          void done("Courts assigned. The teams were told.");
      });

  const setAuto = (enabled: boolean) =>
    void confirm
      .run({
        tier: "confirm",
        title: enabled
          ? "Let Duna assign the next free court?"
          : "Stop assigning courts automatically?",
        description: enabled
          ? "After each result, Duna sends the next match in the queue to a court that is free, without asking you first. Each one is recorded as automatic."
          : "Duna goes back to proposing. Nothing moves until you approve it.",
        affected: enabled
          ? "The two teams of each match Duna places are told their court."
          : "Nobody is told anything now.",
        verb: enabled ? "Turn on" : "Turn off",
        cancelLabel: "Keep it as it is",
        agentConfirm: `${enabled ? "Turns on" : "Turns off"} automatic court assignment for ${title}`,
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await setAutoAssignAction({
              sessionId: eventId,
              enabled,
              idempotencyKey,
            }),
          ),
        success: enabled
          ? "Duna assigns the next free court"
          : "Duna proposes, you approve",
        report: failed("hq.events.desk_auto_failed"),
      })
      .then((outcome) => {
        if (outcome.status === "done") void done("Setting saved.");
      });

  const review = async (match: DeskMatch, result: DeskResultInput) => {
    const answer = await resultPreviewAction({ matchId: match.id, result });
    if (!answer.ok) {
      setFailure({ message: answer.message, reference: answer.reference });
      return;
    }
    setSheet({ kind: "end", match, result, preview: answer.data });
  };

  if (initial.denied) {
    return (
      <EmptyState
        description="Your role can't open the event-day desk. The club's owner can give you access."
        icon="key"
        title="The desk isn't part of your role"
      />
    );
  }

  const sync = deskSync({
    online,
    hasData: Boolean(desk),
    polling: slow,
    failed: Boolean(failure),
  });

  if (!desk) {
    return sync === "failed" ? (
      <ErrorState
        action={<Button onClick={() => void reload()}>Try again</Button>}
        message={failure?.message ?? "The desk didn't load."}
        reference={failure?.reference}
        title="We couldn't load the desk"
      />
    ) : (
      <div aria-busy className="ev-desk__skeleton">
        <Skeleton label="Loading the desk" lines={6} />
      </div>
    );
  }

  const behind = now ? minutesBehind(desk, now) : 0;
  const shownAt = asOf ? timeWords(new Date(asOf).toISOString(), timeZone) : "";
  const openCourts = courts.filter((court) => court.look === "open");

  return (
    <div
      className="ev-desk"
      data-scope={desk.scope}
      data-view={picked ? "court" : "courts"}
    >
      <div className="ev-desk__bar">
        <div className="ev-desk__state">
          {desk.counts.live > 0 ? (
            <StatusChip tone="live">
              Live, {desk.counts.live}{" "}
              {desk.counts.live === 1 ? "match" : "matches"} on court
            </StatusChip>
          ) : (
            <StatusChip>No match on court</StatusChip>
          )}
          {behind >= 5 ? (
            <StatusChip tone="warn">Running {behind} min behind</StatusChip>
          ) : null}
          <span className="ev-desk__count ev-num">
            {desk.counts.decided} of {desk.counts.matches} matches decided
          </span>
          {now ? (
            <time
              className="ev-desk__clock ev-num"
              dateTime={new Date(now).toISOString()}
            >
              {timeWords(new Date(now).toISOString(), timeZone)}
            </time>
          ) : null}
        </div>
        <div className="ev-desk__tools">
          {controls?.search ? (
            <div className="ev-desk__find" ref={findRef}>
              <FindPlayer
                canCall={controls.call}
                eventId={eventId}
                onCall={(match) => callMatches([match])}
                onChanged={done}
                onOpenCourt={(courtId) => setSelected(courtId)}
                desk={desk}
                timeZone={timeZone}
              />
            </div>
          ) : null}
          {controls?.assign && poll ? (
            <NonMemberEntry eventId={eventId} onDone={done} />
          ) : null}
          {controls?.call ? (
            <Button
              disabled={toCall.length === 0}
              onClick={() => callMatches(toCall)}
              title={
                toCall.length === 0
                  ? "No match is ready on a free court"
                  : undefined
              }
              variant="primary"
            >
              Call next matches
              {toCall.length ? ` (${toCall.length})` : ""}
            </Button>
          ) : null}
        </div>
      </div>

      <LiveFrame
        asOf={shownAt}
        className="ev-desk__frame"
        failedText={failure?.message}
        onRetry={() => void reload()}
        reference={failure?.reference}
        state={sync === "loading" ? "ready" : sync}
      >
        {demo ? (
          <Notice className="ev-desk__demo" tone="info">
            The demo club's desk shows its demo day, {desk.event.title}. Changes
            answer what they would do and are not saved; the demo club never
            sends.
          </Notice>
        ) : null}
        {said ? (
          <p className="ev-desk__said" role="status">
            <Icon name="check" size="inline" /> {said}
          </p>
        ) : null}
        {desk.scope === "assigned" ? (
          <Notice tone="info">
            You see the {courts.length === 1 ? "court" : "courts"} of the
            matches you score. The director sees every court.
          </Notice>
        ) : null}

        {desk.event.phase === "finished" || desk.event.phase === "confirmed" ? (
          <Notice title={PHASE_WORDS[desk.event.phase].label} tone="info">
            {PHASE_WORDS[desk.event.phase].detail}
          </Notice>
        ) : null}

        {controls?.queue && poll ? (
          <DeskArrivals eventId={eventId} version={desk.version} />
        ) : null}

        <div className="ev-desk__cols">
          {controls?.queue ? (
            <section aria-labelledby="desk-queue" className="ev-desk__queue">
              <div className="ev-desk__well">
                <h2 className="ev-desk__h" id="desk-queue">
                  <span>Waiting for a court</span>
                  <span className="ev-num">{desk.queue.length}</span>
                </h2>
                {desk.queue.length === 0 ? (
                  <p className="ev-desk__quiet">
                    No match is waiting. A match appears here when both its
                    teams are known.
                  </p>
                ) : (
                  <ol className="ev-desk__qlist">
                    {desk.queue.map((entry) => {
                      const proposal = proposals.find(
                        (candidate) => candidate.matchId === entry.match.id,
                      );
                      const court = proposal
                        ? { id: proposal.courtId, name: proposal.courtName }
                        : entry.free && openCourts[0]
                          ? { id: openCourts[0].id, name: openCourts[0].name }
                          : undefined;
                      return (
                        <li className="ev-desk__qi" key={entry.match.id}>
                          <strong>{matchTitle(entry.match)}</strong>
                          <span>{versusWords(entry.match)}</span>
                          <span className="ev-desk__quiet">
                            {queueWords(entry, desk, timeZone)}
                          </span>
                          {controls.assign && entry.free && court ? (
                            <Button
                              onClick={() => assign(entry.match, court)}
                              size="sm"
                              variant="secondary"
                            >
                              Assign to {court.name}
                            </Button>
                          ) : null}
                        </li>
                      );
                    })}
                  </ol>
                )}
              </div>

              {controls.proposals &&
              proposals.length > 0 &&
              dismissed !== proposalKey ? (
                <Surface
                  as="section"
                  aria-label="Ask Duna proposes"
                  className="ev-desk__proposal"
                  variant="first-light"
                >
                  <h2 className="ev-desk__h">
                    <span>Ask Duna proposes</span>
                  </h2>
                  <ul className="ev-desk__lines">
                    {proposals.map((proposal) => (
                      <li key={proposal.matchId}>
                        {proposal.words}{" "}
                        <span className="ev-desk__quiet">{proposal.why}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="ev-desk__quiet">
                    {proposalsAffected(proposals)}
                  </p>
                  <div className="ev-desk__row">
                    <Button onClick={approve} size="sm" variant="secondary">
                      Approve
                    </Button>
                    <Button
                      onClick={() => setDismissed(proposalKey)}
                      size="sm"
                      variant="ghost"
                    >
                      Not now
                    </Button>
                  </div>
                </Surface>
              ) : null}

              {desk.needsDecision.length > 0 ? (
                <div className="ev-desk__well">
                  <h2 className="ev-desk__h">
                    <span>Needs a decision</span>
                    <span className="ev-num">{desk.needsDecision.length}</span>
                  </h2>
                  <ul className="ev-desk__qlist">
                    {desk.needsDecision.map((match) => (
                      <li className="ev-desk__qi" key={match.id}>
                        <strong>{matchTitle(match)}</strong>
                        <span>{versusWords(match)}</span>
                        <span className="ev-desk__quiet">
                          {matchStatus(match).label}
                          {scoreWords(match) ? `: ${scoreWords(match)}` : ""}
                        </span>
                        {match.court ? (
                          <Button
                            onClick={() => setSelected(match.court!.id)}
                            size="sm"
                            variant="ghost"
                          >
                            Open {match.court.name}
                          </Button>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {controls.autoAssign ? (
                <Switch
                  checked={desk.autoAssignCourts}
                  className="ev-desk__auto"
                  description="Off: Duna proposes and you approve. On: after each result the next match goes to a free court by itself."
                  label="Auto-assign free courts"
                  onCheckedChange={(checked) => setAuto(Boolean(checked))}
                />
              ) : null}
              {controls.assign &&
              typeof desk.event.courtsShown === "boolean" ? (
                <SpectatorCourtsSwitch
                  eventId={eventId}
                  onDone={done}
                  title={title}
                  visible={desk.event.courtsShown}
                />
              ) : null}
            </section>
          ) : null}

          <section aria-labelledby="desk-courts" className="ev-desk__courts">
            <h2 className="ev-desk__h" id="desk-courts">
              <span>
                Courts, <span className="ev-num">{courts.length}</span>
              </span>
              <span>{courtCounts(courts)}</span>
            </h2>
            {courts.length === 0 ? (
              <EmptyState
                description={
                  desk.scope === "assigned"
                    ? "A court appears here when a match you score is given one."
                    : "Courts appear here when the event's matches have courts. Give them courts in Schedule and courts."
                }
                title="No courts yet"
              />
            ) : (
              <ul className="ev-desk__grid">
                {courts.map((court) => (
                  <li key={court.id}>
                    <CourtCard
                      court={court.number}
                      look={
                        court.look === "open"
                          ? "open"
                          : court.look === "delayed"
                            ? "delayed"
                            : "default"
                      }
                      note={
                        court.match?.scorekeeper ? (
                          <>
                            {court.note}
                            <span className="ev-desk__keeper">
                              {
                                scorekeeperView(
                                  court.match.scorekeeper,
                                  timeZone,
                                ).short
                              }
                            </span>
                          </>
                        ) : (
                          court.note
                        )
                      }
                      onSelect={() => setSelected(court.id)}
                      selected={court.id === selected}
                      status={court.status}
                      teams={court.teams}
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section
            aria-label={picked ? picked.name : "Selected court"}
            className="ev-desk__panel"
          >
            {picked ? (
              <CourtPanel
                canAssign={Boolean(controls?.assign)}
                canCall={Boolean(controls?.call)}
                canDelay={Boolean(controls?.delay)}
                canResult={Boolean(controls?.result)}
                court={picked}
                eventId={eventId}
                key={`${picked.id}:${picked.match?.id ?? "open"}`}
                nowMs={now}
                onDone={done}
                timeZone={timeZone}
                onAssign={(match) =>
                  assign(match, { id: picked.id, name: picked.name })
                }
                onBack={() => setSelected(null)}
                onCall={(match) => callMatches([match])}
                onReview={review}
                onSheet={setSheet}
                streams={streams}
                waiting={desk.queue
                  .filter((entry) => entry.free)
                  .map((entry) => entry.match)}
              />
            ) : (
              <p className="ev-desk__quiet ev-desk__pick">
                Pick a court to see its match and what you can do.
              </p>
            )}
          </section>
        </div>

        {desk.scope === "all" ? (
          <DeskStreams
            canManage={Boolean(controls?.assign)}
            eventId={eventId}
            onDone={done}
            onOpenMatch={(matchId) => {
              const court = courts.find((entry) => entry.match?.id === matchId);
              return court ? () => setSelected(court.id) : undefined;
            }}
            state={streams}
          />
        ) : null}

        {desk.scope === "all" && poll ? (
          <DeskResults
            canCorrect={Boolean(controls?.result)}
            eventId={eventId}
            onDone={done}
            slug={slug}
            timeZone={timeZone}
            version={desk.version}
          />
        ) : null}
      </LiveFrame>

      <DeskSheet
        courts={courts}
        eventId={eventId}
        onClose={() => setSheet(null)}
        onDone={done}
        onReview={review}
        sheet={sheet}
        timeZone={timeZone}
      />
      {confirm.dialog}
    </div>
  );
}

/* ─────────────────────────── The selected court ─────────────────────────── */

function CourtPanel({
  court,
  waiting,
  streams,
  canResult,
  canAssign,
  canCall,
  canDelay,
  onBack,
  onAssign,
  onCall,
  onReview,
  onSheet,
  eventId,
  timeZone,
  nowMs,
  onDone,
}: {
  readonly court: CourtView;
  readonly eventId: string;
  readonly timeZone: string;
  readonly nowMs: number | null;
  readonly onDone: (words: string) => Promise<void>;
  readonly waiting: readonly DeskMatch[];
  readonly streams: DeskStreamsState;
  readonly canResult: boolean;
  readonly canAssign: boolean;
  readonly canCall: boolean;
  readonly canDelay: boolean;
  readonly onBack: () => void;
  readonly onAssign: (match: DeskMatch) => void;
  readonly onCall: (match: DeskMatch) => void;
  readonly onReview: (
    match: DeskMatch,
    result: DeskResultInput,
  ) => Promise<void>;
  readonly onSheet: (sheet: Sheet) => void;
}) {
  const match = court.match;
  const [sets, setSets] = useState<SetScore[]>(() =>
    match ? draftSets(match) : [[0, 0]],
  );
  const [index, setIndex] = useState(() => Math.max(0, sets.length - 1));
  const [checking, setChecking] = useState(false);
  // This browser keeps the score point by point: the sheet is the way in.
  const [keeping, setKeeping] = useState(false);
  const current = sets[index] ?? ([0, 0] as const);
  const onCourt = match
    ? court.look === "live" || match.state !== "ready"
    : false;
  const scorable =
    Boolean(match?.sideA.team && match?.sideB.team) && !match?.heat;
  const setPoint = (side: 0 | 1, value: number) =>
    setSets((all) =>
      all.map((set, i) =>
        i === index
          ? side === 0
            ? ([value, set[1]] as const)
            : ([set[0], value] as const)
          : set,
      ),
    );
  const end = async () => {
    if (!match) return;
    setChecking(true);
    try {
      await onReview(match, {
        kind: "score",
        sets: playedSets(sets).map(([a, b]) => [a, b] as [number, number]),
      });
    } finally {
      setChecking(false);
    }
  };

  // Cmd or Ctrl with Enter reviews the end of the match from anywhere in
  // the panel.
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = panel.current;
    if (!node || !match || !canResult || keeping) return;
    const onKey = (event: KeyboardEvent) => {
      if (mod(event) && event.key === "Enter" && canEnd(match, sets)) {
        event.preventDefault();
        void end();
      }
    };
    node.addEventListener("keydown", onKey);
    return () => node.removeEventListener("keydown", onKey);
  });

  return (
    <div className="ev-desk__card" ref={panel}>
      <Button
        className="ev-desk__back"
        icon={<Icon name="chevron-left" size="control" />}
        onClick={onBack}
        size="sm"
        variant="ghost"
      >
        All courts
      </Button>
      <div className="ev-desk__panelhead">
        <h2 className="ev-desk__courtname">{court.name}</h2>
        <StatusChip tone={court.status.tone}>{court.status.label}</StatusChip>
      </div>

      {!match ? (
        <>
          <p className="ev-desk__quiet">
            No match on this court yet. A match appears when you assign one or
            approve a proposal.
          </p>
          {canAssign && waiting.length > 0 ? (
            <ul className="ev-desk__qlist">
              {waiting.slice(0, 4).map((entry) => (
                <li className="ev-desk__qi" key={entry.id}>
                  <strong>{matchTitle(entry)}</strong>
                  <span>{versusWords(entry)}</span>
                  <Button
                    onClick={() => onAssign(entry)}
                    size="sm"
                    variant="secondary"
                  >
                    Assign here
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      ) : (
        <>
          <p className="ev-desk__quiet">
            {court.note}.
            {scoreWords(match) && sets.length > 1
              ? ` Sets so far: ${scoreWords(match)}.`
              : ""}
          </p>
          {match.calledAt ? (
            <p className="ev-desk__quiet">Called to court.</p>
          ) : null}

          <CourtScoring
            canAssign={canAssign}
            canScore={canResult}
            eventId={eventId}
            match={match}
            nowMs={nowMs}
            onDone={onDone}
            onKeeping={setKeeping}
            timeZone={timeZone}
          />

          {scorable && canResult && !keeping ? (
            <section
              aria-label="Enter final score"
              className="ev-desk__finalscore"
            >
              <h3 className="ev-desk__h">
                <span>Enter final score</span>
              </h3>
              <p className="ev-desk__quiet">
                For a match nobody keeps point by point: enter each set, then
                end the match. You see what advances and are asked once; both
                teams are then told their next court.
              </p>
              {sets.length > 1 ? (
                <div aria-label="Set" className="ev-desk__sets" role="group">
                  {sets.map((set, i) => (
                    <Button
                      aria-pressed={i === index}
                      key={i}
                      onClick={() => setIndex(i)}
                      size="sm"
                      variant={i === index ? "secondary" : "ghost"}
                    >
                      Set {i + 1}
                      <span className="ev-num">
                        {" "}
                        {set[0]}–{set[1]}
                      </span>
                    </Button>
                  ))}
                </div>
              ) : null}
              <div className="ev-desk__score">
                <ScoreStepper
                  max={99}
                  onChange={(value) => setPoint(0, value)}
                  team={sideWords(match.sideA)}
                  value={current[0]}
                />
                <ScoreStepper
                  max={99}
                  onChange={(value) => setPoint(1, value)}
                  team={sideWords(match.sideB)}
                  value={current[1]}
                />
              </div>
              {sets.length < 5 ? (
                <Button
                  className="ev-desk__addset"
                  disabled={current[0] === current[1]}
                  onClick={() => {
                    setSets((all) => [...all, [0, 0]]);
                    setIndex(sets.length);
                  }}
                  size="sm"
                  variant="ghost"
                >
                  Add set {sets.length + 1}
                </Button>
              ) : null}
              <Button
                aria-keyshortcuts="Meta+Enter Control+Enter"
                disabled={!canEnd(match, sets) || checking}
                onClick={() => void end()}
                variant="secondary"
              >
                {checking ? "Checking what advances" : "End match"}
              </Button>
            </section>
          ) : scorable && !keeping ? (
            <dl className="ev-desk__read">
              <div>
                <dt>{sideWords(match.sideA)}</dt>
                <dd className="ev-num">{current[0]}</dd>
              </div>
              <div>
                <dt>{sideWords(match.sideB)}</dt>
                <dd className="ev-num">{current[1]}</dd>
              </div>
            </dl>
          ) : keeping ? null : (
            <p>{versusWords(match)}</p>
          )}

          {!canResult ? (
            <p className="ev-desk__quiet">
              Your role can&apos;t enter a result, take over scoring or move a
              match from here.
            </p>
          ) : null}

          {canAssign || canDelay || canResult || canCall ? (
            <div className="ev-desk__row ev-desk__acts">
              {canCall && !onCourt && match.court ? (
                <Button onClick={() => onCall(match)} size="sm" variant="ghost">
                  Call to court
                </Button>
              ) : null}
              {canAssign && match.state !== "live" ? (
                <Button
                  onClick={() => onSheet({ kind: "move", match })}
                  size="sm"
                  variant="ghost"
                >
                  Move to another court
                </Button>
              ) : null}
              {canDelay &&
              (match.state === "ready" || match.state === "waiting") ? (
                <Button
                  onClick={() => onSheet({ kind: "delay", match })}
                  size="sm"
                  variant="ghost"
                >
                  Delay
                </Button>
              ) : null}
              {canResult && scorable ? (
                <Button
                  onClick={() => onSheet({ kind: "forfeit", match })}
                  size="sm"
                  variant="ghost"
                >
                  Forfeit
                </Button>
              ) : null}
            </div>
          ) : null}

          <CourtStreams
            canManage={canAssign}
            eventId={eventId}
            matchId={match.id}
            onDone={onDone}
            state={streams}
          />
        </>
      )}
    </div>
  );
}

/* ─────────────────────── Move, delay, forfeit, end ─────────────────────── */

function DeskSheet({
  sheet,
  courts,
  eventId,
  timeZone,
  onClose,
  onDone,
  onReview,
}: {
  readonly sheet: Sheet | null;
  readonly courts: readonly CourtView[];
  readonly eventId: string;
  readonly timeZone: string;
  readonly onClose: () => void;
  readonly onDone: (words: string) => Promise<void>;
  readonly onReview: (
    match: DeskMatch,
    result: DeskResultInput,
  ) => Promise<void>;
}) {
  const inline = useConfirm({ presentation: "inline" });
  const [courtId, setCourtId] = useState<string | null>(null);
  const [minutes, setMinutes] = useState<number | null>(15);
  const [cascade, setCascade] = useState(true);
  const [reason, setReason] = useState("");
  const [forfeitTeam, setForfeitTeam] = useState<string>("");
  const key = sheet ? `${sheet.kind}:${sheet.match.id}` : "";
  useEffect(() => {
    setCourtId(null);
    setMinutes(15);
    setCascade(true);
    setReason("");
    setForfeitTeam("");
  }, [key]);

  const finish = (words: string) => (outcome: { status: string }) => {
    if (outcome.status === "done") {
      onClose();
      void onDone(words);
    }
  };
  const match = sheet?.match;
  const reasonOk = reason.trim().length >= 3;
  let content: ReactNode = null;

  if (sheet?.kind === "move" && match) {
    const others = courts.filter((court) => court.id !== match.court?.id);
    const target = courts.find((court) => court.id === courtId);
    content = (
      <DialogContent
        description={`${matchTitle(match)}: ${versusWords(match)}.`}
        title="Move to another court"
      >
        <ConfirmSlot confirm={inline}>
          <div className="ev-form">
            <Field label="Court">
              <Select
                onValueChange={setCourtId}
                options={others.map((court) => ({
                  value: court.id,
                  label: `${court.name} (${court.status.label})`,
                }))}
                value={courtId}
              />
            </Field>
            <Field hint="Kept with the match's history." label="Why">
              <Textarea
                maxLength={500}
                onChange={(event) => setReason(event.target.value)}
                rows={2}
                value={reason}
              />
            </Field>
          </div>
          <DialogActions>
            <DialogClose>Cancel</DialogClose>
            <Button
              disabled={!target || !reasonOk}
              onClick={() =>
                target &&
                void inline
                  .run({
                    tier: "confirm",
                    title: `Move ${match.label} to ${target.name}?`,
                    description: `${versusWords(match)}. The server refuses a court that already has a match at that time, or a team in two places at once.`,
                    affected: `Both teams are told "Court changed${match.court ? `: ${match.court.name} to ${target.name}` : ""}", and the verified guardian of each junior.`,
                    verb: `Move to ${target.name}`,
                    agentConfirm: `Moves ${match.label} to ${target.name} and tells both teams`,
                    perform: async ({ idempotencyKey }) =>
                      unwrap(
                        await assignCourtAction({
                          sessionId: eventId,
                          matchId: match.id,
                          courtId: target.id,
                          reason,
                          idempotencyKey,
                        }),
                      ),
                    success: `${match.label} moved to ${target.name}`,
                    report: failed("hq.events.desk_move_failed"),
                  })
                  .then(
                    finish(
                      `${match.label} moved to ${target.name}. Both teams were told.`,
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
  } else if (sheet?.kind === "delay" && match) {
    const valid = Boolean(minutes && minutes >= 1 && minutes <= 240);
    content = (
      <DialogContent
        description={`${matchTitle(match)}: ${versusWords(match)}.`}
        title="Delay this match"
      >
        <ConfirmSlot confirm={inline}>
          <div className="ev-form">
            <Field hint="1 to 240 minutes." label="Minutes later">
              <NumberInput
                max={240}
                min={1}
                onValueChange={(value) => setMinutes(value ?? null)}
                value={minutes}
              />
            </Field>
            <Checkbox
              checked={cascade}
              label="Also move the later matches planned on this court"
              onCheckedChange={(checked) => setCascade(Boolean(checked))}
            />
            <Field
              hint="Shown to the desk and kept in the history."
              label="Why"
            >
              <Textarea
                maxLength={500}
                onChange={(event) => setReason(event.target.value)}
                rows={2}
                value={reason}
              />
            </Field>
          </div>
          <DialogActions>
            <DialogClose>Cancel</DialogClose>
            <Button
              disabled={!valid || !reasonOk}
              onClick={() =>
                void inline
                  .run({
                    tier: "confirm",
                    title: `Delay ${match.label} by ${minutes} minutes?`,
                    description: match.scheduledAt
                      ? `Planned for ${timeWords(match.scheduledAt, timeZone)}. It keeps its place in the queue and is not offered a court before its new time.`
                      : "It keeps its place in the queue and is not offered a court before its new time.",
                    affected: `Both teams are told their new time${cascade ? ", and so are the teams of each later match on this court that moves" : ""}.`,
                    verb: "Delay match",
                    agentConfirm: `Delays ${match.label} by ${minutes} minutes and tells the teams`,
                    perform: async ({ idempotencyKey }) =>
                      unwrap(
                        await delayMatchAction({
                          sessionId: eventId,
                          matchId: match.id,
                          minutes: minutes ?? 0,
                          cascade,
                          reason,
                          idempotencyKey,
                        }),
                      ),
                    success: `${match.label} delayed`,
                    report: failed("hq.events.desk_delay_failed"),
                  })
                  .then(
                    finish(
                      `${match.label} delayed ${minutes} minutes. The teams were told.`,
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
  } else if (sheet?.kind === "forfeit" && match) {
    const teams = [match.sideA.team, match.sideB.team].flatMap((team) =>
      team ? [team] : [],
    );
    content = (
      <DialogContent
        description={`${matchTitle(match)}. The other team wins and goes through.`}
        title="Record a forfeit"
      >
        <div className="ev-form">
          <RadioGroup
            aria-label="Which team forfeits"
            onValueChange={(value) => setForfeitTeam(String(value))}
            value={forfeitTeam}
          >
            {teams.map((team) => (
              <RadioOption
                key={team.id}
                label={`${team.name} forfeit`}
                value={team.id}
              />
            ))}
          </RadioGroup>
        </div>
        <DialogActions>
          <DialogClose>Cancel</DialogClose>
          <Button
            disabled={!forfeitTeam}
            onClick={() =>
              void onReview(match, {
                kind: "forfeit",
                forfeitTeamId: forfeitTeam,
              })
            }
            variant="primary"
          >
            See what advances
          </Button>
        </DialogActions>
      </DialogContent>
    );
  } else if (sheet?.kind === "end" && match) {
    const { preview, result } = sheet;
    const words = previewWords(preview, timeZone);
    const scoreLine =
      result.kind === "score"
        ? setsWords(result.sets)
        : `${match.sideA.team?.id === result.forfeitTeamId ? sideWords(match.sideA) : sideWords(match.sideB)} forfeit`;
    content = (
      <DialogContent
        description={`${matchTitle(match)}: ${versusWords(match)}.`}
        title={preview.replaces ? "Correct this result" : "End this match"}
      >
        <ConfirmSlot confirm={inline}>
          <div className="ev-form ev-desk__preview">
            <p className="ev-desk__final">
              <span className="ev-num">{scoreLine}</span>
              <strong>{words.headline}</strong>
            </p>
            {words.downstream.length ? (
              <div>
                <h3 className="ev-desk__h">What advances</h3>
                <ul className="ev-desk__lines">
                  {words.downstream.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            {words.blocked.length ? (
              <Notice title="This result can't be saved" tone="warning">
                <ul className="ev-desk__lines">
                  {words.blocked.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </Notice>
            ) : null}
            {words.notes.map((note) => (
              <p className="ev-desk__quiet" key={note}>
                {note}
              </p>
            ))}
            {preview.canConfirm ? (
              <Field hint="Kept in the audit log with the result." label="Why">
                <Textarea
                  maxLength={500}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder="Final score from the court"
                  rows={2}
                  value={reason}
                />
              </Field>
            ) : null}
          </div>
          <DialogActions>
            <DialogClose>
              {preview.canConfirm ? "Keep playing" : "Close"}
            </DialogClose>
            {preview.canConfirm ? (
              <Button
                disabled={!reasonOk}
                onClick={() =>
                  void inline
                    .run({
                      tier: "confirm",
                      title: `Record ${scoreLine}?`,
                      description: (
                        <>
                          {words.headline}
                          <Lines items={words.downstream} />
                        </>
                      ),
                      affected:
                        "Both teams are told the result and their next match, final place or wait. The public bracket updates.",
                      verb: "Record result",
                      cancelLabel: "Go back",
                      agentConfirm: `Records ${scoreLine} for ${match.label} and advances the bracket`,
                      perform: async ({ idempotencyKey }) => {
                        const saved = await recordLiveResultAction({
                          sessionId: eventId,
                          matchId: match.id,
                          result,
                          previewHash: preview.previewHash,
                          reason,
                          idempotencyKey,
                        });
                        if (!saved.ok && saved.code === "failed")
                          throw new MoneyActionError(
                            `${saved.message} If something changed since you reviewed it, close this and review again.`,
                            saved.code,
                            saved.reference,
                          );
                        return unwrap(saved);
                      },
                      success: "Result recorded. Bracket updated.",
                      report: failed("hq.events.desk_result_failed"),
                    })
                    .then(finish("Score saved. Bracket updated."))
                }
                variant="primary"
              >
                Review and record
              </Button>
            ) : null}
          </DialogActions>
        </ConfirmSlot>
      </DialogContent>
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

/* ───────────────────────────── Find a player ───────────────────────────── */

function FindPlayer({
  eventId,
  desk,
  timeZone,
  canCall,
  onCall,
  onOpenCourt,
  onChanged,
}: {
  readonly eventId: string;
  readonly desk: DeskData;
  readonly timeZone: string;
  readonly canCall: boolean;
  readonly onCall: (match: DeskMatch) => void;
  readonly onOpenCourt: (courtId: string) => void;
  readonly onChanged: (words: string) => Promise<void>;
}) {
  const confirm = useConfirm();
  const [checkedIn, setCheckedIn] = useState<ReadonlySet<string>>(new Set());
  const search = useAsyncSearch<DeskPlayer>({
    minLength: 2,
    debounceMs: 200,
    getKey: (player) => player.personId,
    search: async (query) =>
      unwrap(
        await deskPlayersAction({ sessionId: eventId, query }),
      ) as DeskPlayer[],
  });
  const matches = useMemo(() => {
    const map = new Map<string, DeskMatch>();
    for (const court of desk.courts) {
      if (court.now) map.set(court.now.id, court.now);
      if (court.next) map.set(court.next.id, court.next);
    }
    for (const entry of desk.queue) map.set(entry.match.id, entry.match);
    return map;
  }, [desk]);

  const checkIn = (player: DeskPlayer) =>
    void confirm
      .run({
        tier: "confirm",
        title: `Check ${player.name} in?`,
        description: `${player.team.name}, ${player.division.name}.`,
        affected: "Only this player's attendance changes. Nobody is told.",
        verb: "Check in",
        agentConfirm: `Checks ${player.name} in`,
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await deskCheckInAction({
              sessionId: eventId,
              personId: player.personId,
              idempotencyKey,
            }),
          ),
        success: `${player.name} is checked in`,
        report: failed("hq.events.desk_check_in_failed"),
      })
      .then((outcome) => {
        if (outcome.status === "done") {
          setCheckedIn((all) => new Set(all).add(player.personId));
          void onChanged(`${player.name} is checked in.`);
        }
      });

  return (
    <>
      <SearchField
        label="Find a player"
        messages={{
          empty: () => "No player in this event matches.",
        }}
        onSubmit={search.submit}
        onValueChange={search.setQuery}
        placeholder="Find a player or team"
        resultCount={search.results.length}
        stale={search.stale}
        status={search.status}
        value={search.query}
      >
        {search.results.length > 0 ? (
          <ul aria-label="Players" className="ev-desk__found">
            {search.results.map((player) => {
              const status = playerStatusWords(player.status, timeZone);
              const match = player.matchId
                ? matches.get(player.matchId)
                : undefined;
              const opened = callOpenedWords(player.call, timeZone);
              const isIn =
                Boolean(player.checkedInAt) || checkedIn.has(player.personId);
              return (
                <li className="ev-desk__hit" key={player.personId}>
                  <span className="ev-desk__who">
                    <strong>{player.name}</strong>
                    <span className="ev-desk__quiet">
                      {player.team.name} · {player.division.name}
                      {player.junior ? " · Junior" : ""}
                    </span>
                    {opened ? (
                      <span className="ev-desk__quiet">{opened}</span>
                    ) : null}
                    <span className="ev-desk__quiet">
                      {isIn ? "Checked in" : "Not checked in"}
                    </span>
                  </span>
                  <StatusChip size="sm" tone={status.tone}>
                    {status.label}
                  </StatusChip>
                  <span className="ev-desk__row">
                    {player.status.court ? (
                      <Button
                        onClick={() => onOpenCourt(player.status.court!.id)}
                        size="sm"
                        variant="ghost"
                      >
                        Open {player.status.court.name}
                      </Button>
                    ) : null}
                    {canCall &&
                    match?.court &&
                    (match.state === "ready" || match.state === "called") ? (
                      <Button
                        onClick={() => onCall(match)}
                        size="sm"
                        variant="ghost"
                      >
                        Call to court
                      </Button>
                    ) : null}
                    {!isIn ? (
                      <Button
                        onClick={() => checkIn(player)}
                        size="sm"
                        variant="ghost"
                      >
                        Check in
                      </Button>
                    ) : null}
                  </span>
                </li>
              );
            })}
          </ul>
        ) : null}
      </SearchField>
      {confirm.dialog}
    </>
  );
}
