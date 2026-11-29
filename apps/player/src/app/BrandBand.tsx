/**
 * A screen's top band on a dark or saturated brand ground (Night Court,
 * Tidewater) that runs up under the status bar (M-P7). The band draws its
 * content in the dark palette and, while it is what sits behind the status
 * bar, sets the status bar to light text in both appearances. When the band
 * stops being on top (another tab, a pushed detail, a whole-window route, a
 * side-by-side layout where the bar spans two grounds) it renders no status
 * bar of its own, so the shell's default comes back.
 *
 * The shell says whether a band may own the status bar through
 * `BandStatusBarContext` (`TabRoot` provides it per tab); new screens get the
 * right status bar by using this component.
 */
import { StatusBar } from "expo-status-bar";
import { createContext, useContext, type ReactNode } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";
import { ThemeOverride, useTheme } from "@duna/ui/native";
import type { RouteBand } from "./router";

/** True while this pane's top band is what the status bar sits over. */
export const BandStatusBarContext = createContext(false);

export function BrandBand({
  ground,
  statusBar = "light",
  style,
  testID,
  children,
}: {
  /** The band's fill: a dark or saturated brand ground. */
  readonly ground: string;
  /** Status bar text on this ground (light on every dark brand ground). */
  readonly statusBar?: "light" | "dark";
  readonly style?: StyleProp<ViewStyle>;
  readonly testID?: string;
  readonly children: ReactNode;
}) {
  const ownsStatusBar = useContext(BandStatusBarContext);
  return (
    <ThemeOverride theme="dark">
      {ownsStatusBar ? <StatusBar style={statusBar} /> : null}
      <View style={[{ backgroundColor: ground }, style]} testID={testID}>
        {children}
      </View>
    </ThemeOverride>
  );
}

/**
 * A band's fill (M-P8). Night Court lifts to the raised surface in dark
 * appearance (a Night Court band on a Night Court ground would vanish);
 * Tidewater is the same blue in both.
 */
export function useBandGround(band: RouteBand): string {
  const { colors, scheme, tokens } = useTheme();
  if (band === "tidewater") return tokens.ramp["tideblue-600"];
  return scheme === "dark"
    ? colors["surface-raised"]
    : tokens.brand["night-court"];
}
