/**
 * The matches on the club's courts on the chosen day: the court, when it is
 * played (or that it is live), both teams, and the way to the scorer. A live
 * match is the only thing on the calendar drawn with the live role.
 */
import { StyleSheet, View } from "react-native";
import {
  EmptyState,
  LiveZone,
  StatusChip,
  Text,
  useTheme,
} from "@duna/ui/native";
import { useProRuntime, type OperatorMatches } from "../../../runtime";
import { Card, SectionHead } from "../../app/ui";
import {
  calendarDateKey,
  formatCalendarTime,
} from "../../shared/calendar-time";
import { previewOperatorMatches } from "../../shared/preview-operator-matches";
import { ActionButton } from "../session/parts";

type Match = OperatorMatches[number];

/** The day's matches: live first, then by time. Matches with no time show on every day. */
export function matchesOn(
  matches: OperatorMatches,
  date: string,
  timezone: string,
): Match[] {
  return matches
    .filter(
      (match) =>
        !match.scheduledAt ||
        calendarDateKey(new Date(match.scheduledAt), timezone) === date,
    )
    .sort((left, right) => {
      if (left.status !== right.status) return left.status === "live" ? -1 : 1;
      return (
        Date.parse(left.scheduledAt ?? "") - Date.parse(right.scheduledAt ?? "")
      );
    });
}

function Team({ team }: { readonly team: Match["teamA"] }) {
  const { colors } = useTheme();
  const ratings = team.people
    .map((player) => player.ratingDisplay.toFixed(2))
    .join(" · ");
  return (
    <View
      accessibilityLabel={`${team.name}. ${
        ratings
          ? `Ratings ${ratings.replaceAll(" · ", " and ")}`
          : "Ratings pending"
      }`}
      accessible
      style={styles.team}
    >
      <View style={styles.avatars}>
        {team.people.slice(0, 2).map((player) => (
          <View
            key={player.id}
            style={[
              styles.avatar,
              {
                backgroundColor: colors["surface-sunken"],
                borderColor: colors.surface,
              },
            ]}
          >
            <Text
              maxFontSizeMultiplier={1.3}
              tone="text-2"
              variant="micro"
              weight={600}
            >
              {player.initials}
            </Text>
          </View>
        ))}
      </View>
      <View style={styles.flex}>
        <Text variant="phone-body" weight={600}>
          {team.name}
        </Text>
        <Text tabular tone="text-2" variant="phone-meta">
          {ratings || "Ratings pending"}
        </Text>
      </View>
    </View>
  );
}

export function CourtMatches({
  date,
  timezone,
  onScore,
}: {
  readonly date: string;
  readonly timezone: string;
  readonly onScore: (matchId?: string) => void;
}) {
  const { matches, mode } = useProRuntime();
  const { tokens } = useTheme();
  const visible = matchesOn(
    mode === "preview" ? previewOperatorMatches() : (matches ?? []),
    date,
    timezone,
  );
  return (
    <View style={{ gap: tokens.space["2"] }} testID="calendar-matches">
      <SectionHead title="On your courts" />
      <Text tone="text-2" variant="phone-meta">
        {visible.length === 1 ? "1 match" : `${visible.length} matches`}
      </Text>
      {visible.length === 0 ? (
        <EmptyState
          compact
          text="Hosted and event matches appear here when their venue, program or event belongs to this organization."
          title="No matches on this day"
        />
      ) : null}
      {visible.map((match) => {
        const live = match.status === "live";
        return (
          <Card key={match.id} testID={`calendar-match-${match.id}`}>
            <View style={styles.top}>
              <Text style={styles.flex} variant="phone-body" weight={600}>
                {match.courtName ?? "Court pending"}
              </Text>
              {live ? (
                <LiveZone>
                  <StatusChip tone="live">Live now</StatusChip>
                </LiveZone>
              ) : (
                <Text tabular tone="text-2" variant="phone-meta" weight={600}>
                  {match.scheduledAt
                    ? formatCalendarTime(match.scheduledAt, timezone)
                    : "Time pending"}
                </Text>
              )}
            </View>
            <Text tone="text-2" variant="phone-meta">
              {[match.venueName, match.sessionTitle, match.divisionName]
                .filter(Boolean)
                .join(" · ")}
            </Text>
            <Team team={match.teamA} />
            <Team team={match.teamB} />
            <ActionButton
              hint={`${match.teamA.name} versus ${match.teamB.name}`}
              icon="score"
              kind={live ? "primary" : "secondary"}
              label={live ? "Resume scoring" : "Open match and score"}
              onPress={() => onScore(match.id)}
              testID={`calendar-match-score-${match.id}`}
            />
          </Card>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  top: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 8,
  },
  team: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44 },
  avatars: { flexDirection: "row", gap: 4 },
  avatar: {
    minWidth: 32,
    minHeight: 32,
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
  },
});
