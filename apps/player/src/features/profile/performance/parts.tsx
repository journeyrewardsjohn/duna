/**
 * The parts of "Performance in depth" in the Duna Live look (M-TOUR): white
 * cards on the reading ground, figures in Geist with tabular numerals, ink
 * bars, and a rated-match card with a hairline net. Nothing here is blue and
 * nothing depends on colour alone: a win is a filled mark with a word or a
 * letter, a loss an outlined one.
 */
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Circle, Line, Path } from "react-native-svg";
import {
  EmptyState,
  Icon,
  Numerals,
  StatusChip,
  Text,
  useTheme,
} from "@duna/ui/native";
import { ProBadge } from "@duna/ui/native/identity";
import { Card } from "../../../app/ui";
import { useShell } from "../../../app/ShellContext";
import { PersonAvatar } from "../../../shared/PersonAvatar";
import type { MobilePerformanceParticipantProfile } from "../../matches/performance-types";
import { resultRosterName } from "../../matches/result-roster";
import { useLargeText } from "../../messages/parts";
import {
  impactWidth,
  isWin,
  matchDateText,
  matchSentence,
  matchSides,
  pulseText,
  ratingChart,
  ratingText,
  recordText,
  signedRating,
  type Fact,
  type PartnerRecord,
  type PerformanceSummary,
  type RatedMatch,
} from "./performance-model";
import { previewRatingOf } from "./preview-performance";

const CHART_HEIGHT = 132;

/** A card's heading: Geist, never Jost (the screen has its one title). */
export function CardHead({
  title,
  line,
}: {
  readonly title: string;
  readonly line?: string;
}) {
  return (
    <View style={styles.head}>
      <Text accessibilityRole="header" variant="phone-heading">
        {title}
      </Text>
      {line ? (
        <Text tone="text-2" variant="phone-meta">
          {line}
        </Text>
      ) : null}
    </View>
  );
}

/** Figures two to a row (one to a row at the largest text sizes). */
export function FactGrid({ facts }: { readonly facts: readonly Fact[] }) {
  const large = useLargeText();
  const { tokens } = useTheme();
  return (
    <View style={[styles.grid, { gap: tokens.space["4"] }]}>
      {facts.map((fact) => (
        <View
          accessibilityLabel={[fact.label, fact.value, fact.note]
            .filter(Boolean)
            .join(", ")}
          accessible
          key={fact.label}
          style={large ? styles.cellStacked : styles.cell}
        >
          <Text tone="text-2" variant="phone-meta">
            {fact.label}
          </Text>
          <Numerals family="ui" variant="figure-sm" weight={600}>
            {fact.value}
          </Numerals>
          {fact.note ? (
            <Text tone="text-2" variant="micro">
              {fact.note}
            </Text>
          ) : null}
        </View>
      ))}
    </View>
  );
}

