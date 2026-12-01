/**
 * What a person does about a court: assign the ready match, call the teams,
 * move, delay, forfeit. Each is confirmed by a person in `ConfirmSheet`
 * (one idempotency key, reused on retry), carries a reason where it alters
 * the day, and says in plain words what it changes. Only the actions the
 * role has are offered (`actionsFor`). No money anywhere here.
 */
import { useEffect, useState } from "react";
import { Switch, View } from "react-native";
import {
  ErrorState,
  Icon,
  LoadingState,
  StatusChip,
  Text,
  useTheme,
} from "@duna/ui/native";
import { useProRuntime } from "../../../runtime";
import { ConfirmSheet } from "../session/ConfirmSheet";
import { classifyFailure, type Failure } from "../session/failure";
import { ActionButton, Notice } from "../session/parts";
import {
  ACTION_LABELS,
  actionsFor,
  otherCourts,
  versus,
  type CourtAction,
  type CourtRow,
} from "./desk-model";
import { CourtStreams } from "./event/CourtStreams";
import { ChoiceChips, ReasonField, TeamMarks } from "./parts";
import { ScorekeeperPanel } from "./ScorekeeperPanel";
import { previewResultPreview } from "./preview-desk";
import { previewWords } from "./result-words";
import type { LiveDesk, LiveMatchCard, ResultPreview } from "./types";

export interface PendingAction {
  readonly kind: Exclude<CourtAction, "score" | "result">;
  readonly row: CourtRow;
}

const ICONS: Record<CourtAction, Parameters<typeof ActionButton>[0]["icon"]> = {
  score: "score",
  call: "phone-bubble",
  assign: "court",
  move: "side-switch",
  delay: "clock",
  forfeit: "block",
  result: "trophy",
};

/** A court's match and everything the role may do about it. */
export function CourtDetail({
  desk,
  row,
  note,
  onAction,
  onScore,
  onChanged,
}: {
  readonly desk: LiveDesk;
  readonly row: CourtRow;
  /** What the last action did, said in place ("Called 4 people…"). */
  readonly note?: string;
  readonly onAction: (action: PendingAction) => void;
  readonly onScore: (matchId: string, end?: boolean) => void;
  /** A scorekeeper action changed the match (M-LIVE-2). */
  readonly onChanged?: (note: string) => void;
}) {
  const { colors, tokens } = useTheme();
  const actions = actionsFor(row, desk.can, desk.event.phase);
  const match = row.match;
  return (
    <View style={{ gap: tokens.space["4"] }} testID="court-detail">
      <View style={{ gap: tokens.space["1"] }}>
        <Text accessibilityRole="header" variant="phone-heading">
          {row.courtName}
        </Text>
        {row.chip || row.kind === "live" ? (
          <StatusChip tone={row.chip?.tone ?? "live"}>
            {row.chip?.text ?? "Live"}
          </StatusChip>
        ) : null}
      </View>
      {match ? (
        <View
          style={{
            gap: tokens.space["3"],
            padding: tokens.space["4"],
            borderRadius: tokens.radius["2xl"],
            backgroundColor: colors["surface-subtle"],
          }}
        >
          {match.heat
            ? null
            : [match.sideA, match.sideB].map((side, index) => (
                <View
                  key={index}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: tokens.space["3"],
                  }}
                >
                  <TeamMarks
                    ground={colors["surface-subtle"]}
                    name={side.team?.name ?? "?"}
                  />
                  <Text style={{ flex: 1 }} variant="phone-body" weight={600}>
                    {side.team?.name ?? side.awaiting ?? "Bye"}
                  </Text>
                  {match.score?.sets.length ? (
                    <Text family="mono" tabular variant="heading-20">
                      {String(match.score.sets.at(-1)![index])}
                    </Text>
                  ) : null}
                </View>
              ))}
          <Text tone="text-2" variant="phone-meta">
            {row.detail}
          </Text>
        </View>
      ) : (
        <Text tone="text-2" variant="phone-body">
          {row.detail}
        </Text>
      )}
      {note ? <Notice title={note} tone="positive" /> : null}
      {match && !match.heat ? (
        <ScorekeeperPanel
          desk={desk}
          match={match}
          onChanged={(text) => onChanged?.(text)}
          onScore={onScore}
        />
      ) : null}
      {match && !match.heat ? (
        <CourtStreams
          desk={desk}
          match={match}
          onChanged={(text) => onChanged?.(text)}
        />
      ) : null}
      {actions.length ? (
        <View style={{ gap: tokens.space["2"] }}>
          {actions.map((action, index) => (
            <ActionButton
              icon={ICONS[action]}
              key={action}
              kind={
                index === 0
                  ? "primary"
                  : action === "forfeit"
                    ? "danger"
                    : "secondary"
              }
              label={ACTION_LABELS[action]}
              onPress={() => {
                if (action === "score" && match) onScore(match.id);
                else if (action === "result" && match) onScore(match.id, true);
                else if (action !== "score" && action !== "result")
                  onAction({ kind: action, row });
              }}
              testID={`court-action-${action}`}
            />
          ))}
          {actions.includes("result") ? (
            <Text tone="text-2" variant="phone-meta">
              Ending the match asks once, then advances the bracket and tells
              both teams their next court.
            </Text>
          ) : null}
        </View>
      ) : (
        <Text tone="text-2" variant="phone-meta">
          {row.kind === "open"
            ? "Nothing is waiting for this court."
            : desk.event.phase === "finished" ||
                desk.event.phase === "confirmed"
              ? "The event is finished: scoring and court calls are closed."
              : "Your role can watch this court. A director runs it."}
        </Text>
      )}
    </View>
  );
}

