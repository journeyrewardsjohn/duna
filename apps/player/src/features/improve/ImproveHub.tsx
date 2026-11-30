/**
 * Improve's root (M-P7), rebuilt from a list of five links. A Tidewater band
 * (a brand ground beyond Salt) carries the one Jost title and the player's
 * Sand Rating as the most important fact: the figure, what moved it, their
 * last five results as drawn marks, and bars that rise on arrival. Tapping it
 * opens the Sand Rating. Below, on the reading ground, a door for every other
 * Improve destination, each with a drawn brand mark (Film, Health, Training)
 * or, for the profile, the player's own photo or initials.
 *
 * Every destination the old hub listed is here (`routesForTab("improve")`):
 * nothing a player could reach before is lost. Doors have pressed states and
 * a haptic; entrances run under the watchdog; side by side (open Duo, iPad)
 * the open destination is marked selected.
 */
import {
  Animated,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type ViewStyle,
} from "react-native";
import { demoPlayer } from "@duna/core/demo";
import {
  Icon,
  Numerals,
  Rise,
  Text,
  Title,
  useHaptics,
  useTheme,
} from "@duna/ui/native";
import { useContext } from "react";
import { usePlayerRuntime } from "../../../runtime";
import { ROUTES, routesForTab, type RouteKey } from "../../app/router";
import { BrandBand } from "../../app/BrandBand";
import { useShell } from "../../app/ShellContext";
import { ShellStatus } from "../../app/ShellStatus";
import type { RouteEntry } from "../../app/shell-state";
import { SideBySideContext, usePaneEdges } from "../../app/ui";
import { PersonAvatar } from "../../shared/PersonAvatar";
import { CrestBackdrop, DoorArt, useEntrance } from "../connect/DoorArt";
import { useHomeModel } from "../home/HomeScreen";
import { useLargeText } from "../messages/parts";
import { IMPROVE_DOORS } from "../connect/hub-doors";
import { ratingFigure } from "../rating/rating-model";
import { useRatedPlayer } from "../rating/use-rated-player";

const PRESSED: ViewStyle = { opacity: 0.86, transform: [{ scale: 0.98 }] };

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

function RatingDoor({ selected }: { readonly selected: boolean }) {
  const shell = useShell();
  const haptics = useHaptics();
  const { tokens } = useTheme();
  const { model } = useHomeModel();
  const rated = useRatedPlayer();
  const rating = model?.rating;
  // The same player and the same rule as the Sand Rating's ring.
  const figure = ratingFigure(rated.player?.rating);
  const form = rating?.form ?? [];
  const label = [
    "Sand Rating",
    figure ?? (rated.loading ? "Loading" : "Not rated yet"),
    rating?.summary,
    form.length
      ? `Last ${form.length}: ${form.map((r) => (r === "W" ? "won" : "lost")).join(", ")}`
      : null,
  ]
    .filter(Boolean)
    .join(". ");
  return (
    <Pressable
      accessibilityHint="Opens your Sand Rating"
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={() => {
        haptics.confirmed(0);
        shell.open("performance");
      }}
      style={({ pressed }) => [
        styles.rating,
        {
          borderRadius: tokens.radius.xl,
          padding: tokens.space["4"],
          gap: tokens.space["3"],
          backgroundColor: selected
            ? "rgba(244,242,236,0.24)"
            : "rgba(244,242,236,0.12)",
          borderColor: selected ? tokens.brand.salt : "rgba(244,242,236,0.28)",
        },
        pressed ? PRESSED : null,
      ]}
      testID="improve-door-performance"
    >
      <View style={styles.ratingTop}>
        <View style={styles.flex}>
          <Text
            style={{ color: tokens.brand.dune }}
            variant="phone-meta"
            weight={600}
          >
            Sand Rating
          </Text>
          {figure ? (
            <Numerals style={{ color: tokens.brand.salt }} variant="figure">
              {figure}
            </Numerals>
          ) : (
            <Text style={{ color: tokens.brand.salt }} variant="phone-heading">
              {rated.loading ? "Loading…" : "Not rated yet"}
            </Text>
          )}
        </View>
        <RisingBars color={tokens.brand.salt} />
      </View>
      <Text style={{ color: tokens.brand.salt }} variant="phone-meta">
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
          style={{ color: tokens.brand.salt }}
          variant="phone-meta"
          weight={600}
        >
          Your rating and what counts
        </Text>
        <Icon color={tokens.brand.salt} name="chevron-right" size="inline" />
      </View>
    </Pressable>
  );
}

