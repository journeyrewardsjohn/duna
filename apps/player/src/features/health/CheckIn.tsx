/**
 * "How do you feel?" (M-HEALTH): the daily check-in, on the page instead of
 * behind a modal. Four taps (recovered, energy, stress, soreness), then
 * Save; practice effort and a note are there for whoever wants them. Once
 * saved it shows today's answers and lets the player change them.
 *
 * It works with no wearable connected. Answers and the note are private:
 * they are sent to the player's own record and never written to a log.
 * A tap is a selection tick; a saved check-in is the success haptic; a
 * failure is the error haptic with a reference.
 */
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import {
  ErrorState,
  Icon,
  Rise,
  Surface,
  Text,
  useHaptics,
  useTheme,
} from "@duna/ui/native";
import { Button } from "../messages/parts";
import { DunaTextInput } from "../score/duna-text";
import {
  CHECK_IN_QUESTIONS,
  checkInFacts,
  checkInInput,
  checkInRemaining,
  draftFrom,
  PRACTICE_EFFORTS,
  PRACTICE_MINUTES,
  todaysCheckIn,
  type CheckInDraft,
} from "./health-model";
import { Scale } from "./parts";
import type { Failure, HealthState } from "./use-health";

function Choice({
  label,
  selected,
  onPress,
  testID,
}: {
  readonly label: string;
  readonly selected: boolean;
  readonly onPress: () => void;
  readonly testID?: string;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      onPress={() => {
        haptics.selection();
        onPress();
      }}
      style={({ pressed }) => [
        styles.choice,
        {
          borderRadius: tokens.radius.pill,
          paddingHorizontal: tokens.space["4"],
          backgroundColor: selected ? colors.action : colors.surface,
          borderColor: selected ? colors.action : colors.line,
          opacity: pressed ? 0.72 : 1,
        },
      ]}
      testID={testID}
    >
      <Text
        maxFontSizeMultiplier={1.6}
        style={{ color: selected ? colors["on-action"] : colors.text }}
        variant="phone-meta"
        weight={600}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function CheckIn({ health }: { readonly health: HealthState }) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const saved = todaysCheckIn(health.dashboard?.latestCheckIn, health.today);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<CheckInDraft>(() => draftFrom(saved));
  const [more, setMore] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<Failure>();
  // A check-in saved elsewhere (or just now) becomes what the form holds.
  const savedAt = saved?.updatedAt;
  useEffect(() => {
    if (saved) setDraft(draftFrom(saved));
  }, [savedAt]);

  const refusal = health.eligibility?.actions["check-in"];
  const remaining = checkInRemaining(draft);
  const input = checkInInput(draft, health.today);
  const done = Boolean(saved) && !editing;

  const save = async () => {
    if (!input || saving) return;
    setSaving(true);
    setFailure(undefined);
    const outcome = await health.saveCheckIn(input);
    setSaving(false);
    if (outcome.ok) {
      haptics.confirmed(2);
      setEditing(false);
      setMore(false);
    } else {
      haptics.refused();
      setFailure(outcome.failure);
    }
  };

  return (
    <Surface
      radius="panel"
      style={{ padding: tokens.space["4"], gap: tokens.space["4"] }}
      testID="health-check-in"
      variant="first-light"
    >
      <View style={{ gap: tokens.space["1"] }}>
        <Text accessibilityRole="header" variant="heading-20" weight={600}>
          How do you feel?
        </Text>
        <Text tone="text-2" variant="phone-meta">
          {done
            ? "Today's check-in is in. It is part of your readiness."
            : "Four taps. The part a watch cannot know."}
        </Text>
      </View>

      {refusal && !refusal.allowed ? (
        <Text variant="phone-body">
          {refusal.message ?? "Check-ins are not available for your account."}
        </Text>
      ) : done && saved ? (
        <Rise>
          <View style={{ gap: tokens.space["3"] }}>
            <View style={[styles.facts, { gap: tokens.space["2"] }]}>
              {checkInFacts(saved).map((fact) => (
                <View
                  accessibilityLabel={`${fact.label}: ${fact.value}`}
                  accessible
                  key={fact.label}
                  style={[
                    styles.fact,
                    {
                      borderRadius: tokens.radius.lg,
                      padding: tokens.space["3"],
                      backgroundColor: colors.surface,
                      borderColor: colors.line,
                    },
                  ]}
                >
                  <Text tone="text-2" variant="micro" weight={600}>
                    {fact.label}
                  </Text>
                  <Text tabular variant="phone-body" weight={600}>
                    {fact.value}
                  </Text>
                </View>
              ))}
            </View>
            {saved.note ? (
              <Text tone="text-2" variant="phone-meta">
                {`Your note: ${saved.note}`}
              </Text>
            ) : null}
            <Button
              kind="quiet"
              label="Change today's answers"
              onPress={() => {
                setDraft(draftFrom(saved));
                setMore(saved.practiceRpe !== undefined || Boolean(saved.note));
                setEditing(true);
              }}
              testID="health-check-in-change"
            />
          </View>
        </Rise>
      ) : (
        <View style={{ gap: tokens.space["4"] }}>
          {CHECK_IN_QUESTIONS.map((question) => (
            <Scale
              high={question.high}
              key={question.key}
              label={question.ask}
              low={question.low}
              onChange={(value) =>
                setDraft((current) => ({ ...current, [question.key]: value }))
              }
              testID={`health-check-in-${question.key}`}
              value={draft[question.key]}
            />
          ))}

          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: more }}
            hitSlop={8}
            onPress={() => {
              haptics.selection();
              setMore((value) => !value);
            }}
            style={({ pressed }) => [
              styles.more,
              { gap: tokens.space["2"], opacity: pressed ? 0.72 : 1 },
            ]}
            testID="health-check-in-more"
          >
            <Icon name={more ? "minus" : "plus"} size="inline" tone="text-2" />
            <Text tone="text-2" variant="phone-meta" weight={600}>
              Practice effort and a note (optional)
            </Text>
          </Pressable>

          {more ? (
            <Rise>
              <View style={{ gap: tokens.space["3"] }}>
                <Text variant="phone-body" weight={600}>
                  Practice effort today
                </Text>
                <View
                  accessibilityLabel="Practice effort today"
                  accessibilityRole="radiogroup"
                  style={[styles.wrap, { gap: tokens.space["2"] }]}
                >
                  {PRACTICE_EFFORTS.map((effort) => (
                    <Choice
                      key={effort.label}
                      label={effort.label}
                      onPress={() =>
                        setDraft((current) => ({
                          ...current,
                          practiceRpe: effort.rpe,
                          practiceMinutes:
                            effort.rpe === undefined
                              ? undefined
                              : (current.practiceMinutes ?? 75),
                        }))
                      }
                      selected={draft.practiceRpe === effort.rpe}
                    />
                  ))}
                </View>
                {draft.practiceRpe !== undefined ? (
                  <View
                    accessibilityLabel="How long"
                    accessibilityRole="radiogroup"
                    style={[styles.wrap, { gap: tokens.space["2"] }]}
                  >
                    {PRACTICE_MINUTES.map((minutes) => (
                      <Choice
                        key={minutes}
                        label={`${minutes} min`}
                        onPress={() =>
                          setDraft((current) => ({
                            ...current,
                            practiceMinutes: minutes,
                          }))
                        }
                        selected={draft.practiceMinutes === minutes}
                      />
                    ))}
                  </View>
                ) : null}
                <DunaTextInput
                  accessibilityLabel="A note for yourself"
                  maxLength={280}
                  multiline
                  onChangeText={(note) =>
                    setDraft((current) => ({ ...current, note }))
                  }
                  placeholder="Anything worth remembering?"
                  style={[
                    styles.note,
                    {
                      borderRadius: tokens.radius.field,
                      backgroundColor: colors.surface,
                      borderColor: colors.line,
                      padding: tokens.space["3"],
                    },
                  ]}
                  testID="health-check-in-note"
                  value={draft.note ?? ""}
                />
              </View>
            </Rise>
          ) : null}

          {failure ? (
            <ErrorState
              compact
              onRetry={() => void save()}
              reference={failure.reference || undefined}
              text={failure.text}
              title={failure.title}
            />
          ) : null}

          <View style={{ gap: tokens.space["2"] }}>
            <Button
              busy={saving}
              disabled={!input}
              label={
                saving
                  ? "Saving…"
                  : remaining > 0
                    ? `${remaining} more to answer`
                    : editing
                      ? "Save changes"
                      : "Save check-in"
              }
              onPress={() => void save()}
              testID="health-check-in-save"
            />
            {editing ? (
              <Button
                kind="quiet"
                label="Keep what I had"
                onPress={() => {
                  setEditing(false);
                  setFailure(undefined);
                  setDraft(draftFrom(saved));
                }}
              />
            ) : null}
          </View>
        </View>
      )}

      <View style={[styles.private, { gap: tokens.space["2"] }]}>
        <Icon name="key" size="inline" tone="text-2" />
        <Text style={styles.flex} tone="text-2" variant="phone-meta">
          Private to you. Your answers and note are never shared; only their
          effect on readiness can be part of a summary you choose to share.
        </Text>
      </View>
    </Surface>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  facts: { flexDirection: "row", flexWrap: "wrap" },
  fact: {
    flexGrow: 1,
    flexBasis: "45%",
    borderWidth: StyleSheet.hairlineWidth,
    gap: 2,
  },
  more: { flexDirection: "row", alignItems: "center", minHeight: 44 },
  wrap: { flexDirection: "row", flexWrap: "wrap" },
  choice: {
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
  },
  note: { minHeight: 88, borderWidth: 1, textAlignVertical: "top" },
  private: { flexDirection: "row", alignItems: "flex-start" },
});
