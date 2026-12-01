/**
 * A team's path through a pro tournament (M-TOUR): where it is now, what it
 * plays next, every match it has played in order, its pool and its matches
 * in the bracket. Only what the results fix: no odds and no "likely".
 */
import { useContext, useMemo } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import {
  BracketMatch,
  EmptyState,
  ErrorState,
  LoadingState,
  PoolTable,
  Rise,
  StatusChip,
  Text,
  bracketMatchLabel,
  useTheme,
} from "@duna/ui/native";
import { RouteEntryContext, useShell } from "../../app/ShellContext";
import { Row, usePaneEdges } from "../../app/ui";
import { MatchLink, Section } from "../event-day/parts";
import { useReadableInset } from "../score/parts";
import { countryFlag } from "./pro-tour-format";
import {
  teamStatus,
  tourBracket,
  tourFreshness,
  tourMatchView,
  tourPath,
} from "./tour-model";
import { MatchCard, SourceLine, TourTop } from "./tour-parts";
import { useProEvent } from "./use-pro-event";

export function ProTeamScreen() {
  const entry = useContext(RouteEntryContext);
  const shell = useShell();
  const edges = usePaneEdges();
  const inset = useReadableInset();
  const { colors, tokens } = useTheme();
  const slug = entry?.targetId ?? "";
  const teamKey = entry?.subject ?? "";
  const data = useProEvent(slug);
  const event = data.event;
  const freshness = useMemo(
    () => (event ? tourFreshness(event, data.now) : undefined),
    [data.now, event],
  );
  const stale = Boolean(event?.live && freshness?.stale);
  const path = useMemo(
    () => (event ? tourPath(event, teamKey, stale) : undefined),
    [event, stale, teamKey],
  );
  const bracket = useMemo(
    () =>
      event
        ? tourBracket(event, { stale, followed: teamKey }).flatMap((round) =>
            round.matches
              .filter((match) => match.teams.some((team) => team.followed))
              .map((match) => ({ round: round.name, match })),
          )
        : [],
    [event, stale, teamKey],
  );

  if (!event || !freshness) {
    return (
      <View style={[styles.fill, { backgroundColor: colors.ground }]}>
        <TourTop title="Team" />
        {data.phase === "failed" ? (
          <ErrorState
            onRetry={data.refresh}
            reference={data.reference}
            style={{ margin: tokens.space["4"] }}
            text="The team could not load."
          />
        ) : data.phase === "missing" ? (
          <EmptyState
            text="Its event is no longer on the tour's calendar."
            title="This team isn't available"
          />
        ) : (
          <View style={{ padding: tokens.space["4"] }}>
            <LoadingState loading label="Loading the team" skeleton="card" />
          </View>
        )}
      </View>
    );
  }
  if (!path) {
    return (
      <View
        style={[styles.fill, { backgroundColor: colors.ground }]}
        testID="pro-team-unavailable"
      >
        <TourTop line={event.name} title="Team" />
        <EmptyState
          action={{
            label: "Open the event",
            onPress: () => shell.open("proEvent", { targetId: event.slug }),
          }}
          text="This team has no match in the event's draw."
          title="No path to show"
        />
      </View>
    );
  }

  const timezone = event.editorial.timezone;
  const status = teamStatus(path.matches, { timezone, stale });
  const openMatch = (matchId: string) =>
    shell.open("proMatch", { targetId: event.slug, subject: matchId });
  const players = path.team.players.map((player) => player.name).join(" / ");
  const now = path.live ?? path.next;

  return (
    <View
      style={[styles.fill, { backgroundColor: colors.ground }]}
      testID="pro-team"
    >
      <ScrollView
        contentContainerStyle={{
          paddingBottom: edges.bottom + tokens.space["8"],
        }}
      >
        <TourTop
          line={[
            countryFlag(path.team.countryCode),
            players !== path.team.label ? players : null,
            path.team.seed ? `Seed ${path.team.seed}` : null,
          ]
            .filter(Boolean)
            .join(" · ")}
          testID="pro-team-band"
          title={path.team.label}
        >
          <View style={[styles.chips, { gap: tokens.space["2"] }]}>
            <StatusChip tone={status.tone}>{status.text}</StatusChip>
            {path.finish ? (
              <StatusChip tone="ok">{path.finish}</StatusChip>
            ) : null}
            {path.record ? (
              <Text
                style={{ color: colors["on-sf-muted"] }}
                variant="phone-meta"
              >
                {path.record}
              </Text>
            ) : null}
          </View>
          <SourceLine freshness={freshness} onSurface />
        </TourTop>

        <Rise>
          <View
            style={{
              paddingTop: tokens.space["5"],
              paddingLeft: edges.left + inset,
              paddingRight: edges.right + inset,
              gap: tokens.space["6"],
            }}
          >
            {now ? (
              <Section
                testID="pro-team-now"
                title={path.live ? "On court now" : "Next match"}
              >
                <MatchCard
                  onOpen={() => openMatch(now.id)}
                  view={tourMatchView(now, { timezone, stale })}
                />
              </Section>
            ) : null}

            <Section
              note="Every match, in playing order."
              testID="pro-team-path"
              title="Path"
            >
              <View style={{ gap: tokens.space["3"] }}>
                {path.matches.map((match) => (
                  <MatchCard
                    key={match.id}
                    onOpen={() => openMatch(match.id)}
                    testID={`pro-team-match-${match.id}`}
                    view={tourMatchView(match, { timezone, stale })}
                  />
                ))}
              </View>
            </Section>

            {bracket.length ? (
              <Section testID="pro-team-bracket" title="In the bracket">
                <View style={{ gap: tokens.space["2"] }}>
                  {bracket.map(({ round, match }) =>
                    match.status === "tbd" ? (
                      <BracketMatch
                        key={match.id}
                        match={match}
                        roundName={round}
                      />
                    ) : (
                      <MatchLink
                        key={match.id}
                        label={bracketMatchLabel(match, round)}
                        onOpen={() => openMatch(match.id)}
                      >
                        <BracketMatch match={match} roundName={round} />
                      </MatchLink>
                    ),
                  )}
                </View>
              </Section>
            ) : null}

            {path.pool ? (
              <Section testID="pro-team-pool" title={path.pool.caption}>
                <PoolTable caption={path.pool.caption} rows={path.pool.rows} />
              </Section>
            ) : null}

            <Row
              icon="tournament"
              onPress={() => shell.open("proEvent", { targetId: event.slug })}
              summary="Matchups, the draw and the schedule"
              testID="pro-team-event"
              title={event.name}
            />
          </View>
        </Rise>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  chips: { flexDirection: "row", alignItems: "center", flexWrap: "wrap" },
});