function PreviewBlock({
  preview,
  failure,
  timezone,
  onRetry,
}: {
  readonly preview?: ResultPreview;
  readonly failure?: Failure;
  readonly timezone: string;
  readonly onRetry: () => void;
}) {
  const { tokens } = useTheme();
  if (failure)
    return (
      <ErrorState
        compact
        onRetry={onRetry}
        reference={failure.reference}
        text={
          failure.kind === "offline"
            ? "No connection. What this changes can't be checked, so nothing can be recorded yet."
            : (failure.message ?? "What this changes could not be checked.")
        }
        title="Could not check the bracket"
      />
    );
  if (!preview)
    return (
      <LoadingState label="Checking what advances" loading skeleton="row" />
    );
  const words = previewWords(preview, timezone);
  return (
    <View style={{ gap: tokens.space["2"] }} testID="result-preview">
      <Text variant="phone-body" weight={600}>
        {words.headline}
      </Text>
      {words.advances.map((line) => (
        <View key={line} style={{ flexDirection: "row", gap: 8 }}>
          <Icon name="chevron-right" size="inline" tone="text-2" />
          <Text style={{ flex: 1 }} variant="phone-body">
            {line}
          </Text>
        </View>
      ))}
      {words.blocked.map((line) => (
        <Notice key={line} title={line} tone="warning" />
      ))}
      {words.notes.map((line) => (
        <Text key={line} tone="text-2" variant="phone-meta">
          {line}
        </Text>
      ))}
    </View>
  );
}

/** Reads what a result changes; the answer's hash confirms exactly that. */
export function useResultPreview(
  desk: LiveDesk,
  matchId: string | undefined,
  result:
    | { readonly kind: "forfeit"; readonly forfeitTeamId: string }
    | {
        readonly kind: "score";
        readonly sets: readonly (readonly [number, number])[];
      }
    | undefined,
  winner?: "A" | "B",
) {
  const { client, mode } = useProRuntime();
  const [preview, setPreview] = useState<ResultPreview>();
  const [failure, setFailure] = useState<Failure>();
  const [attempt, setAttempt] = useState(0);
  const signature = JSON.stringify(result ?? null);
  useEffect(() => {
    setPreview(undefined);
    setFailure(undefined);
    if (!matchId || !result) return;
    if (mode === "preview") {
      setPreview(previewResultPreview(desk, matchId, winner ?? "A"));
      return;
    }
    if (!client) return;
    let active = true;
    void client.operator.live.recordMatchResultPreview
      .query({
        matchId,
        result:
          result.kind === "forfeit"
            ? result
            : { kind: "score", sets: result.sets.map(([a, b]) => [a, b]) },
      })
      .then((answer) => active && setPreview(answer))
      .catch(
        (error: unknown) =>
          active &&
          setFailure(classifyFailure(error, "pro.live.result-preview.failed")),
      );
    return () => {
      active = false;
    };
    // `signature` stands for `result`; `desk` only feeds the preview build.
  }, [client, matchId, mode, signature, attempt, winner]);
  return { preview, failure, retry: () => setAttempt((value) => value + 1) };
}