/** A destination's door on the reading ground. */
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
  const haptics = useHaptics();
  const runtime = usePlayerRuntime();
  const { colors, tokens } = useTheme();
  const door = IMPROVE_DOORS[route as keyof typeof IMPROVE_DOORS];
  const definition = ROUTES[route];
  const player = runtime.dashboard?.player ?? demoPlayer;
  const line =
    route === "you" ? `${player.displayName} · @${player.handle}` : door.line;
  return (
    <Rise delay={120 + index * 90}>
      <Pressable
        accessibilityHint={`Opens ${definition.title}`}
        accessibilityLabel={`${definition.title}. ${line}`}
        accessibilityRole="button"
        accessibilityState={{ selected }}
        onPress={() => {
          haptics.confirmed(0);
          shell.open(route);
        }}
        style={({ pressed }) => [
          styles.door,
          stacked ? styles.doorStacked : null,
          {
            borderRadius: tokens.radius.xl,
            padding: tokens.space["4"],
            gap: tokens.space["3"],
            backgroundColor: selected ? colors.selected : colors.surface,
            borderColor: selected ? colors.action : colors.line,
          },
          pressed ? PRESSED : null,
        ]}
        testID={`improve-door-${route}`}
      >
        {door.art === "avatar" ? (
          <PersonAvatar
            name={player.displayName}
            photoUrl={player.avatarUrl}
            ring
            size={44}
          />
        ) : (
          <DoorArt kind={door.art} lead={220 + index * 90} size={44} />
        )}
        <View style={stacked ? styles.flex : null}>
          <Text
            tone={selected ? "on-selected" : "text"}
            variant="phone-body"
            weight={600}
          >
            {definition.title}
          </Text>
          <Text numberOfLines={3} tone="text-2" variant="phone-meta">
            {line}
          </Text>
        </View>
      </Pressable>
    </Rise>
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
  const band = tokens.ramp["tideblue-600"];
  return (
    <ScrollView
      contentContainerStyle={{
        paddingBottom: edges.bottom + tokens.space["8"],
      }}
      style={{ backgroundColor: colors.ground }}
      testID="hub-improve"
    >
      <BrandBand
        ground={band}
        style={[
          styles.band,
          {
            paddingTop: edges.top + tokens.space["4"],
            paddingLeft: edges.left + tokens.space["4"],
            paddingRight: edges.right + tokens.space["4"],
            paddingBottom: tokens.space["5"],
            gap: tokens.space["3"],
          },
        ]}
        testID="improve-band"
      >
        <View style={[styles.backdrop, { top: edges.top + 20 }]}>
          <CrestBackdrop
            color={tokens.brand.salt}
            height={200}
            opacity={0.12}
          />
        </View>
        <Rise>
          <View style={{ gap: tokens.space["1"] }}>
            <Title style={{ color: tokens.brand.salt }}>Improve</Title>
            <Text style={{ color: tokens.brand.salt }} variant="phone-meta">
              Sand Rating, film, health and training
            </Text>
          </View>
        </Rise>
        <ShellStatus />
        <RatingDoor selected={shown === "performance"} />
      </BrandBand>
      <View
        style={[
          large ? styles.doorsStacked : styles.doors,
          {
            paddingTop: tokens.space["5"],
            paddingLeft: edges.left + tokens.space["4"],
            paddingRight: edges.right + tokens.space["4"],
            gap: tokens.space["3"],
          },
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
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  band: { overflow: "hidden" },
  backdrop: { position: "absolute", right: -30, top: 4 },
  rating: { borderWidth: StyleSheet.hairlineWidth },
  ratingTop: { flexDirection: "row", alignItems: "flex-end", gap: 12 },
  bars: { flexDirection: "row", alignItems: "flex-end", gap: 5, height: 40 },
  form: { flexDirection: "row", alignItems: "center" },
  formDot: { width: 12, height: 12, borderRadius: 6, borderWidth: 1.5 },
  more: { flexDirection: "row", alignItems: "center", gap: 4 },
  doors: { flexDirection: "row", flexWrap: "wrap" },
  doorsStacked: { flexDirection: "column" },
  cell: { flexBasis: "47%", flexGrow: 1 },
  door: { borderWidth: StyleSheet.hairlineWidth, minHeight: 132 },
  doorStacked: { flexDirection: "row", alignItems: "center", minHeight: 0 },
});
