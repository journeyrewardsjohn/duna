/**
 * Find a player or a team in a pro tournament (M-TOUR), as "Find a player"
 * does in a Duna event: type two letters of a first name, a last name or a
 * team; each result says where the team is now and opens its path. The
 * search runs on the event the app already holds, so it works without
 * another request.
 */
import { useContext, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import {
  EmptyState,
  ErrorState,
  Icon,
  LoadingState,
  Rise,
  StatusChip,
  Text,
  useHaptics,
  useTheme,
} from "@duna/ui/native";
import { RouteEntryContext, useShell } from "../../app/ShellContext";
import { usePaneEdges } from "../../app/ui";
import { TeamAvatars } from "../event-day/parts";
import { useLargeText } from "../messages/parts";
import { DunaTextInput } from "../score/duna-text";
import { useReadableInset } from "../score/parts";
import { countryFlag } from "./pro-tour-format";
import {
  TOUR_SEARCH_MIN,
  searchTour,
  tourFreshness,
  type TourSearchResult,
} from "./tour-model";
import { TourTop } from "./tour-parts";
import { useProEvent } from "./use-pro-event";

const PRESSED = { opacity: 0.6 } as const;

function ResultRow({
  result,
  onOpen,
}: {
  readonly result: TourSearchResult;
  readonly onOpen?: () => void;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const large = useLargeText();
  const players = result.players.join(" / ");
  const body = (
    <>
      <TeamAvatars
        ground={colors.ground}
        name={result.players.length ? players : result.label}
        size={40}
      />
      <View style={[styles.flex, { gap: tokens.space["1"] }]}>
        <Text numberOfLines={2} variant="phone-body" weight={600}>
          {[countryFlag(result.countryCode), result.label]
            .filter(Boolean)
            .join(" ")}
        </Text>
        {players && players !== result.label ? (
          <Text numberOfLines={2} tone="text-2" variant="phone-meta">
            {players}
          </Text>
        ) : null}
        <StatusChip size="sm" tone={result.status.tone}>
          {result.status.text}
        </StatusChip>
      </View>
      {onOpen ? (
        <Icon name="chevron-right" size="inline" tone="text-3" />
      ) : null}
    </>
  );
  const frame = [
    styles.result,
    large ? styles.resultStacked : null,
    {
      gap: tokens.space["3"],
      paddingVertical: tokens.space["3"],
      borderBottomColor: colors.line,
    },
  ];
  if (!onOpen) return <View style={frame}>{body}</View>;
  return (
    <Pressable
      accessibilityHint="Opens the team's path"
      accessibilityLabel={`${result.label}. ${result.status.text}`}
      accessibilityRole="button"
      onPress={() => {
        haptics.selection();
        onOpen();
      }}
      style={({ pressed }) => [frame, pressed ? PRESSED : null]}
      testID={`tour-result-${result.key}`}
    >
      {body}
    </Pressable>
  );
}

export function ProPlayersScreen() {
  const entry = useContext(RouteEntryContext);
  const shell = useShell();
  const edges = usePaneEdges();
  const inset = useReadableInset();
  const { colors, tokens } = useTheme();
  const slug = entry?.targetId ?? "";
  const data = useProEvent(slug);
  const event = data.event;
  const [query, setQuery] = useState("");
  const stale = Boolean(
    event?.live && event && tourFreshness(event, data.now).stale,
  );
  const results = useMemo(
    () => (event ? searchTour(event, query, stale) : []),
    [event, query, stale],
  );
  const asked = query.trim();

  return (
    <View
      style={[styles.fill, { backgroundColor: colors.ground }]}
      testID="pro-players"
    >
      <TourTop
        line={event?.name ?? "Any team in the event, and where it is"}
        testID="pro-players-band"
        title="Find a player"
      />
      <ScrollView
        contentContainerStyle={{
          paddingTop: tokens.space["4"],
          paddingBottom: edges.bottom + tokens.space["8"],
          paddingLeft: edges.left + inset,
          paddingRight: edges.right + inset,
          gap: tokens.space["3"],
        }}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
      >
        {!event ? (
          data.phase === "failed" ? (
            <ErrorState
              onRetry={data.refresh}
              reference={data.reference}
              text="The event could not load, so there is nothing to search yet."
            />
          ) : data.phase === "missing" ? (
            <EmptyState
              text="It may have been removed from the tour's calendar."
              title="This event isn't available"
            />
          ) : (
            <LoadingState loading label="Loading the event" skeleton="row" />
          )
        ) : (
          <>
            <View
              style={[
                styles.field,
                {
                  gap: tokens.space["2"],
                  paddingHorizontal: tokens.space["4"],
                  borderRadius: tokens.radius.pill,
                  borderColor: colors.line,
                  backgroundColor: colors.surface,
                },
              ]}
            >
              <Icon name="search" size="control" tone="text-2" />
              <DunaTextInput
                accessibilityLabel="Search players and teams"
                autoCapitalize="words"
                autoCorrect={false}
                autoFocus
                clearButtonMode="while-editing"
                onChangeText={setQuery}
                placeholder="A first name, a last name or a team"
                returnKeyType="search"
                style={styles.input}
                testID="tour-player-search"
                value={query}
              />
            </View>
            {asked.length < TOUR_SEARCH_MIN ? (
              <EmptyState
                compact
                text="Type two letters. Each result shows where the team is now and opens its path through the event."
                title="Who are you looking for?"
              />
            ) : results.length ? (
              <Rise trigger={asked}>
                <View testID="tour-results">
                  {results.map((result) => (
                    <ResultRow
                      key={result.key ?? result.label}
                      onOpen={
                        result.key
                          ? () =>
                              shell.open("proTeam", {
                                targetId: event.slug,
                                subject: result.key,
                              })
                          : undefined
                      }
                      result={result}
                    />
                  ))}
                </View>
              </Rise>
            ) : (
              <EmptyState
                compact
                text="Search matches the start of a first name, a last name or a team name on this event's entry list."
                title={`No one found for "${asked}"`}
              />
            )}
            {asked.length >= TOUR_SEARCH_MIN && results.length ? (
              <Text tone="text-2" variant="phone-meta">
                {`Showing ${results.length} for "${asked}".`}
              </Text>
            ) : null}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  flex: { flex: 1, minWidth: 0 },
  field: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 52,
    borderWidth: 1,
  },
  input: { flex: 1, minHeight: 48 },
  result: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  resultStacked: { alignItems: "flex-start" },
});
