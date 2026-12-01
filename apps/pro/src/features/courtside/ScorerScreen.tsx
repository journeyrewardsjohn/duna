/**
 * Courtside (the whole-window scoring mode). A person chooses a match:
 *
 * - an event's match opens the shared score sheet (`ScoreSheetScreen`: the
 *   sheet Courts and the Player app use), which says who holds the match;
 * - any other match is scored here, by the one device that began it: a
 *   large target per team, Undo, the sets, and points that are saved on the
 *   phone first and wait in order when Duna cannot be reached.
 *
 * It looks like the score sheet: the Night court ground, glass targets, the
 * state in words. Leaving never loses a point: the score and any waiting
 * points are kept on this phone for the match.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  type ScoreEvent,
  type ScoringSystem,
  createUndoEvent,
  foldScore,
  standardBeachFormat,
} from "@duna/league-engine";
import * as Crypto from "expo-crypto";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import {
  CloseControl,
  Icon,
  NumberRoll,
  Rise,
  StatusChip,
  Surface,
  Text,
  Title,
  targetLabel,
  useHaptics,
  useTheme,
  type GlyphName,
} from "@duna/ui/native";
import { usePane } from "@duna/ui/native/layout";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  useProRuntime,
  type OperatorMatchScoringState,
} from "../../../runtime";
import { ScoreSheetScreen } from "../live/ScoreSheetScreen";
import { classifyFailure, errorMessage } from "../session/failure";
import { MatchPicker } from "./MatchPicker";
import { loadDeviceId } from "./device-id";
import { initialEvents } from "./initial-events";
import {
  PREVIEW_SCORE_KEY,
  SCORER_COPY,
  asideKey,
  formatLine,
  isEventMatch,
  restoreQueue,
  scoreKey,
  sendView,
  setsLine,
} from "./scorer-model";
import { type OperatorMatch, type PendingScoreEvent } from "./scoring-types";

const WIDE = 700;
const PRESSED = { opacity: 0.72 } as const;
const PREVIEW_TEAMS = {
  a: { name: "Mara / Theo", initials: ["ML", "TP"] },
  b: { name: "Noa / Elena", initials: ["NW", "ET"] },
} as const;

/** What a failed call says, with its reference when it has one. */
function failureWords(reason: unknown, event: string, fallback: string) {
  const failure = classifyFailure(reason, event);
  if (failure.kind === "offline") return "No connection.";
  if (failure.kind === "denied")
    return failure.message ?? "You don't have permission to score this match.";
  return [
    failure.message ?? errorMessage(reason) ?? fallback,
    failure.reference ? `Reference ${failure.reference}.` : undefined,
  ]
    .filter(Boolean)
    .join(" ");
}

