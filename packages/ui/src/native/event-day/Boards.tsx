import { useState } from "react";
import { Pressable, View, type StyleProp, type ViewStyle } from "react-native";
import {
  type BracketMatchData,
  bracketMatchLabel,
  type BracketRoundData,
  type CourtMapInput,
  courtMapCells,
  courtMapSummary,
  defaultBracketRound,
  formatDiff,
  matchFollowed,
  poolChanges,
  type PoolRow,
  poolRowLabel,
  type PoolStanding,
  poolStandings,
  stepScore,
  type SyncNoteOptions,
  type SyncState,
} from "../../tideline/event-day/event-day-core";
import { Icon } from "../icons/Icon";
import { useHaptics } from "../motion/haptics";
import { Rise } from "../motion/Rise";
import { useGlassGround } from "../site/Surface";
import { useTheme } from "../theme/ThemeProvider";
import { Text } from "../type/Text";
import { NumberRoll, SyncStatus } from "./Parts";

export interface CourtMapProps extends CourtMapInput {
  /** Courts per row. Default 8. */
  readonly columns?: number;
  readonly startLabel?: string;
  readonly endLabel?: string;
  readonly style?: StyleProp<ViewStyle>;
}

/**
 * The venue's courts as a grid: the viewer's court is lifted, courts in play
 * carry the live dot. One accessible element whose label is the same
 * sentence the web reads out.
 */
