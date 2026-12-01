/**
 * The Night court band and the glass that sits on it (P-LOOK): the look the
 * owner approved for Duna Live, for every tab root, hub and route of Pro.
 * One ground (the Tideline 5 Night court colours and lights), one kind of
 * pane (`Glass`), Tideline line icons, and the Dune action.
 *
 * - `Band`: the ground. Its content draws in the dark palette.
 * - `RootBand`: the top of a tab root: the top bar, the tab's one Jost title,
 *   a line, the preview notice and whatever the tab puts first, on glass.
 *   It sits first inside the root's scroll and runs to the top and side
 *   edges of the pane.
 * - `BandGlass`, `GlassIcon`, `GlassIconButton`, `GlassDoor`, `GlassButton`:
 *   the glass parts. They live here because glass is only ever drawn on this ground.
 */
import { useState, type ReactNode } from "react";
import {
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Svg, { Defs, RadialGradient, Rect, Stop } from "react-native-svg";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  BackControl,
  CloseControl,
  Glass,
  GlassGround,
  Icon,
  Rise,
  splitAlpha,
  Text,
  ThemeOverride,
  Title,
  useHaptics,
  useTheme,
  type GlassProps,
  type GlyphName,
} from "@duna/ui/native";
import { usePaneEdges } from "./ui";

const PRESSED: ViewStyle = { opacity: 0.82, transform: [{ scale: 0.98 }] };

/** The colour of the band's top edge: what a route's Back row is drawn on. */
export function useBandGround(): string {
  return useTheme().colors["sf-night-court-base"];
}

/**
 * The band's lights: low and to the sides, none on the top edge, so the top
 * of every band is the plain ground. The shell keeps a strip of that ground
 * behind the status bar (`TabRoot`), and the two meet with no seam.
 */
const LIGHTS = [
  ["a", 1.02, 0.92, 0.6, 0.74],
  ["b", -0.04, 1.08, 0.56, 0.62],
  ["c", 0.6, 1.2, 0.36, 0.46],
] as const;

export function Band({
  radius = "none",
  style,
  testID,
  children,
}: {
  /** `card` for a band that is a card in the page; `none` edge to edge. */
  readonly radius?: "none" | "card" | "panel";
  readonly style?: StyleProp<ViewStyle>;
  readonly testID?: string;
  readonly children: ReactNode;
}) {
  const { colors, tokens } = useTheme();
  // The lights are sized from the measured box: a percentage-sized SVG keeps
  // its first size when the band grows (content that loads).
  const [box, setBox] = useState<{ width: number; height: number } | null>(
    null,
  );
  return (
    <ThemeOverride theme="dark">
      <View
        onLayout={(event) => {
          const { width, height } = event.nativeEvent.layout;
          setBox((current) =>
            current && current.width === width && current.height === height
              ? current
              : { width, height },
          );
        }}
        style={[
          styles.clip,
          {
            backgroundColor: colors["sf-night-court-base"],
            borderRadius: radius === "none" ? 0 : tokens.radius[radius],
          },
          style,
        ]}
        testID={testID}
      >
        <Svg
          height={box?.height ?? "100%"}
          pointerEvents="none"
          preserveAspectRatio="none"
          style={StyleSheet.absoluteFill}
          viewBox="0 0 100 100"
          width={box?.width ?? "100%"}
        >
          <Defs>
            {LIGHTS.map(([stop]) => {
              const { color, opacity } = splitAlpha(
                colors[`sf-night-court-${stop}`],
              );
              return (
                <RadialGradient
                  cx="50%"
                  cy="50%"
                  id={`pro-band-${stop}`}
                  key={stop}
                  r="50%"
                >
                  <Stop offset="0" stopColor={color} stopOpacity={opacity} />
                  <Stop offset="0.7" stopColor={color} stopOpacity={0} />
                </RadialGradient>
              );
            })}
          </Defs>
          {LIGHTS.map(([stop, cx, cy, rx, ry]) => (
            <Rect
              fill={`url(#pro-band-${stop})`}
              height={ry * 200}
              key={stop}
              width={rx * 200}
              x={(cx - rx) * 100}
              y={(cy - ry) * 100}
            />
          ))}
        </Svg>
        <GlassGround>{children}</GlassGround>
      </View>
    </ThemeOverride>
  );
}

