/**
 * Improve's root in the Duna Live look (M-LOOK): one Night court surface
 * carrying the Jost title, the player's Duna Rating on glass (the figure
 * rising in, what moved it, the last three results, bars that grow on
 * arrival; it rolls when a new result changes it), then a glass door for
 * every other Improve destination with its Tideline icon, one line, and one
 * live fact where the app already has it (Training: the next session). Film
 * and Health show no fact: the hub holds none of their data and invents none.
 *
 * Every destination the hub listed is here (`routesForTab("improve")`):
 * nothing a player could reach before is lost. Doors have a pressed state and
 * a light haptic; entrances never gate the screen; side by side (open Duo,
 * iPad) the open destination is marked selected.
 */
import {
  Animated,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { demoPlayer } from "@duna/core/demo";
import {
  Icon,
  NumberRoll,
  Rise,
  Text,
  Title,
  useHaptics,
  useTheme,
} from "@duna/ui/native";
import { useContext } from "react";
import { usePlayerRuntime } from "../../../runtime";
import { ROUTES, routesForTab, type RouteKey } from "../../app/router";
import { BandGlass, BrandBand, GlassDoor } from "../../app/BrandBand";
import { useShell } from "../../app/ShellContext";
import { ShellStatus } from "../../app/ShellStatus";
import type { RouteEntry } from "../../app/shell-state";
import { SideBySideContext, usePaneEdges } from "../../app/ui";
import { useEntrance } from "../../shared/entrance";
import { PersonAvatar } from "../../shared/PersonAvatar";
import { IMPROVE_DOORS, nextTrainingFact } from "../connect/hub-doors";
import { useHomeModel } from "../home/HomeScreen";
import { useLargeText } from "../messages/parts";
import { ratingFigure } from "../rating/rating-model";
import { previewTraining } from "../training/preview-training";
import { useRatedPlayer } from "../rating/use-rated-player";

/** How many recent results the hero shows. */
const TREND = 3;

/** Five bars rising to the latest, the shape of a rating over time. */
function RisingBars({ color }: { readonly color: string }) {
  const heights = [14, 22, 18, 30, 40];
  const values = useEntrance(heights.length, 200);
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.bars}
    >
      {heights.map((height, index) => (
        <Animated.View
          key={height}
          style={{
            width: 8,
            height,
            borderRadius: 2,
            backgroundColor: color,
            opacity: index === heights.length - 1 ? 1 : 0.45,
            transform: [{ scaleY: values[index]! }],
            transformOrigin: "50% 100%",
          }}
        />
      ))}
    </View>
  );
}

function RatingHero({ selected }: { readonly selected: boolean }) {
  const shell = useShell();
  const haptics = useHaptics();
  const { colors, tokens } = useTheme();
  const { model } = useHomeModel();
  const rated = useRatedPlayer();
  const rating = model?.rating;
  // The same player and the same rule as the Duna Rating's ring.
  const figure = ratingFigure(rated.player?.rating);
  const form = (rating?.form ?? []).slice(0, TREND);
  const label = [
    "Duna Rating",
    figure ?? (rated.loading ? "Loading" : "Not rated yet"),
    rating?.summary,
    form.length
      ? `Last ${form.length}: ${form.map((r) => (r === "W" ? "won" : "lost")).join(", ")}`
      : null,
  ]
    .filter(Boolean)
    .join(". ");
  return (
    <Rise delay={80}>
      <Pressable
        accessibilityHint="Opens your Duna Rating"
        accessibilityLabel={label}
        accessibilityRole="button"
        accessibilityState={{ selected }}
        onPress={() => {
          haptics.selection();
          shell.open("performance");
        }}
        style={({ pressed }) => (pressed ? styles.pressed : null)}
        testID="improve-door-performance"
      >
        <BandGlass
          style={[
            { gap: tokens.space["3"] },
            selected ? { borderColor: tokens.brand.dune } : null,
          ]}
        >
          <View style={styles.heroTop}>
            <View style={styles.flex}>
              <Text
                style={{ color: tokens.brand.dune }}
                variant="phone-meta"
                weight={600}
              >
                Duna Rating
              </Text>
              {figure ? (
                <Rise delay={160}>
                  <NumberRoll
                    label="Duna Rating"
                    style={{ color: colors["on-sf"] }}
                    value={figure}
                    variant="figure"
                  />
                </Rise>
              ) : (
                <Text
                  style={{ color: colors["on-sf"] }}
                  variant="phone-heading"
                >
                  {rated.loading ? "Loading…" : "Not rated yet"}
                </Text>
              )}
            </View>
            <RisingBars color={colors["on-sf"]} />
          </View>
          <Text style={{ color: colors["on-sf-muted"] }} variant="phone-meta">
            {rating?.summary ?? ROUTES.performance.summary}
          </Text>
          {form.length ? (
            <View style={[styles.form, { gap: tokens.space["1"] }]}>
              {form.map((result, index) => (
                <View
                  key={index}
                  style={[
                    styles.formDot,
                    {
                      backgroundColor:
                        result === "W" ? tokens.brand.dune : "transparent",
                      borderColor: tokens.brand.dune,
                    },
                  ]}
                />
              ))}
              <Text
                style={{ color: tokens.brand.dune, marginLeft: 4 }}
                variant="phone-meta"
              >
                {`Last ${form.length}`}
              </Text>
            </View>
          ) : null}
          <View style={styles.more}>
            <Text
              style={{ color: colors["on-sf"] }}
              variant="phone-meta"
              weight={600}
            >
              Your rating and what counts
            </Text>
            <Icon color={colors["on-sf"]} name="chevron-right" size="inline" />
          </View>
        </BandGlass>
      </Pressable>
    </Rise>
  );
}

