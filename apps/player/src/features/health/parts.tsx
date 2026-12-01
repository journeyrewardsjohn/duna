/**
 * Health's small parts (M-HEALTH): the Back row a Health screen draws on its
 * own surface, the readiness ring, the small trend line, the chart with a
 * usual-range band, the one-to-five scale, the check row, the sheet frame
 * and the notice. Every press has a pressed state and a haptic; every chart
 * says in words what it shows; all motion runs under the watchdog and
 * becomes a fade when motion is reduced.
 */
import { StatusBar } from "expo-status-bar";
import {
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Animated,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Svg, { Circle, Line, Path, Rect } from "react-native-svg";
import {
  AdaptiveSheet,
  Icon,
  runWithWatchdog,
  Text,
  Title,
  tokenEasing,
  useHaptics,
  useReducedMotion,
  useTheme,
  verbTiming,
  type GlyphName,
} from "@duna/ui/native";
import { RouteChromeContext } from "../../app/ShellContext";
import { HeaderButton } from "../messages/parts";
import {
  chartGeometry,
  chartSummary,
  periodView,
  shortDay,
  weekDay,
  type Against,
  type Period,
  type Series,
} from "./health-model";

const PRESSED: ViewStyle = { opacity: 0.72 };
const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const AnimatedPath = Animated.createAnimatedComponent(Path);

/**
 * Back (and one action) on the screen's own dark surface. Back is absent
 * side by side, where the pane has nothing to go back to. The status bar is
 * light while this surface is what it sits over.
 */
export function HealthTopRow({
  action,
}: {
  readonly action?: {
    readonly label: string;
    readonly icon: GlyphName;
    readonly onPress: () => void;
    readonly testID?: string;
  };
}) {
  const chrome = useContext(RouteChromeContext);
  const haptics = useHaptics();
  const { colors } = useTheme();
  return (
    <View style={styles.top}>
      {chrome.ownsStatusBar ? <StatusBar style="light" /> : null}
      {chrome.onBack ? (
        <Pressable
          accessibilityHint={`Returns to ${chrome.backLabel}`}
          accessibilityLabel={`Back to ${chrome.backLabel}`}
          accessibilityRole="button"
          hitSlop={8}
          onPress={chrome.onBack}
          style={({ pressed }) => [styles.back, pressed ? PRESSED : null]}
          testID="health-back"
        >
          <Icon color={colors["on-sf"]} name="chevron-left" size="control" />
          <Text
            maxFontSizeMultiplier={1.6}
            style={{ color: colors["on-sf"] }}
            variant="phone-body"
            weight={600}
          >
            {chrome.backLabel}
          </Text>
        </Pressable>
      ) : (
        <View />
      )}
      {action ? (
        <Pressable
          accessibilityLabel={action.label}
          accessibilityRole="button"
          hitSlop={8}
          onPress={() => {
            haptics.selection();
            action.onPress();
          }}
          style={({ pressed }) => [
            styles.topAction,
            {
              backgroundColor: colors["glass-fill"],
              borderColor: colors["glass-edge"],
            },
            pressed ? PRESSED : null,
          ]}
          testID={action.testID}
        >
          <Icon color={colors["on-sf"]} name={action.icon} size="inline" />
          <Text
            maxFontSizeMultiplier={1.4}
            style={{ color: colors["on-sf"] }}
            variant="phone-meta"
            weight={600}
          >
            {action.label}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/**
 * The readiness ring: a track and an arc that fills from the top to
 * `fraction` (0 to 1) on arrival and whenever the value changes. It is a
 * picture; whoever uses it gives the words (`accessibilityLabel` on the
 * parent). `dim` rests it for a number from an earlier day.
 */
export function ReadinessRing({
  fraction,
  size = 148,
  stroke = 10,
  dim = false,
  track,
  color,
  children,
}: {
  readonly fraction: number;
  readonly size?: number;
  readonly stroke?: number;
  readonly dim?: boolean;
  readonly track: string;
  readonly color: string;
  readonly children?: ReactNode;
}) {
  const reduceMotion = useReducedMotion();
  const clamped = Math.max(0, Math.min(1, fraction));
  const radius = (size - stroke) / 2;
  const length = 2 * Math.PI * radius;
  const progress = useRef(new Animated.Value(reduceMotion ? clamped : 0));
  useEffect(() => {
    const value = progress.current;
    if (reduceMotion) {
      value.setValue(clamped);
      return;
    }
    const timing = verbTiming("rise", false);
    return runWithWatchdog(
      Animated.timing(value, {
        toValue: clamped,
        duration: timing.duration + 300,
        delay: 120,
        easing: tokenEasing("rise"),
        useNativeDriver: false,
      }),
      {
        timeline: timing.duration + 420,
        settle: () => value.setValue(clamped),
      },
    );
  }, [clamped, reduceMotion]);
  const offset = progress.current.interpolate({
    inputRange: [0, 1],
    outputRange: [length, 0],
  });
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size }}
    >
      <Svg
        height={size}
        style={{ transform: [{ rotate: "-90deg" }], opacity: dim ? 0.55 : 1 }}
        width={size}
      >
        <Circle
          cx={size / 2}
          cy={size / 2}
          fill="none"
          r={radius}
          stroke={track}
          strokeWidth={stroke}
        />
        <AnimatedCircle
          cx={size / 2}
          cy={size / 2}
          fill="none"
          r={radius}
          stroke={color}
          strokeDasharray={`${length} ${length}`}
          strokeDashoffset={offset}
          strokeLinecap="butt"
          strokeWidth={stroke}
        />
      </Svg>
      <View style={[StyleSheet.absoluteFill, styles.center]}>{children}</View>
    </View>
  );
}

/**
 * A value that arrives: it shows the resting text for a beat, then the real
 * one, so `NumberRoll` turns its digits over once. Reduced motion: the real
 * value at once. Screen readers always get the real value from the caller.
 */
export function useArrival(value: string, resting: string): string {
  const reduceMotion = useReducedMotion();
  const [shown, setShown] = useState(reduceMotion ? value : resting);
  useEffect(() => {
    if (reduceMotion) {
      setShown(value);
      return;
    }
    const timer = setTimeout(() => setShown(value), 220);
    return () => clearTimeout(timer);
  }, [reduceMotion, value]);
  return shown;
}

/** Above, below or inside the player's usual: a small mark with the words. */
export function AgainstUsual({
  against,
  text,
}: {
  readonly against: Against;
  readonly text: string;
}) {
  const { colors } = useTheme();
  const ink = colors["text-2"];
  return (
    <View style={styles.against}>
      <Svg
        accessibilityElementsHidden
        height={14}
        importantForAccessibility="no-hide-descendants"
        style={styles.againstMark}
        viewBox="0 0 14 14"
        width={14}
      >
        {against === "above" ? (
          <Path
            d="M7 11.5V3M3.5 6.5 7 3l3.5 3.5"
            fill="none"
            stroke={ink}
            strokeWidth={1.75}
          />
        ) : against === "below" ? (
          <Path
            d="M7 2.5V11M3.5 7.5 7 11l3.5-3.5"
            fill="none"
            stroke={ink}
            strokeWidth={1.75}
          />
        ) : against === "within" ? (
          <Path d="M2.5 7h9" fill="none" stroke={ink} strokeWidth={1.75} />
        ) : (
          <Circle
            cx={7}
            cy={7}
            fill="none"
            r={3.5}
            stroke={ink}
            strokeWidth={1.5}
          />
        )}
      </Svg>
      <Text style={styles.flex} tone="text-2" variant="phone-meta" weight={600}>
        {text}
      </Text>
    </View>
  );
}

/** The last seven values as a small line that draws itself once. */
export function Spark({
  values,
  width = 88,
  height = 36,
}: {
  readonly values: readonly number[];
  readonly width?: number;
  readonly height?: number;
}) {
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();
  const geometry = useMemo(
    () =>
      chartGeometry(
        { points: values.map((value) => ({ date: "", value })) },
        {},
        { width, height, inset: 5 },
      ),
    [height, values, width],
  );
  const drawn = useRef(new Animated.Value(reduceMotion ? 1 : 0));
  useEffect(() => {
    const value = drawn.current;
    if (reduceMotion) {
      value.setValue(1);
      return;
    }
    const timing = verbTiming("rise", false);
    value.setValue(0);
    return runWithWatchdog(
      Animated.timing(value, {
        toValue: 1,
        duration: timing.duration,
        delay: 200,
        easing: tokenEasing("rise"),
        useNativeDriver: false,
      }),
      { timeline: timing.duration + 200, settle: () => value.setValue(1) },
    );
  }, [geometry.path, reduceMotion]);
  if (values.length < 2) return <View style={{ width, height }} />;
  const last = geometry.dots[geometry.dots.length - 1]!;
  return (
    <Svg
      accessibilityElementsHidden
      height={height}
      importantForAccessibility="no-hide-descendants"
      width={width}
    >
      <AnimatedPath
        d={geometry.path}
        fill="none"
        opacity={drawn.current}
        stroke={colors["text-3"]}
        strokeLinejoin="round"
        strokeWidth={1.75}
      />
      <Circle cx={last.x} cy={last.y} fill={colors.text} r={3.5} />
    </Svg>
  );
}

const CHART_HEIGHT = 168;
const CHART_INSET = 14;

/**
 * One signal over a period: the line, the player's usual range as a band,
 * and a point for each day. Tap a day to read it. The whole chart is one
 * sentence for a screen reader, and the same sentence is printed under it.
 */
export function TrendChart({
  series,
  days,
  today,
}: {
  readonly series: Series;
  readonly days: Period;
  readonly today: string;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const reduceMotion = useReducedMotion();
  const [width, setWidth] = useState(0);
  const [selected, setSelected] = useState<number>();
  const view = useMemo(
    () => periodView(series, days, today),
    [days, series, today],
  );
  useEffect(() => setSelected(undefined), [days, series.metric]);
  const geometry = useMemo(
    () =>
      chartGeometry(
        view,
        { low: series.typicalLow, high: series.typicalHigh },
        { width: Math.max(width, 1), height: CHART_HEIGHT, inset: CHART_INSET },
      ),
    [series.typicalHigh, series.typicalLow, view, width],
  );
  const drawn = useRef(new Animated.Value(reduceMotion ? 1 : 0));
  useEffect(() => {
    const value = drawn.current;
    if (reduceMotion || !geometry.path) {
      value.setValue(1);
      return;
    }
    const timing = verbTiming("rise", false);
    value.setValue(0);
    return runWithWatchdog(
      Animated.timing(value, {
        toValue: 1,
        duration: timing.duration,
        easing: tokenEasing("rise"),
        useNativeDriver: false,
      }),
      { timeline: timing.duration, settle: () => value.setValue(1) },
    );
  }, [geometry.path, reduceMotion]);

  const summary = chartSummary(series, view, days);
  const point = selected === undefined ? undefined : view.points[selected];
  const dot = selected === undefined ? undefined : geometry.dots[selected];
  const count = view.points.length;
  const band = () =>
    count <= 1 ? width : (width - CHART_INSET * 2) / (count - 1);
  const outside = (index: number) => {
    const item = view.points[index]!;
    const low = item.typicalLow ?? series.typicalLow;
    const high = item.typicalHigh ?? series.typicalHigh;
    return Boolean(
      item.anomaly ||
      (low !== undefined && item.value < low) ||
      (high !== undefined && item.value > high),
    );
  };
  return (
    <View style={{ gap: tokens.space["2"] }}>
      <View style={styles.chartHead}>
        <Text accessibilityRole="header" variant="phone-heading">
          {series.title}
        </Text>
        {view.average !== undefined ? (
          <Text tabular tone="text-2" variant="phone-meta" weight={600}>
            {`Average ${series.format(view.average)}`}
          </Text>
        ) : null}
      </View>
      {count === 0 ? (
        <Text tone="text-2" variant="phone-body">
          {`No readings in the last ${days} days.`}
        </Text>
      ) : (
        <View
          accessibilityLabel={summary}
          accessibilityRole="image"
          accessible
          onLayout={(event: LayoutChangeEvent) =>
            setWidth(event.nativeEvent.layout.width)
          }
          style={{ height: CHART_HEIGHT }}
          testID={`health-chart-${series.metric}`}
        >
          {width > 0 ? (
            <Svg height={CHART_HEIGHT} width={width}>
              {geometry.band ? (
                <Rect
                  fill={colors["surface-sunken"]}
                  height={geometry.band.height}
                  rx={6}
                  width={width}
                  x={0}
                  y={geometry.band.y}
                />
              ) : null}
              {dot ? (
                <Line
                  stroke={colors["line-strong"]}
                  strokeWidth={1}
                  x1={dot.x}
                  x2={dot.x}
                  y1={0}
                  y2={CHART_HEIGHT}
                />
              ) : null}
              <AnimatedPath
                d={geometry.path}
                fill="none"
                opacity={drawn.current}
                stroke={colors.text}
                strokeLinejoin="round"
                strokeWidth={2}
              />
              {geometry.dots.map((item, index) =>
                count <= 31 || outside(index) || index === selected ? (
                  <Circle
                    cx={item.x}
                    cy={item.y}
                    fill={outside(index) ? colors.text : colors.surface}
                    key={index}
                    r={index === selected ? 6 : count > 31 ? 3 : 3.5}
                    stroke={colors.text}
                    strokeWidth={index === selected ? 2.5 : 1.5}
                  />
                ) : null,
              )}
              {geometry.dots.map((item, index) => (
                <Rect
                  fill="transparent"
                  height={CHART_HEIGHT}
                  key={`hit-${index}`}
                  onPress={() => {
                    haptics.selection();
                    setSelected(index === selected ? undefined : index);
                  }}
                  width={Math.max(8, band())}
                  x={item.x - Math.max(8, band()) / 2}
                  y={0}
                />
              ))}
            </Svg>
          ) : null}
        </View>
      )}
      {point ? (
        <Pressable
          accessibilityHint="Clears the selected day"
          accessibilityLabel={`${weekDay(point.date)}: ${series.format(point.value)}${outside(selected!) ? ", outside your usual range" : ""}`}
          accessibilityRole="button"
          onPress={() => setSelected(undefined)}
          style={({ pressed }) => [
            styles.selected,
            {
              backgroundColor: colors["surface-sunken"],
              borderRadius: tokens.radius.lg,
              padding: tokens.space["3"],
            },
            pressed ? PRESSED : null,
          ]}
        >
          <View style={styles.flex}>
            <Text tone="text-2" variant="phone-meta">
              {weekDay(point.date)}
            </Text>
            <Text tabular variant="phone-body" weight={600}>
              {`${series.format(point.value)}${outside(selected!) ? " · outside your usual range" : ""}`}
            </Text>
          </View>
          <Icon name="close" size="inline" tone="text-2" />
        </Pressable>
      ) : count > 0 ? (
        <View style={styles.axis}>
          <Text tone="text-3" variant="micro">
            {shortDay(view.points[0]!.date)}
          </Text>
          <Text tone="text-3" variant="micro">
            {count > 1 ? "Tap a day to read it" : ""}
          </Text>
          <Text tone="text-3" variant="micro">
            {shortDay(view.points[count - 1]!.date)}
          </Text>
        </View>
      ) : null}
      {series.typicalLow !== undefined && series.typicalHigh !== undefined ? (
        <View style={styles.legend}>
          <View
            style={[
              styles.legendSwatch,
              {
                backgroundColor: colors["surface-sunken"],
                borderColor: colors.line,
              },
            ]}
          />
          <Text style={styles.flex} tone="text-2" variant="phone-meta">
            {`Your usual range: ${series.format(series.typicalLow)} to ${series.format(series.typicalHigh)}. Filled points are days outside it.`}
          </Text>
        </View>
      ) : null}
      {view.short && count > 0 ? (
        <Text tone="text-2" variant="phone-meta">
          {`${count} ${count === 1 ? "day" : "days"} of readings in this period so far.`}
        </Text>
      ) : null}
      <Text tone="text-2" variant="phone-meta">
        {series.meaning}
      </Text>
    </View>
  );
}

/** 7 / 30 / 90 days. */
export function PeriodSwitch({
  value,
  options,
  onChange,
}: {
  readonly value: Period;
  readonly options: readonly Period[];
  readonly onChange: (period: Period) => void;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  return (
    <View
      accessibilityLabel="Period"
      accessibilityRole="tablist"
      style={[
        styles.switch,
        {
          backgroundColor: colors["surface-sunken"],
          borderRadius: tokens.radius.pill,
        },
      ]}
    >
      {options.map((option) => {
        const selected = option === value;
        return (
          <Pressable
            accessibilityLabel={`${option} days`}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            key={option}
            onPress={() => {
              if (selected) return;
              haptics.selection();
              onChange(option);
            }}
            style={({ pressed }) => [
              styles.switchOption,
              {
                borderRadius: tokens.radius.pill,
                backgroundColor: selected ? colors.surface : "transparent",
              },
              pressed && !selected ? PRESSED : null,
            ]}
            testID={`health-period-${option}`}
          >
            <Text
              maxFontSizeMultiplier={1.6}
              tabular
              tone={selected ? "text" : "text-2"}
              variant="phone-meta"
              weight={600}
            >
              {`${option} days`}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** One question, five taps. A radio group; each tap is a selection tick. */
export function Scale({
  label,
  low,
  high,
  value,
  onChange,
  testID,
}: {
  readonly label: string;
  readonly low: string;
  readonly high: string;
  readonly value: number | undefined;
  readonly onChange: (value: number) => void;
  readonly testID?: string;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  return (
    <View style={{ gap: tokens.space["2"] }}>
      <Text variant="phone-body" weight={600}>
        {label}
      </Text>
      <View
        accessibilityLabel={`${label}, 1 is ${low.toLowerCase()}, 5 is ${high.toLowerCase()}`}
        accessibilityRole="radiogroup"
        style={[styles.scale, { gap: tokens.space["2"] }]}
      >
        {[1, 2, 3, 4, 5].map((step) => {
          const selected = value === step;
          return (
            <Pressable
              accessibilityLabel={`${step}${step === 1 ? `, ${low}` : step === 5 ? `, ${high}` : ""}`}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              key={step}
              onPress={() => {
                haptics.selection();
                onChange(step);
              }}
              style={({ pressed }) => [
                styles.scaleCell,
                {
                  borderRadius: tokens.radius.lg,
                  backgroundColor: selected ? colors.action : colors.surface,
                  borderColor: selected ? colors.action : colors.line,
                },
                pressed ? PRESSED : null,
              ]}
              testID={testID ? `${testID}-${step}` : undefined}
            >
              <Text
                maxFontSizeMultiplier={1.6}
                style={{ color: selected ? colors["on-action"] : colors.text }}
                tabular
                variant="phone-heading"
              >
                {String(step)}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.ends}>
        <Text tone="text-2" variant="micro">
          {low}
        </Text>
        <Text tone="text-2" variant="micro">
          {high}
        </Text>
      </View>
    </View>
  );
}

/** A row that is chosen or not: a category, a view, a person. */
export function CheckRow({
  title,
  detail,
  checked,
  disabled = false,
  role = "checkbox",
  leading,
  onPress,
  testID,
}: {
  readonly title: string;
  readonly detail?: string;
  readonly checked: boolean;
  readonly disabled?: boolean;
  readonly role?: "checkbox" | "radio";
  readonly leading?: ReactNode;
  readonly onPress: () => void;
  readonly testID?: string;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  return (
    <Pressable
      accessibilityLabel={detail ? `${title}. ${detail}` : title}
      accessibilityRole={role}
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={() => {
        haptics.selection();
        onPress();
      }}
      style={({ pressed }) => [
        styles.checkRow,
        {
          gap: tokens.space["3"],
          padding: tokens.space["3"],
          borderRadius: tokens.radius.lg,
          backgroundColor: checked ? colors.selected : colors.surface,
          borderColor: checked ? colors.action : colors.line,
          opacity: disabled ? 0.45 : 1,
        },
        pressed ? PRESSED : null,
      ]}
      testID={testID}
    >
      {leading}
      <View style={[styles.flex, { gap: 2 }]}>
        <Text variant="phone-body" weight={600}>
          {title}
        </Text>
        {detail ? (
          <Text tone="text-2" variant="phone-meta">
            {detail}
          </Text>
        ) : null}
      </View>
      <View
        style={[
          styles.box,
          {
            borderRadius: role === "radio" ? 12 : 7,
            backgroundColor: checked ? colors.action : "transparent",
            borderColor: checked ? colors.action : colors["line-strong"],
          },
        ]}
      >
        {checked ? (
          <Icon color={colors["on-action"]} name="check" size="chip" />
        ) : null}
      </View>
    </Pressable>
  );
}

/**
 * A sheet with its name, a way out and a scroll: from the bottom on a phone,
 * centred on an iPad and the open Duo (`AdaptiveSheet`). Its one action
 * stays in reach under the scroll.
 */
export function HealthSheet({
  visible,
  onClose,
  eyebrow,
  title,
  children,
  footer,
  testID,
}: {
  readonly visible: boolean;
  readonly onClose: () => void;
  readonly eyebrow: string;
  /** The sheet's one Jost title. */
  readonly title: string;
  readonly children: ReactNode;
  /** Stays under the scroll: the sheet's one action. */
  readonly footer?: ReactNode;
  readonly testID?: string;
}) {
  const { colors, tokens } = useTheme();
  return (
    <AdaptiveSheet
      accessibilityLabel={title}
      kind="dialog"
      onClose={onClose}
      testID={testID}
      visible={visible}
    >
      <ScrollView
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={{
          padding: tokens.space["4"],
          gap: tokens.space["4"],
        }}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        style={styles.shrink}
      >
        <View style={styles.sheetTop}>
          <Text tone="text-2" variant="phone-meta" weight={600}>
            {eyebrow}
          </Text>
          <HeaderButton
            icon="close"
            label={`Close ${eyebrow.toLowerCase()}`}
            onPress={onClose}
            testID="health-sheet-close"
          />
        </View>
        <Title>{title}</Title>
        {children}
      </ScrollView>
      {footer ? (
        <View
          style={{
            padding: tokens.space["4"],
            gap: tokens.space["2"],
            borderTopWidth: StyleSheet.hairlineWidth,
            borderTopColor: colors.line,
          }}
        >
          {footer}
        </View>
      ) : null}
    </AdaptiveSheet>
  );
}

/** Something just happened, said once and politely; it can be dismissed. */
export function Notice({
  text,
  onDismiss,
}: {
  readonly text: string;
  readonly onDismiss: () => void;
}) {
  const { colors, tokens } = useTheme();
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[
        styles.notice,
        {
          gap: tokens.space["2"],
          padding: tokens.space["3"],
          borderRadius: tokens.radius.lg,
          backgroundColor: colors["positive-wash"],
        },
      ]}
      testID="health-notice"
    >
      <Icon name="check" size="inline" tone="positive" />
      <Text style={styles.flex} variant="phone-meta">
        {text}
      </Text>
      <Pressable
        accessibilityLabel="Dismiss"
        accessibilityRole="button"
        hitSlop={12}
        onPress={onDismiss}
        style={({ pressed }) => (pressed ? PRESSED : null)}
      >
        <Icon name="close" size="inline" tone="text-2" />
      </Pressable>
    </View>
  );
}

/** A white card on the reading ground, with the Tideline 5 card radius. */
export function Panel({
  children,
  style,
  testID,
}: {
  readonly children: ReactNode;
  readonly style?: StyleProp<ViewStyle>;
  readonly testID?: string;
}) {
  const { colors, tokens } = useTheme();
  return (
    <View
      style={[
        {
          backgroundColor: colors.surface,
          borderColor: colors.line,
          borderWidth: StyleSheet.hairlineWidth,
          borderRadius: tokens.radius.card,
          padding: tokens.space["4"],
          gap: tokens.space["3"],
        },
        style,
      ]}
      testID={testID}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  shrink: { flexShrink: 1 },
  flex: { flex: 1 },
  center: { alignItems: "center", justifyContent: "center" },
  top: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 44,
  },
  back: { flexDirection: "row", alignItems: "center", gap: 2, minHeight: 44 },
  topAction: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1,
  },
  against: { flexDirection: "row", alignItems: "flex-start", gap: 6 },
  againstMark: { marginTop: 2 },
  chartHead: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 8,
  },
  selected: { flexDirection: "row", alignItems: "center", gap: 12 },
  axis: { flexDirection: "row", justifyContent: "space-between" },
  legend: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  legendSwatch: {
    width: 16,
    height: 12,
    borderRadius: 3,
    borderWidth: StyleSheet.hairlineWidth,
    marginTop: 3,
  },
  switch: { flexDirection: "row", padding: 3, alignSelf: "flex-start" },
  switchOption: {
    minHeight: 40,
    paddingHorizontal: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  scale: { flexDirection: "row" },
  scaleCell: {
    flex: 1,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
  },
  ends: { flexDirection: "row", justifyContent: "space-between" },
  checkRow: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 56,
    borderWidth: 1,
  },
  box: {
    width: 24,
    height: 24,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  sheetTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  notice: { flexDirection: "row", alignItems: "center" },
});
