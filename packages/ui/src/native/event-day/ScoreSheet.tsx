/**
 * The score sheet of an event match (M-LIVE-2): the one sheet the Player and
 * Pro both show. A Night court ground; one large glass target per team, sized
 * for sun, sand and one thumb; a Timeout control per team with how many it
 * has taken this set; Undo always one tap (it takes back the last point or
 * timeout); End set, End match and Stop keeping score under it, each asked
 * once in plain words.
 *
 * Every state of `useScorekeeper` has its own words here: loading, the score
 * while someone else keeps it (and why this person cannot), keeping, waiting
 * to send without signal, a write that failed (with its reference), a turn
 * the club ended (unsent entries can only be put aside), and the final score
 * that stands or waits to be confirmed.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  AccessibilityInfo,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type LayoutChangeEvent,
} from "react-native";
import { Icon, type GlyphName } from "../icons/Icon";
import { Rise } from "../motion/Rise";
import { useHaptics } from "../motion/haptics";
import { Surface } from "../site/Surface";
import { ErrorState, LoadingState } from "../states/states";
import { useTheme } from "../theme/ThemeProvider";
import { Text } from "../type/Text";
import { Title } from "../type/Title";
import { NumberRoll, StatusChip, UpdatingLine } from "./Parts";
import {
  capacityWords,
  scoreText,
  scorekeeperLine,
  sendWords,
  targetLabel,
  timeoutAnnouncement,
  timeoutCount,
  timeoutLabel,
  type EndMatchPreview,
  type ScoreSide,
} from "@duna/tideline-core/scorekeeper";
import type { Scorekeeper } from "./use-scorekeeper";

export interface ScoreSheetProps {
  readonly sheet: Scorekeeper;
  /** The app's own Back or Close control, drawn for a dark surface. */
  readonly top: ReactNode;
  readonly insets: {
    readonly top: number;
    readonly bottom: number;
    readonly left: number;
    readonly right: number;
  };
  /** Leaves the sheet (after a final score, or from a refusal). */
  readonly onDone: () => void;
  readonly doneLabel: string;
  /** "Preview: example match, nothing is sent." */
  readonly note?: string;
  /** The club's own controls under the sheet (Pro). */
  readonly extra?: ReactNode;
  /** Words for a signed-out person. */
  readonly signedOutText?: string;
  /** Preview builds: open on a question (screenshots without touch). */
  readonly openOn?: "final" | "end-set" | "end-match" | "release";
}

type Ask =
  | {
      readonly kind: "final-point";
      readonly side: ScoreSide;
      readonly preview: EndMatchPreview | null;
    }
  | { readonly kind: "end-set" }
  | { readonly kind: "end-match" }
  | {
      readonly kind: "end-match-confirm";
      readonly how:
        | { readonly kind: "set" }
        | { readonly kind: "retirement"; readonly side: ScoreSide };
      readonly preview: EndMatchPreview | null;
    }
  | { readonly kind: "release" };

const WIDE = 700;
const PRESSED = { opacity: 0.72 } as const;

