/**
 * Improve → Training (M-P8), rebuilt from the old white-and-navy screen. A
 * Tidewater band carries the one title, the phase and the Program: what it
 * is for, how far through it the player is, the next milestone, and, when a
 * practice is waiting for the player's word, the one primary action, the
 * private check-in. Below, on the reading ground: the next practice drawn on
 * a court with its focus, planned load and length; the work, block by block
 * (two courts at once side by side); the planned load path; and the
 * calendar around it.
 *
 * Every number says what it is: planned load is the coach's plan out of
 * 100, touches are a typical estimate, effort (RPE) is the player's own
 * feeling. The check-in sheet keeps everything the old one had (RPE 1 to
 * 10, an optional note, the privacy line) and now reports failures with a
 * reference and haptics on choice, success and failure.
 */
import {
  Animated,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { report } from "@duna/observability";
import {
  EmptyState,
  ErrorState,
  Icon,
  OfflineState,
  Rally,
  Rise,
  Text,
  Title,
  useHaptics,
  useTheme,
} from "@duna/ui/native";
import * as Crypto from "expo-crypto";
import { useMemo, useState } from "react";
import { SafeAreaView } from "react-native-safe-area-context";
import Svg, { Circle, Line, Rect } from "react-native-svg";
import { usePlayerRuntime } from "../../../runtime";
import { ScreenBand } from "../../app/ScreenBand";
import { SectionHead, usePaneEdges } from "../../app/ui";
import { useEntrance } from "../connect/DoorArt";
import { Button, Chip, HeaderButton, useLargeText } from "../messages/parts";
import { DunaTextInput } from "../score/duna-text";
import { previewTraining, type TrainingEvent } from "./preview-training";
import {
  blockGroups,
  KIND_LABELS,
  loadLabel,
  milestoneLine,
  pendingCheckIn,
  programProgress,
  sessionWhen,
} from "./training-model";

/** The practice drawn on a court: the net, four players, the ball's path. */
function PracticeCourt() {
  const { colors, scheme, tokens } = useTheme();
  const [court, net, players, ball] = useEntrance(4, 160) as [
    Animated.Value,
    Animated.Value,
    Animated.Value,
    Animated.Value,
  ];
  const ink = colors.text;
  const layer = (value: Animated.Value) => ({
    opacity: value,
    transform: [
      {
        scale: value.interpolate({
          inputRange: [0, 1],
          outputRange: [0.94, 1],
        }),
      },
    ],
  });
  const box = {
    width: "100%" as const,
    aspectRatio: 240 / 132,
    maxHeight: 200,
  };
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={box}
    >
      <Animated.View style={[StyleSheet.absoluteFill, layer(court)]}>
        <Svg height="100%" viewBox="0 0 240 132" width="100%">
          <Rect
            fill={tokens.brand.dune}
            fillOpacity={scheme === "dark" ? 0.16 : 0.35}
            height={120}
            rx={10}
            stroke={ink}
            strokeWidth={1.75}
            width={226}
            x={7}
            y={6}
          />
        </Svg>
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, layer(net)]}>
        <Svg height="100%" viewBox="0 0 240 132" width="100%">
          <Rect fill={ink} height={3} width={226} x={7} y={64.5} />
        </Svg>
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, layer(players)]}>
        <Svg height="100%" viewBox="0 0 240 132" width="100%">
          {[
            [70, 98, tokens.ramp["tideblue-600"]],
            [168, 86, tokens.ramp["tideblue-600"]],
            [76, 38, tokens.brand.hardwood],
            [166, 26, tokens.brand.hardwood],
          ].map(([x, y, fill]) => (
            <Circle
              cx={Number(x)}
              cy={Number(y)}
              fill={String(fill)}
              key={`${x}-${y}`}
              r={9}
            />
          ))}
        </Svg>
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, layer(ball)]}>
        <Svg height="100%" viewBox="0 0 240 132" width="100%">
          <Line
            stroke={ink}
            strokeDasharray="5 5"
            strokeWidth={1.75}
            x1={120}
            x2={160}
            y1={54}
            y2={32}
          />
          <Circle
            cx={120}
            cy={54}
            fill={tokens.brand.salt}
            r={5}
            stroke={ink}
            strokeWidth={1.5}
          />
        </Svg>
      </Animated.View>
    </View>
  );
}

