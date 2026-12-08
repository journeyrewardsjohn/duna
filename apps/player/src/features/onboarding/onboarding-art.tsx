/**
 * The onboarding's drawings and visual answers on native (the web twin is
 * `apps/web/components/player/onboarding/onboarding-art.tsx`; same paths
 * and geometry):
 *
 * - `LevelTiles`: four illustrated tiles in a 2 × 2 grid (podium, college,
 *   bracket, open court), a selection haptic and a tick on the chosen one.
 * - `YearsWheel`: a big numeral over a ruler that scrolls sideways and snaps
 *   to each year, with a selection tick per year.
 * - `RangeGauge`: the starting range on the 1–8 Duna Rating scale.
 */
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type NativeScrollEvent,
  type ScrollViewInstance,
  type NativeSyntheticEvent,
} from "react-native";
import { COMPETITION_LEVELS, type CompetitionLevel } from "@duna/core";
import { Icon, Numerals, Text, useHaptics, useTheme } from "@duna/ui/native";
import { useEffect, useRef, useState } from "react";
import Svg, { Line, Path, Text as SvgText } from "react-native-svg";

/** Drawn on a 32 grid. */
export const LEVEL_ART: Readonly<Record<CompetitionLevel, string>> = {
  professional:
    "M3 28h26M11.5 28V15h9v13M4.5 28v-8h7M20.5 28v-10.5h7V28M16 5.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5",
  collegiate:
    "M4 12 16 5l12 7M5.5 12h21M8 12v11M13 12v11M19 12v11M24 12v11M4.5 23h23M3 27h26",
  "local-tournaments":
    "M3 6h7v6M3 12h7M3 20h7v6M3 26h7M10 9h6v14h-6M16 16h7M23 12v8M23 12h6M23 20h6",
  pickup:
    "M5 27 9 7h14l4 20zM7 17h18M16 7v20M24.5 4a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5",
};