function SheetButton({
  label,
  hint,
  icon,
  kind = "glass",
  disabled = false,
  onPress,
  testID,
  style,
}: {
  readonly label: string;
  readonly hint?: string;
  readonly icon?: GlyphName;
  readonly kind?: "primary" | "glass" | "quiet";
  readonly disabled?: boolean;
  readonly onPress: () => void;
  readonly testID?: string;
  readonly style?: object;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const ink =
    kind === "primary" ? colors["sf-night-court-base"] : colors["on-sf"];
  return (
    <Pressable
      accessibilityHint={hint}
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={() => {
        haptics.selection();
        onPress();
      }}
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
        style,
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

function Words({ children }: { readonly children: string }) {
  const { colors } = useTheme();
  return (
    <Text style={{ color: colors["on-sf-muted"] }} variant="phone-body">
      {children}
    </Text>
  );
}

function Target({
  side,
  team,
  points,
  setsWon,
  serving,
  wide,
  onPoint,
}: {
  readonly side: ScoreSide;
  readonly team: string;
  readonly points: number;
  readonly setsWon: number;
  readonly serving: boolean;
  readonly wide: boolean;
  readonly onPoint: () => void;
}) {
  const { colors, tokens } = useTheme();
  return (
    <Pressable
      accessibilityHint="Adds one point"
      accessibilityLabel={targetLabel(team, points)}
      accessibilityRole="button"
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
      testID={`score-target-${side}`}
    >
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[wide ? styles.center : styles.flex, { gap: 6 }]}
      >
        <Text
          numberOfLines={3}
          style={[wide ? styles.centerText : null, { color: colors["on-sf"] }]}
          variant="phone-heading"
        >
          {team}
        </Text>
        <Text style={{ color: colors["on-sf-muted"] }} variant="phone-meta">
          {`${setsWon === 1 ? "1 set" : `${setsWon} sets`}${serving ? " · serving" : ""}`}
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

/** A team's timeout: one tap, counted for the set in play, taken back by Undo. */
function TimeoutButton({
  side,
  team,
  taken,
  allowed,
  wide,
  onPress,
}: {
  readonly side: ScoreSide;
  readonly team: string;
  readonly taken: number;
  readonly allowed: number;
  readonly wide: boolean;
  readonly onPress: () => void;
}) {
  const { colors, tokens } = useTheme();
  const spent = taken >= allowed;
  return (
    <Pressable
      accessibilityHint={
        spent
          ? "No timeouts left this set"
          : "Enters a timeout. Undo takes it back."
      }
      accessibilityLabel={timeoutLabel(team, taken, allowed)}
      accessibilityRole="button"
      accessibilityState={{ disabled: spent }}
      disabled={spent}
      onPress={onPress}
      style={({ pressed }) => [
        styles.timeout,
        wide ? styles.flex : null,
        {
          borderRadius: tokens.radius.card,
          paddingHorizontal: tokens.space["3"],
          borderColor: colors["glass-edge"],
          backgroundColor: colors["glass-fill"],
          opacity: spent ? 0.55 : 1,
        },
        pressed ? PRESSED : null,
      ]}
      testID={`score-timeout-${side}`}
    >
      <Icon color={colors["on-sf"]} name="timeout" size="control" />
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={styles.flex}
      >
        <Text
          maxFontSizeMultiplier={1.4}
          numberOfLines={1}
          style={{ color: colors["on-sf"] }}
          variant="phone-meta"
          weight={600}
        >
          {`Timeout · ${team}`}
        </Text>
        <Text
          maxFontSizeMultiplier={1.4}
          style={{ color: colors["on-sf-muted"] }}
          tabular
          variant="micro"
        >
          {timeoutCount(taken, allowed)}
        </Text>
      </View>
    </Pressable>
  );
}

/** The score, read only: for a person watching, and after the final point. */
function Board({ sheet }: { readonly sheet: Scorekeeper }) {
  const { colors, tokens } = useTheme();
  const line = (team: string, index: 0 | 1, won: boolean) => (
    <View
      accessibilityLabel={`${team}, ${sheet.score.points[index]}${won ? ", won" : ""}`}
      accessible
      style={styles.boardLine}
    >
      <View style={[styles.flex, styles.row]}>
        <Text
          numberOfLines={2}
          style={[styles.flex, { color: colors["on-sf"] }]}
          variant="phone-heading"
        >
          {team}
        </Text>
        {won ? (
          <Icon color={colors["on-sf"]} name="check" size="control" />
        ) : null}
      </View>
      <NumberRoll
        family="mono"
        maxFontSizeMultiplier={1.2}
        style={[styles.boardPoints, { color: colors["on-sf"] }]}
        value={sheet.score.points[index]}
        variant="display-sm"
      />
    </View>
  );
  return (
    <View
      style={{
        borderRadius: tokens.radius.panel,
        borderWidth: 1,
        borderColor: colors["glass-edge"],
        backgroundColor: colors["glass-fill"],
        paddingHorizontal: tokens.space["5"],
        paddingVertical: tokens.space["2"],
      }}
      testID="score-board"
    >
      {line(sheet.teams.a, 0, sheet.score.winner === "A")}
      <View style={[styles.net, { backgroundColor: colors["glass-edge"] }]} />
      {line(sheet.teams.b, 1, sheet.score.winner === "B")}
    </View>
  );
}

function previewLines(
  sheet: Scorekeeper,
  preview: EndMatchPreview | null,
  winner: string,
): string[] {
  if (!preview)
    return [
      `${winner} win. The final score ${
        sheet.standsAtOnce
          ? "moves the bracket at once."
          : "waits for the other team or the desk to confirm it."
      }`,
    ];
  const lines = [`${winner} win ${scoreText(preview.score)}.`];
  for (const next of preview.downstream ?? []) {
    const teams = [next.after.teamA?.name, next.after.teamB?.name]
      .filter(Boolean)
      .join(" v ");
    lines.push(
      teams ? `${next.match.label}: ${teams}.` : `${next.match.label} changes.`,
    );
  }
  lines.push(
    preview.standsAtOnce
      ? "It stands at once: the bracket moves and both teams are told their next court."
      : "It waits for the other team or the desk to confirm before the bracket moves.",
  );
  return lines;
}

export function ScoreSheet({
  sheet,
  top,
  insets,
  onDone,
  doneLabel,
  note,
  extra,
  signedOutText = "Sign in to keep score.",
  openOn,
}: ScoreSheetProps) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const [width, setWidth] = useState(0);
  const [ask, setAsk] = useState<Ask | null>(null);
  const wide = width >= WIDE;
  const { score, teams, phase } = sheet;

  // A question is about the turn in hand: it goes when the turn does.
  useEffect(() => {
    if (phase !== "keeping") setAsk(null);
  }, [phase]);
  // Said once, wherever VoiceOver is: a turn ended, a match ended.
  useEffect(() => {
    if (sheet.ended)
      AccessibilityInfo.announceForAccessibility(sheet.ended.title);
  }, [sheet.ended?.title]);

  const point = (side: ScoreSide) => {
    const outcome = sheet.outcomeOf(side);
    if (outcome === "match") {
      haptics.selection();
      setAsk({ kind: "final-point", side, preview: null });
      void sheet
        .previewEnd({ kind: "point", winner: side })
        .then((preview) =>
          setAsk((current) =>
            current?.kind === "final-point" && current.side === side
              ? { ...current, preview }
              : current,
          ),
        );
      return;
    }
    // A light tick for a point, a stronger one for the point that takes a set.
    if (outcome === "set") haptics.confirmed(1);
    else haptics.pointScored();
    sheet.point(side);
  };

  const timeout = (side: ScoreSide) => {
    const counts = sheet.timeouts;
    if (!counts) return;
    const index = side === "A" ? 0 : 1;
    if (counts.left[index] < 1) return;
    haptics.selection();
    sheet.timeout(side);
    AccessibilityInfo.announceForAccessibility(
      timeoutAnnouncement(
        side === "A" ? teams.a : teams.b,
        counts.taken[index] + 1,
        counts.allowed,
      ),
    );
  };

  const opened = useRef(false);
  useEffect(() => {
    if (!openOn || opened.current || phase !== "keeping") return;
    opened.current = true;
    if (openOn === "final") point("A");
    else setAsk({ kind: openOn });
    // Once, when the sheet first keeps score.
  }, [openOn, phase]);

  const send = sendWords(sheet.send, sheet.staleAfterMinutes);
  const meta = [
    sheet.match?.court?.name,
    sheet.match
      ? `${sheet.match.divisionName} ${sheet.match.label}`.trim()
      : undefined,
    phase === "finished" || score.complete ? "Final" : `Set ${score.setNumber}`,
  ]
    .filter(Boolean)
    .join(" · ");
  const earlier = score.earlier
    .map(([a, b], index) => `Set ${index + 1}: ${a}-${b}`)
    .join("   ");
  const level = score.points[0] === score.points[1];
  const winnerName = (side: ScoreSide | undefined) =>
    side === "B" ? teams.b : teams.a;

  let body: ReactNode;
  if (phase === "loading") {
    body = (
      <LoadingState label="Opening the score sheet" loading skeleton="card" />
    );
  } else if (phase === "failed") {
    body =
      sheet.failure?.kind === "signed-out" ? (
        <Pane icon="you" testID="score-signed-out" title="Sign in first">
          <Words>{signedOutText}</Words>
          <SheetButton label={doneLabel} onPress={onDone} />
        </Pane>
      ) : (
        <ErrorState
          onRetry={sheet.retry}
          reference={sheet.failure?.reference}
          text={
            sheet.failure?.kind === "offline"
              ? "No connection. The score sheet needs signal once to open a match; after that it works without."
              : (sheet.failure?.message ??
                "The match could not be opened for scoring.")
          }
          title="Could not open the score sheet"
        />
      );
  } else if (phase === "displaced") {
    body = (
      <>
        <Pane
          assertive
          icon="alert"
          testID="score-displaced"
          title={sheet.ended?.title ?? "Your turn as scorekeeper ended"}
        >
          {sheet.ended ? <Words>{sheet.ended.text}</Words> : null}
          {sheet.ended?.unsent ? <Words>{sheet.ended.unsent}</Words> : null}
          <Words>{`This phone's score: ${sheet.scoreLine}.`}</Words>
          <SheetButton
            hint="Keeps them on this phone, unsent, and shows the score that stands"
            kind="primary"
            label={
              sheet.unsent === 1
                ? "Put this point aside"
                : "Put these points aside"
            }
            onPress={sheet.putAside}
            testID="score-put-aside"
          />
        </Pane>
      </>
    );
  } else if (phase === "finished") {
    body = (
      <>
        <Board sheet={sheet} />
        <Pane icon="trophy" testID="score-final" title="Final score">
          <Words>{`${winnerName(score.winner)} win ${sheet.scoreLine}.`}</Words>
          <Words>
            {sheet.standsAtOnce
              ? "The result stands. The bracket has moved and both teams are told their next court."
              : "Waiting for the other team or the desk to confirm."}
          </Words>
          <SheetButton
            kind="primary"
            label={doneLabel}
            onPress={onDone}
            testID="score-done"
          />
        </Pane>
      </>
    );
  } else if (phase === "watching") {
    body = (
      <>
        {sheet.ended ? (
          <Pane
            assertive
            icon="alert"
            testID="score-turn-ended"
            title={sheet.ended.title}
          >
            <Words>{sheet.ended.text}</Words>
          </Pane>
        ) : null}
        <Board sheet={sheet} />
        {earlier ? (
          <Text
            style={{ color: colors["on-sf-muted"] }}
            tabular
            variant="phone-meta"
          >
            {earlier}
          </Text>
        ) : null}
        {sheet.keeper ? (
          <View style={styles.row} testID="score-keeper">
            <Icon color={colors["on-sf-muted"]} name="whistle" size="inline" />
            <Text
              style={[styles.flex, { color: colors["on-sf-muted"] }]}
              variant="phone-meta"
            >
              {scorekeeperLine(sheet.keeper)}
            </Text>
          </View>
        ) : null}
        {sheet.refusal ? (
          <Pane
            icon="policy"
            testID="score-refusal"
            title={sheet.refusal.title}
          >
            <Words>{sheet.refusal.text}</Words>
          </Pane>
        ) : null}
        {sheet.canClaim ? (
          <SheetButton
            disabled={sheet.busy === "claim"}
            hint="You become this match's scorekeeper"
            icon="score"
            kind="primary"
            label={sheet.busy === "claim" ? "Starting" : "Keep score"}
            onPress={sheet.claim}
            testID="score-claim"
          />
        ) : null}
      </>
    );
  } else {
    const asking = ask !== null;
    body = (
      <>
        <View
          style={[
            styles.targets,
            wide ? styles.targetsWide : null,
            { gap: tokens.space["3"] },
          ]}
        >
          <Target
            onPoint={() => point("A")}
            points={score.points[0]}
            serving={score.serving === "A"}
            setsWon={score.setsWon[0]}
            side="A"
            team={teams.a}
            wide={wide}
          />
          <Target
            onPoint={() => point("B")}
            points={score.points[1]}
            serving={score.serving === "B"}
            setsWon={score.setsWon[1]}
            side="B"
            team={teams.b}
            wide={wide}
          />
        </View>
        {sheet.timeouts && !asking ? (
          <View
            style={[
              styles.timeouts,
              wide ? styles.timeoutsWide : null,
              { gap: tokens.space["2"] },
            ]}
            testID="score-timeouts"
          >
            <TimeoutButton
              allowed={sheet.timeouts.allowed}
              onPress={() => timeout("A")}
              side="A"
              wide={wide}
              taken={sheet.timeouts.taken[0]}
              team={teams.a}
            />
            <TimeoutButton
              allowed={sheet.timeouts.allowed}
              onPress={() => timeout("B")}
              side="B"
              wide={wide}
              taken={sheet.timeouts.taken[1]}
              team={teams.b}
            />
          </View>
        ) : null}
        {earlier ? (
          <Text
            style={{ color: colors["on-sf-muted"] }}
            tabular
            variant="phone-meta"
          >
            {earlier}
          </Text>
        ) : null}
        {send.note ? (
          <Text
            accessibilityLiveRegion="polite"
            style={{ color: colors["on-sf-muted"] }}
            testID="score-send-note"
            variant="phone-meta"
          >
            {send.note}
          </Text>
        ) : null}
        {ask?.kind === "final-point" ? (
          <Pane
            icon="match-point"
            testID="score-ask-final"
            title="End the match?"
          >
            {previewLines(sheet, ask.preview, winnerName(ask.side)).map(
              (line) => (
                <Words key={line}>{line}</Words>
              ),
            )}
            <SheetButton
              kind="primary"
              label="End match"
              onPress={() => {
                haptics.confirmed(2);
                sheet.point(ask.side);
                setAsk(null);
              }}
              testID="score-ask-confirm"
            />
            <SheetButton
              kind="quiet"
              label="Keep playing"
              onPress={() => setAsk(null)}
              testID="score-ask-cancel"
            />
          </Pane>
        ) : null}
        {ask?.kind === "end-set" ? (
          <Pane icon="set-won" testID="score-ask-set" title="End this set?">
            <Words>
              {level
                ? `The set is level at ${score.points[0]}-${score.points[1]}. A set cannot be closed level: play one more point.`
                : `Set ${score.setNumber} closes at ${score.points[0]}-${score.points[1]} for ${
                    score.points[0] > score.points[1] ? teams.a : teams.b
                  } (a time cap). Both teams and anyone watching see it at once.`}
            </Words>
            <SheetButton
              disabled={level}
              kind="primary"
              label="End set"
              onPress={() => {
                haptics.confirmed(1);
                sheet.endSet();
                setAsk(null);
              }}
              testID="score-ask-confirm"
            />
            <SheetButton
              kind="quiet"
              label="Keep playing"
              onPress={() => setAsk(null)}
              testID="score-ask-cancel"
            />
          </Pane>
        ) : null}
        {ask?.kind === "end-match" ? (
          <Pane icon="trophy" testID="score-ask-match" title="End the match">
            <Words>
              How does it end? You see who advances before it is saved.
            </Words>
            {(
              [
                [{ kind: "set" }, `At this score (${sheet.scoreLine})`],
                [
                  { kind: "retirement", side: "A" },
                  `${teams.a} stop: ${teams.b} win`,
                ],
                [
                  { kind: "retirement", side: "B" },
                  `${teams.b} stop: ${teams.a} win`,
                ],
              ] as const
            ).map(([how, label]) => (
              <SheetButton
                disabled={how.kind === "set" && level}
                key={label}
                label={label}
                onPress={() => {
                  setAsk({ kind: "end-match-confirm", how, preview: null });
                  void sheet
                    .previewEnd(how)
                    .then((preview) =>
                      setAsk((current) =>
                        current?.kind === "end-match-confirm" &&
                        current.how === how
                          ? { ...current, preview }
                          : current,
                      ),
                    );
                }}
                testID={`score-end-${how.kind}${how.kind === "retirement" ? `-${how.side}` : ""}`}
              />
            ))}
            <SheetButton
              kind="quiet"
              label="Keep playing"
              onPress={() => setAsk(null)}
              testID="score-ask-cancel"
            />
          </Pane>
        ) : null}
        {ask?.kind === "end-match-confirm" ? (
          <Pane icon="trophy" testID="score-ask-final" title="End the match?">
            {ask.preview && !ask.preview.endsMatch ? (
              <Words>
                That does not end the match yet: it closes the set and play goes
                on.
              </Words>
            ) : (
              previewLines(
                sheet,
                ask.preview,
                ask.how.kind === "retirement"
                  ? winnerName(ask.how.side === "A" ? "B" : "A")
                  : winnerName(
                      ask.preview?.score.winner ??
                        (score.points[0] > score.points[1] ? "A" : "B"),
                    ),
              ).map((line) => <Words key={line}>{line}</Words>)
            )}
            <SheetButton
              disabled={sheet.busy === "preview"}
              kind="primary"
              label={
                ask.preview && !ask.preview.endsMatch ? "End set" : "End match"
              }
              onPress={() => {
                haptics.confirmed(2);
                sheet.endMatch(ask.how);
                setAsk(null);
              }}
              testID="score-ask-confirm"
            />
            <SheetButton
              kind="quiet"
              label="Keep playing"
              onPress={() => setAsk(null)}
              testID="score-ask-cancel"
            />
          </Pane>
        ) : null}
        {ask?.kind === "release" ? (
          <Pane
            icon="whistle"
            testID="score-ask-release"
            title="Stop keeping score?"
          >
            <Words>
              The match stays in play with the score as it is. Anyone the club
              allows can keep its score from here; people watching see that
              nobody is keeping it.
            </Words>
            <SheetButton
              kind="primary"
              label="Stop keeping score"
              onPress={() => {
                sheet.release();
                setAsk(null);
              }}
              testID="score-ask-confirm"
            />
            <SheetButton
              kind="quiet"
              label="Keep scoring"
              onPress={() => setAsk(null)}
              testID="score-ask-cancel"
            />
          </Pane>
        ) : null}
        {asking ? null : (
          <View style={{ gap: tokens.space["2"] }}>
            <SheetButton
              disabled={!sheet.canUndo}
              hint={
                sheet.timeouts
                  ? "Takes back the last point or timeout"
                  : "Takes back the last point"
              }
              icon="undo"
              label="Undo"
              onPress={sheet.undo}
              testID="score-undo"
            />
            <View style={[styles.row, styles.wrap, { gap: tokens.space["2"] }]}>
              <SheetButton
                disabled={sheet.busy !== null}
                kind="quiet"
                label="End set"
                onPress={() => setAsk({ kind: "end-set" })}
                style={styles.grow}
                testID="score-end-set"
              />
              <SheetButton
                disabled={sheet.busy !== null}
                kind="quiet"
                label="End match"
                onPress={() => setAsk({ kind: "end-match" })}
                style={styles.grow}
                testID="score-end-match"
              />
              <SheetButton
                disabled={sheet.busy !== null}
                kind="quiet"
                label="Stop"
                hint="Stop keeping score of this match"
                onPress={() => setAsk({ kind: "release" })}
                style={styles.grow}
                testID="score-release"
              />
            </View>
          </View>
        )}
      </>
    );
  }

  const chip =
    phase === "keeping" ? (
      sheet.send.kind === "sent" ? (
        <StatusChip tone="ok">Sent</StatusChip>
      ) : (
        <Pressable
          accessibilityHint="Tries to send now"
          accessibilityLabel={send.chip}
          accessibilityRole="button"
          hitSlop={12}
          onPress={() => {
            haptics.selection();
            sheet.sendNow();
          }}
          testID="score-waiting"
        >
          <StatusChip tone={send.tone}>{send.chip}</StatusChip>
        </Pressable>
      )
    ) : phase === "watching" && sheet.match?.state === "live" ? (
      <StatusChip tone="live">Live</StatusChip>
    ) : null;

  return (
    <View
      onLayout={(event: LayoutChangeEvent) =>
        setWidth(event.nativeEvent.layout.width)
      }
      style={[styles.fill, { backgroundColor: colors["sf-night-court-base"] }]}
      testID="score-sheet"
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
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.topRow}>
            {top}
            {chip}
          </View>
          <View style={{ gap: tokens.space["1"] }}>
            <Title size={26} style={{ color: colors["on-sf"] }}>
              {phase === "keeping" ? "Keep score" : "Score"}
            </Title>
            <Text style={{ color: colors["on-sf-muted"] }} variant="phone-meta">
              {meta}
            </Text>
            {phase === "keeping" && sheet.capacity ? (
              <Text
                style={{ color: colors["on-sf-muted"] }}
                testID="score-you"
                variant="phone-meta"
              >
                {`You are keeping score (${capacityWords(sheet.capacity)})`}
              </Text>
            ) : null}
          </View>
          {note ? (
            <Text style={{ color: colors["on-sf-muted"] }} variant="micro">
              {note}
            </Text>
          ) : null}
          <UpdatingLine
            active={sheet.busy !== null && sheet.busy !== "preview"}
          />
          {sheet.notice ? (
            <Pane
              assertive
              icon="alert"
              testID="score-notice"
              title={sheet.notice.title}
            >
              <Words>{sheet.notice.text}</Words>
              {sheet.notice.reference ? (
                <Text
                  selectable
                  style={{ color: colors["on-sf-muted"] }}
                  variant="micro"
                >
                  {`Reference ${sheet.notice.reference}`}
                </Text>
              ) : null}
              <SheetButton
                kind="quiet"
                label="OK"
                onPress={sheet.dismissNotice}
                testID="score-notice-ok"
              />
            </Pane>
          ) : null}
          {body}
          {extra}
        </ScrollView>
      </Surface>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  flex: { flex: 1, minWidth: 0 },
  grow: { flexGrow: 1, flexBasis: 96 },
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
  timeouts: { flexDirection: "column" },
  timeoutsWide: { flexDirection: "row" },
  timeout: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 56,
    borderWidth: 1,
    paddingVertical: 8,
  },
  points: { fontSize: 84, lineHeight: 92 },
  pointsWide: { fontSize: 120, lineHeight: 130 },
  boardLine: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 76,
    gap: 12,
  },
  boardPoints: { fontSize: 44, lineHeight: 52 },
  net: { height: StyleSheet.hairlineWidth },
});
