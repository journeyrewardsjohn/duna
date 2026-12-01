/**
 * What every event-control sheet shares: the sheet frame (a title, a close
 * control, scrolling content), one way to read an answer with its loading,
 * updating, offline, denied and failed states, the server's refusals in its
 * own words, and small text parts. Colours come from the theme's roles only.
 */
import { Pressable, ScrollView, StyleSheet, Switch, View } from "react-native";
import {
  AdaptiveSheet,
  ErrorState,
  Icon,
  LoadingState,
  PermissionDeniedState,
  Text,
  UpdatingLine,
  useHaptics,
  useTheme,
  type GlyphName,
  type NativeColorRole,
} from "@duna/ui/native";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { IconButton } from "../../../app/ui";
import { DunaTextInput } from "../../session/duna-text";
import {
  classifyFailure,
  errorCode,
  errorMessage,
  type Failure,
} from "../../session/failure";
import { Notice } from "../../session/parts";
import { COPY } from "./event-model";

const PRESSED = { opacity: 0.72 } as const;

/** A refusal Duna wrote for a person to read (the event moved, a rule). */
export function refusalOf(
  error: unknown,
): { readonly conflict: boolean; readonly message: string } | null {
  const code = errorCode(error);
  if (code !== "CONFLICT" && code !== "PRECONDITION_FAILED") return null;
  const message = errorMessage(error);
  if (!message) return null;
  return { conflict: code === "CONFLICT", message };
}

/** A failed read: Duna's own refusal words are kept, never reported. */
export function classifyRead(error: unknown, event: string): Failure {
  const refusal = refusalOf(error);
  return refusal
    ? { kind: "error", message: refusal.message }
    : classifyFailure(error, event);
}

export interface Read<T> {
  readonly data?: T;
  readonly failure?: Failure;
  /** Nothing to show yet. */
  readonly loading: boolean;
  /** Reading again while the last answer stays on screen. */
  readonly updating: boolean;
  readonly reload: () => void;
  /** Preview builds: put the answer a change would give on screen. */
  readonly set: (value: T) => void;
}

/**
 * Reads one answer while `enabled`, again whenever `key` changes or
 * `reload` is called. The last answer stays readable while the next one
 * loads; a failure keeps it too.
 */