/** Rating history: where it started, where it is, and the line between. */
export function RatingHistoryCard({
  history,
  summary,
}: {
  readonly history: readonly RatedMatch[];
  readonly summary: PerformanceSummary;
}) {
  const { colors, tokens } = useTheme();
  const [width, setWidth] = useState(0);
  const chart = ratingChart(
    history,
    summary.currentRating,
    width,
    CHART_HEIGHT,
  );
  if (!chart.matches.length) {
    return (
      <Card>
        <CardHead title="Rating history" />
        <EmptyState
          compact
          text="Connect a verified match source and your rating line shows here."
          title="No rated matches yet"
        />
      </Card>
    );
  }
  const facts: Fact[] = [];
  if (summary.startRating !== undefined)
    facts.push({
      label: "First connected",
      value: ratingText(summary.startRating),
    });
  facts.push(
    { label: "Now", value: ratingText(summary.currentRating) },
    { label: "Range", value: ratingText(chart.maximum - chart.minimum) },
  );
  return (
    <Card>
      <View style={[styles.spread, { gap: tokens.space["3"] }]}>
        <CardHead title="Rating history" />
        <StatusChip tone={summary.netMovement >= 0 ? "ok" : "neutral"}>
          {signedRating(summary.netMovement)}
        </StatusChip>
      </View>
      <FactGrid facts={facts} />
      <View
        accessibilityLabel={`Duna Rating changed from ${ratingText(summary.startRating ?? summary.currentRating)} to ${ratingText(summary.currentRating)} across ${chart.matches.length} recent ${chart.matches.length === 1 ? "result" : "results"}.`}
        accessibilityRole="image"
        accessible
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        style={{ height: CHART_HEIGHT }}
      >
        {width > 0 ? (
          <Svg height={CHART_HEIGHT} width={width}>
            {[0.25, 0.5, 0.75].map((ratio) => (
              <Line
                key={ratio}
                stroke={colors.line}
                strokeDasharray="4 5"
                x1={0}
                x2={width}
                y1={CHART_HEIGHT * ratio}
                y2={CHART_HEIGHT * ratio}
              />
            ))}
            <Path
              d={chart.path}
              fill="none"
              stroke={colors.text}
              strokeLinecap="square"
              strokeLinejoin="miter"
              strokeWidth={2}
            />
            {chart.points.map(({ match, x, y }) => (
              <Circle
                cx={Math.max(5, Math.min(width - 5, x))}
                cy={y}
                fill={isWin(match) ? colors.text : colors.surface}
                key={match.id}
                r={4.5}
                stroke={colors.text}
                strokeWidth={1.5}
              />
            ))}
          </Svg>
        ) : null}
      </View>
      <View style={styles.spread}>
        <Numerals family="ui" tone="text-2" variant="micro">
          {`Low ${ratingText(chart.minimum)}`}
        </Numerals>
        <Numerals family="ui" tone="text-2" variant="micro">
          {`High ${ratingText(chart.maximum)}`}
        </Numerals>
      </View>
      <Text tone="text-2" variant="micro">
        {`Filled marks are wins, open marks are losses. ${chart.matches.length} recent rated ${chart.matches.length === 1 ? "result" : "results"}.`}
      </Text>
    </Card>
  );
}

/** A bar on a sunken track: a share of wins, the size of a rating move. */
function Bar({
  percent,
  strong,
}: {
  readonly percent: number;
  readonly strong: boolean;
}) {
  const { colors, tokens } = useTheme();
  return (
    <View
      style={[
        styles.track,
        {
          backgroundColor: colors["surface-sunken"],
          borderRadius: tokens.radius.pill,
        },
      ]}
    >
      <View
        style={{
          width: `${Math.max(0, Math.min(100, percent))}%`,
          height: 8,
          borderRadius: tokens.radius.pill,
          backgroundColor: strong ? colors.text : colors["text-3"],
        }}
      />
    </View>
  );
}

function BarRow({
  label,
  value,
  percent,
  strong = true,
  spoken,
}: {
  readonly label: string;
  readonly value: string;
  readonly percent: number;
  readonly strong?: boolean;
  readonly spoken: string;
}) {
  const large = useLargeText();
  const { tokens } = useTheme();
  return (
    <View
      accessibilityLabel={spoken}
      accessible
      style={[
        large ? styles.barRowStacked : styles.barRow,
        { gap: tokens.space["3"] },
      ]}
    >
      <Text numberOfLines={1} style={large ? null : styles.barLabel}>
        {label}
      </Text>
      <View style={large ? styles.barStacked : styles.barFill}>
        <Bar percent={percent} strong={strong} />
      </View>
      <Numerals family="ui" variant="phone-body" weight={600}>
        {value}
      </Numerals>
    </View>
  );
}

/** The partners played with most, with the record together. */
export function PartnerList({
  partners,
}: {
  readonly partners: readonly PartnerRecord[];
}) {
  const { tokens } = useTheme();
  if (!partners.length) return null;
  return (
    <View style={{ gap: tokens.space["3"] }}>
      <Text tone="text-2" variant="phone-meta" weight={600}>
        Partners
      </Text>
      {partners.map((partner) => {
        const losses = partner.matches - partner.wins;
        return (
          <BarRow
            key={partner.name}
            label={partner.name}
            percent={Math.round((partner.wins / partner.matches) * 100)}
            spoken={`With ${partner.name}: ${partner.wins} won, ${losses} lost`}
            value={recordText(partner.wins, losses)}
          />
        );
      })}
    </View>
  );
}

