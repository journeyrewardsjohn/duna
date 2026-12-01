import { createContext, useContext, useState, type ReactNode } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import Svg, { Defs, RadialGradient, Rect, Stop } from "react-native-svg";
import { ThemeOverride, useTheme } from "../theme/ThemeProvider";
import type { NativeColorRole } from "../tokens";

/** The four Tideline 5 feature surfaces (docs/design/tideline-5.md). */
export type SurfaceVariant =
  "golden-hour" | "night-court" | "tide" | "first-light";

/** True for the surfaces `Glass` may sit on: the three dark ones. */
export function isGlassGround(variant: SurfaceVariant): boolean {
  return variant !== "first-light";
}

/** Where each stop's light sits, as fractions of the surface (cx, cy, rx, ry). */
export const SURFACE_STOPS: Record<
  SurfaceVariant,
  ReadonlyArray<
    readonly [
      stop: "a" | "b" | "c" | "d",
      cx: number,
      cy: number,
      rx: number,
      ry: number,
    ]
  >
> = {
  "golden-hour": [
    ["a", 0.92, 0.04, 0.58, 0.7],
    ["b", 0.62, 1, 0.46, 0.6],
    ["c", 0, 1, 0.6, 0.8],
    ["d", 0.2, 0, 0.5, 0.6],
  ],
  "night-court": [
    ["a", 0.92, 0, 0.52, 0.64],
    ["b", 0, 1, 0.54, 0.7],
    ["c", 0.76, 1.04, 0.34, 0.44],
    ["d", 0.3, 0.1, 0.4, 0.5],
  ],
  tide: [
    ["a", 0.96, 0.06, 0.56, 0.7],
    ["b", 0, 0, 0.5, 0.64],
    ["c", 0.16, 1.04, 0.44, 0.56],
    ["d", 0.88, 1, 0.36, 0.46],
  ],
  "first-light": [
    ["a", 1, 0, 0.6, 0.7],
    ["b", 0, 1, 0.56, 0.7],
  ],
};

const GlassGroundContext = createContext(false);

/** True inside a dark `Surface` or a washed photograph: where glass may sit. */
export function useGlassGround(): boolean {
  return useContext(GlassGroundContext);
}

/** Marks its children as sitting on a washed photograph, so `Glass` may sit there. */
export function GlassGround({ children }: { readonly children?: ReactNode }) {
  return (
    <GlassGroundContext.Provider value>{children}</GlassGroundContext.Provider>
  );
}

/** `#rrggbbaa` to its colour and opacity, for SVG stops. */
export function splitAlpha(hex: string): { color: string; opacity: number } {
  if (/^#[0-9a-f]{8}$/i.test(hex)) {
    return {
      color: hex.slice(0, 7),
      opacity:
        Math.round((Number.parseInt(hex.slice(7), 16) / 255) * 100) / 100,
    };
  }
  return { color: hex, opacity: 1 };
}

export interface SurfaceProps {
  readonly variant: SurfaceVariant;
  /** `panel` (28) by default; `none` for a band that runs edge to edge. */
  readonly radius?: "card" | "panel" | "none";
  readonly style?: StyleProp<ViewStyle>;
  readonly testID?: string;
  readonly children?: ReactNode;
}

/**
 * A Tideline 5 feature surface: the same four named grounds as the web, drawn
 * as soft radial lights over the base colour. The three dark ones set the
 * dark palette for what is on them (white text) and are where `Glass` may
 * sit. The film grain of the web surfaces is not drawn on native.
 */
export function Surface({
  variant,
  radius = "panel",
  style,
  testID,
  children,
}: SurfaceProps) {
  const { colors, tokens } = useTheme();
  const dark = isGlassGround(variant);
  const role = (suffix: string) => `sf-${variant}-${suffix}` as NativeColorRole;
  // The lights are sized from the measured box: a percentage-sized SVG keeps
  // its first size when the surface grows (a band whose content loads).
  const [box, setBox] = useState<{ width: number; height: number } | null>(
    null,
  );
  const body = (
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
        {
          overflow: "hidden",
          backgroundColor: colors[role("base")],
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
          {SURFACE_STOPS[variant].map(([stop]) => {
            const { color, opacity } = splitAlpha(colors[role(stop)]);
            return (
              <RadialGradient
                cx="50%"
                cy="50%"
                id={`sf-${variant}-${stop}`}
                key={stop}
                r="50%"
              >
                <Stop offset="0" stopColor={color} stopOpacity={opacity} />
                <Stop offset="0.7" stopColor={color} stopOpacity={0} />
              </RadialGradient>
            );
          })}
        </Defs>
        {SURFACE_STOPS[variant].map(([stop, cx, cy, rx, ry]) => (
          <Rect
            fill={`url(#sf-${variant}-${stop})`}
            height={ry * 200}
            key={stop}
            width={rx * 200}
            x={(cx - rx) * 100}
            y={(cy - ry) * 100}
          />
        ))}
      </Svg>
      <GlassGroundContext.Provider value={dark}>
        {children}
      </GlassGroundContext.Provider>
    </View>
  );
  return dark ? <ThemeOverride theme="dark">{body}</ThemeOverride> : body;
}
