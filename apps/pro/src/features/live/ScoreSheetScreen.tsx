/**
 * The score sheet (M-LIVE, M-LIVE-2). Staff keep score on the same sheet as
 * the Player (`ScoreSheet`, `@duna/ui/native`) and the same procedures
 * (`player.live.scoring.*`, `surface: "pro"`): a large target per team, Undo,
 * End set, End match with who advances, Stop; points without signal wait on
 * the phone and go in order; a turn that ended is said in words and unsent
 * points can only be put aside. The sheet says who holds a match and why
 * this person cannot.
 *
 * A director can also end a match by hand (a stopped match, a score kept on
 * paper): the sets, what it advances (`recordMatchResultPreview`) and why.
 * Changing a result that stands is "Correct a result" on Courts.
 */
import * as Crypto from "expo-crypto";
import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import {
  ErrorState,
  Icon,
  isScoringPreview,
  ScoreSheet,
  Text,
  Title,
  useHaptics,
  useScorekeeper,
  useTheme,
  type ScoringPreview,
} from "@duna/ui/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useProRuntime } from "../../../runtime";
import { loadDeviceId } from "../courtside/device-id";
import { peekDevParam } from "../dev/dev-params";
import { ConfirmSheet } from "../session/ConfirmSheet";
import { DunaTextInput } from "../session/duna-text";
import { classifyFailure } from "../session/failure";
import { ActionButton, Notice } from "../session/parts";
import { PreviewBlock, useResultPreview } from "./CourtActions";
import { ReasonField } from "./parts";
import {
  previewScoring,
  scoreEngine,
  scoringApi,
  scoringStorage,
} from "./scoring";
import type { LiveDesk, LiveMatchCard } from "./types";
import { useDesk } from "./use-desk";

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
  const { client, mode } = useProRuntime();
  const preview = mode === "preview";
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
  const finished =
    desk?.event.phase === "finished" || desk?.event.phase === "confirmed";
  const [deviceId, setDeviceId] = useState<string>();
  useEffect(() => {
    let active = true;
    void (preview ? Promise.resolve("pv-device") : loadDeviceId()).then(
      (id) => {
        if (active) setDeviceId(id);
      },
    );
    return () => {
      active = false;
    };
  }, [preview]);
  const step = preview ? peekDevParam("step") : undefined;
  const scenario: ScoringPreview = isScoringPreview(step)
    ? step
    : step === "conflict"
      ? "displaced"
      : "keeping";
  const source = useMemo(() => {
    if (!preview)
      return {
        api: client ? scoringApi(client) : null,
        storage: scoringStorage,
      };
    return previewScoring(
      scenario,
      match ?? {
        id: matchId ?? "pv-m1",
        label: "Semi-final 1",
        divisionName: "Open",
        state: "live",
        sideA: { team: { id: "pv-a", name: "Ortega / Lim" } },
        sideB: { team: { id: "pv-b", name: "Haas / Brandt" } },
      },
    );
    // The preview's server lives as long as the sheet.
  }, [client, matchId, preview, scenario, Boolean(match)]);
  const sheet = useScorekeeper({
    api: source.api,
    matchId: byHand ? undefined : matchId,
    deviceId,
    surface: "pro",
    engine: scoreEngine,
    storage: source.storage,
    newId: Crypto.randomUUID,
    report: (error, event) =>
      classifyFailure(error, `pro.${event}`).reference ?? "unknown",
    // Staff who open a court's sheet keep its score at once, when allowed.
    claimOnOpen: Boolean(desk?.can.score) && !preview,
  });
  const [endOpen, setEndOpen] = useState(endFirst);
  const canRecord = Boolean(desk?.can.recordResults && match);
  const done = () => {
    deskData.refresh();
    onClose();
  };
  const top = (
    <Pressable
      accessibilityLabel="Back to Courts"
      accessibilityRole="button"
      hitSlop={8}
      onPress={onClose}
      style={styles.back}
      testID="score-back"
    >
      <Icon color={colors["on-sf"]} name="chevron-left" size="control" />
      <Text
        style={{ color: colors["on-sf"] }}
        variant="phone-body"
        weight={600}
      >
        Courts
      </Text>
    </Pressable>
  );
  const endSheet =
    desk && match && names ? (
      <EndMatchSheet
        desk={desk}
        initial={
          byHand
            ? (match.score?.sets ?? [])
            : [...sheet.score.earlier, sheet.score.points].filter(
                ([a, b]) => a + b > 0,
              )
        }
        match={match}
        names={names}
        onClose={() => setEndOpen(false)}
        onDone={done}
        visible={endOpen}
      />
    ) : null;

  // A reported, disputed or decided score, or no match: the director's page.
  if (!matchId || (byHand && match && desk) || finished) {
    return (
      <View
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
          <Title size={24}>Score sheet</Title>
          {!matchId ? (
            <ErrorState
              text="Go back and choose a match from Courts."
              title="No match chosen"
            />
          ) : !match ? (
            <Notice
              text="This event is finished, so scoring is closed."
              title="Scoring is closed"
              tone="info"
            />
          ) : (
            <View style={{ gap: tokens.space["4"] }}>
              <Notice
                text={
                  canRecord
                    ? `${names?.a ?? "Team A"} v ${names?.b ?? "Team B"}: ${
                        (match.score?.sets ?? [])
                          .map(([a, b]) => `${a}-${b}`)
                          .join(", ") || "no score"
                      }. ${
                        match.state === "decided"
                          ? "To change it, use Correct a result on Courts: it shows what changes for other teams first."
                          : "End the match to make a result stand; it advances the bracket."
                      }`
                    : "A director decides this result."
                }
                title={
                  finished && !byHand
                    ? "The event is finished: scoring is closed"
                    : match.state === "disputed"
                      ? "A player disputed this score"
                      : match.state === "decided"
                        ? "This match has a result"
                        : "The players reported a score nobody confirmed"
                }
                tone={match.state === "decided" ? "info" : "warning"}
              />
              {canRecord && match.state !== "decided" ? (
                <ActionButton
                  icon="trophy"
                  kind="primary"
                  label="End match"
                  onPress={() => setEndOpen(true)}
                  testID="score-end-by-hand"
                />
              ) : null}
            </View>
          )}
        </ScrollView>
        {endSheet}
      </View>
    );
  }

  const ask = preview
    ? scenario === "final"
      ? ("final" as const)
      : scenario === "end-set" ||
          scenario === "end-match" ||
          scenario === "release"
        ? scenario
        : undefined
    : undefined;
  return (
    <View style={styles.fill}>
      <ScoreSheet
        doneLabel="Back to Courts"
        insets={insets}
        onDone={done}
        sheet={sheet}
        signedOutText="Sign in to Duna Pro to keep score."
        top={top}
        {...(preview
          ? { note: "Preview: example match, nothing is sent." }
          : {})}
        {...(ask ? { openOn: ask } : {})}
        extra={
          canRecord && sheet.phase !== "loading" && sheet.phase !== "failed" ? (
            <Pressable
              accessibilityHint="Record the result yourself, with a reason: a stopped match, a score kept on paper"
              accessibilityLabel="End match by hand"
              accessibilityRole="button"
              onPress={() => setEndOpen(true)}
              style={({ pressed }) => [
                styles.byHand,
                {
                  borderColor: colors["glass-edge"],
                  opacity: pressed ? 0.72 : 1,
                },
              ]}
              testID="score-end"
            >
              <Icon color={colors["on-sf"]} name="trophy" size="control" />
              <Text
                style={{ color: colors["on-sf"] }}
                variant="phone-body"
                weight={600}
              >
                End match by hand
              </Text>
            </Pressable>
          ) : null
        }
      />
      {endSheet}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  row: { flexDirection: "row", alignItems: "center" },
  back: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    minHeight: 44,
    marginLeft: -6,
    paddingRight: 8,
  },
  byHand: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 16,
  },
  setLabel: { width: 52 },
  setInput: {
    flex: 1,
    minHeight: 48,
    borderWidth: 1,
    paddingHorizontal: 12,
    textAlign: "center",
  },
});