export function ScorerScreen({
  initialMatchId,
  onExit,
}: {
  readonly initialMatchId?: string;
  readonly onExit: () => void;
}) {
  const { client, matches, mode, refused, refresh } = useProRuntime();
  const haptics = useHaptics();
  const preview = mode === "preview";
  const list = useMemo(() => matches ?? [], [matches]);
  const [previewSystem, setPreviewSystem] = useState<ScoringSystem>("rally");
  const [events, setEvents] = useState<readonly ScoreEvent[]>(initialEvents);
  const [pending, setPending] = useState<readonly PendingScoreEvent[]>([]);
  const [offline, setOffline] = useState(false);
  const [deviceId, setDeviceId] = useState<string>();
  const [selectedMatchId, setSelectedMatchId] = useState<string>();
  const [serverState, setServerState] = useState<OperatorMatchScoringState>();
  const [nextSequence, setNextSequence] = useState(2);
  const [nextCounter, setNextCounter] = useState(2);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  /** An event's match, open on the shared score sheet. */
  const [sheet, setSheet] = useState<{
    readonly matchId: string;
    readonly sessionId: string;
  }>();
  const openedInitialMatch = useRef(false);
  const system = serverState?.format.scoringSystem ?? previewSystem;
  const format = useMemo(
    () =>
      serverState?.format ?? { ...standardBeachFormat, scoringSystem: system },
    [serverState?.format, system],
  );
  const state = useMemo(() => foldScore(events, format), [events, format]);
  const scoreComplete =
    state.status === "complete" || state.status === "forfeit";
  const selectedMatch = list.find((match) => match.id === selectedMatchId);

  useEffect(() => {
    if (scoreComplete) haptics.confirmed(2);
    // Once, when the match ends.
  }, [scoreComplete]);

  // The id that makes this phone the match's one scoring device.
  useEffect(() => {
    if (preview) {
      setDeviceId("duna-pro-preview");
      return;
    }
    let active = true;
    loadDeviceId()
      .then((id) => {
        if (active) setDeviceId(id);
      })
      .catch((reason: unknown) => {
        if (active)
          setError(
            failureWords(
              reason,
              "pro.courtside.device_id_failed",
              "This phone could not be made ready to score.",
            ),
          );
      });
    return () => {
      active = false;
    };
  }, [preview]);

  // Every change is saved on this phone for the match, so leaving loses nothing.
  useEffect(() => {
    const key = preview
      ? PREVIEW_SCORE_KEY
      : selectedMatchId
        ? scoreKey(selectedMatchId)
        : undefined;
    if (!key) return;
    void AsyncStorage.setItem(
      key,
      JSON.stringify({ events, pending, nextSequence, nextCounter }),
    ).catch(() => undefined);
  }, [events, preview, nextCounter, nextSequence, pending, selectedMatchId]);

  function applyServerState(next: OperatorMatchScoringState) {
    setServerState(next);
    setEvents(next.events);
    setPending([]);
    setNextSequence(next.nextSequence);
    setNextCounter(next.nextMonotonicCounter);
  }

  async function hydrateOfflineQueue(next: OperatorMatchScoringState) {
    const saved = await AsyncStorage.getItem(scoreKey(next.matchId));
    const restored = restoreQueue(saved, next);
    if (restored.kind === "queue") {
      setServerState(next);
      setPending(restored.pending);
      setEvents(restored.events);
      setNextSequence(restored.nextSequence);
      setNextCounter(restored.nextCounter);
      setOffline(true);
      return;
    }
    if (restored.kind === "mismatch" && saved) {
      // Set aside before the match's saved score is written again.
      await AsyncStorage.setItem(asideKey(next.matchId), saved).catch(
        () => undefined,
      );
      setError(SCORER_COPY.mismatch);
    } else if (restored.kind === "unreadable") {
      setError(SCORER_COPY.unreadable);
    }
    applyServerState(next);
  }

  async function openMatch(match: OperatorMatch) {
    // An event's match is scored on the shared sheet, with its own rules
    // for who holds it.
    if (isEventMatch(match)) {
      setError(undefined);
      setSheet({ matchId: match.id, sessionId: match.sessionId });
      return;
    }
    if (!client || !deviceId) return;
    setBusy(true);
    setError(undefined);
    try {
      const next =
        match.status === "scheduled"
          ? await client.operator.startMatchScoring.mutate({
              matchId: match.id,
              deviceId,
              initialServer: "A",
              confirmed: true,
              idempotencyKey: Crypto.randomUUID(),
            })
          : await client.operator.matchScoringState.query({
              matchId: match.id,
            });
      if (next.deviceId !== deviceId) {
        setError(SCORER_COPY.elsewhere);
        return;
      }
      await hydrateOfflineQueue(next);
      setSelectedMatchId(match.id);
    } catch (reason) {
      haptics.refused();
      setError(
        failureWords(
          reason,
          "pro.courtside.open_failed",
          "The match could not be opened for scoring.",
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  // A link to one match opens it as soon as it can.
  useEffect(() => {
    if (preview || !initialMatchId || openedInitialMatch.current) return;
    const initialMatch = list.find((match) => match.id === initialMatchId);
    if (!initialMatch) return;
    if (!isEventMatch(initialMatch) && !deviceId) return;
    openedInitialMatch.current = true;
    void openMatch(initialMatch);
  }, [deviceId, initialMatchId, list, preview]);

  async function submitEvent(event: ScoreEvent) {
    if (scoreComplete || busy) return;
    const envelope: PendingScoreEvent = {
      sequence: nextSequence,
      monotonicCounter: nextCounter,
      event,
    };
    setEvents((currentEvents) => [...currentEvents, event]);
    setNextSequence((value) => value + 1);
    setNextCounter((value) => value + 1);
    if (preview || offline || !client || !serverState || !deviceId) {
      setPending((currentPending) => [...currentPending, envelope]);
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      const result = await client.operator.appendMatchEvents.mutate({
        matchId: serverState.matchId,
        deviceId,
        events: [envelope],
        idempotencyKey: Crypto.randomUUID(),
      });
      applyServerState(result.scoring);
    } catch (reason) {
      // The point is never lost: it waits on this phone.
      setPending((currentPending) => [...currentPending, envelope]);
      setOffline(true);
      setError(
        `${failureWords(
          reason,
          "pro.courtside.append_failed",
          "Duna could not save the point.",
        )} ${SCORER_COPY.kept}`,
      );
    } finally {
      setBusy(false);
    }
  }

  function point(winner: "A" | "B") {
    haptics.pointScored();
    void submitEvent({
      id: Crypto.randomUUID(),
      type: "rally-won",
      winner,
      occurredAt: new Date().toISOString(),
    });
  }

  function undo() {
    haptics.selection();
    const event = createUndoEvent(events, {
      id: Crypto.randomUUID(),
      occurredAt: new Date().toISOString(),
    });
    if (event) void submitEvent(event);
  }

  function reset() {
    if (!preview) return;
    haptics.selection();
    setEvents([{ ...initialEvents[0]!, occurredAt: new Date().toISOString() }]);
    setPending([]);
    setNextSequence(2);
    setNextCounter(2);
  }

  async function synchronize() {
    if (
      preview ||
      !client ||
      !serverState ||
      !deviceId ||
      pending.length === 0
    ) {
      haptics.selection();
      setOffline((value) => !value);
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      const result = await client.operator.appendMatchEvents.mutate({
        matchId: serverState.matchId,
        deviceId,
        events: [...pending],
        idempotencyKey: Crypto.randomUUID(),
      });
      applyServerState(result.scoring);
      setOffline(false);
      haptics.confirmed(1);
    } catch (reason) {
      haptics.refused();
      setOffline(true);
      setError(
        `${failureWords(
          reason,
          "pro.courtside.send_failed",
          "The waiting points could not be sent.",
        )} They are still on this phone.`,
      );
    } finally {
      setBusy(false);
    }
  }

  if (sheet) {
    return (
      <ScoreSheetScreen
        matchId={sheet.matchId}
        // Back leads to the list of matches; its Close leaves Courtside.
        onClose={() => {
          setSheet(undefined);
          void refresh().catch(() => undefined);
        }}
        returnTo="Courtside"
        sessionId={sheet.sessionId}
      />
    );
  }

  if (!preview && !serverState) {
    return (
      <MatchPicker
        busy={busy}
        denied={Boolean(refused?.has("matches"))}
        deviceId={deviceId}
        error={error}
        loading={matches === undefined && !refused?.has("matches")}
        matches={list}
        onExit={onExit}
        onOpen={(match) => void openMatch(match)}
        onRetry={() => {
          setError(undefined);
          void refresh().catch(() => undefined);
        }}
      />
    );
  }

  const teamA = serverState?.teamA;
  const teamB = serverState?.teamB;
  return (
    <Board
      busy={busy}
      complete={scoreComplete}
      error={error}
      formatWords={formatLine(state, format)}
      meta={[
        selectedMatch
          ? `${selectedMatch.teamA.name} v ${selectedMatch.teamB.name}`
          : "Preview match",
        serverState?.venueName ??
          (preview ? "Manhattan Beach · Court 4" : undefined),
      ]
        .filter(Boolean)
        .join(" · ")}
      notice={
        state.technicalTimeoutDue
          ? "Technical timeout"
          : state.sideSwitchDue
            ? "Switch sides"
            : undefined
      }
      onDismissError={() => setError(undefined)}
      onExit={onExit}
      onPoint={point}
      onReset={preview ? reset : undefined}
      onSend={() => void synchronize()}
      onSystem={preview ? setPreviewSystem : undefined}
      onUndo={undo}
      points={state.sets[state.setIndex] ?? { a: 0, b: 0 }}
      preview={preview}
      send={sendView({ preview, offline, busy, pending: pending.length })}
      serving={state.serving}
      sets={state.sets.length > 1 || scoreComplete ? setsLine(state) : ""}
      setsWon={state.setsWon}
      system={system}
      teams={{
        a: {
          name: teamA?.name ?? PREVIEW_TEAMS.a.name,
          initials: teamA
            ? teamA.people.map((person) => person.initials)
            : PREVIEW_TEAMS.a.initials,
        },
        b: {
          name: teamB?.name ?? PREVIEW_TEAMS.b.name,
          initials: teamB
            ? teamB.people.map((person) => person.initials)
            : PREVIEW_TEAMS.b.initials,
        },
      }}
      undoable={events.length > 1 && !busy}
      winner={state.winner}
    />
  );
}

interface TeamView {
  readonly name: string;
  readonly initials: readonly string[];
}

function SheetButton({
  label,
  hint,
  icon,
  kind = "glass",
  disabled = false,
  onPress,
  testID,
}: {
  readonly label: string;
  readonly hint?: string;
  readonly icon?: GlyphName;
  readonly kind?: "primary" | "glass" | "quiet";
  readonly disabled?: boolean;
  readonly onPress: () => void;
  readonly testID?: string;
}) {
  const { colors, tokens } = useTheme();
  const ink =
    kind === "primary" ? colors["sf-night-court-base"] : colors["on-sf"];
  return (
    <Pressable
      accessibilityHint={hint}
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        {
          minHeight: kind === "quiet" ? 48 : 56,
          borderRadius: tokens.radius.pill,
          paddingHorizontal: tokens.space["4"],
          backgroundColor:
            kind === "primary"
              ? colors["on-sf"]
              : kind === "glass"
                ? colors["glass-fill"]
                : "transparent",
          borderColor: kind === "glass" ? colors["glass-edge"] : "transparent",
          opacity: disabled ? 0.45 : 1,
        },
        pressed ? PRESSED : null,
      ]}
      testID={testID}
    >
      {icon ? <Icon color={ink} name={icon} size="control" /> : null}
      <Text
        maxFontSizeMultiplier={1.6}
        style={[styles.buttonLabel, { color: ink }]}
        variant="phone-body"
        weight={600}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function Pane({
  icon,
  title,
  children,
  testID,
  assertive = false,
}: {
  readonly icon?: GlyphName;
  readonly title: string;
  readonly children?: ReactNode;
  readonly testID?: string;
  readonly assertive?: boolean;
}) {
  const { colors, tokens } = useTheme();
  return (
    <Rise>
      <View
        accessibilityLiveRegion={assertive ? "assertive" : "polite"}
        style={{
          gap: tokens.space["3"],
          padding: tokens.space["4"],
          borderRadius: tokens.radius.card,
          borderWidth: 1,
          borderColor: colors["glass-edge"],
          backgroundColor: colors["glass-fill"],
        }}
        testID={testID}
      >
        <View style={styles.row}>
          {icon ? (
            <Icon color={colors["on-sf"]} name={icon} size="control" />
          ) : null}
          <Text
            accessibilityRole="header"
            style={[styles.flex, { color: colors["on-sf"] }]}
            variant="phone-heading"
          >
            {title}
          </Text>
        </View>
        {children}
      </View>
    </Rise>
  );
}

/** One team's target: the whole pane adds a point. */
function Target({
  side,
  team,
  points,
  setsWon,
  serving,
  wide,
  disabled,
  onPoint,
}: {
  readonly side: "A" | "B";
  readonly team: TeamView;
  readonly points: number;
  readonly setsWon: number;
  readonly serving: boolean;
  readonly wide: boolean;
  readonly disabled: boolean;
  readonly onPoint: () => void;
}) {
  const { colors, tokens } = useTheme();
  return (
    <Pressable
      accessibilityHint={disabled ? undefined : "Adds one point"}
      accessibilityLabel={`${targetLabel(team.name, points)}${
        serving ? ", serving" : ""
      }`}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPoint}
      style={({ pressed }) => [
        styles.target,
        wide ? styles.targetWide : styles.targetRow,
        {
          borderRadius: tokens.radius.panel,
          padding: tokens.space["5"],
          borderColor: pressed ? colors["on-sf"] : colors["glass-edge"],
          backgroundColor: colors["glass-fill"],
        },
        pressed ? PRESSED : null,
      ]}
      testID={`courtside-target-${side}`}
    >
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[wide ? styles.center : styles.flex, { gap: 6 }]}
      >
        <View style={styles.row}>
          {team.initials.slice(0, 2).map((initials, index) => (
            <View
              key={`${initials}-${index}`}
              style={[styles.initial, { borderColor: colors["glass-edge"] }]}
            >
              <Text
                maxFontSizeMultiplier={1.3}
                style={{ color: colors["on-sf"] }}
                variant="micro"
                weight={600}
              >
                {initials}
              </Text>
            </View>
          ))}
        </View>
        <Text
          numberOfLines={3}
          style={[wide ? styles.centerText : null, { color: colors["on-sf"] }]}
          variant="phone-heading"
        >
          {team.name}
        </Text>
        <Text style={{ color: colors["on-sf-muted"] }} variant="phone-meta">
          {`${setsWon === 1 ? "1 set" : `${setsWon} sets`} · ${
            serving ? "serving" : "receiving"
          }`}
        </Text>
      </View>
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <NumberRoll
          family="mono"
          maxFontSizeMultiplier={1.15}
          style={[
            wide ? styles.pointsWide : styles.points,
            { color: colors["on-sf"] },
          ]}
          value={points}
          variant="display-sm"
        />
      </View>
    </Pressable>
  );
}

function Board({
  meta,
  formatWords,
  teams,
  points,
  setsWon,
  serving,
  sets,
  winner,
  complete,
  preview,
  busy,
  system,
  send,
  notice,
  error,
  undoable,
  onPoint,
  onUndo,
  onSend,
  onReset,
  onSystem,
  onDismissError,
  onExit,
}: {
  readonly meta: string;
  readonly formatWords: string;
  readonly teams: { readonly a: TeamView; readonly b: TeamView };
  readonly points: { readonly a: number; readonly b: number };
  readonly setsWon: { readonly A: number; readonly B: number };
  readonly serving: "A" | "B";
  readonly sets: string;
  readonly winner: "A" | "B" | undefined;
  readonly complete: boolean;
  readonly preview: boolean;
  readonly busy: boolean;
  readonly system: ScoringSystem;
  readonly send: ReturnType<typeof sendView>;
  readonly notice: string | undefined;
  readonly error: string | undefined;
  readonly undoable: boolean;
  readonly onPoint: (side: "A" | "B") => void;
  readonly onUndo: () => void;
  readonly onSend: () => void;
  readonly onReset: (() => void) | undefined;
  readonly onSystem: ((system: ScoringSystem) => void) | undefined;
  readonly onDismissError: () => void;
  readonly onExit: () => void;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const insets = useSafeAreaInsets();
  const wide = usePane().width >= WIDE;
  const locked = complete || busy;
  return (
    <View
      style={[styles.fill, { backgroundColor: colors["sf-night-court-base"] }]}
      testID="courtside-scorer"
    >
      <Surface radius="none" style={styles.fill} variant="night-court">
        <ScrollView
          contentContainerStyle={{
            flexGrow: 1,
            paddingTop: insets.top + tokens.space["2"],
            paddingBottom: insets.bottom + tokens.space["5"],
            paddingLeft: insets.left + tokens.space["4"],
            paddingRight: insets.right + tokens.space["4"],
            gap: tokens.space["4"],
          }}
        >
          <View style={styles.topRow}>
            <CloseControl
              label={SCORER_COPY.exit}
              onPress={onExit}
              testID="courtside-exit"
              tone="surface"
            />
            <View style={[styles.row, styles.wrap]}>
              <StatusChip tone={complete ? "ok" : preview ? "neutral" : "live"}>
                {complete ? "Complete" : preview ? "Preview" : "Live"}
              </StatusChip>
              <Pressable
                accessibilityHint={send.hint}
                accessibilityLabel={`${send.chip}. ${send.action}`}
                accessibilityRole="button"
                accessibilityState={{ disabled: busy, busy }}
                disabled={busy}
                hitSlop={12}
                onPress={onSend}
                testID="courtside-sync"
              >
                <StatusChip tone={send.tone}>{send.chip}</StatusChip>
              </Pressable>
            </View>
          </View>
          <View style={{ gap: tokens.space["1"] }}>
            <Title size={26} style={{ color: colors["on-sf"] }}>
              Keep score
            </Title>
            <Text style={{ color: colors["on-sf-muted"] }} variant="phone-meta">
              {meta}
            </Text>
            <Text
              style={{ color: colors["on-sf-muted"] }}
              tabular
              variant="phone-meta"
            >
              {formatWords}
            </Text>
          </View>

          {onSystem ? (
            <View
              accessibilityLabel="Scoring"
              accessibilityRole="radiogroup"
              style={[styles.row, styles.wrap]}
            >
              {(
                [
                  ["rally", "Rally"],
                  ["sideout", "Sideout"],
                ] as const
              ).map(([value, label]) => {
                const selected = system === value;
                return (
                  <Pressable
                    accessibilityLabel={`${label} scoring`}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected, selected }}
                    key={value}
                    onPress={() => {
                      if (!selected) haptics.selection();
                      onSystem(value);
                    }}
                    style={({ pressed }) => [
                      styles.system,
                      {
                        borderRadius: tokens.radius.pill,
                        borderColor: selected
                          ? colors["on-sf"]
                          : colors["glass-edge"],
                        backgroundColor: selected
                          ? colors["glass-fill"]
                          : "transparent",
                      },
                      pressed ? PRESSED : null,
                    ]}
                    testID={`courtside-system-${value}`}
                  >
                    {selected ? (
                      <Icon color={colors["on-sf"]} name="check" size="chip" />
                    ) : null}
                    <Text
                      style={{ color: colors["on-sf"] }}
                      variant="phone-meta"
                      weight={600}
                    >
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          {error ? (
            <Pane
              assertive
              icon="alert"
              testID="courtside-error"
              title="Something needs your attention"
            >
              <Text
                selectable
                style={{ color: colors["on-sf-muted"] }}
                variant="phone-body"
              >
                {error}
              </Text>
              <SheetButton
                kind="quiet"
                label="OK"
                onPress={onDismissError}
                testID="courtside-error-ok"
              />
            </Pane>
          ) : null}

          {notice && !complete ? (
            <Pane
              icon={notice === "Switch sides" ? "side-switch" : "timeout"}
              testID="courtside-notice"
              title={notice}
            >
              <Text
                style={{ color: colors["on-sf-muted"] }}
                variant="phone-body"
              >
                Carry on when both teams are ready.
              </Text>
            </Pane>
          ) : null}

          <View
            style={[
              styles.targets,
              wide ? styles.targetsWide : null,
              { gap: tokens.space["3"] },
            ]}
          >
            <Target
              disabled={locked}
              onPoint={() => onPoint("A")}
              points={points.a}
              serving={serving === "A"}
              setsWon={setsWon.A}
              side="A"
              team={teams.a}
              wide={wide}
            />
            <Target
              disabled={locked}
              onPoint={() => onPoint("B")}
              points={points.b}
              serving={serving === "B"}
              setsWon={setsWon.B}
              side="B"
              team={teams.b}
              wide={wide}
            />
          </View>

          {sets ? (
            <Text
              style={{ color: colors["on-sf-muted"] }}
              tabular
              testID="courtside-sets"
              variant="phone-meta"
            >
              {sets}
            </Text>
          ) : null}
          <View
            accessibilityLiveRegion="polite"
            style={styles.row}
            testID="courtside-send-line"
          >
            <Icon
              color={colors["on-sf-muted"]}
              name={send.tone === "ok" ? "check" : "clock"}
              size="inline"
            />
            <Text
              style={[styles.flex, { color: colors["on-sf-muted"] }]}
              variant="phone-meta"
            >
              {send.line}
            </Text>
          </View>

          {complete ? (
            <Pane icon="trophy" testID="courtside-final" title="Final score">
              <Text
                style={{ color: colors["on-sf-muted"] }}
                variant="phone-body"
              >
                {`${winner === "B" ? teams.b.name : teams.a.name} win. ${send.line}`}
              </Text>
              <SheetButton
                kind="primary"
                label="Done"
                onPress={onExit}
                testID="courtside-done"
              />
            </Pane>
          ) : null}

          <View style={{ gap: tokens.space["2"] }}>
            <SheetButton
              disabled={!undoable}
              hint="Takes back the last point"
              icon="undo"
              label="Undo"
              onPress={onUndo}
              testID="courtside-undo"
            />
            <SheetButton
              disabled={busy}
              hint={send.hint}
              kind="quiet"
              label={send.action}
              onPress={onSend}
              testID="courtside-send"
            />
            {onReset ? (
              <SheetButton
                hint="Preview only: clears the example score"
                kind="quiet"
                label="Start the preview match again"
                onPress={onReset}
                testID="courtside-reset"
              />
            ) : null}
          </View>
        </ScrollView>
      </Surface>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  flex: { flex: 1, minWidth: 0 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  wrap: { flexWrap: "wrap" },
  center: { alignItems: "center" },
  centerText: { textAlign: "center" },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 44,
    gap: 12,
  },
  button: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderWidth: 1,
    paddingVertical: 10,
  },
  buttonLabel: { textAlign: "center", flexShrink: 1 },
  system: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 16,
    borderWidth: 1,
  },
  targets: { flexGrow: 1, minHeight: 340 },
  targetsWide: { flexDirection: "row", minHeight: 380 },
  target: {
    flex: 1,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    minHeight: 150,
  },
  targetRow: { flexDirection: "row", justifyContent: "space-between" },
  targetWide: { flexDirection: "column" },
  points: { fontSize: 84, lineHeight: 92 },
  pointsWide: { fontSize: 120, lineHeight: 130 },
  initial: {
    minWidth: 32,
    minHeight: 32,
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
  },
});