/** The last twelve results in order, oldest first. */
export function FormCard({
  summary,
}: {
  readonly summary: PerformanceSummary;
}) {
  const { colors, tokens } = useTheme();
  if (!summary.pulse.length) return null;
  return (
    <Card>
      <View style={[styles.spread, { gap: tokens.space["3"] }]}>
        <CardHead title={`Your last ${summary.pulse.length}`} />
        <Numerals family="ui" variant="phone-heading" weight={600}>
          {recordText(
            summary.recentWins,
            summary.recentCount - summary.recentWins,
          )}
        </Numerals>
      </View>
      <View
        accessibilityLabel={`Recent form, oldest first: ${summary.pulse.map((match) => (isWin(match) ? "win" : "loss")).join(", ")}`}
        accessible
        style={[styles.wrap, { gap: tokens.space["2"] }]}
      >
        {summary.pulse.map((match) => {
          const win = isWin(match);
          return (
            <View
              key={match.id}
              style={[
                styles.mark,
                {
                  backgroundColor: win ? colors.action : colors.surface,
                  borderColor: win ? colors.action : colors["line-strong"],
                },
              ]}
            >
              <Text
                maxFontSizeMultiplier={1.3}
                style={{ color: win ? colors["on-action"] : colors["text-2"] }}
                variant="phone-meta"
                weight={600}
              >
                {win ? "W" : "L"}
              </Text>
            </View>
          );
        })}
      </View>
      <Text tone="text-2" variant="phone-meta">
        {pulseText(summary)}
      </Text>
    </Card>
  );
}

/** What a win adds and a loss takes, on average. */
export function ImpactCard({
  summary,
}: {
  readonly summary: PerformanceSummary;
}) {
  return (
    <Card>
      <CardHead title="What results move" />
      <BarRow
        label="Average win"
        percent={impactWidth(summary.averageGain)}
        spoken={`Average rating gain ${summary.averageGain.toFixed(2)}`}
        value={`+${summary.averageGain.toFixed(2)}`}
      />
      <BarRow
        label="Average loss"
        percent={impactWidth(summary.averageLoss)}
        spoken={`Average rating loss ${summary.averageLoss.toFixed(2)}`}
        strong={false}
        value={`−${summary.averageLoss.toFixed(2)}`}
      />
      <Text tone="text-2" variant="phone-meta">
        Rating movement blends opponent strength, score shape, responsibility
        and verification confidence.
      </Text>
    </Card>
  );
}

/** One result that stood out: the biggest upset, the toughest loss. */
export function MomentCard({
  title,
  match,
  personId,
  line,
}: {
  readonly title: string;
  readonly match: RatedMatch;
  readonly personId: string;
  readonly line: string;
}) {
  const chance = Math.round(match.expectedWinProbability * 100);
  const opponent = matchSides(match, personId).opponent;
  return (
    <Card style={styles.moment}>
      <View
        accessibilityLabel={`${title}. Versus ${opponent}. ${chance}% chance before the match. ${line}`}
        accessible
        style={styles.momentBody}
      >
        <Text tone="text-2" variant="phone-meta" weight={600}>
          {title}
        </Text>
        <Numerals family="ui" variant="figure" weight={600}>
          {`${chance}%`}
        </Numerals>
        <Text numberOfLines={2} weight={600}>
          {`vs. ${opponent}`}
        </Text>
        <Text tone="text-2" variant="phone-meta">
          {line}
        </Text>
      </View>
    </Card>
  );
}

function TeamRow({
  match,
  side,
  won,
  personId,
  profiles,
}: {
  readonly match: RatedMatch;
  readonly side: "A" | "B";
  readonly won: boolean;
  readonly personId: string;
  readonly profiles: ReadonlyMap<string, MobilePerformanceParticipantProfile>;
}) {
  const { tokens } = useTheme();
  const team = match.participants.filter(
    (participant) => participant.side === side,
  );
  return (
    <View style={[styles.team, { gap: tokens.space["3"] }]}>
      <View style={[styles.people, { gap: tokens.space["2"] }]}>
        {team.map((participant) => {
          const profile = participant.personId
            ? profiles.get(participant.personId)
            : undefined;
          const rating =
            participant.personId === personId
              ? match.beforeDisplay
              : (profile?.dunaRating ??
                (participant.personId
                  ? previewRatingOf(participant.personId)
                  : undefined));
          return (
            <View
              key={participant.personId ?? participant.externalPersonId}
              style={[styles.person, { gap: tokens.space["2"] }]}
            >
              <PersonAvatar
                name={participant.name}
                photoUrl={profile?.avatarUrl ?? undefined}
                size={28}
              />
              <Text
                numberOfLines={1}
                style={styles.shrink}
                weight={won ? 600 : 500}
              >
                {team.length > 2
                  ? resultRosterName(participant.name)
                  : participant.name}
              </Text>
              <ProBadge rating={rating} />
              {rating !== undefined ? (
                <Numerals family="ui" tone="text-2" variant="micro">
                  {ratingText(rating)}
                </Numerals>
              ) : null}
            </View>
          );
        })}
      </View>
      <View style={[styles.sets, { gap: tokens.space["3"] }]}>
        {won ? <Icon name="check" size="inline" tone="positive" /> : null}
        {match.sets.map((set, index) => (
          <Numerals
            key={index}
            tone={won ? "text" : "text-2"}
            variant="phone-heading"
          >
            {String(side === "A" ? set.a : set.b)}
          </Numerals>
        ))}
      </View>
    </View>
  );
}