export function useRead<T>(
  enabled: boolean,
  key: string,
  load: () => Promise<T>,
  event: string,
): Read<T> {
  const [data, setData] = useState<T>();
  const [failure, setFailure] = useState<Failure>();
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const loader = useRef(load);
  loader.current = load;
  useEffect(() => {
    if (!enabled) {
      setData(undefined);
      setFailure(undefined);
      setBusy(false);
      return;
    }
    let active = true;
    setBusy(true);
    setFailure(undefined);
    loader
      .current()
      .then((answer) => {
        if (!active) return;
        setData(answer);
        setBusy(false);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setFailure(classifyRead(error, event));
        setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [enabled, key, attempt, event]);
  const reload = useCallback(() => setAttempt((value) => value + 1), []);
  return {
    ...(data === undefined ? {} : { data }),
    ...(failure ? { failure } : {}),
    loading: enabled && busy && data === undefined,
    updating: busy && data !== undefined,
    reload,
    set: setData,
  };
}

/**
 * A write whose refusal ("the event moved", a rule in Duna's words) is not a
 * dead end: the confirmation closes, the words show in the sheet and the
 * review is read again. Anything else is thrown to the confirmation, which
 * shows offline, permission and failure-with-reference itself.
 */
export function useRefusable() {
  const refused = useRef(false);
  const [notice, setNotice] = useState<string>();
  return {
    notice,
    clear: () => setNotice(undefined),
    attempt: async (run: () => Promise<void>, onRefusal?: () => void) => {
      refused.current = false;
      setNotice(undefined);
      try {
        await run();
      } catch (error) {
        const refusal = refusalOf(error);
        if (!refusal) throw error;
        refused.current = true;
        setNotice(refusal.conflict ? COPY.moved : refusal.message);
        onRefusal?.();
      }
    },
    /** Call from `onDone`: false when the write was refused. */
    succeeded: () => {
      const ok = !refused.current;
      refused.current = false;
      return ok;
    },
  };
}

/** The sheet every control opens: a heading, Close at the top right, a scroll. */
export function EventSheet({
  visible,
  title,
  onClose,
  testID,
  children,
}: {
  readonly visible: boolean;
  readonly title: string;
  readonly onClose: () => void;
  readonly testID: string;
  readonly children: ReactNode;
}) {
  const { tokens } = useTheme();
  return (
    <AdaptiveSheet
      accessibilityLabel={title}
      kind="dialog"
      onClose={onClose}
      testID={testID}
      visible={visible}
    >
      <View style={[styles.head, { paddingHorizontal: tokens.space["4"] }]}>
        <Text
          accessibilityRole="header"
          style={styles.grow}
          variant="phone-heading"
        >
          {title}
        </Text>
        <IconButton
          icon="close"
          label="Close"
          onPress={onClose}
          testID={`${testID}-close`}
        />
      </View>
      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: tokens.space["4"],
          paddingBottom: tokens.space["6"],
          gap: tokens.space["4"],
        }}
        keyboardShouldPersistTaps="handled"
      >
        {children}
      </ScrollView>
    </AdaptiveSheet>
  );
}

/**
 * The states of a read: a skeleton first, the answer when there is one (with
 * "Updating" above it while it is read again), and offline, permission
 * denied or failed-with-reference with a way on.
 */
export function ReadStates<T>({
  read,
  label,
  what,
  preview,
  children,
}: {
  readonly read: Read<T>;
  /** "Checking what blocks finishing". */
  readonly label: string;
  /** For permission denied: "this event's prize awards". */
  readonly what: string;
  readonly preview: boolean;
  readonly children: (data: T) => ReactNode;
}) {
  const failure = read.failure;
  const denied = failure?.kind === "denied";
  return (
    <>
      {preview ? <Notice title={COPY.preview} tone="info" /> : null}
      {read.loading ? (
        <LoadingState count={3} label={label} loading skeleton="row" />
      ) : null}
      {read.updating ? <UpdatingLine label={label} /> : null}
      {denied ? (
        <PermissionDeniedState
          compact
          what={what}
          who={COPY.states.deniedWho}
        />
      ) : failure ? (
        <ErrorState
          compact
          onRetry={read.reload}
          reference={failure.reference}
          text={
            failure.kind === "offline"
              ? COPY.states.offline
              : (failure.message ?? COPY.states.failed)
          }
          title={
            failure.kind === "offline" ? "No connection" : "That didn't load"
          }
        />
      ) : null}
      {read.data !== undefined && !denied ? children(read.data) : null}
    </>
  );
}

/** A small heading inside a sheet. */
export function Label({ children }: { readonly children: string }) {
  return (
    <Text accessibilityRole="header" variant="phone-meta" weight={600}>
      {children}
    </Text>
  );
}

/** Lines of words, each with a small mark, under an optional heading. */
export function Lines({
  title,
  lines,
  icon = "chevron-right",
  tone = "text-2",
  testID,
}: {
  readonly title?: string;
  readonly lines: readonly string[];
  readonly icon?: GlyphName;
  readonly tone?: NativeColorRole;
  readonly testID?: string;
}) {
  const { tokens } = useTheme();
  if (lines.length === 0) return null;
  return (
    <View style={{ gap: tokens.space["2"] }} testID={testID}>
      {title ? <Label>{title}</Label> : null}
      {lines.map((line, index) => (
        <View key={`${index}:${line}`} style={styles.line}>
          <View style={styles.mark}>
            <Icon name={icon} size="inline" tone={tone} />
          </View>
          <Text style={styles.grow} variant="phone-body">
            {line}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** A quiet panel that groups one thing (a division, an award, a match). */
export function Panel({
  children,
  testID,
}: {
  readonly children: ReactNode;
  readonly testID?: string;
}) {
  const { colors, tokens } = useTheme();
  return (
    <View
      style={{
        gap: tokens.space["2"],
        padding: tokens.space["4"],
        borderRadius: tokens.radius.lg,
        backgroundColor: colors["surface-subtle"],
      }}
      testID={testID}
    >
      {children}
    </View>
  );
}

/** A label on the left, a figure or a few words on the right. Wraps. */
export function Pair({
  label,
  value,
  figure = false,
}: {
  readonly label: string;
  readonly value: string;
  /** Money and counts are drawn in tabular figures. */
  readonly figure?: boolean;
}) {
  return (
    <View
      accessibilityLabel={`${label}: ${value}`}
      accessible
      style={styles.pair}
    >
      <Text style={styles.pairLabel} tone="text-2" variant="phone-body">
        {label}
      </Text>
      <Text
        family={figure ? "mono" : "ui"}
        tabular={figure}
        variant="phone-body"
        weight={600}
      >
        {value}
      </Text>
    </View>
  );
}

/** A row that opens something: at least 48 pt tall, the whole row presses. */
export function PressRow({
  title,
  text,
  mark,
  icon,
  onPress,
  label,
  testID,
}: {
  readonly title: string;
  readonly text?: string;
  /** A short note under the text ("Corrected 10:32 AM"). */
  readonly mark?: string;
  readonly icon?: GlyphName;
  readonly onPress: () => void;
  readonly label?: string;
  readonly testID: string;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  return (
    <Pressable
      accessibilityLabel={
        label ?? [title, text, mark].filter(Boolean).join(". ")
      }
      accessibilityRole="button"
      onPress={() => {
        haptics.selection();
        onPress();
      }}
      style={({ pressed }) => [
        styles.pressRow,
        {
          gap: tokens.space["3"],
          paddingHorizontal: tokens.space["4"],
          paddingVertical: tokens.space["3"],
          borderRadius: tokens.radius.lg,
          borderColor: colors.line,
          backgroundColor: colors.surface,
        },
        pressed ? PRESSED : null,
      ]}
      testID={testID}
    >
      {icon ? <Icon name={icon} size="control" tone="text-2" /> : null}
      <View style={[styles.grow, { gap: 2 }]}>
        <Text variant="phone-body" weight={600}>
          {title}
        </Text>
        {text ? (
          <Text tone="text-2" variant="phone-meta">
            {text}
          </Text>
        ) : null}
        {mark ? (
          <Text tone="warning" variant="phone-meta" weight={600}>
            {mark}
          </Text>
        ) : null}
      </View>
      <Icon name="chevron-right" size="inline" tone="text-2" />
    </Pressable>
  );
}

/** An explicit yes or no a person sets before a verb is offered. */
export function SwitchRow({
  label,
  value,
  onChange,
  testID,
}: {
  readonly label: string;
  readonly value: boolean;
  readonly onChange: (value: boolean) => void;
  readonly testID: string;
}) {
  const { tokens } = useTheme();
  return (
    <View style={[styles.switchRow, { gap: tokens.space["3"] }]}>
      <Text style={styles.grow} variant="phone-body">
        {label}
      </Text>
      <Switch
        accessibilityLabel={label}
        onValueChange={onChange}
        testID={testID}
        value={value}
      />
    </View>
  );
}

/** A short free-text answer with suggestions ("How was it paid?"). */
export function WordsField({
  label,
  placeholder,
  value,
  onChange,
  suggestions = [],
  maxLength = 280,
  testID,
}: {
  readonly label: string;
  readonly placeholder: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly suggestions?: readonly string[];
  readonly maxLength?: number;
  readonly testID: string;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  return (
    <View style={{ gap: tokens.space["2"] }}>
      <Label>{label}</Label>
      <DunaTextInput
        accessibilityLabel={label}
        maxLength={maxLength}
        onChangeText={onChange}
        placeholder={placeholder}
        style={{
          borderRadius: tokens.radius.lg,
          paddingHorizontal: tokens.space["3"],
        }}
        testID={testID}
        value={value}
      />
      {suggestions.length ? (
        <View style={[styles.chips, { gap: tokens.space["2"] }]}>
          {suggestions.map((suggestion) => (
            <Pressable
              accessibilityLabel={suggestion}
              accessibilityRole="button"
              key={suggestion}
              onPress={() => {
                haptics.selection();
                onChange(suggestion);
              }}
              style={({ pressed }) => [
                styles.chip,
                {
                  borderRadius: tokens.radius.pill,
                  borderColor: colors.line,
                },
                pressed ? PRESSED : null,
              ]}
              testID={`${testID}-${suggestion.toLowerCase().replace(/\W+/g, "-")}`}
            >
              <Text tone="text-2" variant="phone-meta">
                {suggestion}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** A text link inside a sheet ("Choose another match"). */
export function LinkButton({
  label,
  onPress,
  testID,
}: {
  readonly label: string;
  readonly onPress: () => void;
  readonly testID: string;
}) {
  const haptics = useHaptics();
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      onPress={() => {
        haptics.selection();
        onPress();
      }}
      style={({ pressed }) => [styles.link, pressed ? PRESSED : null]}
      testID={testID}
    >
      <Text tone="link" variant="phone-meta" weight={600}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  head: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 8,
  },
  grow: { flexGrow: 1, flexShrink: 1, flexBasis: 0 },
  line: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  mark: { paddingTop: 3 },
  pair: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "baseline",
    justifyContent: "space-between",
    columnGap: 12,
    rowGap: 2,
  },
  pairLabel: { flexGrow: 1, flexShrink: 1, minWidth: 120 },
  pressRow: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 56,
    borderWidth: 1,
  },
  switchRow: { flexDirection: "row", alignItems: "center", minHeight: 48 },
  chips: { flexDirection: "row", flexWrap: "wrap" },
  chip: {
    justifyContent: "center",
    minHeight: 48,
    paddingHorizontal: 14,
    borderWidth: 1,
  },
  link: { justifyContent: "center", minHeight: 48, alignSelf: "flex-start" },
});