/**
 * A glass pane on the band. Screens draw glass through this, never `Glass`
 * directly, so glass is only ever placed where a band is (off one it is the
 * solid fill and warns in development: see `Glass`).
 */
export function BandGlass(props: GlassProps) {
  return <Glass {...props} />;
}

/** A band's one Jost title, the line under it and the action beside it. */
export function BandHead({
  title,
  line,
  trailing,
}: {
  readonly title: string;
  readonly line?: string;
  readonly trailing?: ReactNode;
}) {
  const { colors, tokens } = useTheme();
  // At accessibility text sizes the action goes under the title, so the
  // title keeps the full width and never breaks inside a word.
  const stacked = useWindowDimensions().fontScale >= 1.5;
  return (
    <Rise>
      <View
        style={[
          stacked ? styles.headStacked : styles.head,
          { gap: tokens.space["3"] },
        ]}
      >
        <View
          style={[stacked ? null : styles.flex, { gap: tokens.space["1"] }]}
        >
          <Title style={{ color: colors["on-sf"] }}>{title}</Title>
          {line ? (
            <Text style={{ color: colors["on-sf-muted"] }} variant="phone-meta">
              {line}
            </Text>
          ) : null}
        </View>
        {trailing}
      </View>
    </Rise>
  );
}

/**
 * The band at the top of a tab root. The root's scroll pads its content from
 * the pane's safe edges (`usePaneEdges` plus the gutter); the band takes that
 * padding back so it runs edge to edge, and keeps the same padding inside.
 * A strip of the band's ground above it covers the pull-to-refresh gap.
 */
export function RootBand({
  title,
  line,
  top,
  trailing,
  notice,
  testID,
  children,
}: {
  readonly title: string;
  /** One line under the title. */
  readonly line?: string;
  /** Above the title: the top bar. */
  readonly top?: ReactNode;
  /** Beside the title: the tab's one action. */
  readonly trailing?: ReactNode;
  /** Under the title: the preview notice. */
  readonly notice?: ReactNode;
  readonly testID?: string;
  readonly children?: ReactNode;
}) {
  const edges = usePaneEdges();
  const { tokens } = useTheme();
  const ground = useBandGround();
  const gutter = tokens.space["4"];
  return (
    <View
      style={{
        marginTop: -(edges.top + tokens.space["2"]),
        marginLeft: -(edges.left + gutter),
        marginRight: -(edges.right + gutter),
      }}
    >
      <View
        pointerEvents="none"
        style={[styles.overscroll, { backgroundColor: ground }]}
      />
      <Band
        style={{
          paddingTop: edges.top + tokens.space["2"],
          paddingLeft: edges.left + gutter,
          paddingRight: edges.right + gutter,
          paddingBottom: tokens.space["5"],
          gap: tokens.space["4"],
        }}
        testID={testID}
      >
        {top}
        <BandHead line={line} title={title} trailing={trailing} />
        {notice}
        {children}
      </Band>
    </View>
  );
}

/**
 * The top of a whole-window screen (Messages, Create, Get paid, check-in,
 * notes, Ask Duna): the band from the top of the window with the one close
 * (or, inside a flow, back) control, the screen's Jost title, a line, and
 * one action on the right.
 */