/**
 * A rated match: won or lost, the recap, what it did to the Duna Rating, and
 * the two teams over a hairline net. Opens the match.
 */
export function RatedMatchCard({
  match,
  personId,
  participantProfiles,
}: {
  readonly match: RatedMatch;
  readonly personId: string;
  readonly participantProfiles: readonly MobilePerformanceParticipantProfile[];
}) {
  const shell = useShell();
  const { colors, tokens } = useTheme();
  const win = isWin(match);
  const ownSide = match.participants.find(
    (participant) => participant.personId === personId,
  )?.side;
  const winningSide = ownSide
    ? win
      ? ownSide
      : ownSide === "A"
        ? "B"
        : "A"
    : undefined;
  const profiles = new Map(
    participantProfiles.map((profile) => [profile.id, profile]),
  );
  return (
    <Card
      accessibilityHint="Opens the match"
      accessibilityLabel={matchSentence(match, personId)}
      onPress={() => shell.open("result", { targetId: match.id })}
      testID={`result-card-${match.id}`}
    >
      <View style={[styles.spread, { gap: tokens.space["3"] }]}>
        <StatusChip tone={win ? "ok" : "neutral"}>
          {win ? "Won" : "Lost"}
        </StatusChip>
        <View style={styles.delta}>
          <Numerals family="ui" variant="phone-heading" weight={600}>
            {signedRating(match.delta)}
          </Numerals>
          <Text tone="text-2" variant="micro">
            Duna Rating
          </Text>
        </View>
      </View>
      <View style={{ gap: tokens.space["1"] }}>
        <Text numberOfLines={2} weight={600}>
          {match.matchTitle}
        </Text>
        <Text tone="text-2" variant="phone-meta">
          {`${matchDateText(match.occurredAt)} · ${Math.round(match.expectedWinProbability * 100)}% chance before the match`}
        </Text>
      </View>
      <View style={{ gap: tokens.space["1"] }}>
        <Text tone="text-2">{match.resultStory.summary}</Text>
        <Text tone="text-3" variant="micro">
          {match.resultStory.source === "ai" ? "Duna AI recap" : "Duna recap"}
        </Text>
      </View>
      <View>
        <TeamRow
          match={match}
          personId={personId}
          profiles={profiles}
          side="A"
          won={winningSide === "A"}
        />
        <View style={[styles.net, { backgroundColor: colors.line }]} />
        <TeamRow
          match={match}
          personId={personId}
          profiles={profiles}
          side="B"
          won={winningSide === "B"}
        />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  head: { flexShrink: 1, gap: 2 },
  spread: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  grid: { flexDirection: "row", flexWrap: "wrap" },
  cell: { flexBasis: "40%", flexGrow: 1, gap: 2 },
  cellStacked: { flexBasis: "100%", gap: 2 },
  wrap: { flexDirection: "row", flexWrap: "wrap" },
  track: { height: 8, overflow: "hidden" },
  barRow: { flexDirection: "row", alignItems: "center", minHeight: 32 },
  barRowStacked: { flexDirection: "column", alignItems: "stretch" },
  barLabel: { flexBasis: "34%", flexShrink: 1 },
  barFill: { flex: 1 },
  barStacked: { alignSelf: "stretch" },
  mark: {
    minWidth: 32,
    minHeight: 32,
    borderRadius: 16,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
  },
  moment: { flexBasis: "46%", flexGrow: 1 },
  momentBody: { gap: 4 },
  team: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 48,
    paddingVertical: 8,
  },
  people: { flex: 1 },
  person: { flexDirection: "row", alignItems: "center" },
  shrink: { flexShrink: 1 },
  sets: { flexDirection: "row", alignItems: "center" },
  delta: { alignItems: "flex-end" },
  net: { height: StyleSheet.hairlineWidth },
});