export function CourtMap({
  courts,
  mine,
  live,
  columns = 8,
  startLabel,
  endLabel,
  style,
}: CourtMapProps) {
  const { colors, tokens } = useTheme();
  const onSurface = useGlassGround();
  const input = { courts, mine, live };
  const cells = courtMapCells(input);
  const rows: (typeof cells)[] = [];
  for (let index = 0; index < cells.length; index += columns) {
    rows.push(cells.slice(index, index + columns));
  }
  return (
    <View
      accessibilityLabel={courtMapSummary(input)}
      accessibilityRole="image"
      accessible
      style={[{ gap: 5 }, style]}
    >
      {startLabel || endLabel ? (
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <Text tone="text-2" variant="micro">
            {startLabel ?? ""}
          </Text>
          <Text tone="text-2" variant="micro">
            {endLabel ?? ""}
          </Text>
        </View>
      ) : null}
      {rows.map((row, index) => (
        <View key={index} style={{ flexDirection: "row", gap: 5 }}>
          {row.map((cell) => (
            <View
              key={cell.id}
              style={{
                flex: 1,
                aspectRatio: 3 / 4,
                alignItems: "center",
                justifyContent: "center",
                borderRadius: 7,
                borderWidth: cell.mine ? 0 : 1,
                borderColor: onSurface ? colors["glass-edge"] : colors.line,
                backgroundColor: cell.mine
                  ? onSurface
                    ? colors["on-sf"]
                    : colors.action
                  : onSurface
                    ? colors["glass-fill"]
                    : colors["surface-sunken"],
                transform: cell.mine ? [{ scale: 1.14 }] : [],
                zIndex: cell.mine ? 1 : 0,
              }}
              testID={cell.mine ? "court-mine" : undefined}
            >
              <Text
                maxFontSizeMultiplier={1.4}
                style={
                  cell.mine && onSurface
                    ? { color: tokens.brand["night-court"] }
                    : undefined
                }
                tabular
                tone={cell.mine ? "on-action" : "text-2"}
                variant="micro"
                weight={600}
              >
                {cell.label}
              </Text>
              {cell.live ? (
                <View
                  style={{
                    position: "absolute",
                    top: 3,
                    right: 3,
                    width: 5,
                    height: 5,
                    borderRadius: 3,
                    backgroundColor: colors.live,
                  }}
                  testID="court-live-dot"
                />
              ) : null}
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

/** One match of a bracket: one accessible sentence; followed outlined; live ringed. */
export function BracketMatch({
  match,
  roundName,
}: {
  readonly match: BracketMatchData;
  readonly roundName?: string;
}) {
  const { colors, tokens } = useTheme();
  const live = match.status === "live";
  const tbd = match.status === "tbd";
  const followed = matchFollowed(match);
  return (
    <View
      accessibilityLabel={bracketMatchLabel(match, roundName)}
      accessible
      style={{
        gap: tokens.space["1"],
        paddingVertical: 10,
        paddingHorizontal: tokens.space["3"],
        borderRadius: tokens.radius.field,
        backgroundColor: tbd ? colors["surface-subtle"] : colors.surface,
        borderWidth: tbd ? 0 : live || followed ? 1.5 : 1,
        borderColor: live
          ? colors["match-live-ring"]
          : followed
            ? colors.action
            : colors.line,
      }}
      testID={`match-${match.id}`}
    >
      {live || match.meta || match.note ? (
        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            gap: 8,
          }}
        >
          <View
            style={{
              flexDirection: "row",
              gap: 6,
              alignItems: "center",
              flexShrink: 1,
            }}
          >
            {live ? (
              <Text tone="live-ink" variant="micro" weight={600}>
                Live
              </Text>
            ) : null}
            {match.meta ? (
              <Text tone="text-2" variant="micro">
                {match.meta}
              </Text>
            ) : null}
          </View>
          {match.note ? (
            <Text tone="text-2" variant="micro">
              {match.note}
            </Text>
          ) : null}
        </View>
      ) : null}
      {match.teams.map((team, index) => {
        const lost = match.status === "final" && !team.winner;
        return (
          <View
            key={index}
            style={{
              flexDirection: "row",
              justifyContent: "space-between",
              gap: 10,
            }}
          >
            <Text
              numberOfLines={1}
              style={{ flex: 1 }}
              tone={lost || tbd ? "text-3" : "text"}
              variant="meta"
              weight={team.followed ? 600 : 400}
            >
              {team.name}
            </Text>
            {team.score === undefined ? null : (
              <NumberRoll
                tone={lost ? "text-3" : "text"}
                value={team.score}
                variant="code"
              />
            )}
          </View>
        );
      })}
    </View>
  );
}

/**
 * A bracket on a phone: one round at a time, chosen from a row of round
 * tabs. It opens on the round in play.
 */
export function BracketRoundList({
  rounds,
  label,
  onOpenMatch,
}: {
  readonly rounds: readonly BracketRoundData[];
  /** Names the bracket: "Coed AA bracket". */
  readonly label: string;
  /** Makes each match with known teams a button that opens its detail. */
  readonly onOpenMatch?: (matchId: string) => void;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const [index, setIndex] = useState(() => defaultBracketRound(rounds));
  const round = rounds[Math.min(index, rounds.length - 1)];
  return (
    <View accessibilityLabel={label} style={{ gap: tokens.space["3"] }}>
      <View
        accessibilityRole="tablist"
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          gap: tokens.space["2"],
        }}
      >
        {rounds.map((item, position) => {
          const selected = item.id === round?.id;
          return (
            <Pressable
              accessibilityLabel={item.name}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              key={item.id}
              onPress={() => {
                if (!selected) haptics.selection();
                setIndex(position);
              }}
              style={{
                minHeight: 44,
                justifyContent: "center",
                paddingHorizontal: tokens.space["3"],
                borderBottomWidth: 2,
                borderBottomColor: selected ? colors.action : "transparent",
              }}
            >
              <Text tone={selected ? "text" : "text-2"} variant="label">
                {item.name}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {round?.matches.map((match) =>
        onOpenMatch && match.status !== "tbd" ? (
          <Pressable
            accessibilityHint="Opens the match"
            accessibilityLabel={bracketMatchLabel(match, round.name)}
            accessibilityRole="button"
            key={match.id}
            onPress={() => {
              haptics.selection();
              onOpenMatch(match.id);
            }}
            style={({ pressed }) => (pressed ? { opacity: 0.72 } : null)}
            testID={`bracket-match-${match.id}`}
          >
            <BracketMatch match={match} roundName={round.name} />
          </Pressable>
        ) : (
          <BracketMatch key={match.id} match={match} roundName={round.name} />
        ),
      )}
    </View>
  );
}

const signature = (standings: readonly PoolStanding[]) =>
  standings
    .map((row) => `${row.id}:${row.rank}:${row.wins}:${row.losses}:${row.diff}`)
    .join("|");

/**
 * A pool's standings. Sorts itself, re-sorts in place when a result comes
 * in, and lets the rows that changed Rise once. Level teams share a place
 * ("T2"). Each row is one spoken sentence.
 */
export function PoolTable({
  rows,
  caption,
  advance = 0,
}: {
  readonly rows: readonly PoolRow[];
  readonly caption: string;
  readonly advance?: number;
}) {
  const { colors, tokens } = useTheme();
  const standings = poolStandings(rows, { advance });
  const [seen, setSeen] = useState({
    standings,
    changed: [] as string[],
    version: 0,
  });
  if (signature(seen.standings) !== signature(standings)) {
    setSeen({
      standings,
      changed: poolChanges(seen.standings, standings),
      version: seen.version + 1,
    });
  }
  const cell = { width: 40, textAlign: "right" } as const;
  return (
    <View accessibilityLabel={caption}>
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={{
          flexDirection: "row",
          paddingVertical: tokens.space["2"],
          borderBottomWidth: 1,
          borderBottomColor: colors.line,
        }}
      >
        <Text
          style={{ flex: 1, paddingLeft: 40 }}
          tone="text-2"
          variant="micro"
        >
          Team
        </Text>
        {["W", "L", "+/-"].map((head) => (
          <Text key={head} style={cell} tone="text-2" variant="micro">
            {head}
          </Text>
        ))}
      </View>
      {standings.map((row) => {
        const changed = seen.changed.includes(row.id);
        return (
          <Rise
            appear={false}
            key={row.id}
            testID={changed ? `pool-changed-${row.id}` : `pool-row-${row.id}`}
            trigger={changed ? seen.version : 0}
          >
            <View
              accessibilityLabel={poolRowLabel(row)}
              accessible
              style={{
                flexDirection: "row",
                alignItems: "center",
                paddingVertical: 11,
                borderBottomWidth: 1,
                borderBottomColor: colors.line,
              }}
            >
              <Text style={{ width: 40 }} tabular tone="text-2" variant="label">
                {row.rankLabel}
              </Text>
              {row.advances ? (
                <View
                  style={{
                    width: 3,
                    height: 12,
                    marginRight: tokens.space["2"],
                    backgroundColor: colors.action,
                  }}
                />
              ) : null}
              <Text
                numberOfLines={1}
                style={{ flex: 1 }}
                variant="label"
                weight={row.followed ? 600 : 400}
              >
                {row.team}
              </Text>
              <Text style={cell} tabular variant="label">
                {row.wins}
              </Text>
              <Text style={cell} tabular variant="label">
                {row.losses}
              </Text>
              <Text style={cell} tabular variant="label">
                {formatDiff(row.diff)}
              </Text>
            </View>
          </Rise>
        );
      })}
    </View>
  );
}

export interface ScoreStepperProps extends SyncNoteOptions {
  readonly team: string;
  readonly value: number;
  readonly onChange: (next: number, delta: 1 | -1) => void;
  readonly min?: number;
  readonly max?: number;
  readonly disabled?: boolean;
  /** How the last entry is doing: saved, waiting offline, failed. */
  readonly state?: SyncState;
}

/**
 * Scores one team with two courtside targets (64 pt): remove a point, the
 * score, add a point. A point added gives the point haptic; a point removed
 * gives none (it is an undo). Each button says whose point it changes.
 */
export function ScoreStepper({
  team,
  value,
  onChange,
  min = 0,
  max = Number.POSITIVE_INFINITY,
  disabled = false,
  state = "ready",
  ...note
}: ScoreStepperProps) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const step = (delta: 1 | -1) => {
    const next = stepScore(value, delta, { min, max });
    if (next === value || disabled) return;
    if (delta === 1) haptics.pointScored();
    onChange(next, delta);
  };
  const button = (delta: 1 | -1) => {
    const blocked = disabled || (delta === 1 ? value >= max : value <= min);
    const add = delta === 1;
    return (
      <Pressable
        accessibilityLabel={
          add ? `Add a point for ${team}` : `Remove a point from ${team}`
        }
        accessibilityRole="button"
        accessibilityState={{ disabled: blocked }}
        disabled={blocked}
        onPress={() => step(delta)}
        style={{
          width: 64,
          height: 64,
          borderRadius: 32,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: add && !blocked ? colors.action : "transparent",
          borderWidth: add && !blocked ? 0 : 1,
          borderColor: colors["line-strong"],
        }}
      >
        <Icon
          name={add ? "plus" : "minus"}
          tone={blocked ? "text-disabled" : add ? "on-action" : "text"}
        />
      </Pressable>
    );
  };
  return (
    <View
      accessibilityLabel={`${team} score`}
      style={{ gap: tokens.space["2"] }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
        <Text numberOfLines={1} style={{ flex: 1 }} variant="label">
          {team}
        </Text>
        {button(-1)}
        <View style={{ minWidth: 72, alignItems: "center" }}>
          <NumberRoll announce label={team} value={value} variant="figure-xl" />
        </View>
        {button(1)}
      </View>
      <SyncStatus state={state === "updating" ? "ready" : state} {...note} />
    </View>
  );
}