export function WindowBand({
  title,
  line,
  onClose,
  closeLabel,
  back,
  trailing,
  testID,
  closeTestID,
  backTestID,
  children,
}: {
  readonly title: string;
  readonly line?: string;
  /** Closes the window: on the left, or on the right beside a step's Back. */
  readonly onClose?: () => void;
  readonly closeLabel?: string;
  /** A step inside the window: Back to the named step, on the left. */
  readonly back?: { readonly to: string; readonly onPress: () => void };
  readonly trailing?: ReactNode;
  readonly testID?: string;
  readonly closeTestID?: string;
  readonly backTestID?: string;
  readonly children?: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const { colors, tokens } = useTheme();
  return (
    <Band
      style={{
        paddingTop: insets.top + tokens.space["1"],
        paddingLeft: insets.left + tokens.space["4"],
        paddingRight: insets.right + tokens.space["4"],
        paddingBottom: tokens.space["4"],
        gap: tokens.space["2"],
      }}
      testID={testID}
    >
      <View style={styles.windowTop}>
        {back ? (
          <BackControl
            onPress={back.onPress}
            testID={backTestID}
            to={back.to}
            tone="surface"
          />
        ) : onClose ? (
          <CloseControl
            label={closeLabel}
            onPress={onClose}
            testID={closeTestID}
            tone="surface"
          />
        ) : (
          <View />
        )}
        <View style={styles.windowRight}>
          {trailing}
          {back && onClose ? (
            <CloseControl
              label={closeLabel}
              onPress={onClose}
              testID={closeTestID}
              tone="surface"
            />
          ) : null}
        </View>
      </View>
      <View style={{ gap: tokens.space["1"] }}>
        <Title size={24} style={{ color: colors["on-sf"] }}>
          {title}
        </Title>
        {line ? (
          <Text style={{ color: colors["on-sf-muted"] }} variant="phone-meta">
            {line}
          </Text>
        ) : null}
      </View>
      {children}
    </Band>
  );
}

/** A Tideline line icon in a round glass disc: the one icon style on a band. */
export function GlassIcon({
  name,
  size = 40,
}: {
  readonly name: GlyphName;
  readonly size?: number;
}) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.disc,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: colors["glass-fill"],
          borderColor: colors["glass-edge"],
        },
      ]}
    >
      <Icon
        color={colors["on-sf"]}
        name={name}
        size={size >= 40 ? "control" : "inline"}
      />
    </View>
  );
}

