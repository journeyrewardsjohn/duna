/**
 * Block time on a court or a coach: once (a start, a length, unavailable or
 * maintenance, a note for the team), or every week from a sentence that Duna
 * turns into a draft the person reviews and confirms before anything is
 * saved. What is typed lives in the screen (`useBlockForm`), so closing the
 * sheet or a save that fails never clears it.
 */
import { Pressable, StyleSheet, View } from "react-native";
import { Icon, Text, useHaptics, useTheme } from "@duna/ui/native";
import { TimeSlots } from "@duna/ui/native/time";
import {
  type NaturalLanguageScheduleDraft,
  parseNaturalLanguageSchedule,
} from "@duna/scheduling";
import { useEffect, useState } from "react";
import { EventSheet, Label, Panel } from "../live/event/sheet-parts";
import { ChoiceChips } from "../live/parts";
import { DunaTextInput } from "../session/duna-text";
import { ActionButton, Notice } from "../session/parts";
import {
  BLOCK_DURATIONS,
  BLOCK_START_MINUTES,
  RECURRING_DAYS,
  fullDate,
  longDate,
  minuteRange,
} from "./calendar-model";

export type BlockResourceType = "court" | "coach";
export type BlockMode = "blocked" | "maintenance";
export type BlockCreation = "one-time" | "ai";

export interface BlockResource {
  readonly id: string;
  readonly label: string;
}

export interface CalendarNotice {
  readonly tone: "positive" | "warning" | "danger" | "info";
  readonly title: string;
  readonly text?: string;
}

export interface BlockForm {
  readonly creation: BlockCreation;
  readonly resourceType: BlockResourceType;
  readonly resourceId: string;
  readonly mode: BlockMode;
  readonly startMinute: number;
  readonly duration: number;
  readonly reason: string;
  readonly prompt: string;
  readonly draft: NaturalLanguageScheduleDraft | undefined;
  readonly confirmed: boolean;
  readonly setCreation: (value: BlockCreation) => void;
  readonly setResourceType: (value: BlockResourceType) => void;
  readonly setResourceId: (value: string) => void;
  readonly setMode: (value: BlockMode) => void;
  readonly setStartMinute: (value: number) => void;
  readonly setDuration: (value: number) => void;
  readonly setReason: (value: string) => void;
  readonly setPrompt: (value: string) => void;
  readonly buildDraft: () => void;
  readonly toggleConfirmed: () => void;
  /** A fresh sheet: one-time, no sentence, no draft. The rest is kept. */
  readonly open: () => void;
}

/** The block form's state, held by the screen so nothing typed is lost. */
export function useBlockForm(resources: {
  readonly court: readonly BlockResource[];
  readonly coach: readonly BlockResource[];
}): BlockForm & { readonly resources: readonly BlockResource[] } {
  const [creation, setCreation] = useState<BlockCreation>("one-time");
  const [resourceType, setType] = useState<BlockResourceType>("court");
  const [resourceId, setResourceId] = useState("");
  const [mode, setMode] = useState<BlockMode>("blocked");
  // One of the offered starts, so the chosen time is always on screen.
  const [startMinute, setStartMinute] = useState(8 * 60);
  const [duration, setDuration] = useState(60);
  const [reason, setReason] = useState("");
  const [prompt, setPromptText] = useState("");
  const [draft, setDraft] = useState<NaturalLanguageScheduleDraft>();
  const [confirmed, setConfirmed] = useState(false);
  const list = resources[resourceType];
  const first = list[0]?.id;

  // The first court or coach is chosen until the person picks another.
  useEffect(() => {
    if (!resourceId && first) setResourceId(first);
  }, [resourceId, first]);

  return {
    creation,
    resourceType,
    resourceId,
    mode,
    startMinute,
    duration,
    reason,
    prompt,
    draft,
    confirmed,
    resources: list,
    setCreation,
    setResourceType: (value) => {
      setType(value);
      setResourceId("");
    },
    setResourceId,
    setMode,
    setStartMinute,
    setDuration,
    setReason,
    // A changed sentence is a new draft: the old one and its tick go.
    setPrompt: (value) => {
      setPromptText(value);
      setDraft(undefined);
      setConfirmed(false);
    },
    buildDraft: () => setDraft(parseNaturalLanguageSchedule(prompt)),
    toggleConfirmed: () => setConfirmed((current) => !current),
    open: () => {
      setCreation("one-time");
      setPromptText("");
      setDraft(undefined);
      setConfirmed(false);
    },
  };
}

