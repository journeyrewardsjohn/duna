/**
 * The onboarding's visual answers on native (the web twin is
 * `apps/web/components/player/onboarding/onboarding-flow.tsx`):
 *
 * - `LevelTiles`: four white tiles in a 2 × 2 grid, each with its glyph
 *   from the icon set (podium, college, tournament, court); the chosen
 *   tile wears the ink ring and tick.
 * - `YearsRuler`: a big Geist figure over a ruler that scrolls sideways
 *   and snaps to each year, with a selection tick per year.
 * - `RatingCard`: the starting Duna Rating as the brand's two-ring
 *   `RatingRing`, the range in Geist Mono and how sure it is, and the Pro
 *   badge preview from 6.0.
 */
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
} from "react-native";
import { COMPETITION_LEVELS, type CompetitionLevel } from "@duna/core";
import {
  Numerals,
  Rally,
  Text,
  useHaptics,
  useTheme,
  type GlyphName,
} from "@duna/ui/native";
import { ProBadge } from "@duna/ui/native/identity";
import { RatingRing } from "@duna/ui/native/score";
import { useEffect, useRef, useState } from "react";
import { IconDisc, Panel, Tick } from "./parts";

/** Each level's glyph from the icon set. */
export const LEVEL_GLYPHS: Readonly<Record<CompetitionLevel, GlyphName>> = {
  professional: "podium",
  collegiate: "college",
  "local-tournaments": "tournament",
  pickup: "court",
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
      <Rally itemStyle={styles.tileCell}>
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
                styles.fill,
                pressed ? styles.pressed : null,
              ]}
              testID={`rating-level-${option.value}`}
            >
              <Panel selected={on} style={styles.tile}>
                <View style={styles.tileTop}>
                  <IconDisc icon={LEVEL_GLYPHS[option.value]} />
                  <Tick selected={on} />
                </View>
                <Text
                  style={{ color: colors.text, marginTop: tokens.space["3"] }}
                  variant="phone-body"
                  weight={600}
                >
                  {option.label}
                </Text>
                <Text
                  numberOfLines={3}
                  style={{ color: colors["text-2"] }}
                  variant="phone-meta"
                >
                  {option.description}
                </Text>
              </Panel>
            </Pressable>
          );
        })}
      </Rally>
    </View>
  );
}

const TICK = 14;

export function YearsRuler({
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
    <Panel>
      <View style={{ gap: tokens.space["3"], alignItems: "center" }}>
        <View
          accessibilityLabel={
            value === null
              ? "Not answered yet"
              : `${value >= max ? `${max} or more` : value} ${value === 1 ? "year" : "years"}`
          }
          accessibilityLiveRegion="polite"
          accessible
          style={[
            styles.row,
            { gap: tokens.space["2"], alignItems: "baseline" },
          ]}
        >
          <Numerals
            family="ui"
            style={{ color: colors.text, fontSize: 96, lineHeight: 104 }}
            variant="figure-xl"
            weight={600}
          >
            {value === null ? "–" : value >= max ? `${max}+` : String(value)}
          </Numerals>
          <Text
            style={{ color: colors["text-2"] }}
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
          style={styles.ruler}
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
                    backgroundColor:
                      year % 5 === 0 ? colors.text : colors["line-strong"],
                  }}
                />
                {year % 10 === 0 ? (
                  <Numerals
                    family="ui"
                    style={[styles.tickLabel, { color: colors["text-2"] }]}
                    variant="code"
                    weight={600}
                  >
                    {year === max ? `${max}+` : String(year)}
                  </Numerals>
                ) : null}
              </View>
            ))}
          </ScrollView>
          {/* The net: the chosen year sits on it. */}
          <View
            pointerEvents="none"
            style={[
              styles.marker,
              { left: width / 2 - 2, backgroundColor: colors.text },
            ]}
          />
        </View>
      </View>
    </Panel>
  );
}

/** How sure a starting range is, as the ring's reliability band (0 to 3). */
export function startingReliability(
  level: CompetitionLevel | null,
  low: number,
  high: number,
): number {
  if (!level) return 0;
  return high - low <= 1 ? 2 : 1;
}

/** The starting Duna Rating: the ring, the range and how sure it is. */
export function RatingCard({
  low,
  high,
  centre,
  reliability,
  accuracy,
  pro = false,
  bare = false,
}: {
  /** Inside the mesh hero's glass panel: no card of its own, glass inks. */
  readonly bare?: boolean;
  readonly low: number;
  readonly high: number;
  readonly centre: number;
  readonly reliability: number;
  readonly accuracy?: string;
  readonly pro?: boolean;
}) {
  const { colors, tokens } = useTheme();
  const words = `${low.toFixed(1)} to ${high.toFixed(1)}`;
  if (bare) {
    return (
      <View style={[styles.row, { gap: tokens.space["4"] }]}>
        <RatingRing
          label="Starting"
          reliability={reliability}
          size={120}
          testID="rating-onboarding-ring"
          value={centre}
        />
        {accuracy ? (
          <Text
            accessibilityLabel={`Starting range ${words}. ${accuracy}`}
            style={[styles.fill, { color: colors["on-sf-muted"] }]}
            variant="phone-body"
          >
            {accuracy}
          </Text>
        ) : null}
      </View>
    );
  }
  return (
    <Panel>
      <View style={[styles.row, { gap: tokens.space["4"] }]}>
        <RatingRing
          label="Starting"
          reliability={reliability}
          size={128}
          testID="rating-onboarding-ring"
          value={centre}
        />
        <View style={[styles.fill, { gap: tokens.space["1"] }]}>
          <Text style={{ color: colors["text-2"] }} variant="phone-meta">
            Starting range
          </Text>
          <Numerals
            accessibilityLabel={`Starting range ${words}`}
            family="ui"
            style={{ color: colors.text }}
            variant="figure"
            weight={600}
          >
            {`${low.toFixed(1)} – ${high.toFixed(1)}`}
          </Numerals>
          {accuracy ? (
            <Text style={{ color: colors["text-2"] }} variant="phone-meta">
              {accuracy}
            </Text>
          ) : null}
        </View>
      </View>
      {pro ? (
        <View
          style={[
            styles.row,
            {
              gap: tokens.space["2"],
              marginTop: tokens.space["3"],
              paddingTop: tokens.space["3"],
              borderTopWidth: StyleSheet.hairlineWidth,
              borderTopColor: colors.line,
            },
          ]}
        >
          <ProBadge force size="md" />
          <Text style={{ color: colors.text }} variant="phone-meta">
            The Pro badge shows from 6.0
          </Text>
        </View>
      ) : null}
    </Panel>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  row: { flexDirection: "row", alignItems: "center" },
  pressed: { opacity: 0.8 },
  grid: { flexDirection: "row", flexWrap: "wrap" },
  tileCell: { flexBasis: "47%", flexGrow: 1 },
  tile: { flex: 1, minHeight: 168 },
  tileTop: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
  },
  ruler: { alignSelf: "stretch", height: 56, justifyContent: "flex-start" },
  tickCell: { alignItems: "center", height: 56 },
  tickLabel: {
    position: "absolute",
    top: 32,
    left: (TICK - 40) / 2,
    width: 40,
    textAlign: "center",
  },
  marker: { position: "absolute", top: -6, width: 4, height: 40 },
});
