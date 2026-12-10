/**
 * Instagram's app glyph on native, drawn from the one shared asset
 * (`packages/ui/src/brand/instagram-glyph.ts`; the web twin is
 * `tideline/identity/instagram-glyph.tsx`). The only third-party colour logo
 * in Duna: never recoloured, stretched or animated. It pads itself by its
 * clear space (half its size) unless `clearSpace={false}` sits it in a
 * field that already gives that room.
 */
import { useId } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";
import Svg, { Defs, Path, RadialGradient, Stop } from "react-native-svg";
import {
  INSTAGRAM_GLYPH_CLEAR_SPACE,
  INSTAGRAM_GLYPH_GRADIENTS,
  INSTAGRAM_GLYPH_PATH,
  INSTAGRAM_GLYPH_VIEWBOX,
} from "../../brand/instagram-glyph";

export interface InstagramGlyphProps {
  /** Rendered size, pt; 20 or more. */
  readonly size?: number;
  /** Pads the glyph by its clear space. Default on. */
  readonly clearSpace?: boolean;
  /** Names it when it stands alone; decorative beside the word "Instagram". */
  readonly accessibilityLabel?: string;
  readonly style?: StyleProp<ViewStyle>;
  readonly testID?: string;
}

export function InstagramGlyph({
  size = 24,
  clearSpace = true,
  accessibilityLabel,
  style,
  testID,
}: InstagramGlyphProps) {
  const id = `ig${useId().replaceAll(/[^a-zA-Z0-9]/g, "")}`;
  const px = Math.max(20, size);
  return (
    <View
      accessibilityElementsHidden={!accessibilityLabel}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole={accessibilityLabel ? "image" : undefined}
      accessible={Boolean(accessibilityLabel)}
      importantForAccessibility={
        accessibilityLabel ? "yes" : "no-hide-descendants"
      }
      style={[
        { padding: clearSpace ? px * INSTAGRAM_GLYPH_CLEAR_SPACE : 0 },
        style,
      ]}
      testID={testID}
    >
      <Svg
        height={px}
        viewBox={`0 0 ${INSTAGRAM_GLYPH_VIEWBOX} ${INSTAGRAM_GLYPH_VIEWBOX}`}
        width={px}
      >
        <Defs>
          {INSTAGRAM_GLYPH_GRADIENTS.map((gradient) => (
            <RadialGradient
              cx={gradient.cx}
              cy={gradient.cy}
              gradientUnits="userSpaceOnUse"
              id={`${id}-${gradient.id}`}
              key={gradient.id}
              r={gradient.r}
            >
              {gradient.stops.map((stop) => (
                <Stop
                  key={stop.offset}
                  offset={stop.offset}
                  stopColor={stop.color}
                  stopOpacity={stop.opacity}
                />
              ))}
            </RadialGradient>
          ))}
        </Defs>
        {INSTAGRAM_GLYPH_GRADIENTS.map((gradient) => (
          <Path
            d={INSTAGRAM_GLYPH_PATH}
            fill={`url(#${id}-${gradient.id})`}
            fillRule="evenodd"
            key={gradient.id}
          />
        ))}
      </Svg>
    </View>
  );
}