/** A destination's glass door. */
function ImproveDoor({
  route,
  selected,
  index,
  stacked,
}: {
  readonly route: RouteKey;
  readonly selected: boolean;
  readonly index: number;
  readonly stacked: boolean;
}) {
  const shell = useShell();
  const runtime = usePlayerRuntime();
  const door = IMPROVE_DOORS[route as keyof typeof IMPROVE_DOORS];
  const definition = ROUTES[route];
  const player = runtime.dashboard?.player ?? demoPlayer;
  const line =
    route === "you" ? `${player.displayName} · @${player.handle}` : door.line;
  // The same workspace the Training screen shows (the preview one in preview).
  const training =
    runtime.training ??
    (runtime.mode === "preview" ? previewTraining() : undefined);
  const fact =
    route === "training"
      ? nextTrainingFact(training?.upcomingEvents, Date.now())
      : null;
  return (
    <GlassDoor
      delay={160 + index * 80}
      fact={fact}
      icon={door.icon === "avatar" ? undefined : door.icon}
      leading={
        door.icon === "avatar" ? (
          <PersonAvatar
            name={player.displayName}
            photoUrl={player.avatarUrl}
            ring
            size={40}
          />
        ) : undefined
      }
      line={line}
      onPress={() => shell.open(route)}
      selected={selected}
      stacked={stacked}
      testID={`improve-door-${route}`}
      title={definition.title}
    />
  );
}

export function ImproveHub({
  selected,
}: {
  readonly selected: RouteEntry | null;
}) {
  const edges = usePaneEdges();
  const sideBySide = useContext(SideBySideContext);
  const large = useLargeText();
  const { colors, tokens } = useTheme();
  const shown = sideBySide ? (selected?.key ?? null) : null;
  const doors = routesForTab("improve").filter(
    (route) => route !== "performance",
  );
  return (
    <ScrollView
      contentContainerStyle={styles.grow}
      style={{ backgroundColor: colors["sf-night-court-base"] }}
      testID="hub-improve"
    >
      <BrandBand
        style={[
          styles.grow,
          {
            paddingTop: edges.top + tokens.space["4"],
            paddingLeft: edges.left + tokens.space["4"],
            paddingRight: edges.right + tokens.space["4"],
            paddingBottom: edges.bottom + tokens.space["8"],
            gap: tokens.space["4"],
          },
        ]}
        testID="improve-band"
      >
        <Rise>
          <View style={{ gap: tokens.space["1"] }}>
            <Title style={{ color: colors["on-sf"] }}>Improve</Title>
            <Text style={{ color: colors["on-sf-muted"] }} variant="phone-meta">
              Duna Rating, film, health and training
            </Text>
          </View>
        </Rise>
        <ShellStatus />
        <RatingHero selected={shown === "performance"} />
        <View
          style={[
            large ? styles.doorsStacked : styles.doors,
            { gap: tokens.space["3"] },
          ]}
        >
          {doors.map((route, index) => (
            <View key={route} style={large ? null : styles.cell}>
              <ImproveDoor
                index={index}
                route={route}
                selected={shown === route}
                stacked={large}
              />
            </View>
          ))}
        </View>
      </BrandBand>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  grow: { flexGrow: 1 },
  pressed: { opacity: 0.86, transform: [{ scale: 0.98 }] },
  heroTop: { flexDirection: "row", alignItems: "flex-end", gap: 12 },
  bars: { flexDirection: "row", alignItems: "flex-end", gap: 5, height: 40 },
  form: { flexDirection: "row", alignItems: "center" },
  formDot: { width: 12, height: 12, borderRadius: 6, borderWidth: 1.5 },
  more: { flexDirection: "row", alignItems: "center", gap: 4 },
  doors: { flexDirection: "row", flexWrap: "wrap" },
  doorsStacked: { flexDirection: "column" },
  cell: { flexBasis: "47%", flexGrow: 1 },
});
