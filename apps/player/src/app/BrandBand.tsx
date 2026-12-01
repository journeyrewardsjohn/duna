/**
 * The Night court band and the glass that sits on it (M-LOOK): the look the
 * owner approved for Duna Live, for every root, hub and detail band of the
 * Player. One ground (the Tideline 5 Night court surface with its mesh), one
 * kind of pane (`Glass`), Tideline line icons, and the Dune action.
 *
 * `BrandBand` is the ground. It draws its content in the dark palette and,
 * while it is what sits behind the status bar, sets the status bar to light
 * text in both appearances (`BandStatusBarContext`, provided per tab by
 * `TabRoot`). When the band stops being on top it renders no status bar of
 * its own, so the shell's default comes back.
 *
 * A band under the shell's Back row is `flush`: its lights stay off the top
 * edge, so the row above (drawn on `useBandGround`) and the band are one
 * ground with no seam.
 *
 * The glass parts live here because glass is only ever drawn on this ground.
 */
import { StatusBar } from "expo-status-bar";
import { createContext, useContext, useState, type ReactNode } from "react";
import {
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Svg, { Defs, RadialGradient, Rect, Stop } from "react-native-svg";
import type { RouteBand } from "./router";
import {
  Glass,
  GlassGround,
  Icon,
  Rise,
  splitAlpha,
  Surface,
  Text,
  ThemeOverride,
  useHaptics,
  useTheme,
  type GlassProps,
  type GlyphName,
} from "@duna/ui/native";

/** True while this pane's top band is what the status bar sits over. */
export const BandStatusBarContext = createContext(false);

/** The colour of a band's top edge: what the shell draws Back on. */
export function useBandGround(band: RouteBand = "night-court"): string {
  return useTheme().colors[`sf-${band}-base`];
}

/** A flush band's lights: low and to the sides, none on the top edge. */
const FLUSH_LIGHTS = [
  ["a", 1.02, 0.92, 0.6, 0.74],
  ["b", -0.04, 1.08, 0.56, 0.62],
  ["c", 0.6, 1.2, 0.36, 0.46],
] as const;

function FlushSurface({
  style,
  testID,
  children,
}: {
  readonly style?: StyleProp<ViewStyle>;
  readonly testID?: string;
  readonly children: ReactNode;
}) {
  const { colors } = useTheme();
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
          { backgroundColor: colors["sf-night-court-base"] },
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
            {FLUSH_LIGHTS.map(([stop]) => {
              const { color, opacity } = splitAlpha(
                colors[`sf-night-court-${stop}`],
              );
              return (
                <RadialGradient
                  cx="50%"
                  cy="50%"
                  id={`band-flush-${stop}`}
                  key={stop}
                  r="50%"
                >
                  <Stop offset="0" stopColor={color} stopOpacity={opacity} />
                  <Stop offset="0.7" stopColor={color} stopOpacity={0} />
                </RadialGradient>
              );
            })}
          </Defs>
          {FLUSH_LIGHTS.map(([stop, cx, cy, rx, ry]) => (
            <Rect
              fill={`url(#band-flush-${stop})`}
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

export function BrandBand({
  flush = false,
  radius = "none",
  style,
  testID,
  children,
}: {
  /** Under the shell's Back row: no light on the top edge. */
  readonly flush?: boolean;
  /** `panel` for a band that is a card in the page; `none` edge to edge. */
  readonly radius?: "none" | "panel";
  readonly style?: StyleProp<ViewStyle>;
  readonly testID?: string;
  readonly children: ReactNode;
}) {
  const ownsStatusBar = useContext(BandStatusBarContext);
  const { colors, tokens } = useTheme();
  const bar = ownsStatusBar ? <StatusBar style="light" /> : null;
  // A band that is a card keeps a light edge, so it stays a card on the
  // dark ground.
  const edge =
    radius === "panel"
      ? {
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: colors["glass-edge"],
        }
      : null;
  if (flush) {
    return (
      <FlushSurface
        style={[
          radius === "panel" ? { borderRadius: tokens.radius.panel } : null,
          edge,
          style,
        ]}
        testID={testID}
      >
        {bar}
        {children}
      </FlushSurface>
    );
  }
  return (
    <Surface
      radius={radius}
      style={[edge, style]}
      testID={testID}
      variant="night-court"
    >
      {bar}
      {children}
    </Surface>
  );
}

/** A glass pane on the band. Off a band it is the solid fill (see `Glass`). */
export function BandGlass(props: GlassProps) {
  return <Glass {...props} />;
}

const PRESSED: ViewStyle = { opacity: 0.82, transform: [{ scale: 0.98 }] };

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
  const { colors } = useTheme();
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
        <View style={[styles.badge, { backgroundColor: colors.action }]}>
          <Text
            maxFontSizeMultiplier={1.4}
            style={{ color: colors["on-action"] }}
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
 * A door on the band: a glass pane with a Tideline icon (or the person),
 * the destination's name, one line, and one live fact when there is one.
 * A light haptic on press; it rises in after `delay`.
 */
export function GlassDoor({
  icon,
  leading,
  title,
  line,
  fact,
  badge,
  selected = false,
  stacked = false,
  accessibilityLabel,
  onPress,
  delay = 0,
  testID,
}: {
  readonly icon?: GlyphName;
  /** In place of the icon: the person's avatar, the Crest. */
  readonly leading?: ReactNode;
  readonly title: string;
  readonly line: string;
  /** One real fact ("Next: Thursday practice"); nothing when there is none. */
  readonly fact?: string | null;
  readonly badge?: number;
  readonly selected?: boolean;
  /** One door per row with the icon beside the words (large text). */
  readonly stacked?: boolean;
  readonly accessibilityLabel?: string;
  readonly onPress: () => void;
  readonly delay?: number;
  readonly testID?: string;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const count = badge && badge > 0 ? badge : 0;
  const mark = (
    <View>
      {leading ?? (icon ? <GlassIcon name={icon} /> : null)}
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
    </View>
  );
  const words = (
    <View style={[stacked ? styles.flex : null, { gap: 2 }]}>
      <Text
        style={{ color: colors["on-sf"] }}
        variant="phone-body"
        weight={600}
      >
        {title}
      </Text>
      <Text
        numberOfLines={3}
        style={{ color: colors["on-sf-muted"] }}
        variant="phone-meta"
      >
        {line}
      </Text>
      {fact ? (
        <Text
          numberOfLines={2}
          style={{ color: tokens.brand.dune, marginTop: 4 }}
          variant="phone-meta"
          weight={600}
        >
          {fact}
        </Text>
      ) : null}
    </View>
  );
  return (
    <Rise delay={delay} style={styles.grow}>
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
        style={({ pressed }) => [styles.grow, pressed ? PRESSED : null]}
        testID={testID}
      >
        <Glass
          style={[
            styles.door,
            stacked ? styles.doorStacked : styles.doorGrid,
            {
              padding: tokens.space["4"],
              gap: tokens.space["3"],
            },
            selected ? { borderColor: tokens.brand.dune } : null,
          ]}
        >
          {stacked ? (
            <>
              {mark}
              {words}
              <Icon
                color={colors["on-sf-muted"]}
                name="chevron-right"
                size="inline"
              />
            </>
          ) : (
            <>
              <View style={styles.doorTop}>
                {mark}
                <Icon
                  color={colors["on-sf-muted"]}
                  name="chevron-right"
                  size="inline"
                />
              </View>
              {words}
            </>
          )}
        </Glass>
      </Pressable>
    </Rise>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  clip: { overflow: "hidden" },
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
  grow: { flexGrow: 1 },
  door: { flexGrow: 1 },
  doorGrid: { minHeight: 132, justifyContent: "space-between" },
  doorStacked: { flexDirection: "row", alignItems: "center" },
  doorTop: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
  },
});
