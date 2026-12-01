/**
 * Pro Tour (M-TOUR, replacing the Pro Tour sheet): the tournaments Duna does
 * not run, listed the way Duna Live lists its own. What is in play first,
 * then the calendar; one search across events, cities, tours and the teams
 * on court this week. Each event opens as a Duna Live event.
 *
 * Only what the app already reads (`public.proCoverage`). A feed that has
 * gone quiet on a live event says "Results delayed", never "Live".
 */
import { useMemo, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import {
  EmptyState,
  Icon,
  LoadingState,
  Rise,
  StatusChip,
  Text,
  useTheme,
  type StatusTone,
} from "@duna/ui/native";
import { searchProEvents, sortProEvents } from "../../../pro-tour";
import { usePlayerRuntime } from "../../../runtime";
import { useShell } from "../../app/ShellContext";
import { Card, SectionHead, usePaneEdges } from "../../app/ui";
import { DunaTextInput } from "../score/duna-text";
import { formatProEventDates } from "./pro-tour-format";
import { PREVIEW_TOUR_SLUG, previewTourEvent } from "./preview-pro-tour";
import { TOUR_STALE_LIVE_MS } from "./tour-model";
import { Columns, TourMark, TourTop, useTourInset } from "./tour-parts";

/** What the list needs of an event (the coverage event is assignable). */
interface ListedEvent {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly location?: string | null;
  readonly genderCategory: string;
  readonly startsOn?: string | null;
  readonly endsOn?: string | null;
  readonly status: string;
  readonly live: boolean;
  readonly source: string;
  readonly lastSyncedAt?: string;
  readonly liveMatchCount?: number;
  readonly currentRound?: string | null;
}

function eventChip(
  event: ListedEvent,
  now: number,
): { readonly tone: StatusTone; readonly text: string } {
  if (event.live) {
    const at = event.lastSyncedAt ? Date.parse(event.lastSyncedAt) : NaN;
    if (!Number.isFinite(at) || now - at > TOUR_STALE_LIVE_MS)
      return { tone: "warn", text: "Results delayed" };
    return {
      tone: "live",
      text: event.currentRound ? `Live, ${event.currentRound}` : "Live now",
    };
  }
  if (event.status === "completed")
    return { tone: "neutral", text: "Finished" };
  if (event.status === "upcoming") return { tone: "neutral", text: "Upcoming" };
  return {
    tone: "neutral",
    text: event.status.replace(/^./, (c) => c.toUpperCase()),
  };
}

function EventCard({
  event,
  now,
  onOpen,
}: {
  readonly event: ListedEvent;
  readonly now: number;
  readonly onOpen: () => void;
}) {
  const { tokens } = useTheme();
  const chip = eventChip(event, now);
  const dates = formatProEventDates(event.startsOn, event.endsOn);
  const meta = [dates, event.location].filter(Boolean).join(" · ");
  return (
    <Card
      accessibilityHint="Opens the event"
      accessibilityLabel={[event.name, chip.text, event.genderCategory, meta]
        .filter(Boolean)
        .join(". ")}
      onPress={onOpen}
      style={{ gap: tokens.space["2"] }}
      testID={`tour-event-${event.slug}`}
    >
      <View style={[styles.row, { gap: tokens.space["2"] }]}>
        <StatusChip size="sm" tone={chip.tone}>
          {chip.text}
        </StatusChip>
        <View style={styles.flex} />
        <TourMark source={event.source} />
      </View>
      <View style={[styles.row, { gap: tokens.space["2"] }]}>
        <View style={[styles.flex, { gap: tokens.space["1"] }]}>
          <Text numberOfLines={2} variant="phone-heading">
            {event.name}
          </Text>
          <Text numberOfLines={2} tone="text-2" variant="phone-meta">
            {[event.genderCategory, meta].filter(Boolean).join(" · ")}
          </Text>
        </View>
        <Icon name="chevron-right" size="inline" tone="text-3" />
      </View>
    </Card>
  );
}

/** Teams on court this week whose name or a player's name starts with the query. */
function teamHits(
  matches: readonly {
    readonly id: string;
    readonly canonicalPath?: string;
    readonly teamA: { readonly label: string };
    readonly teamB: { readonly label: string };
  }[],
  query: string,
): readonly {
  readonly key: string;
  readonly label: string;
  readonly opponent: string;
  readonly eventSlug: string;
  readonly matchId: string;
}[] {
  const needle = query.trim().toLocaleLowerCase();
  if (needle.length < 2) return [];
  const hits = new Map<
    string,
    {
      readonly key: string;
      readonly label: string;
      readonly opponent: string;
      readonly eventSlug: string;
      readonly matchId: string;
    }
  >();
  for (const match of matches) {
    const slug = match.canonicalPath?.match(/^\/events\/([^/?#]+)/)?.[1];
    if (!slug) continue;
    for (const [team, other] of [
      [match.teamA, match.teamB],
      [match.teamB, match.teamA],
    ] as const) {
      if (team.label === "TBD") continue;
      const found = team.label
        .toLocaleLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .some((word) => word.startsWith(needle));
      const key = `${slug}:${team.label}`;
      if (found && !hits.has(key))
        hits.set(key, {
          key,
          label: team.label,
          opponent: other.label,
          eventSlug: decodeURIComponent(slug),
          matchId: match.id,
        });
    }
  }
  return [...hits.values()].slice(0, 8);
}

export function ProTourScreen() {
  const runtime = usePlayerRuntime();
  const shell = useShell();
  const edges = usePaneEdges();
  const inset = useTourInset();
  const { colors, tokens } = useTheme();
  const [query, setQuery] = useState("");
  const now = Date.now();
  const coverage = runtime.proCoverage;
  const preview = runtime.mode === "preview";

  const events = useMemo<readonly ListedEvent[]>(() => {
    const listed: readonly ListedEvent[] = sortProEvents(
      coverage?.events ?? [],
    );
    if (!preview || listed.some((event) => event.live)) return listed;
    // The preview has no account: when nothing real is in play it leads
    // with Duna's own example, so an event in play can be looked at.
    const example = previewTourEvent(Date.now(), PREVIEW_TOUR_SLUG);
    return [
      {
        ...example,
        name: `${example.name} (example)`,
        liveMatchCount: 1,
        currentRound: "Semifinals",
      },
      ...listed,
    ];
  }, [coverage?.events, preview]);

  const searching = query.trim().length > 0;
  const found = useMemo(
    () => (searching ? searchProEvents(events, query) : []),
    [events, query, searching],
  );
  const teams = useMemo(
    () => (searching ? teamHits(coverage?.matches ?? [], query) : []),
    [coverage?.matches, query, searching],
  );
  const live = events.filter((event) => event.live);
  const rest = events.filter((event) => !event.live);
  const open = (slug: string) => shell.open("proEvent", { targetId: slug });

  return (
    <View
      style={[styles.fill, { backgroundColor: colors.ground }]}
      testID="pro-tour"
    >
      <TourTop
        line="Tournaments Duna does not run, from the tours' published results."
        testID="pro-tour-band"
        title="Pro Tour"
      >
        {live.length ? (
          <StatusChip tone="live">
            {live.length === 1
              ? "1 event in play"
              : `${live.length} events in play`}
          </StatusChip>
        ) : null}
      </TourTop>
      <ScrollView
        contentContainerStyle={{
          paddingTop: tokens.space["4"],
          paddingBottom: edges.bottom + tokens.space["8"],
          paddingLeft: edges.left + inset,
          paddingRight: edges.right + inset,
          gap: tokens.space["4"],
        }}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
      >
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
            accessibilityLabel="Search events, cities, tours and teams"
            autoCapitalize="words"
            autoCorrect={false}
            clearButtonMode="while-editing"
            onChangeText={setQuery}
            placeholder="An event, a city, a tour or a player"
            returnKeyType="search"
            style={styles.input}
            testID="tour-search-input"
            value={query}
          />
        </View>

        {searching ? (
          <Rise trigger={query.trim()}>
            <View style={{ gap: tokens.space["4"] }}>
              {found.length ? (
                <View style={{ gap: tokens.space["3"] }}>
                  <SectionHead title="Events" />
                  {found.map((event) => (
                    <EventCard
                      event={event}
                      key={event.id}
                      now={now}
                      onOpen={() => open(event.slug)}
                    />
                  ))}
                </View>
              ) : null}
              {teams.length ? (
                <View style={{ gap: tokens.space["3"] }}>
                  <SectionHead title="Teams on court this week" />
                  {teams.map((team) => (
                    <Card
                      accessibilityHint="Opens the match"
                      accessibilityLabel={`${team.label}, against ${team.opponent}`}
                      key={team.key}
                      onPress={() =>
                        shell.open("proMatch", {
                          targetId: team.eventSlug,
                          subject: team.matchId,
                        })
                      }
                      style={{ gap: tokens.space["1"] }}
                    >
                      <Text variant="phone-body" weight={600}>
                        {team.label}
                      </Text>
                      <Text tone="text-2" variant="phone-meta">
                        {`Against ${team.opponent}`}
                      </Text>
                    </Card>
                  ))}
                </View>
              ) : null}
              {!found.length && !teams.length ? (
                <EmptyState
                  compact
                  text="Search matches an event's name, city or tour, and the start of a player's or a team's name. To find anyone in one event, open the event and choose Find a player."
                  title={`Nothing found for "${query.trim()}"`}
                />
              ) : null}
            </View>
          </Rise>
        ) : !events.length ? (
          coverage === undefined && runtime.client ? (
            <LoadingState
              loading
              label="Loading the tour calendar"
              skeleton="card"
            />
          ) : (
            <EmptyState
              action={
                runtime.refresh
                  ? {
                      label: "Try again",
                      onPress: () => void runtime.refresh?.(),
                    }
                  : undefined
              }
              text="No live or upcoming pro events reached Duna. This list fills when the tours publish them."
              title="No pro events to show"
            />
          )
        ) : (
          <Rise>
            <View style={{ gap: tokens.space["5"] }}>
              {live.length ? (
                <View style={{ gap: tokens.space["3"] }} testID="tour-live">
                  <SectionHead title="In play" />
                  <Columns>
                    {live.map((event) => (
                      <EventCard
                        event={event}
                        key={event.id}
                        now={now}
                        onOpen={() => open(event.slug)}
                      />
                    ))}
                  </Columns>
                </View>
              ) : null}
              {rest.length ? (
                <View style={{ gap: tokens.space["3"] }} testID="tour-calendar">
                  <SectionHead
                    title={live.length ? "Other events" : "Tour calendar"}
                  />
                  <Columns>
                    {rest.map((event) => (
                      <EventCard
                        event={event}
                        key={event.id}
                        now={now}
                        onOpen={() => open(event.slug)}
                      />
                    ))}
                  </Columns>
                </View>
              ) : null}
            </View>
          </Rise>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  flex: { flex: 1, minWidth: 0 },
  row: { flexDirection: "row", alignItems: "center" },
  field: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 52,
    borderWidth: 1,
  },
  input: { flex: 1, minHeight: 48 },
});
