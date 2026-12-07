/**
 * The Pro badge on native: the same shield as the web's `ProBadge`, from the
 * shared data in `tideline/identity/pro-badge-art.ts` (Night Court, a Dune
 * rim and the Duna Crest), drawn by `react-native-svg`. It draws only for a
 * Duna Rating at or above the Pro threshold and is one accessible element.
 */
import { isDunaRatingPro } from "@duna/core";
import { useId } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import Svg, {
  Defs,
  G as Group,
  LinearGradient,
  Path,
  Rect,
  Stop,
} from "react-native-svg";
import {
  PRO_BADGE_COLORS as C,
  PRO_BADGE_GEOMETRY as G,
  PRO_BADGE_RATIO,
  PRO_BADGE_SIZES,
  PRO_BADGE_VIEWBOX,
  PRO_BADGE_WORD,
  proBadgeLabel,
  usesMicroCrest,
  type ProBadgeSize,
} from "../../tideline/identity/pro-badge-art";
import { Text } from "../type/Text";

export interface ProBadgeProps {
  readonly rating?: number | null;
  /** Draw it without checking the rating (checked upstream). */
  readonly force?: boolean;
  readonly size?: ProBadgeSize;
  /** The word "Pro" beside the shield. Default true from `md` up. */
  readonly word?: boolean;
  readonly style?: StyleProp<ViewStyle>;
  readonly testID?: string;
}

export function ProBadgeShield({ height }: { readonly height: number }) {
  const id = `pro${useId().replaceAll(/[^a-zA-Z0-9]/g, "")}`;
  return (
    <Svg
      height={height}
      viewBox={PRO_BADGE_VIEWBOX}
      width={Math.round(height * PRO_BADGE_RATIO * 10) / 10}
    >
      <Defs>
        <LinearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <Stop offset="0" stopColor={C.shieldTop} />
          <Stop offset="1" stopColor={C.shieldBottom} />
        </LinearGradient>
      </Defs>
      <Path d={G.shield} fill={`url(#${id})`} />
      <Path d={G.sheen} fill={C.sheen} opacity={G.sheenOpacity} />
      <Path
        d={G.rim}
        fill="none"
        stroke={C.rim}
        strokeLinejoin="miter"
        strokeWidth={G.rimWidth}
      />
      <Group fill={C.crest} transform={G.crestTransform}>
        <Rect
          height={G.net.height}
          width={G.net.width}
          x={G.net.x}
          y={G.net.y}
        />
        {usesMicroCrest(height) ? (
          <Path d={G.microCrest} />
        ) : (
          G.crests.map((crest) => <Path d={crest} key={crest} />)
        )}
      </Group>
    </Svg>
  );
}

export function ProBadge({
  rating,
  force = false,
  size = "sm",
  word,
  style,
  testID,
}: ProBadgeProps) {
  if (!force && !isDunaRatingPro(rating)) return null;
  const height = PRO_BADGE_SIZES[size];
  const showWord = word ?? size !== "sm";
  return (
    <View
      accessibilityLabel={proBadgeLabel(rating)}
      accessibilityRole="image"
      accessible
      style={[styles.row, style]}
      testID={testID}
    >
      <ProBadgeShield height={height} />
      {showWord ? (
        <Text style={styles.word} variant="micro">
          {PRO_BADGE_WORD.toUpperCase()}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 4 },
  word: { letterSpacing: 0.96 },
});