/** The planned load path: one bar per week, rising on arrival. */
function LoadPath({
  weeks,
}: {
  readonly weeks: readonly {
    readonly week: string;
    readonly planned: number;
    readonly tournament: boolean;
  }[];
}) {
  const { colors, tokens } = useTheme();
  const values = useEntrance(weeks.length, 200);
  return (
    <View
      accessibilityLabel={`Planned load by week, out of 100: ${weeks
        .map(
          (week) =>
            `${week.week} ${week.planned}${week.tournament ? ", tournament week" : ""}`,
        )
        .join("; ")}`}
      accessible
      style={[
        styles.load,
        {
          borderRadius: tokens.radius.xl,
          padding: tokens.space["4"],
          backgroundColor: colors.surface,
          borderColor: colors.line,
          gap: tokens.space["2"],
        },
      ]}
    >
      {weeks.map((week, index) => (
        <View key={week.week} style={styles.loadColumn}>
          <View style={styles.loadArea}>
            <Animated.View
              style={{
                width: "70%",
                height: Math.max(6, week.planned),
                borderRadius: 4,
                backgroundColor: week.tournament
                  ? tokens.brand.hardwood
                  : tokens.ramp["tideblue-600"],
                transform: [{ scaleY: values[index]! }],
                transformOrigin: "50% 100%",
              }}
            />
          </View>
          <Text
            maxFontSizeMultiplier={1.4}
            tabular
            variant="micro"
            weight={600}
          >
            {String(week.planned)}
          </Text>
          <Text
            maxFontSizeMultiplier={1.4}
            numberOfLines={1}
            tone="text-2"
            variant="micro"
          >
            {week.week}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** The private post-practice check-in. */
function CheckInSheet({
  session,
  visible,
  onClose,
  onDone,
}: {
  readonly session: TrainingEvent | undefined;
  readonly visible: boolean;
  readonly onClose: () => void;
  readonly onDone: () => void;
}) {
  const runtime = usePlayerRuntime();
  const haptics = useHaptics();
  const { colors, tokens } = useTheme();
  const [rpe, setRpe] = useState<number>();
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const send = async () => {
    if (!session || !rpe || saving) return;
    setSaving(true);
    setFailure(null);
    try {
      if (runtime.mode === "live" && runtime.client) {
        await runtime.client.player.submitTrainingResponse.mutate({
          trainingEventId: session.id,
          attendanceStatus: "attended",
          sessionRpe: rpe,
          ...(note.trim() ? { feedback: note.trim() } : {}),
          idempotencyKey: Crypto.randomUUID(),
        });
        await runtime.refresh();
      }
      haptics.confirmed(2);
      onDone();
    } catch (error) {
      haptics.refused();
      setFailure(report(error, { event: "player.training.check_in_failed" }));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      animationType="slide"
      onRequestClose={onClose}
      presentationStyle="pageSheet"
      visible={visible}
    >
      <SafeAreaView style={[styles.fill, { backgroundColor: colors.ground }]}>
        <ScrollView
          automaticallyAdjustKeyboardInsets
          contentContainerStyle={{
            padding: tokens.space["4"],
            gap: tokens.space["4"],
          }}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.sheetTop}>
            <Text tone="text-2" variant="phone-meta" weight={600}>
              Private check-in
            </Text>
            <HeaderButton
              icon="close"
              label="Close check-in"
              onPress={onClose}
            />
          </View>
          <Title>How hard did it feel?</Title>
          <Text tone="text-2" variant="phone-body">
            {`${session?.title ?? "Your last session"}. Choose your effort for the whole session: 1 is very easy, 10 is your maximum. It is how it felt to you, not a grade.`}
          </Text>
          <View
            accessibilityLabel="Effort, 1 to 10"
            accessibilityRole="radiogroup"
            style={[styles.rpe, { gap: tokens.space["2"] }]}
          >
            {Array.from({ length: 10 }, (_, index) => index + 1).map(
              (value) => {
                const selected = rpe === value;
                return (
                  <Pressable
                    accessibilityLabel={`Effort ${value}${value === 1 ? ", very easy" : value === 10 ? ", maximum" : ""}`}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    key={value}
                    onPress={() => {
                      haptics.selection();
                      setRpe(value);
                    }}
                    style={[
                      styles.rpeCell,
                      {
                        borderRadius: tokens.radius.lg,
                        backgroundColor: selected
                          ? colors.action
                          : colors.surface,
                        borderColor: selected ? colors.action : colors.line,
                      },
                    ]}
                    testID={`rpe-${value}`}
                  >
                    <Text
                      style={{
                        color: selected ? colors["on-action"] : colors.text,
                      }}
                      tabular
                      variant="phone-heading"
                    >
                      {String(value)}
                    </Text>
                  </Pressable>
                );
              },
            )}
          </View>
          <View style={styles.legend}>
            <Text tone="text-2" variant="phone-meta">
              Very easy
            </Text>
            <Text tone="text-2" variant="phone-meta">
              Maximum
            </Text>
          </View>
          <Text variant="phone-body" weight={600}>
            Anything your coach should know? (optional)
          </Text>
          <DunaTextInput
            accessibilityLabel="Note for your coach"
            maxLength={1_000}
            multiline
            onChangeText={setNote}
            placeholder="What felt sharp, heavy, confusing or worth repeating?"
            style={[
              styles.note,
              {
                borderRadius: tokens.radius.lg,
                backgroundColor: colors.surface,
                borderColor: colors.line,
                padding: tokens.space["3"],
              },
            ]}
            value={note}
          />
          <View style={[styles.private, { gap: tokens.space["2"] }]}>
            <Icon name="key" size="inline" tone="text-2" />
            <Text style={styles.fill} tone="text-2" variant="phone-meta">
              Private to you and your coaching team. Duna never shows it to
              teammates or on your profile.
            </Text>
          </View>
          {failure ? (
            <ErrorState
              compact
              onRetry={() => void send()}
              reference={failure}
              title="Your check-in did not send"
            />
          ) : null}
          <Button
            busy={saving}
            disabled={!rpe}
            label={saving ? "Sending…" : "Send my check-in"}
            onPress={() => void send()}
            testID="training-check-in-send"
          />
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

export function TrainingScreen() {
  const runtime = usePlayerRuntime();
  const edges = usePaneEdges();
  const large = useLargeText();
  const { colors, tokens } = useTheme();
  const preview = runtime.mode === "preview";
  const workspace = useMemo(
    () => runtime.training ?? (preview ? previewTraining() : undefined),
    [preview, runtime.training],
  );
  const [checkInOpen, setCheckInOpen] = useState(false);
  const [checkedIn, setCheckedIn] = useState<string | null>(null);
  const program = workspace?.programs[0];
  const practice = workspace?.nextPractice;
  const pending = workspace
    ? pendingCheckIn(workspace.recentSessions)
    : undefined;
  const waiting = pending && pending.id !== checkedIn ? pending : undefined;
  const progress = program ? programProgress(program) : null;
  const groups = useMemo(
    () => blockGroups(practice?.practice?.blocks ?? []),
    [practice],
  );
  const loading = !preview && !workspace && !runtime.dashboard;
  const progressValue = useEntrance(1, 240)[0]!;

  return (
    <>
      <ScrollView
        contentContainerStyle={{
          paddingBottom: edges.bottom + tokens.space["8"],
        }}
        style={{ backgroundColor: colors.ground }}
        testID="training-screen"
      >
        <ScreenBand
          band="tidewater"
          line={
            program
              ? program.currentPhase
              : loading
                ? "Loading your training"
                : "No Program yet"
          }
          testID="training-band"
          title="Training"
        >
          {program ? (
            <Rise delay={80}>
              <View
                style={[
                  styles.program,
                  {
                    borderRadius: tokens.radius.xl,
                    padding: tokens.space["4"],
                    gap: tokens.space["3"],
                    backgroundColor: "rgba(244,242,236,0.12)",
                    borderColor: "rgba(244,242,236,0.28)",
                  },
                ]}
                testID="training-program"
              >
                <Text tone="text" variant="phone-heading">
                  {program.title}
                </Text>
                <Text tone="text" variant="phone-body">
                  {program.purpose}
                </Text>
                {progress ? (
                  <View style={{ gap: tokens.space["1"] }}>
                    <View
                      accessibilityLabel={progress.label}
                      accessible
                      style={[
                        styles.track,
                        { backgroundColor: "rgba(244,242,236,0.2)" },
                      ]}
                    >
                      <Animated.View
                        style={[
                          styles.fillBar,
                          {
                            width: `${Math.max(3, progress.fraction * 100)}%`,
                            backgroundColor: tokens.brand.dune,
                            transform: [{ scaleX: progressValue }],
                            transformOrigin: "0% 50%",
                          },
                        ]}
                      />
                    </View>
                    <Text
                      style={{ color: tokens.brand.dune }}
                      variant="phone-meta"
                      weight={600}
                    >
                      {progress.label}
                    </Text>
                  </View>
                ) : null}
                {program.nextMilestone ? (
                  <View style={[styles.inline, { gap: tokens.space["2"] }]}>
                    <Icon
                      color={tokens.brand.salt}
                      name="trophy"
                      size="inline"
                    />
                    <Text tone="text" variant="phone-meta">
                      {milestoneLine(program.nextMilestone, Date.now())}
                    </Text>
                  </View>
                ) : null}
              </View>
            </Rise>
          ) : loading ? null : (
            <Text tone="text" variant="phone-body">
              When a coach adds you to a Program, its practices, the plan for
              each one and your private check-ins appear here.
            </Text>
          )}
          {waiting ? (
            <Button
              label={`Check in on ${waiting.title}`}
              onPress={() => setCheckInOpen(true)}
              testID="training-check-in"
            />
          ) : null}
        </ScreenBand>

        <View
          style={{
            paddingTop: tokens.space["5"],
            paddingLeft: edges.left + tokens.space["4"],
            paddingRight: edges.right + tokens.space["4"],
            gap: tokens.space["6"],
          }}
        >
          {runtime.isOffline ? (
            <OfflineState
              compact
              lastFreshAt={
                runtime.lastSuccessfulSyncAt
                  ? new Date(runtime.lastSuccessfulSyncAt)
                  : null
              }
            />
          ) : null}
          {checkedIn ? (
            <View
              accessibilityLiveRegion="polite"
              style={[
                styles.inline,
                {
                  gap: tokens.space["2"],
                  padding: tokens.space["3"],
                  borderRadius: tokens.radius.lg,
                  backgroundColor: colors["positive-wash"],
                },
              ]}
            >
              <Icon name="check" size="inline" tone="positive" />
              <Text style={styles.fill} variant="phone-meta">
                Check-in sent. Your coach sees how the session felt, never a
                public score.
              </Text>
            </View>
          ) : null}

          {practice ? (
            <View style={{ gap: tokens.space["3"] }}>
              <SectionHead title="Next practice" />
              <View
                style={[
                  styles.card,
                  {
                    borderRadius: tokens.radius.xl,
                    padding: tokens.space["4"],
                    gap: tokens.space["3"],
                    backgroundColor: colors.surface,
                    borderColor: colors.line,
                  },
                ]}
                testID="training-next"
              >
                <View style={{ gap: tokens.space["1"] }}>
                  <Text variant="phone-heading">{practice.title}</Text>
                  <Text tone="text-2" variant="phone-meta" weight={600}>
                    {sessionWhen(practice)}
                  </Text>
                </View>
                <PracticeCourt />
                {practice.practice?.purpose ? (
                  <Text variant="phone-body">{practice.practice.purpose}</Text>
                ) : null}
                <View style={[styles.chips, { gap: tokens.space["2"] }]}>
                  {(practice.focusArea ?? practice.practice?.focusArea) ? (
                    <Chip
                      icon="rally"
                      label={`Focus: ${practice.focusArea ?? practice.practice?.focusArea}`}
                    />
                  ) : null}
                  <Chip
                    icon="improve"
                    label={loadLabel(practice.plannedLoad)}
                  />
                  {practice.practice ? (
                    <Chip
                      icon="timer"
                      label={`${practice.practice.durationMinutes} min`}
                    />
                  ) : null}
                </View>
                {practice.practice?.totalTouchesTypical ? (
                  <Text tone="text-2" variant="phone-meta">
                    {`About ${practice.practice.totalTouchesTypical} touches across the drills, a typical count, not a promise. Planned load is your coach's plan out of 100.`}
                  </Text>
                ) : (
                  <Text tone="text-2" variant="phone-meta">
                    Planned load is your coach's plan out of 100.
                  </Text>
                )}
              </View>
            </View>
          ) : null}

          {groups.length ? (
            <View style={{ gap: tokens.space["3"] }}>
              <SectionHead title="The work" />
              <Rally>
                {groups.map(([minute, blocks], index) => (
                  <View
                    key={minute}
                    style={[styles.step, { gap: tokens.space["3"] }]}
                  >
                    <View style={styles.rail}>
                      <View
                        style={[
                          styles.dot,
                          {
                            backgroundColor:
                              index === 0
                                ? tokens.ramp["tideblue-600"]
                                : colors.text,
                          },
                        ]}
                      />
                      {index < groups.length - 1 ? (
                        <View
                          style={[
                            styles.railLine,
                            { backgroundColor: colors.line },
                          ]}
                        />
                      ) : null}
                    </View>
                    <View
                      style={[
                        styles.fill,
                        {
                          gap: tokens.space["2"],
                          paddingBottom: tokens.space["3"],
                        },
                      ]}
                    >
                      <Text tabular tone="text-2" variant="micro" weight={600}>
                        {minute === 0 ? "START" : `+${minute} MIN`}
                      </Text>
                      <View
                        style={[
                          large || blocks.length === 1 ? null : styles.lanes,
                          { gap: tokens.space["2"] },
                        ]}
                      >
                        {blocks.map((block) => (
                          <View
                            key={block.id}
                            style={[
                              styles.block,
                              large || blocks.length === 1 ? null : styles.fill,
                              {
                                borderRadius: tokens.radius.lg,
                                padding: tokens.space["3"],
                                backgroundColor: colors.surface,
                                borderColor: colors.line,
                                gap: 2,
                              },
                            ]}
                          >
                            <Text variant="phone-body" weight={600}>
                              {block.title}
                            </Text>
                            <Text tone="text-2" variant="phone-meta">
                              {[
                                block.lane,
                                block.focusArea ?? block.kind.replace("-", " "),
                                `${block.durationMinutes} min`,
                              ].join(" · ")}
                            </Text>
                          </View>
                        ))}
                      </View>
                    </View>
                  </View>
                ))}
              </Rally>
            </View>
          ) : null}

          {workspace?.weeklyLoad.length ? (
            <View style={{ gap: tokens.space["3"] }}>
              <SectionHead title="Load path" />
              <Text tone="text-2" variant="phone-meta">
                Your coach's planned load for each week, out of 100. Tournament
                weeks show in brown.
              </Text>
              <LoadPath weeks={workspace.weeklyLoad} />
            </View>
          ) : null}

          {workspace?.upcomingEvents.length ? (
            <View style={{ gap: tokens.space["3"] }}>
              <SectionHead title="Ahead" />
              <Rally>
                {workspace.upcomingEvents.slice(0, 5).map((event) => (
                  <View
                    accessibilityLabel={`${event.title}. ${KIND_LABELS[event.kind]}. ${sessionWhen(event)}. ${loadLabel(event.plannedLoad)}`}
                    accessible
                    key={event.id}
                    style={[
                      styles.card,
                      styles.inline,
                      {
                        borderRadius: tokens.radius.xl,
                        padding: tokens.space["3"],
                        gap: tokens.space["3"],
                        marginBottom: tokens.space["2"],
                        backgroundColor: colors.surface,
                        borderColor: colors.line,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.kind,
                        {
                          borderRadius: tokens.radius.lg,
                          backgroundColor:
                            event.kind === "tournament"
                              ? tokens.brand.hardwood
                              : event.kind === "recovery" ||
                                  event.kind === "rest"
                                ? tokens.brand.dune
                                : tokens.ramp["tideblue-600"],
                        },
                      ]}
                    >
                      <Icon
                        color={
                          event.kind === "recovery" || event.kind === "rest"
                            ? tokens.brand["night-court"]
                            : tokens.brand.salt
                        }
                        name={
                          event.kind === "tournament"
                            ? "trophy"
                            : event.kind === "travel"
                              ? "directions"
                              : event.kind === "recovery" ||
                                  event.kind === "rest"
                                ? "tide"
                                : "whistle"
                        }
                        size="control"
                      />
                    </View>
                    <View style={[styles.fill, { gap: 2 }]}>
                      <Text variant="phone-body" weight={600}>
                        {event.title}
                      </Text>
                      <Text tone="text-2" variant="phone-meta">
                        {`${KIND_LABELS[event.kind]} · ${sessionWhen(event)}`}
                      </Text>
                    </View>
                    <View style={styles.loadTag}>
                      <Text tabular variant="phone-body" weight={600}>
                        {String(event.plannedLoad)}
                      </Text>
                      <Text tone="text-2" variant="micro">
                        load
                      </Text>
                    </View>
                  </View>
                ))}
              </Rally>
            </View>
          ) : null}

          {!workspace && !loading ? (
            <EmptyState
              compact
              text="Ask your coach to add you to their Program. Your club's coaches can do it from Duna HQ."
              title="No Program yet"
            />
          ) : null}
        </View>
      </ScrollView>
      <CheckInSheet
        onClose={() => setCheckInOpen(false)}
        onDone={() => {
          setCheckInOpen(false);
          setCheckedIn(waiting?.id ?? null);
        }}
        session={waiting}
        visible={checkInOpen}
      />
    </>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  program: { borderWidth: StyleSheet.hairlineWidth },
  track: { height: 8, borderRadius: 4, overflow: "hidden" },
  fillBar: { height: 8, borderRadius: 4 },
  inline: { flexDirection: "row", alignItems: "center" },
  card: { borderWidth: StyleSheet.hairlineWidth },
  chips: { flexDirection: "row", flexWrap: "wrap" },
  step: { flexDirection: "row" },
  rail: { width: 14, alignItems: "center" },
  dot: { width: 12, height: 12, borderRadius: 6, marginTop: 2 },
  railLine: { width: 2, flex: 1, marginTop: 4 },
  lanes: { flexDirection: "row" },
  block: { borderWidth: StyleSheet.hairlineWidth },
  load: {
    flexDirection: "row",
    alignItems: "flex-end",
    borderWidth: StyleSheet.hairlineWidth,
  },
  loadColumn: { flex: 1, alignItems: "center", gap: 4 },
  loadArea: {
    height: 104,
    width: "100%",
    alignItems: "center",
    justifyContent: "flex-end",
  },
  kind: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  loadTag: { alignItems: "center" },
  sheetTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  rpe: { flexDirection: "row", flexWrap: "wrap" },
  rpeCell: {
    width: 56,
    height: 56,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: StyleSheet.hairlineWidth,
  },
  legend: { flexDirection: "row", justifyContent: "space-between" },
  note: {
    minHeight: 110,
    borderWidth: StyleSheet.hairlineWidth,
    textAlignVertical: "top",
  },
  private: { flexDirection: "row", alignItems: "flex-start" },
});
