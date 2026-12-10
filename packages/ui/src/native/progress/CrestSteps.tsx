/**
 * CrestSteps on native (Brand Book 2.0, section 8; the web twin is
 * `packages/ui/src/tideline/progress/crest-steps.tsx`, and both read
 * `crestStepsModel`): a short flow's progress drawn as the Crest, one crest
 * per step filling from the net outward. Done crests are inked, the step in
 * progress is Dune, the rest a ghost. A crest grows out of the net (Rise,
 * `grow` from its flat edge) whenever its state changes. A progressbar for
 * VoiceOver: "Step 2 of 3: Your game".
 */
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";
import { CRESTS, MARK_VIEWBOX, NET } from "../../brand/geometry";
import {
  crestStepsModel,
  type CrestStepState,
} from "../../tideline/progress/crest-steps-core";
import { Rise } from "../motion/Rise";
import { withAlpha } from "../site/Glass";
import { useTheme } from "../theme/ThemeProvider";
import { Text } from "../type/Text";

export interface CrestStepsProps {
  /** The phases, in order: one to three short names. */
  readonly steps: readonly string[];
  /** The index of the step in progress; `steps.length` when all are done. */
  readonly current: number;
  /** Names the flow for VoiceOver ("Duna Rating setup"). */
  readonly label: string;
  /** Mark height, pt: 20 beside text (default), 24 at most. */
  readonly size?: 16 | 20 | 24;
  /** The current step's name beside the mark. Default on. */
  readonly showStep?: boolean;
  /** `surface` on a dark Tideline 5 Surface or band. */
  readonly tone?: "ground" | "surface";
  readonly style?: StyleProp<ViewStyle>;
  readonly testID?: string;
}

/** Where the crests start: their flat edge, x 33 on the mark's grid. */
const CREST_X = 33;
const CREST_BOX = {
  x: CREST_X,
  y: MARK_VIEWBOX.y,
  width: MARK_VIEWBOX.x + MARK_VIEWBOX.width - CREST_X,
  height: MARK_VIEWBOX.height,
};

export function CrestSteps({
  steps,
  current,
  label,
  size = 20,
  showStep = true,
  tone = "ground",
  style,
  testID,
}: CrestStepsProps) {
  const { colors, tokens } = useTheme();
  const model = crestStepsModel(steps, current);
  // CRESTS lists outer to inner; steps fill from the net (inner) outward.
  const inner = [...CRESTS].reverse().slice(0, model.count);
  const unit = size / MARK_VIEWBOX.height;
  const width = MARK_VIEWBOX.width * unit;
  const ink = tone === "surface" ? colors["on-sf"] : colors.text;
  const ghost =
    tone === "surface"
      ? withAlpha(colors["on-sf"], 0.26)
      : colors["line-strong"];
  const fill: Record<CrestStepState, string> = {
    done: ink,
    current: tokens.brand.dune,
    upcoming: ghost,
  };
  return (
    <View
      accessibilityLabel={label}
      accessibilityRole="progressbar"
      accessibilityValue={{
        min: 0,
        max: model.count,
        now: model.done,
        text: model.spoken,
      }}
      accessible
      style={[styles.row, style]}
      testID={testID}
    >
      <View style={{ width, height: size }}>
        <Svg
          height={size}
          style={StyleSheet.absoluteFill}
          viewBox={`${MARK_VIEWBOX.x} ${MARK_VIEWBOX.y} ${MARK_VIEWBOX.width} ${MARK_VIEWBOX.height}`}
          width={width}
        >
          <Rect
            fill={ink}
            height={NET.height}
            width={NET.width}
            x={NET.x}
            y={NET.y}
          />
        </Svg>
        {inner.map((d, index) => {
          const state = model.states[index] ?? "upcoming";
          return (
            <Rise
              from="left"
              key={d}
              mode={state === "upcoming" ? "lift" : "grow"}
              style={[
                styles.crest,
                {
                  left: (CREST_X - MARK_VIEWBOX.x) * unit,
                  width: CREST_BOX.width * unit,
                  height: size,
                },
              ]}
              trigger={state}
            >
              <Svg
                height={size}
                testID={testID ? `${testID}-crest-${index}` : undefined}
                viewBox={`${CREST_BOX.x} ${CREST_BOX.y} ${CREST_BOX.width} ${CREST_BOX.height}`}
                width={CREST_BOX.width * unit}
              >
                <Path d={d} fill={fill[state]} />
              </Svg>
            </Rise>
          );
        })}
      </View>
      {showStep && model.name ? (
        <Text
          importantForAccessibility="no"
          maxFontSizeMultiplier={1.5}
          numberOfLines={1}
          style={{ color: ink, flexShrink: 1 }}
          variant="phone-meta"
          weight={600}
        >
          {model.name}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 8, minWidth: 0 },
  crest: { position: "absolute", top: 0 },
});
