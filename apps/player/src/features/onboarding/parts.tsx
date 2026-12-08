/**
 * The Duna Rating onboarding's parts, in Duna Live's language (Tideline 5):
 * the question as a plain header on the (always dark) ground, the answers on the
 * ground as white cards with a hairline (the chosen one wears a 2 pt ink
 * ring), one dark button per view, white fields and short notes. Every tap
 * gives a selection tick; every target is at least 48 pt (actions 56).
 */
import {
  Pressable,
  StyleSheet,
  Switch,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from "react-native";
import type { TextInputInstance } from "react-native";
import {
  BackControl,
  ButtonLoader,
  CrestSteps,
  Glass,
  Icon,
  Numerals,
  Surface,
  Text,
  Title,
  textStyleFor,
  useHaptics,
  useTheme,
  type GlyphName,
} from "@duna/ui/native";
import { ProBadge } from "@duna/ui/native/identity";
import { useLayout } from "@duna/ui/native/layout";
import { DunaTextInput } from "../score/duna-text";
import type { ReactNode, Ref } from "react";

const PRESSED: ViewStyle = { opacity: 0.8 };

/** The widest a question's column grows on a large window. */
const COLUMN_CAP = 600;

/**
 * How a question sits in the window:
 * - `column`: one centred column (iPhone, the closed Duo, a narrow iPad
 *   window);
 * - `split`: the question beside its answers (the open Duo, split at the
 *   fold so nothing straddles it; a wide iPad window);
 * - `tabletop`: the Duo propped half-open, the question on the top pane and
 *   the answers on the bottom one.
 */
export type FlowArrangement =
  | { readonly kind: "column"; readonly width: number }
  | {
      readonly kind: "split";
      readonly stageWidth: number;
      readonly gap: number;
    }
  | {
      readonly kind: "tabletop";
      readonly topHeight: number;
      readonly gap: number;
    };

export function useFlowArrangement(): FlowArrangement {
  const layout = useLayout();
  const { width } = layout.window;
  if (layout.mode === "tabletop" && layout.fold) {
    return {
      kind: "tabletop",
      topHeight: layout.fold.rect.y,
      gap: layout.fold.rect.height,
    };
  }
  if (layout.fold?.axis === "vertical" && layout.paneCount >= 2) {
    const start = layout.fold.rect.x;
    const gap = layout.fold.active ? layout.fold.rect.width : 0;
    return {
      kind: "split",
      stageWidth: layout.fold.active
        ? start
        : start + layout.fold.rect.width / 2,
      gap,
    };
  }
  if (layout.widthClass === "expanded" && width >= 2 * COLUMN_CAP) {
    return { kind: "split", stageWidth: Math.round(width * 0.42), gap: 0 };
  }
  return { kind: "column", width: Math.min(width, COLUMN_CAP) };
}

/** The flow's three phases, drawn by `CrestSteps` in the top row. */
export const FLOW_PHASES = ["You", "Your game", "Your rating"] as const;

/** Back, where you are (CrestSteps) and Skip, on the ground. */
export function FlowTopRow({
  phase,
  onBack,
  onSkip,
}: {
  /** The phase in progress; `undefined` hides the steps (intro, skip). */
  readonly phase?: number;
  readonly onBack?: () => void;
  readonly onSkip?: () => void;
}) {
  const { tokens } = useTheme();
  return (
    <View
      style={[
        styles.top,
        { paddingHorizontal: tokens.space["3"], gap: tokens.space["2"] },
      ]}
    >
      <View style={styles.topSide}>
        {onBack ? (
          <BackControl
            onPress={onBack}
            testID="rating-onboarding-back"
            to="Back"
          />
        ) : null}
      </View>
      {phase === undefined ? (
        <View />
      ) : (
        <CrestSteps
          current={phase}
          label="Duna Rating setup"
          steps={FLOW_PHASES}
          testID="rating-onboarding-steps"
        />
      )}
      <View style={[styles.topSide, styles.topEnd]}>
        {onSkip ? (
          <ActionButton
            kind="text"
            label="Skip"
            onPress={onSkip}
            testID="rating-onboarding-skip"
          />
        ) : null}
      </View>
    </View>
  );
}

/**
 * The question: the screen's own header, its one Jost title and its line on
 * the ground with nothing behind them. `accessory` sits beside the title
 * (Instagram's glyph); `children` sit under the line.
 */
export function HeroCard({
  title,
  lead,
  accessory,
  children,
}: {
  readonly title: string;
  readonly lead?: string;
  readonly accessory?: ReactNode;
  readonly children?: ReactNode;
}) {
  const { colors, tokens } = useTheme();
  return (
    <View style={{ gap: tokens.space["2"], paddingTop: tokens.space["2"] }}>
      <View style={[styles.row, { gap: tokens.space["3"] }]}>
        <Title
          nativeID="rating-onboarding-question"
          size={28}
          style={[styles.fill, { color: colors.text }]}
        >
          {title}
        </Title>
        {accessory}
      </View>
      {lead ? (
        <Text style={{ color: colors["text-2"] }} variant="phone-body">
          {lead}
        </Text>
      ) : null}
      {children}
    </View>
  );
}

/**
 * The Night court mesh hero, Duna Live's "Your next match" card, kept for a
 * rich moment (the starting rating, done) and never as a backdrop behind a
 * question: a small eyebrow, the screen's Jost title, a big figure, one
 * supporting line, a glass chip and the step's picture in a glass panel.
 */
export function MeshHero({
  eyebrow,
  title,
  figure,
  figureLabel,
  line,
  chip,
  pro = false,
  panel,
}: {
  readonly eyebrow?: string;
  readonly title: string;
  readonly figure?: string;
  readonly figureLabel?: string;
  readonly line?: string;
  readonly chip?: string;
  /** Shows the Pro badge in the chip. */
  readonly pro?: boolean;
  readonly panel?: ReactNode;
}) {
  const { colors, tokens } = useTheme();
  return (
    <Surface radius="panel" variant="night-court">
      <View style={{ padding: tokens.space["5"], gap: tokens.space["2"] }}>
        {eyebrow ? (
          <Text style={{ color: colors["on-sf-muted"] }} variant="phone-meta">
            {eyebrow}
          </Text>
        ) : null}
        <Title
          nativeID="rating-onboarding-question"
          size={26}
          style={{ color: colors["on-sf"] }}
        >
          {title}
        </Title>
        {figure ? (
          <Numerals
            accessibilityLabel={figureLabel}
            family="mono"
            style={{ color: colors["on-sf"], fontSize: 44, lineHeight: 52 }}
            variant="figure-xl"
            weight={600}
          >
            {figure}
          </Numerals>
        ) : null}
        {line ? (
          <Text style={{ color: colors["on-sf"] }} variant="phone-body">
            {line}
          </Text>
        ) : null}
        {chip ? (
          <Glass style={{ alignSelf: "flex-start" }} variant="compact">
            <View style={[styles.row, { gap: tokens.space["2"] }]}>
              {pro ? <ProBadge force size="sm" /> : null}
              <Text
                style={{ color: colors["on-sf"] }}
                variant="phone-meta"
                weight={600}
              >
                {chip}
              </Text>
            </View>
          </Glass>
        ) : null}
        {panel ? (
          <Glass style={{ marginTop: tokens.space["2"] }}>{panel}</Glass>
        ) : null}
      </View>
    </Surface>
  );
}

/** The view's buttons: `primary` is its one dark button. */
export function ActionButton({
  label,
  onPress,
  kind = "primary",
  icon,
  busy = false,
  disabled = false,
  testID,
}: {
  readonly label: string;
  readonly onPress: () => void;
  /** `primary` is the view's one filled button; `quiet` is outlined. */
  readonly kind?: "primary" | "quiet" | "text";
  readonly icon?: GlyphName;
  readonly busy?: boolean;
  readonly disabled?: boolean;
  readonly testID?: string;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const primary = kind === "primary";
  const ink = primary ? colors["on-action"] : colors.text;
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ busy, disabled: disabled || busy }}
      disabled={disabled || busy}
      hitSlop={4}
      onPress={() => {
        haptics.selection();
        onPress();
      }}
      style={({ pressed }) => [
        styles.action,
        {
          minHeight: primary ? 56 : 48,
          borderRadius: tokens.radius.pill,
          backgroundColor: primary
            ? disabled
              ? colors["action-disabled"]
              : colors.action
            : "transparent",
          borderColor: kind === "quiet" ? colors["line-strong"] : "transparent",
          paddingHorizontal: kind === "text" ? tokens.space["3"] : 24,
        },
        pressed ? PRESSED : null,
      ]}
      testID={testID}
    >
      {busy ? (
        <ButtonLoader color={ink} label={`${label}, working`} size={20} />
      ) : icon ? (
        <Icon color={ink} name={icon} size="control" />
      ) : null}
      <Text
        maxFontSizeMultiplier={2}
        style={{ color: ink }}
        variant="phone-body"
        weight={600}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/** A white card on the ground; `compact` for a row. */
export function Panel({
  children,
  compact = false,
  selected = false,
  style,
}: {
  readonly children: ReactNode;
  readonly compact?: boolean;
  readonly selected?: boolean;
  readonly style?: StyleProp<ViewStyle>;
}) {
  const { colors, tokens } = useTheme();
  return (
    <View
      style={[
        {
          borderWidth: selected ? 2 : StyleSheet.hairlineWidth,
          borderColor: selected ? colors.text : colors.line,
          backgroundColor: colors.surface,
          borderRadius: compact ? tokens.radius.field : tokens.radius.card,
          padding: compact ? tokens.space["3"] : tokens.space["4"],
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

/** An answer as a white card (radio or checkbox) with an ink tick when chosen. */
export function AnswerCard({
  title,
  text,
  icon,
  selected,
  onPress,
  role = "radio",
  compact = false,
  testID,
}: {
  readonly title: string;
  readonly text?: string;
  readonly icon?: GlyphName;
  readonly selected: boolean;
  readonly onPress: () => void;
  readonly role?: "radio" | "checkbox";
  readonly compact?: boolean;
  readonly testID?: string;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  return (
    <Pressable
      accessibilityHint={text}
      accessibilityLabel={title}
      accessibilityRole={role}
      accessibilityState={{ checked: selected }}
      onPress={() => {
        haptics.selection();
        onPress();
      }}
      style={({ pressed }) => [pressed ? PRESSED : null]}
      testID={testID}
    >
      <Panel compact={compact} selected={selected}>
        <View style={[styles.row, { gap: tokens.space["3"] }]}>
          {icon ? <IconDisc icon={icon} /> : null}
          <View style={[styles.fill, { gap: 2 }]}>
            <Text
              style={{ color: colors.text }}
              variant="phone-body"
              weight={600}
            >
              {title}
            </Text>
            {text ? (
              <Text style={{ color: colors["text-2"] }} variant="phone-meta">
                {text}
              </Text>
            ) : null}
          </View>
          <Tick selected={selected} />
        </View>
      </Panel>
    </Pressable>
  );
}

/** A yes / no answer as a row: its words and a switch on the action colour. */
export function SwitchRow({
  title,
  value,
  onChange,
  testID,
}: {
  readonly title: string;
  readonly value: boolean;
  readonly onChange: (value: boolean) => void;
  readonly testID?: string;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  return (
    <Panel compact>
      <View style={[styles.row, { gap: tokens.space["3"] }]}>
        <Text
          style={[styles.fill, { color: colors.text }]}
          variant="phone-body"
          weight={600}
        >
          {title}
        </Text>
        <Switch
          accessibilityLabel={title}
          onValueChange={(next) => {
            haptics.selection();
            onChange(next);
          }}
          testID={testID}
          trackColor={{ false: colors["line-strong"], true: colors.action }}
          value={value}
        />
      </View>
    </Panel>
  );
}

/** A glyph in a quiet disc: the leading mark of a row or tile. */
export function IconDisc({ icon }: { readonly icon: GlyphName }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.disc, { backgroundColor: colors["surface-sunken"] }]}>
      <Icon color={colors.text} name={icon} size="nav" />
    </View>
  );
}

/** The chosen answer's ink tick; an empty ring until then. */
export function Tick({ selected }: { readonly selected: boolean }) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.tick,
        {
          backgroundColor: selected ? colors.action : "transparent",
          borderColor: selected ? colors.action : colors["line-strong"],
        },
      ]}
    >
      {selected ? (
        <Icon color={colors["on-action"]} name="check" size="chip" />
      ) : null}
    </View>
  );
}

/** A pill that toggles (a tour, "Me"): ink when chosen, with its tick. */
export function ToggleChip({
  label,
  selected,
  onPress,
  accessibilityLabel,
  role = "checkbox",
}: {
  readonly label: string;
  readonly selected: boolean;
  readonly onPress: () => void;
  readonly accessibilityLabel?: string;
  readonly role?: "checkbox" | "radio";
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const ink = selected ? colors["on-action"] : colors.text;
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityRole={role}
      accessibilityState={{ checked: selected }}
      hitSlop={2}
      onPress={() => {
        haptics.selection();
        onPress();
      }}
      style={({ pressed }) => [
        styles.chip,
        {
          gap: tokens.space["1"],
          borderRadius: tokens.radius.pill,
          backgroundColor: selected ? colors.action : colors.surface,
          borderColor: selected ? colors.action : colors.line,
        },
        pressed ? PRESSED : null,
      ]}
    >
      {selected ? <Icon color={ink} name="check" size="chip" /> : null}
      <Text
        maxFontSizeMultiplier={1.8}
        style={{ color: ink }}
        variant="phone-body"
        weight={600}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/** A white field on the ground: its label, an optional leading mark, the input. */
export function Field({
  label,
  hideLabel = false,
  style,
  leading,
  multiline,
  inputRef,
  ...props
}: Omit<TextInputProps, "style"> & {
  readonly inputRef?: Ref<TextInputInstance>;
  readonly label: string;
  readonly hideLabel?: boolean;
  readonly style?: StyleProp<ViewStyle>;
  /** A glyph name, or a drawn mark (Instagram's glyph). */
  readonly leading?: GlyphName | ReactNode;
}) {
  const { colors, scheme, tokens } = useTheme();
  return (
    <View style={[{ gap: tokens.space["2"] }, style]}>
      {hideLabel ? null : (
        <Text
          style={{ color: colors["text-2"] }}
          variant="phone-meta"
          weight={600}
        >
          {label}
        </Text>
      )}
      <View
        style={[
          styles.field,
          {
            minHeight: multiline ? 112 : 56,
            borderRadius: tokens.radius.field,
            backgroundColor: colors.surface,
            borderColor: colors["border-control"],
            paddingHorizontal: tokens.space["4"],
            gap: tokens.space["2"],
          },
        ]}
      >
        {typeof leading === "string" ? (
          <Icon
            color={colors["text-2"]}
            name={leading as GlyphName}
            size="control"
          />
        ) : (
          leading
        )}
        <DunaTextInput
          accessibilityLabel={label}
          keyboardAppearance={scheme === "dark" ? "dark" : "light"}
          multiline={multiline}
          placeholderTextColor={colors["text-3"]}
          ref={inputRef}
          selectionColor={colors.text}
          style={[
            textStyleFor("phone-body", { color: colors.text }),
            styles.input,
            {
              paddingVertical: multiline ? tokens.space["3"] : 0,
              textAlignVertical: multiline ? "top" : "center",
            },
          ]}
          {...props}
        />
      </View>
    </View>
  );
}

/** A short line with a small icon: a note, a result, a warning. */
export function Note({
  icon = "info",
  children,
  tone = "muted",
  live = false,
}: {
  readonly icon?: GlyphName;
  readonly children: ReactNode;
  readonly tone?: "muted" | "strong";
  /** Announced when it appears (a lookup's answer, an error). */
  readonly live?: boolean;
}) {
  const { colors, tokens } = useTheme();
  const color = tone === "strong" ? colors.text : colors["text-2"];
  return (
    <View
      accessibilityLiveRegion={live ? "polite" : undefined}
      style={[styles.note, { gap: tokens.space["2"] }]}
    >
      <View style={styles.noteIcon}>
        <Icon color={color} name={icon} size="inline" />
      </View>
      <Text style={[styles.fill, { color }]} variant="phone-meta">
        {children}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  row: { flexDirection: "row", alignItems: "center" },
  top: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  topSide: { flex: 1, minWidth: 48, flexDirection: "row" },
  topEnd: { justifyContent: "flex-end" },
  action: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderWidth: 1,
  },
  disc: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  tick: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  chip: {
    flexDirection: "row",
    minHeight: 48,
    minWidth: 56,
    paddingHorizontal: 16,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: StyleSheet.hairlineWidth,
  },
  field: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
  },
  input: { flex: 1, minHeight: 48 },
  note: { flexDirection: "row", alignItems: "flex-start" },
  noteIcon: { paddingTop: 1 },
});