/** A 44 pt round glass button on the band, with an optional unread count. */
export function GlassIconButton({
  icon,
  label,
  badge,
  onPress,
  children,
  testID,
}: {
  readonly icon?: GlyphName;
  readonly label: string;
  readonly badge?: number;
  readonly onPress: () => void;
  /** Custom content in place of the icon (the Crest for Ask Duna). */
  readonly children?: ReactNode;
  readonly testID?: string;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const count = badge && badge > 0 ? badge : 0;
  return (
    <Pressable
      accessibilityLabel={count ? `${label}, ${count} unread` : label}
      accessibilityRole="button"
      hitSlop={4}
      onPress={() => {
        haptics.selection();
        onPress();
      }}
      style={({ pressed }) => [
        styles.disc,
        styles.button,
        {
          backgroundColor: colors["glass-fill"],
          borderColor: colors["glass-edge"],
        },
        pressed ? PRESSED : null,
      ]}
      testID={testID}
    >
      {children ??
        (icon ? (
          <Icon color={colors["on-sf"]} name={icon} size="control" />
        ) : null)}
      {count ? (
        <View style={[styles.badge, { backgroundColor: tokens.brand.dune }]}>
          <Text
            maxFontSizeMultiplier={1.4}
            style={{ color: tokens.brand["night-court"] }}
            tabular
            variant="micro"
            weight={600}
          >
            {count > 99 ? "99+" : String(count)}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

/**
 * A button on the band: the Dune action (`primary`, one per band) or a
 * glass one. 48 pt, an optional Tideline icon, one light haptic.
 */
export function GlassButton({
  label,
  icon,
  primary = false,
  onPress,
  accessibilityHint,
  style,
  testID,
}: {
  readonly label: string;
  readonly icon?: GlyphName;
  readonly primary?: boolean;
  readonly onPress: () => void;
  readonly accessibilityHint?: string;
  readonly style?: StyleProp<ViewStyle>;
  readonly testID?: string;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const ink = primary ? tokens.brand["night-court"] : colors["on-sf"];
  return (
    <Pressable
      accessibilityHint={accessibilityHint}
      accessibilityLabel={label}
      accessibilityRole="button"
      onPress={() => {
        haptics.confirmed(primary ? 1 : 0);
        onPress();
      }}
      style={({ pressed }) => [
        styles.glassButton,
        {
          borderRadius: tokens.radius.pill,
          backgroundColor: primary ? tokens.brand.dune : colors["glass-fill"],
          borderColor: primary ? tokens.brand.dune : colors["glass-edge"],
        },
        style,
        pressed ? PRESSED : null,
      ]}
      testID={testID}
    >
      {icon ? <Icon color={ink} name={icon} size="inline" /> : null}
      <Text
        maxFontSizeMultiplier={1.5}
        numberOfLines={1}
        style={[styles.shrink, { color: ink }]}
        variant="phone-body"
        weight={600}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * A door on the band: a glass pane with a Tideline icon (or the Crest), the
 * destination's name, one line, and one live fact when there is one. A light
 * haptic on press; it rises in after `delay`.
 */
export function GlassDoor({
  icon,
  leading,
  title,
  line,
  fact,
  badge,
  selected = false,
  accessibilityLabel,
  onPress,
  delay = 0,
  testID,
}: {
  readonly icon?: GlyphName;
  /** In place of the icon: the Crest. */
  readonly leading?: ReactNode;
  readonly title: string;
  readonly line: string;
  /** One real fact ("3 unread"); nothing when there is none. */
  readonly fact?: string | null;
  readonly badge?: number;
  readonly selected?: boolean;
  readonly accessibilityLabel?: string;
  readonly onPress: () => void;
  readonly delay?: number;
  readonly testID?: string;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const count = badge && badge > 0 ? badge : 0;
  return (
    <Rise delay={delay}>
      <Pressable
        accessibilityHint={`Opens ${title}`}
        accessibilityLabel={
          accessibilityLabel ?? [title, line, fact].filter(Boolean).join(". ")
        }
        accessibilityRole="button"
        accessibilityState={{ selected }}
        onPress={() => {
          haptics.selection();
          onPress();
        }}
        style={({ pressed }) => (pressed ? PRESSED : null)}
        testID={testID}
      >
        <Glass
          style={[
            styles.door,
            {
              paddingVertical: tokens.space["4"],
              paddingHorizontal: tokens.space["4"],
              gap: tokens.space["3"],
            },
            selected ? { borderColor: tokens.brand.dune } : null,
          ]}
        >
          <View>
            {leading ?? (icon ? <GlassIcon name={icon} /> : null)}
            {count ? (
              <View
                style={[styles.badge, { backgroundColor: tokens.brand.dune }]}
              >
                <Text
                  maxFontSizeMultiplier={1.4}
                  style={{ color: tokens.brand["night-court"] }}
                  tabular
                  variant="micro"
                  weight={600}
                >
                  {count > 99 ? "99+" : String(count)}
                </Text>
              </View>
            ) : null}
          </View>
          <View style={[styles.flex, { gap: 2 }]}>
            <Text
              style={{ color: colors["on-sf"] }}
              variant="phone-body"
              weight={600}
            >
              {title}
            </Text>
            <Text style={{ color: colors["on-sf-muted"] }} variant="phone-meta">
              {line}
            </Text>
            {fact ? (
              <Text
                style={{ color: tokens.brand.dune, marginTop: 4 }}
                variant="phone-meta"
                weight={600}
              >
                {fact}
              </Text>
            ) : null}
          </View>
          <Icon
            color={colors["on-sf-muted"]}
            name="chevron-right"
            size="inline"
          />
        </Glass>
      </Pressable>
    </Rise>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  clip: { overflow: "hidden" },
  shrink: { flexShrink: 1 },
  head: { flexDirection: "row", alignItems: "flex-end" },
  headStacked: { alignItems: "flex-start" },
  windowRight: { flexDirection: "row", alignItems: "center", gap: 8 },
  windowTop: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  overscroll: {
    position: "absolute",
    left: 0,
    right: 0,
    top: -800,
    height: 800,
  },
  disc: {
    alignItems: "center",
    justifyContent: "center",
    borderWidth: StyleSheet.hairlineWidth,
  },
  button: { width: 44, height: 44, borderRadius: 22 },
  badge: {
    position: "absolute",
    top: -5,
    right: -7,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    alignItems: "center",
    justifyContent: "center",
  },
  glassButton: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 16,
    borderWidth: StyleSheet.hairlineWidth,
  },
  door: { flexDirection: "row", alignItems: "center" },
});
