import type { TextProps as NativeTextProps } from "react-native";
import type { NativeColorRole, NativeTypeStyle } from "../tokens";
import { Text } from "./Text";
import type { FontWeight } from "./fonts";

export interface NumeralsProps extends Omit<NativeTextProps, "children"> {
  readonly children: string | number;
  /** A figure style. Default `figure` (32 / 36). */
  readonly variant?: NativeTypeStyle;
  /** Geist, the only family (the mono face was removed 2026-12-08). */
  readonly family?: "ui";
  readonly weight?: FontWeight;
  readonly tone?: NativeColorRole;
}

/**
 * Numbers: Geist 600, tabular figures, normal tracking; never Jost. Scores,
 * ratings, times, counts, prices, seeds and ranks.
 */
export function Numerals({
  children,
  variant = "figure",
  ...props
}: NumeralsProps) {
  return (
    <Text figure variant={variant} {...props}>
      {children}
    </Text>
  );
}