const MOVE_REASONS = [
  "Court running late",
  "Court not playable",
  "Team request",
];
const DELAY_REASONS = ["Waiting on a team", "Weather", "Medical time"];
const FORFEIT_REASONS = ["Team did not show", "Injury", "Team withdrew"];
const DELAY_MINUTES = ["5", "10", "15", "20", "30"] as const;

/** The confirmations behind `CourtDetail`'s actions. */
export function CourtActionSheets({
  desk,
  action,
  onClose,
  onDone,
  applyPreview,
}: {
  readonly desk: LiveDesk;
  readonly action: PendingAction | null;
  readonly onClose: () => void;
  /** After a change: what it did, in words, and a refresh. */
  readonly onDone: (note: string) => void;
  readonly applyPreview: (change: string) => void;
}) {
  const { client, mode } = useProRuntime();
  const { tokens } = useTheme();
  const [reason, setReason] = useState("");
  const [courtId, setCourtId] = useState<string | null>(null);
  const [minutes, setMinutes] = useState<(typeof DELAY_MINUTES)[number]>("10");
  const [cascade, setCascade] = useState(false);
  const [forfeitTeamId, setForfeitTeamId] = useState<string | null>(null);
  const actionKey = action ? `${action.kind}:${action.row.courtId}` : null;
  useEffect(() => {
    setReason("");
    setCourtId(null);
    setMinutes("10");
    setCascade(false);
    setForfeitTeamId(null);
  }, [actionKey]);

  const row = action?.row;
  const match: LiveMatchCard | undefined =
    action?.kind === "assign" ? row?.ready?.match : row?.match;
  const forfeit = useResultPreview(
    desk,
    action?.kind === "forfeit" ? match?.id : undefined,
    forfeitTeamId ? { kind: "forfeit", forfeitTeamId } : undefined,
    forfeitTeamId && match?.sideA.team?.id === forfeitTeamId ? "B" : "A",
  );
  const preview = mode === "preview";
  const live = client?.operator.live;
  const reasonReady = reason.trim().length >= 3;

  if (!action || !row || !match) return null;
  const words = versus(match);

  if (action.kind === "assign")
    return (
      <ConfirmSheet
        description={`${match.label}: ${words}. Both teams are told their court.`}
        event="pro.live.assign.failed"
        onClose={onClose}
        onDone={() => onDone(`${match.label} is on ${row.courtName}.`)}
        perform={async (idempotencyKey) => {
          if (preview) return applyPreview(`assign:${match.id}`);
          await live!.assignMatchToCourt.mutate({
            matchId: match.id,
            courtId: row.courtId,
            reason: "Assigned to an open court in Duna Pro.",
            confirmed: true,
            idempotencyKey,
          });
        }}
        testID="assign-sheet"
        tier={1}
        title={`Assign to ${row.courtName}`}
        verb="Assign"
        visible
      />
    );

  if (action.kind === "call")
    return (
      <ConfirmSheet
        description={`${words}. Each player (and the guardian of a junior) gets "Go to ${row.courtName} now", and the court lights on their map. You'll see who opened it.`}
        event="pro.live.call.failed"
        onClose={onClose}
        perform={async (idempotencyKey) => {
          if (preview) {
            applyPreview(`call:${match.id}`);
            onDone("Called 4 people. This is a preview, so nothing was sent.");
            return;
          }
          const answer = await live!.callTeamsToCourt.mutate({
            matchId: match.id,
            confirmed: true,
            idempotencyKey,
          });
          const parts = [
            `${answer.notices.sent} sent`,
            ...(answer.notices.skipped
              ? [`${answer.notices.skipped} not sent (blocked or no guardian)`]
              : []),
            ...(answer.notices.notConfigured
              ? [
                  `${answer.notices.notConfigured} not sent: notices are not set up yet`,
                ]
              : []),
          ];
          onDone(
            `Called ${answer.called} ${answer.called === 1 ? "person" : "people"} to ${answer.court.name}: ${parts.join(", ")}.`,
          );
        }}
        testID="call-sheet"
        tier={1}
        title={`Call teams to ${row.courtName}`}
        verb="Call teams"
        visible
      />
    );

  if (action.kind === "move") {
    const courts = otherCourts(desk, match.court?.id);
    const chosen = courts.find((court) => court.id === courtId);
    return (
      <ConfirmSheet
        description={`${words}. Both teams are told "Court changed" at once.`}
        event="pro.live.move.failed"
        notReadyHint="Choose a court and say why"
        onClose={onClose}
        onDone={() =>
          onDone(`${match.label} moved to ${chosen?.name ?? "its new court"}.`)
        }
        perform={async (idempotencyKey) => {
          if (preview) return;
          await live!.assignMatchToCourt.mutate({
            matchId: match.id,
            courtId: courtId!,
            reason: reason.trim(),
            confirmed: true,
            idempotencyKey,
          });
        }}
        ready={Boolean(courtId) && reasonReady}
        testID="move-sheet"
        tier={1}
        title="Move to another court"
        verb={chosen ? `Move to ${chosen.name}` : "Move"}
        visible
      >
        <View style={{ gap: tokens.space["3"] }}>
          <ChoiceChips
            label="Court"
            onChange={setCourtId}
            options={courts.map((court) => ({
              value: court.id,
              label: court.open ? `${court.name}, open` : court.name,
            }))}
            testID="move-court"
            value={courtId}
          />
          <ReasonField
            onChange={setReason}
            suggestions={MOVE_REASONS}
            value={reason}
          />
        </View>
      </ConfirmSheet>
    );
  }

  if (action.kind === "delay")
    return (
      <ConfirmSheet
        description={`${words}. It keeps its place in the queue and is not offered a court before its new time. Both teams are told the new time.`}
        event="pro.live.delay.failed"
        notReadyHint="Say why"
        onClose={onClose}
        onDone={() => onDone(`${match.label} delayed ${minutes} minutes.`)}
        perform={async (idempotencyKey) => {
          if (preview) return;
          await live!.delayMatch.mutate({
            matchId: match.id,
            minutes: Number(minutes),
            cascade,
            reason: reason.trim(),
            confirmed: true,
            idempotencyKey,
          });
        }}
        ready={reasonReady}
        testID="delay-sheet"
        tier={1}
        title="Delay this match"
        verb={`Delay ${minutes} min`}
        visible
      >
        <View style={{ gap: tokens.space["3"] }}>
          <ChoiceChips
            label="Minutes"
            onChange={setMinutes}
            options={DELAY_MINUTES.map((value) => ({
              value,
              label: `${value} min`,
            }))}
            testID="delay-minutes"
            value={minutes}
          />
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: tokens.space["3"],
            }}
          >
            <Text style={{ flex: 1 }} variant="phone-body">
              Also move the later matches on this court
            </Text>
            <Switch
              accessibilityLabel="Also move the later matches on this court"
              onValueChange={setCascade}
              value={cascade}
            />
          </View>
          <ReasonField
            onChange={setReason}
            suggestions={DELAY_REASONS}
            value={reason}
          />
        </View>
      </ConfirmSheet>
    );

  // Forfeit: who, what it advances, why.
  const teams = [match.sideA.team, match.sideB.team].filter(
    (team): team is NonNullable<typeof team> => Boolean(team),
  );
  return (
    <ConfirmSheet
      description={`${words}. The other team goes through. This advances the bracket and tells both teams.`}
      destructive
      event="pro.live.forfeit.failed"
      notReadyHint="Choose the team, check what advances and say why"
      onClose={onClose}
      onDone={() => onDone(`Forfeit recorded for ${match.label}.`)}
      perform={async (idempotencyKey) => {
        if (preview) return;
        await live!.forfeitMatch.mutate({
          matchId: match.id,
          forfeitTeamId: forfeitTeamId!,
          previewHash: forfeit.preview!.previewHash,
          reason: reason.trim(),
          confirmed: true,
          idempotencyKey,
        });
      }}
      ready={Boolean(
        forfeitTeamId && forfeit.preview?.canConfirm && reasonReady,
      )}
      testID="forfeit-sheet"
      tier={2}
      title="Record a forfeit"
      verb="Record forfeit"
      visible
    >
      <View style={{ gap: tokens.space["3"] }}>
        <ChoiceChips
          label="Team that forfeits"
          onChange={setForfeitTeamId}
          options={teams.map((team) => ({
            value: team.id,
            label: `${team.name} forfeit`,
          }))}
          testID="forfeit-team"
          value={forfeitTeamId}
        />
        {forfeitTeamId ? (
          <PreviewBlock
            failure={forfeit.failure}
            onRetry={forfeit.retry}
            preview={forfeit.preview}
            timezone={desk.event.timezone}
          />
        ) : null}
        <ReasonField
          onChange={setReason}
          suggestions={FORFEIT_REASONS}
          value={reason}
        />
      </View>
    </ConfirmSheet>
  );
}

export { PreviewBlock };