const CREATION: readonly { value: BlockCreation; label: string }[] = [
  { value: "one-time", label: "One time" },
  { value: "ai", label: "Every week, drafted by Duna" },
];
const RESOURCE_TYPES: readonly { value: BlockResourceType; label: string }[] = [
  { value: "court", label: "Court" },
  { value: "coach", label: "Coach" },
];
const MODES: readonly { value: BlockMode; label: string }[] = [
  { value: "blocked", label: "Unavailable" },
  { value: "maintenance", label: "Maintenance" },
];

export function BlockSheet({
  visible,
  onClose,
  form,
  resources,
  date,
  timezone,
  notice,
  busy,
  onCreate,
  onCreateRecurring,
}: {
  readonly visible: boolean;
  readonly onClose: () => void;
  readonly form: BlockForm;
  readonly resources: readonly BlockResource[];
  /** The chosen day (ISO date) the block is on, or starts from. */
  readonly date: string;
  readonly timezone: string;
  readonly notice: CalendarNotice | undefined;
  readonly busy: "block" | "recurring-block" | undefined;
  readonly onCreate: () => void;
  readonly onCreateRecurring: () => void;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const ready = form.draft?.status === "ready";
  return (
    <EventSheet
      onClose={onClose}
      testID="calendar-block-sheet"
      title="Block time"
      visible={visible}
    >
      <Text tone="text-2" variant="phone-body">
        Protect time on a court or for a coach. It shows beside sessions so
        nothing is booked over it.
      </Text>
      {notice ? (
        <Notice
          testID="calendar-block-notice"
          text={notice.text}
          title={notice.title}
          tone={notice.tone}
        />
      ) : null}

      <View style={{ gap: tokens.space["2"] }}>
        <Label>How often</Label>
        <ChoiceChips
          label="How often"
          onChange={form.setCreation}
          options={CREATION}
          testID="calendar-block-creation"
          value={form.creation}
        />
      </View>

      <View style={{ gap: tokens.space["2"] }}>
        <Label>What to block</Label>
        <ChoiceChips
          label="What to block"
          onChange={form.setResourceType}
          options={RESOURCE_TYPES}
          testID="calendar-block-type"
          value={form.resourceType}
        />
      </View>

      <View style={{ gap: tokens.space["2"] }}>
        <Label>{form.resourceType === "court" ? "Court" : "Coach"}</Label>
        {resources.length === 0 ? (
          <Text tone="text-2" variant="phone-meta">
            {form.resourceType === "court"
              ? "This organization has no courts yet."
              : "This organization has no active coaches yet."}
          </Text>
        ) : (
          <ChoiceChips
            label={form.resourceType === "court" ? "Court" : "Coach"}
            onChange={form.setResourceId}
            options={resources.map((resource) => ({
              value: resource.id,
              label: resource.label,
            }))}
            testID="calendar-block-resource"
            value={form.resourceId || null}
          />
        )}
      </View>

      {form.creation === "one-time" ? (
        <>
          <View style={{ gap: tokens.space["2"] }}>
            <Label>Start time</Label>
            <TimeSlots
              date={date}
              label="Start time"
              onValueChange={(minute) => {
                if (minute !== null) form.setStartMinute(minute);
              }}
              slots={BLOCK_START_MINUTES.map((startMinute) => ({
                startMinute,
                available: true,
              }))}
              testID="calendar-block-start"
              timeZone={timezone}
              value={
                BLOCK_START_MINUTES.includes(form.startMinute)
                  ? form.startMinute
                  : null
              }
            />
          </View>
          <View style={{ gap: tokens.space["2"] }}>
            <Label>Length</Label>
            <ChoiceChips
              label="Length"
              onChange={(value) => form.setDuration(Number(value))}
              options={BLOCK_DURATIONS.map((minutes) => ({
                value: String(minutes),
                label: `${minutes} min`,
              }))}
              testID="calendar-block-duration"
              value={String(form.duration)}
            />
          </View>
          <View style={{ gap: tokens.space["2"] }}>
            <Label>Kind of block</Label>
            <ChoiceChips
              label="Kind of block"
              onChange={form.setMode}
              options={MODES}
              testID="calendar-block-mode"
              value={form.mode}
            />
          </View>
          <View style={{ gap: tokens.space["2"] }}>
            <Label>Note for the team</Label>
            <DunaTextInput
              accessibilityLabel="Note for the team"
              multiline
              onChangeText={form.setReason}
              placeholder="Lunch, private hold, facility repair"
              testID="calendar-block-reason"
              value={form.reason}
            />
          </View>
          <Text tone="text-2" variant="phone-meta">
            {`${longDate(date)} · ${timezone}`}
          </Text>
          <ActionButton
            busy={busy === "block"}
            disabled={!form.resourceId}
            hint={
              form.resourceId ? undefined : "Choose a court or a coach first"
            }
            icon="block"
            kind="primary"
            label="Block this time"
            onPress={onCreate}
            testID="calendar-block-save"
          />
        </>
      ) : (
        <>
          <Panel>
            <Text variant="phone-body" weight={600}>
              Say what is unavailable
            </Text>
            <Text tone="text-2" variant="phone-meta">
              Duna drafts the weekly blocks. You check every one before anything
              changes.
            </Text>
          </Panel>
          <View style={{ gap: tokens.space["2"] }}>
            <Label>What is unavailable?</Label>
            <DunaTextInput
              accessibilityLabel="What is unavailable?"
              multiline
              onChangeText={form.setPrompt}
              placeholder="I can't work on Mon, Wed, Fri from noon to 3 PM for school."
              testID="calendar-block-prompt"
              value={form.prompt}
            />
          </View>
          <ActionButton
            disabled={form.prompt.trim().length < 8}
            hint="Nothing is saved yet"
            label="Draft the weekly blocks"
            onPress={form.buildDraft}
            testID="calendar-block-draft"
          />
          {form.draft ? (
            <Panel testID="calendar-block-draft-review">
              <Label>Proposed weekly blocks</Label>
              <Text variant="phone-body" weight={600}>
                {form.draft.summary}
              </Text>
              {form.draft.warnings.map((warning) => (
                <View key={warning} style={styles.line}>
                  <Icon name="alert" size="inline" tone="warning" />
                  <Text style={styles.flex} tone="warning" variant="phone-meta">
                    {warning}
                  </Text>
                </View>
              ))}
              {form.draft.blocks.map((block) => (
                <View
                  accessibilityLabel={`${block.day}, ${minuteRange(
                    block.startsAtMinute,
                    block.endsAtMinute,
                  )}`}
                  accessible
                  key={`${block.weekday}-${block.startsAtMinute}`}
                  style={styles.block}
                >
                  <Text style={styles.flex} variant="phone-body" weight={600}>
                    {block.day}
                  </Text>
                  <Text tabular tone="text-2" variant="phone-meta">
                    {minuteRange(block.startsAtMinute, block.endsAtMinute)}
                  </Text>
                </View>
              ))}
            </Panel>
          ) : null}
          <Text tone="text-2" variant="phone-meta">
            {`Applies for ${RECURRING_DAYS} days from ${fullDate(date)} · ${timezone}`}
          </Text>
          {ready ? (
            <Pressable
              accessibilityHint="Existing bookings stay as they are. Future availability honors these blocks."
              accessibilityLabel="Confirm this recurring schedule"
              accessibilityRole="checkbox"
              accessibilityState={{ checked: form.confirmed }}
              onPress={() => {
                haptics.selection();
                form.toggleConfirmed();
              }}
              style={({ pressed }) => [
                styles.confirm,
                {
                  borderRadius: tokens.radius.lg,
                  borderColor: form.confirmed
                    ? colors.action
                    : colors["line-strong"],
                  backgroundColor: form.confirmed
                    ? colors["action-soft"]
                    : colors.surface,
                  opacity: pressed ? 0.86 : 1,
                },
              ]}
              testID="calendar-block-confirm"
            >
              <View
                style={[
                  styles.tick,
                  {
                    borderColor: form.confirmed
                      ? colors.action
                      : colors["border-control"],
                    backgroundColor: form.confirmed
                      ? colors.action
                      : "transparent",
                  },
                ]}
              >
                {form.confirmed ? (
                  <Icon name="check" size="chip" tone="on-action" />
                ) : null}
              </View>
              <View style={styles.flex}>
                <Text variant="phone-body" weight={600}>
                  Confirm this recurring schedule
                </Text>
                <Text tone="text-2" variant="phone-meta">
                  Existing bookings stay as they are. Future availability honors
                  these blocks.
                </Text>
              </View>
            </Pressable>
          ) : null}
          <ActionButton
            busy={busy === "recurring-block"}
            disabled={!form.confirmed || !ready || !form.resourceId}
            hint={
              ready && form.confirmed
                ? undefined
                : "Draft the blocks, check them and tick the confirmation first"
            }
            icon="check"
            kind="primary"
            label="Save recurring blocks"
            onPress={onCreateRecurring}
            testID="calendar-block-save-recurring"
          />
        </>
      )}
    </EventSheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  line: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  block: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
    minHeight: 32,
  },
  confirm: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    padding: 14,
    minHeight: 56,
    borderWidth: 1,
  },
  tick: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
});
