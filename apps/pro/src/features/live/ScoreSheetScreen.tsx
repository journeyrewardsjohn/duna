/**
 * The score sheet (M-LIVE): two large targets, one per team, sized for sun,
 * sand and a moving thumb; Undo always one tap; a final score asks once,
 * showing what it advances (`recordMatchResultPreview`), before it moves the
 * bracket. A director can also end the match by hand (a stopped match, a
 * score kept on paper, a correction).
 *
 * Scoring is the existing courtside scoring and its on-device queue
 * (`use-court-scoring.ts`): entries without signal say "Waiting to send" and
 * go in order; two devices that disagree are shown side by side and a person
 * chooses which stands.
 */
import { useEffect, useMemo, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type LayoutChangeEvent,
} from "react-native";
import {
  ErrorState,
  Icon,
  LoadingState,
  NumberRoll,
  PermissionDeniedState,
  Rise,
  StatusChip,
  Text,
  Title,
  useHaptics,
  useTheme,
} from "@duna/ui/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useProRuntime } from "../../../runtime";
import { ConfirmSheet } from "../session/ConfirmSheet";
import { DunaTextInput } from "../session/duna-text";
import { ActionButton, Notice } from "../session/parts";
import { PreviewBlock, useResultPreview } from "./CourtActions";
import { ReasonField, TeamMarks } from "./parts";
import {
  pointEndsMatch,
  resultSets,
  summaryText,
  type ScoreSummary,
} from "./score-queue";
import type { LiveDesk, LiveMatchCard } from "./types";
import { useCourtScoring, type CourtScoring } from "./use-court-scoring";
import { useDesk } from "./use-desk";

const WIDE = 700;
const END_REASONS = ["Final score", "Stopped early", "Score kept on paper"];

function findMatch(
  desk: LiveDesk | undefined,
  matchId: string | undefined,
): LiveMatchCard | undefined {
  if (!desk || !matchId) return undefined;
  return [
    ...desk.courts.flatMap((entry) => [entry.now, entry.next]),
    ...desk.queue.map((entry) => entry.match),
    ...desk.needsDecision,
  ].find((match) => match?.id === matchId);
}

function SendChip({ scoring }: { readonly scoring: CourtScoring }) {
  const haptics = useHaptics();
  if (scoring.send === "sent")
    return (
      <StatusChip tone="ok">
        {scoring.summary.complete ? "Final score sent" : "Sent"}
      </StatusChip>
    );
  return (
    <Pressable
      accessibilityHint="Tries to send now"
      accessibilityRole="button"
      hitSlop={10}
      onPress={() => {
        haptics.selection();
        scoring.sendNow();
      }}
      testID="score-waiting"
    >
      <StatusChip tone={scoring.send === "waiting" ? "warn" : "neutral"}>
        {scoring.send === "waiting"
          ? `Waiting to send: ${scoring.waiting}`
          : "Sending"}
      </StatusChip>
    </Pressable>
  );
}