export function LevelTiles({
  value,
  onChoose,
}: {
  readonly value: CompetitionLevel | null;
  readonly onChoose: (level: CompetitionLevel) => void;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  return (
    <View
      accessibilityLabel="Competition level"
      accessibilityRole="radiogroup"
      style={[styles.grid, { gap: tokens.space["3"] }]}
    >
      {COMPETITION_LEVELS.map((option) => {
        const on = value === option.value;
        return (
          <Pressable
            accessibilityHint={option.description}
            accessibilityLabel={option.label}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            key={option.value}
            onPress={() => {
              haptics.selection();
              onChoose(option.value);
            }}
            style={({ pressed }) => [
              styles.tile,
              {
                gap: tokens.space["1"],
                padding: tokens.space["4"],
                borderRadius: tokens.radius.card,
                borderColor: on ? tokens.brand.dune : colors["glass-edge"],
                backgroundColor: on
                  ? `${tokens.brand.dune}38`
                  : colors["glass-fill"],
              },
              pressed ? styles.pressed : null,
            ]}
            testID={`rating-level-${option.value}`}
          >
            <Svg
              fill="none"
              height={52}
              stroke={tokens.brand.dune}
              strokeLinecap="square"
              strokeWidth={1.75}
              viewBox="0 0 32 32"
              width={52}
            >
              <Path d={LEVEL_ART[option.value]} />
            </Svg>
            <Text
              style={{ color: colors["on-sf"], marginTop: tokens.space["2"] }}
              variant="phone-body"
              weight={600}
            >
              {option.label}
            </Text>
            <Text
              numberOfLines={3}
              style={{ color: colors["on-sf-muted"] }}
              variant="phone-meta"
            >
              {option.description}
            </Text>
            {on ? (
              <View
                style={[
                  styles.tick,
                  {
                    top: tokens.space["3"],
                    right: tokens.space["3"],
                    backgroundColor: tokens.brand.dune,
                  },
                ]}
              >
                <Icon
                  color={tokens.brand["night-court"]}
                  name="check"
                  size="chip"
                />
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const TICK = 14;

export function YearsWheel({
  value,
  max,
  onChange,
}: {
  readonly value: number | null;
  readonly max: number;
  readonly onChange: (years: number) => void;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const [width, setWidth] = useState(0);
  const scroller = useRef<ScrollViewInstance | null>(null);
  const last = useRef(value ?? -1);
  const side = Math.max(0, width / 2 - TICK / 2);

  useEffect(() => {
    if (width > 0 && value !== null) {
      scroller.current?.scrollTo({ x: value * TICK, animated: false });
    }
  }, [width]); // Only when the ruler first has a width.

  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = Math.max(
      0,
      Math.min(max, Math.round(event.nativeEvent.contentOffset.x / TICK)),
    );
    if (next !== last.current) {
      last.current = next;
      haptics.selection();
      onChange(next);
    }
  };

  return (
    <View style={{ gap: tokens.space["4"], alignItems: "center" }}>
      <View
        accessibilityLabel={
          value === null
            ? "Not answered yet"
            : `${value >= max ? `${max} or more` : value} ${value === 1 ? "year" : "years"}`
        }
        accessibilityLiveRegion="polite"
        accessible
        style={[styles.row, { gap: tokens.space["2"], alignItems: "baseline" }]}
      >
        <Numerals
          family="ui"
          style={{ color: colors["on-sf"], fontSize: 112, lineHeight: 116 }}
          variant="figure-xl"
          weight={600}
        >
          {value === null ? "–" : value >= max ? `${max}+` : String(value)}
        </Numerals>
        <Text
          style={{ color: colors["on-sf-muted"] }}
          variant="phone-heading"
          weight={600}
        >
          {value === 1 ? "year" : "years"}
        </Text>
      </View>
      <View
        accessibilityActions={[
          { name: "increment", label: "One year more" },
          { name: "decrement", label: "One year fewer" },
        ]}
        accessibilityLabel="Years played"
        accessibilityRole="adjustable"
        accessibilityValue={{ min: 0, max, now: value ?? 0 }}
        accessible
        onAccessibilityAction={(event) => {
          const now = value ?? 0;
          const next =
            event.nativeEvent.actionName === "increment"
              ? Math.min(max, now + 1)
              : Math.max(0, now - 1);
          onChange(next);
          scroller.current?.scrollTo({ x: next * TICK, animated: true });
        }}
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        style={styles.wheel}
      >
        <ScrollView
          contentContainerStyle={{ paddingHorizontal: side }}
          decelerationRate="fast"
          horizontal
          onScroll={onScroll}
          ref={scroller}
          scrollEventThrottle={16}
          showsHorizontalScrollIndicator={false}
          snapToInterval={TICK}
        >
          {Array.from({ length: max + 1 }, (_, year) => (
            <View key={year} style={[styles.tickCell, { width: TICK }]}>
              <View
                style={{
                  width: 2,
                  height: year % 5 === 0 ? 28 : 14,
                  borderRadius: 1,
                  backgroundColor:
                    year % 5 === 0 ? colors["on-sf"] : colors["on-sf-muted"],
                }}
              />
              {year % 10 === 0 ? (
                <Text
                  style={[styles.tickLabel, { color: colors["on-sf-muted"] }]}
                  variant="micro"
                >
                  {year === max ? `${max}+` : String(year)}
                </Text>
              ) : null}
            </View>
          ))}
        </ScrollView>
        <View
          pointerEvents="none"
          style={[
            styles.marker,
            { left: width / 2 - 2, backgroundColor: tokens.brand.dune },
          ]}
        />
      </View>
    </View>
  );
}

/** The gauge's geometry, shared with the web twin. */
const GAUGE = { min: 1, max: 8, cx: 100, cy: 100, r: 80 } as const;

function gaugePoint(value: number) {
  const clamped = Math.min(GAUGE.max, Math.max(GAUGE.min, value));
  const t = (clamped - GAUGE.min) / (GAUGE.max - GAUGE.min);
  const angle = Math.PI * (1 - t);
  return {
    x: GAUGE.cx + GAUGE.r * Math.cos(angle),
    y: GAUGE.cy - GAUGE.r * Math.sin(angle),
  };
}

function gaugeArc(from: number, to: number) {
  const a = gaugePoint(from);
  const b = gaugePoint(to);
  return `M${a.x} ${a.y}A${GAUGE.r} ${GAUGE.r} 0 0 1 ${b.x} ${b.y}`;
}

export function RangeGauge({
  low,
  high,
  centre,
  width = 260,
}: {
  readonly low: number;
  readonly high: number;
  readonly centre: number;
  readonly width?: number;
}) {
  const { colors, tokens } = useTheme();
  const mid = gaugePoint(centre);
  const pro = gaugePoint(6);
  const toward = (point: { x: number; y: number }, factor: number) => ({
    x: GAUGE.cx + (point.x - GAUGE.cx) * factor,
    y: GAUGE.cy + (point.y - GAUGE.cy) * factor,
  });
  const midInner = toward(mid, 0.78);
  const proInner = toward(pro, 0.88);
  const proLabel = toward(pro, 1.16);
  return (
    <Svg
      accessibilityElementsHidden
      height={(width * 122) / 212}
      importantForAccessibility="no-hide-descendants"
      viewBox="-6 -10 212 122"
      width={width}
    >
      <Path
        d={gaugeArc(GAUGE.min, GAUGE.max)}
        fill="none"
        stroke={colors["glass-edge"]}
        strokeLinecap="round"
        strokeWidth={6}
      />
      <Path
        d={gaugeArc(low, high)}
        fill="none"
        stroke={tokens.brand.dune}
        strokeLinecap="round"
        strokeWidth={14}
      />
      <Line
        stroke={colors["on-sf-muted"]}
        strokeWidth={1.75}
        x1={proInner.x}
        x2={pro.x}
        y1={proInner.y}
        y2={pro.y}
      />
      <SvgText
        fill={colors["on-sf-muted"]}
        fontSize={12}
        textAnchor="middle"
        x={proLabel.x}
        y={proLabel.y}
      >
        PRO
      </SvgText>
      <Line
        stroke={colors["on-sf"]}
        strokeWidth={2.5}
        x1={midInner.x}
        x2={mid.x}
        y1={midInner.y}
        y2={mid.y}
      />
      {[1, 8].map((value) => {
        const point = gaugePoint(value);
        return (
          <SvgText
            fill={colors["on-sf-muted"]}
            fontSize={12}
            fontWeight="600"
            key={value}
            textAnchor="middle"
            x={point.x}
            y={point.y + 14}
          >
            {String(value)}
          </SvgText>
        );
      })}
    </Svg>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap" },
  row: { flexDirection: "row", alignItems: "center" },
  tile: {
    flexBasis: "47%",
    flexGrow: 1,
    minHeight: 168,
    borderWidth: StyleSheet.hairlineWidth,
  },
  pressed: { opacity: 0.86, transform: [{ scale: 0.98 }] },
  tick: {
    position: "absolute",
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  wheel: { alignSelf: "stretch", height: 64, justifyContent: "center" },
  tickCell: { alignItems: "center", height: 56 },
  tickLabel: { position: "absolute", top: 34, width: 40, textAlign: "center" },
  marker: {
    position: "absolute",
    top: 0,
    width: 4,
    height: 36,
    borderRadius: 2,
  },
});
