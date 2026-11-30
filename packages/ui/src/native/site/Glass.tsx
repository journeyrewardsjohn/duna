import type { ReactNode } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";
import { devWarn } from "../dev";
import { ThemeOverride, useTheme } from "../theme/ThemeProvider";
import { useGlassGround } from "./Surface";

export type GlassVariant = "pane" | "frame" | "compact" | "pill";

/**
 * Neither app ships a blur module (no `expo-blur` in apps/player or apps/pro),
 * and this package may not add a native dependency, so native glass is the
 * solid form of the web's no-blur fallback. When an app adds a blur view,
 * this is the one place to use it.
 */
export const GLASS_BLUR_AVAILABLE = false;

export const GLASS_GROUND_WARNING =
  "Glass is not inside a dark Surface or a GlassGround (a washed photograph), so it renders a solid fill. Glass never goes on white.";

/** `#rrggbb` at an opacity, as `#rrggbbaa`. */
export function withAlpha(hex: string, opacity: number): string {
  const alpha = Math.round(Math.min(1, Math.max(0, opacity)) * 255)
    .toString(16)
    .padStart(2, "0");
  return `${hex.slice(0, 7)}${alpha}`;
}

export interface GlassProps {
  readonly variant?: GlassVariant;
  readonly style?: StyleProp<ViewStyle>;
  readonly testID?: string;
  readonly children?: ReactNode;
}

/**
 * Glass: a pane over a dark `Surface` or a washed photograph. On a glass
 * ground it is a translucent slate pane with a light edge (solid fallback,
 * no blur: see `GLASS_BLUR_AVAILABLE`); anywhere else it is a fully solid
 * slate fill and warns in development. Its content draws in the dark palette.
 */
export function Glass({
  variant = "pane",
  style,
  testID,
  children,
}: GlassProps) {
  const { colors, tokens } = useTheme();
  const grounded = useGlassGround();
  if (!grounded) devWarn(GLASS_GROUND_WARNING);
  const shape: ViewStyle =
    variant === "frame"
      ? { padding: tokens.space["2"], borderRadius: tokens.radius.panel }
      : variant === "compact"
        ? {
            paddingVertical: tokens.space["3"],
            paddingHorizontal: tokens.space["4"],
            borderRadius: tokens.radius.field,
          }
        : variant === "pill"
          ? {
              flexDirection: "row",
              flexWrap: "wrap",
              gap: 6,
              padding: 6,
              borderRadius: tokens.radius.panel,
              alignSelf: "flex-start",
            }
          : {
              paddingVertical: tokens.space["5"],
              paddingHorizontal: 22,
              borderRadius: tokens.radius.card,
            };
  return (
    <ThemeOverride theme="dark">
      <View
        style={[
          shape,
          grounded
            ? {
                backgroundColor: withAlpha(colors["glass-solid"], 0.62),
                borderWidth: 1,
                borderColor: colors["glass-edge"],
              }
            : { backgroundColor: colors["glass-solid"] },
          style,
        ]}
        testID={testID}
      >
        {children}
      </View>
    </ThemeOverride>
  );
}