function Target({
  side,
  team,
  score,
  setsWon,
  disabled,
  wide,
  onPoint,
}: {
  readonly side: "A" | "B";
  readonly team: string;
  readonly score: number;
  readonly setsWon: number;
  readonly disabled: boolean;
  readonly wide: boolean;
  readonly onPoint: () => void;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  return (
    <Pressable
      accessibilityHint="Adds one point"
      accessibilityLabel={`${team}, ${score}. Sets won ${setsWon}.`}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={() => {
        haptics.pointScored();
        onPoint();
      }}
      style={({ pressed }) => [
        styles.target,
        {
          borderRadius: tokens.radius["2xl"],
          borderColor: pressed ? colors.text : colors["line-strong"],
          backgroundColor: pressed ? colors["surface-raised"] : colors.surface,
          opacity: disabled ? 0.55 : 1,
          padding: tokens.space["4"],
        },
        wide ? null : styles.targetRow,
      ]}
      testID={`score-target-${side}`}
    >
      <View style={[wide ? styles.center : styles.flex, { gap: 6 }]}>
        <TeamMarks ground={colors.surface} name={team} size={36} />
        <Text
          numberOfLines={2}
          style={wide ? styles.centerText : null}
          variant="phone-heading"
        >
          {team}
        </Text>
        <Text tone="text-2" variant="phone-meta">
          {`Sets ${setsWon} · tap to add a point`}
        </Text>
      </View>
      <NumberRoll
        announce
        family="mono"
        label={team}
        maxFontSizeMultiplier={1.2}
        style={wide ? styles.scoreWide : styles.score}
        value={score}
        variant="display"
      />
    </Pressable>
  );
}

function ConflictCard({ scoring }: { readonly scoring: CourtScoring }) {
  const { colors, tokens } = useTheme();
  const conflict = scoring.conflict;
  if (!conflict) return null;
  const other = conflict.otherName ?? "another device";
  const line = (label: string, summary: ScoreSummary) => (
    <View style={styles.conflictLine}>
      <Text style={styles.flex} variant="phone-body">
        {label}
      </Text>
      <Text family="mono" tabular variant="heading-20">
        {summaryText(summary)}
      </Text>
    </View>
  );
  return (
    <Rise>
      <View
        accessibilityLiveRegion="assertive"
        style={{
          gap: tokens.space["3"],
          padding: tokens.space["4"],
          borderRadius: tokens.radius["2xl"],
          backgroundColor: colors["warning-wash"],
        }}
        testID="score-conflict"
      >
        <View style={styles.row}>
          <Icon name="alert" size="control" tone="warning" />
          <Text style={styles.flex} variant="phone-heading">
            {conflict.reason === "other-device"
              ? "Another device is scoring this match"
              : "Two scores for this match"}
          </Text>
        </View>
        <Text variant="phone-body">
          {conflict.reason === "other-device"
            ? `This match is being scored by ${other}. Only one device can score a match, so that score stands.`
            : `While this phone had no signal, ${other} sent a score too. Which one stands?`}
        </Text>
        {line(
          conflict.waiting
            ? `This phone (${conflict.waiting} not sent)`
            : "This phone",
          conflict.mine,
        )}
        {line(`Sent by ${other}`, conflict.theirs)}
        {conflict.canKeepMine ? (
          <ActionButton
            kind="primary"
            label="Keep this phone's score"
            hint="Takes back what was sent since, then sends this phone's points"
            onPress={() => scoring.resolve("mine")}
            testID="conflict-keep-mine"
          />
        ) : null}
        <ActionButton
          kind={conflict.canKeepMine ? "secondary" : "primary"}
          label="Keep the sent score"
          hint="Puts this phone's unsent points aside"
          onPress={() => scoring.resolve("theirs")}
          testID="conflict-keep-theirs"
        />
        {conflict.canKeepMine ? null : (
          <Text tone="text-2" variant="phone-meta">
            If the sent score is wrong, a director can end the match with the
            right score: it is kept with its reason.
          </Text>
        )}
      </View>
    </Rise>
  );
}

/** A director ends the match by hand: the sets, what advances, why. */
function EndMatchSheet({
  desk,
  match,
  initial,
  names,
  visible,
  onClose,
  onDone,
}: {
  readonly desk: LiveDesk;
  readonly match: LiveMatchCard;
  readonly initial: readonly (readonly [number, number])[];
  readonly names: { readonly a: string; readonly b: string };
  readonly visible: boolean;
  readonly onClose: () => void;
  readonly onDone: () => void;
}) {
  const { client, mode } = useProRuntime();
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const [sets, setSets] = useState<[string, string][]>([["", ""]]);
  const [reason, setReason] = useState("");
  useEffect(() => {
    if (!visible) return;
    setSets(
      initial.length
        ? initial.map(([a, b]) => [String(a), String(b)])
        : [["", ""]],
    );
    setReason("");
  }, [visible]);
  const parsed = useMemo(() => {
    const numbers = sets.map(
      ([a, b]) => [Number.parseInt(a, 10), Number.parseInt(b, 10)] as const,
    );
    const valid =
      numbers.length > 0 &&
      numbers.every(
        ([a, b]) =>
          Number.isInteger(a) &&
          Number.isInteger(b) &&
          a >= 0 &&
          b >= 0 &&
          a <= 99 &&
          b <= 99 &&
          a !== b,
      );
    return valid ? numbers : null;
  }, [sets]);
  const won = parsed
    ? parsed.filter(([a, b]) => a > b).length >=
      parsed.filter(([a, b]) => b > a).length
      ? "A"
      : "B"
    : undefined;
  const result = useMemo(
    () =>
      visible && parsed ? { kind: "score" as const, sets: parsed } : undefined,
    [visible, parsed],
  );
  const check = useResultPreview(desk, match.id, result, won);
  const field = {
    borderRadius: tokens.radius.lg,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  };
  return (
    <ConfirmSheet
      description={`${names.a} v ${names.b}. The result is recorded as the director's, advances the bracket and tells both teams. Every result is kept with its reason.`}
      event="pro.live.record-result.failed"
      notReadyHint="Enter each set, check what advances and say why"
      onClose={onClose}
      onDone={onDone}
      perform={async (idempotencyKey) => {
        if (mode === "preview") return;
        await client!.operator.live.recordMatchResult.mutate({
          matchId: match.id,
          result: { kind: "score", sets: parsed!.map(([a, b]) => [a, b]) },
          previewHash: check.preview!.previewHash,
          reason: reason.trim(),
          confirmed: true,
          idempotencyKey,
        });
      }}
      ready={Boolean(
        parsed && check.preview?.canConfirm && reason.trim().length >= 3,
      )}
      testID="end-match-sheet"
      tier={2}
      title="End match"
      verb="End match and advance"
      visible={visible}
    >
      <View style={{ gap: tokens.space["3"] }}>
        {sets.map((set, index) => (
          <View key={index} style={[styles.row, { gap: tokens.space["2"] }]}>
            <Text style={styles.setLabel} variant="phone-meta" weight={600}>
              {`Set ${index + 1}`}
            </Text>
            {([0, 1] as const).map((side) => (
              <DunaTextInput
                accessibilityLabel={`Set ${index + 1}, ${side === 0 ? names.a : names.b}`}
                key={side}
                keyboardType="number-pad"
                maxLength={2}
                onChangeText={(text) =>
                  setSets((current) =>
                    current.map((entry, at) =>
                      at === index
                        ? side === 0
                          ? [text.replace(/\D/g, ""), entry[1]]
                          : [entry[0], text.replace(/\D/g, "")]
                        : entry,
                    ),
                  )
                }
                placeholder={side === 0 ? names.a : names.b}
                style={[styles.setInput, field]}
                testID={`end-set-${index}-${side}`}
                value={set[side]}
              />
            ))}
          </View>
        ))}
        <View style={[styles.row, { gap: tokens.space["4"] }]}>
          {sets.length < 5 ? (
            <Pressable
              accessibilityRole="button"
              hitSlop={10}
              onPress={() => {
                haptics.selection();
                setSets((current) => [...current, ["", ""]]);
              }}
            >
              <Text tone="link" variant="phone-meta" weight={600}>
                Add a set
              </Text>
            </Pressable>
          ) : null}
          {sets.length > 1 ? (
            <Pressable
              accessibilityRole="button"
              hitSlop={10}
              onPress={() => {
                haptics.selection();
                setSets((current) => current.slice(0, -1));
              }}
            >
              <Text tone="link" variant="phone-meta" weight={600}>
                Remove the last set
              </Text>
            </Pressable>
          ) : null}
        </View>
        {parsed ? (
          <PreviewBlock
            failure={check.failure}
            onRetry={check.retry}
            preview={check.preview}
            timezone={desk.event.timezone}
          />
        ) : (
          <Text tone="text-2" variant="phone-meta">
            Enter both teams' points for each set. A set cannot be level.
          </Text>
        )}
        <ReasonField
          onChange={setReason}
          suggestions={END_REASONS}
          value={reason}
        />
      </View>
    </ConfirmSheet>
  );
}

export function ScoreSheetScreen({
  matchId,
  sessionId,
  endFirst = false,
  onClose,
}: {
  readonly matchId?: string;
  readonly sessionId?: string;
  /** Open straight on "End match" (a director's "End match" on a court). */
  readonly endFirst?: boolean;
  readonly onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { colors, tokens } = useTheme();
  const { mode } = useProRuntime();
  const deskData = useDesk(sessionId);
  const desk = deskData.desk;
  const match = findMatch(desk, matchId);
  const names =
    match?.sideA.team && match.sideB.team
      ? { a: match.sideA.team.name, b: match.sideB.team.name }
      : undefined;
  // A match with a score to rule on is ended by hand; it is not scored again.
  const byHand =
    match?.state === "result-pending" ||
    match?.state === "disputed" ||
    match?.state === "decided";
  const scoring = useCourtScoring({
    matchId: byHand ? undefined : matchId,
    ...(match
      ? { started: match.state === "live" || match.state === "stopped" }
      : {}),
    ...(names ? { names } : {}),
  });
  const [width, setWidth] = useState(0);
  const [finalSide, setFinalSide] = useState<"A" | "B" | null>(null);
  const [endOpen, setEndOpen] = useState(endFirst);
  const [ended, setEnded] = useState(false);
  const wide = width >= WIDE;
  const { summary } = scoring;
  const canRecord = Boolean(desk?.can.recordResults && match);
  const teamA = names?.a ?? scoring.teamA;
  const teamB = names?.b ?? scoring.teamB;

  // What the final point would make the score, for the bracket check.
  const finalSets = useMemo(() => {
    if (!finalSide) return undefined;
    const played = summary.sets.map(([a, b]) => [a, b] as [number, number]);
    const index = summary.setNumber - 1;
    const current = played[index] ?? [0, 0];
    played[index] =
      finalSide === "A"
        ? [current[0] + 1, current[1]]
        : [current[0], current[1] + 1];
    return played.filter(([a, b]) => a + b > 0);
  }, [finalSide, summary]);
  const finalCheck = useResultPreview(
    desk ?? ({} as LiveDesk),
    canRecord && finalSide ? matchId : undefined,
    finalSets ? { kind: "score", sets: finalSets } : undefined,
    finalSide ?? undefined,
  );

  const point = (side: "A" | "B") => {
    if (pointEndsMatch(scoring.events, scoring.format, side)) {
      setFinalSide(side);
      return;
    }
    scoring.point(side);
  };

  const done = ended || summary.complete;
  const meta = [
    match?.court?.name ?? scoring.venue,
    match ? `${match.divisionName} ${match.label}` : undefined,
    done ? "Final" : `Set ${summary.setNumber}`,
  ]
    .filter(Boolean)
    .join(" · ");
  const earlier = summary.sets
    .slice(0, summary.setNumber - 1)
    .filter(([a, b]) => a + b > 0);

  const head = (
    <View style={{ gap: tokens.space["2"] }}>
      <View style={styles.headRow}>
        <Pressable
          accessibilityLabel="Back to Courts"
          accessibilityRole="button"
          hitSlop={8}
          onPress={onClose}
          style={styles.back}
          testID="score-back"
        >
          <Icon name="chevron-left" size="control" />
          <Text variant="phone-body" weight={600}>
            Courts
          </Text>
        </Pressable>
        {byHand || scoring.phase !== "ready" || scoring.conflict ? null : (
          <SendChip scoring={scoring} />
        )}
      </View>
      <Title size={24}>Score sheet</Title>
      <Text tone="text-2" variant="phone-meta">
        {meta}
      </Text>
    </View>
  );

  let body;
  if (!matchId) {
    body = (
      <ErrorState
        text="Go back and choose a match from Courts."
        title="No match chosen"
      />
    );
  } else if (byHand && match && desk) {
    body = (
      <View style={{ gap: tokens.space["4"] }}>
        <Notice
          text={
            canRecord
              ? `${teamA} v ${teamB}: ${
                  (match.score?.sets ?? [])
                    .map(([a, b]) => `${a}-${b}`)
                    .join(", ") || "no score"
                }. End the match to make a result stand; it advances the bracket.`
              : "A director decides this result."
          }
          title={
            match.state === "disputed"
              ? "A player disputed this score"
              : match.state === "decided"
                ? "This match has a result"
                : "The players reported a score nobody confirmed"
          }
          tone="warning"
        />
        {canRecord ? (
          <ActionButton
            icon="trophy"
            kind="primary"
            label={
              match.state === "decided" ? "Correct the result" : "End match"
            }
            onPress={() => setEndOpen(true)}
            testID="score-end-by-hand"
          />
        ) : null}
      </View>
    );
  } else if (scoring.phase === "opening") {
    body = (
      <LoadingState label="Opening the score sheet" loading skeleton="card" />
    );
  } else if (scoring.phase === "failed") {
    body =
      scoring.failure?.kind === "denied" ? (
        <PermissionDeniedState
          what="the score sheet for this match"
          who="a director at your club"
        />
      ) : (
        <ErrorState
          onRetry={scoring.retry}
          reference={scoring.failure?.reference}
          text={
            scoring.failure?.kind === "offline"
              ? "No connection. The score sheet needs signal once to open a match; after that it works without."
              : (scoring.failure?.message ??
                "The match could not be opened for scoring.")
          }
          title="Could not open the score sheet"
        />
      );
  } else {
    body = (
      <>
        <ConflictCard scoring={scoring} />
        {done ? (
          <Rise>
            <Notice
              testID="score-ended"
              text={`${summary.winner === "B" ? teamB : teamA} win ${summaryText(summary)}. ${
                scoring.send === "sent"
                  ? "Both teams are told their next court."
                  : "The final point is waiting to send; the bracket moves when it does."
              }`}
              title={
                scoring.send === "sent"
                  ? "Score saved. Bracket updated."
                  : "Match ended on this phone"
              }
              tone="positive"
            />
          </Rise>
        ) : null}
        <View
          style={[
            styles.targets,
            wide ? styles.targetsWide : null,
            { gap: tokens.space["3"] },
          ]}
        >
          <Target
            disabled={done || Boolean(scoring.conflict)}
            onPoint={() => point("A")}
            score={summary.current[0]}
            setsWon={summary.setsWon[0]}
            side="A"
            team={teamA}
            wide={wide}
          />
          <Target
            disabled={done || Boolean(scoring.conflict)}
            onPoint={() => point("B")}
            score={summary.current[1]}
            setsWon={summary.setsWon[1]}
            side="B"
            team={teamB}
            wide={wide}
          />
        </View>
        {earlier.length ? (
          <Text tabular tone="text-2" variant="phone-meta">
            {earlier
              .map(([a, b], index) => `Set ${index + 1}: ${a}-${b}`)
              .join("   ")}
          </Text>
        ) : null}
        {scoring.send === "waiting" && !scoring.conflict ? (
          <Text tone="text-2" variant="phone-meta">
            No signal. Points are kept on this phone and sent in order when it
            returns. Keep scoring.
          </Text>
        ) : null}
        {scoring.failure ? (
          <Notice
            text={
              scoring.failure.message ??
              `The server did not take the last points. Reference ${scoring.failure.reference ?? "unknown"}.`
            }
            title="Some points were not accepted"
            tone="danger"
          />
        ) : null}
        <View style={[styles.row, { gap: tokens.space["2"] }]}>
          <ActionButton
            disabled={!scoring.canUndo || done}
            icon="undo"
            label="Undo"
            onPress={scoring.undo}
            style={styles.flex}
            testID="score-undo"
          />
          {done ? (
            <ActionButton
              kind="primary"
              label="Back to Courts"
              onPress={onClose}
              style={styles.flex}
              testID="score-done"
            />
          ) : canRecord ? (
            <ActionButton
              icon="trophy"
              label="End match"
              onPress={() => setEndOpen(true)}
              style={styles.flex}
              testID="score-end"
            />
          ) : null}
        </View>
      </>
    );
  }

  return (
    <View
      onLayout={(event: LayoutChangeEvent) =>
        setWidth(event.nativeEvent.layout.width)
      }
      style={[styles.fill, { backgroundColor: colors.ground }]}
      testID="score-sheet"
    >
      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          paddingTop: insets.top + tokens.space["2"],
          paddingBottom: insets.bottom + tokens.space["4"],
          paddingLeft: insets.left + tokens.space["4"],
          paddingRight: insets.right + tokens.space["4"],
          gap: tokens.space["4"],
        }}
      >
        {head}
        {mode === "preview" ? (
          <Text tone="text-2" variant="micro">
            Preview: example match, nothing is sent.
          </Text>
        ) : null}
        {body}
      </ScrollView>
      {finalSide ? (
        <ConfirmSheet
          cancelLabel="Keep playing"
          description={`${finalSide === "A" ? teamA : teamB} win ${(
            finalSets ?? []
          )
            .map(([a, b]) => `${a}-${b}`)
            .join(
              ", ",
            )}. This point ends the match, advances the bracket and tells both teams their next court.`}
          event="pro.live.final-point.failed"
          onClose={() => setFinalSide(null)}
          perform={async () => {
            scoring.point(finalSide);
          }}
          testID="final-point-sheet"
          tier={2}
          title="End the match?"
          verb="End match"
          visible
        >
          {canRecord && desk ? (
            <PreviewBlock
              failure={finalCheck.failure}
              onRetry={finalCheck.retry}
              preview={finalCheck.preview}
              timezone={desk.event.timezone}
            />
          ) : (
            <Text tone="text-2" variant="phone-meta">
              The winner goes to the next round. The director sees it on the
              desk at once.
            </Text>
          )}
        </ConfirmSheet>
      ) : null}
      {desk && match && names ? (
        <EndMatchSheet
          desk={desk}
          initial={byHand ? (match.score?.sets ?? []) : resultSets(summary)}
          match={match}
          names={names}
          onClose={() => setEndOpen(false)}
          onDone={() => {
            setEnded(true);
            deskData.refresh();
            onClose();
          }}
          visible={endOpen}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  flex: { flex: 1, minWidth: 0 },
  row: { flexDirection: "row", alignItems: "center" },
  center: { alignItems: "center" },
  centerText: { textAlign: "center" },
  headRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 44,
  },
  back: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    minHeight: 44,
    marginLeft: -6,
    paddingRight: 8,
  },
  targets: { flex: 1, minHeight: 320 },
  targetsWide: { flexDirection: "row", minHeight: 360 },
  target: {
    flex: 1,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  targetRow: { flexDirection: "row", justifyContent: "space-between" },
  score: { fontSize: 84, lineHeight: 92 },
  scoreWide: { fontSize: 120, lineHeight: 130 },
  conflictLine: { flexDirection: "row", alignItems: "center", gap: 12 },
  setLabel: { width: 52 },
  setInput: {
    flex: 1,
    minHeight: 48,
    borderWidth: 1,
    paddingHorizontal: 12,
    textAlign: "center",
  },
});
