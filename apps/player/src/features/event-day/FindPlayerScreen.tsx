/**
 * Find a player in an event (M-LIVE). "Where is Mara?": two letters, and
 * each result already says the team, the court and whether they are playing
 * now. Typing is debounced, a newer search abandons the older request, and
 * the previous results stay while the next ones load (`useLiveSearch`).
 *
 * Privacy is the server's: a junior is found by first name or team and shows
 * as "First L." with no photo; a hidden player is found only as their team.
 * In a wide pane the chosen player's day shows beside the results.
 */
import { report } from "@duna/observability";
import { useContext, useEffect, useMemo, useState } from "react";
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type LayoutChangeEvent,
} from "react-native";
import {
  EmptyState,
  ErrorState,
  Icon,
  Rise,
  Surface,
  Text,
  Title,
  UpdatingLine,
  useHaptics,
  useLiveSearch,
  useTheme,
} from "@duna/ui/native";
import { usePlayerRuntime } from "../../../runtime";
import {
  RouteChromeContext,
  RouteEntryContext,
  useShell,
} from "../../app/ShellContext";
import { usePaneEdges } from "../../app/ui";
import { PersonAvatar } from "../../shared/PersonAvatar";
import { useLargeText } from "../messages/parts";
import { DunaTextInput } from "../score/duna-text";
import { StatusWords, SurfaceTopRow, TeamAvatars } from "./parts";
import { PlayerDay, subjectKey, type DaySubject } from "./PlayerDay";
import { previewEvent, previewSearch } from "./preview-event-day";
import type { PlayerSearchResult } from "./types";

const WIDE = 700;
const PRESSED = { opacity: 0.86, transform: [{ scale: 0.99 }] } as const;

function subjectOf(result: PlayerSearchResult): DaySubject {
  return result.kind === "player" && result.playerKey
    ? { kind: "player", playerKey: result.playerKey }
    : { kind: "team", teamId: result.team.id };
}

function ResultRow({
  result,
  timezone,
  selected,
  onOpen,
}: {
  readonly result: PlayerSearchResult;
  readonly timezone: string;
  readonly selected: boolean;
  readonly onOpen: () => void;
}) {
  const { colors, tokens } = useTheme();
  const large = useLargeText();
  const haptics = useHaptics();
  const detail =
    result.kind === "team"
      ? `Team, ${result.division.name}`
      : `${result.team.name}, ${result.division.name}`;
  return (
    <Pressable
      accessibilityHint="Opens their day"
      accessibilityLabel={`${result.name}. ${detail}.`}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={() => {
        haptics.selection();
        onOpen();
      }}
      style={({ pressed }) => [
        large ? styles.rowStacked : styles.row,
        {
          gap: tokens.space["3"],
          paddingVertical: tokens.space["3"],
          paddingHorizontal: tokens.space["3"],
          marginHorizontal: -tokens.space["3"],
          borderRadius: tokens.radius.xl,
          backgroundColor: selected ? colors["surface-subtle"] : "transparent",
        },
        pressed ? PRESSED : null,
      ]}
      testID={`player-result-${result.playerKey ?? result.team.id}`}
    >
      <View style={[styles.row, styles.flex, { gap: tokens.space["3"] }]}>
        {result.kind === "team" ? (
          <TeamAvatars ground={colors.ground} name={result.name} size={36} />
        ) : result.avatarUrl ? (
          <Image
            accessibilityIgnoresInvertColors
            source={{ uri: result.avatarUrl }}
            style={styles.photo}
          />
        ) : (
          <PersonAvatar name={result.name} size={44} />
        )}
        <View style={styles.flex}>
          <Text variant="phone-body" weight={600}>
            {result.name}
          </Text>
          <Text tone="text-2" variant="phone-meta">
            {detail}
          </Text>
        </View>
      </View>
      <StatusWords status={result.status} timezone={timezone} />
    </Pressable>
  );
}

export function FindPlayerScreen() {
  const entry = useContext(RouteEntryContext);
  const chrome = useContext(RouteChromeContext);
  const shell = useShell();
  const runtime = usePlayerRuntime();
  const edges = usePaneEdges();
  const haptics = useHaptics();
  const { colors, tokens } = useTheme();
  const slug = entry?.targetId ?? "";
  const preview = runtime.mode === "preview";
  const reader = runtime.publicClient ?? runtime.client;
  const [width, setWidth] = useState(0);
  const [onlyPlaying, setOnlyPlaying] = useState(false);
  const [chosen, setChosen] = useState<DaySubject | null>(null);
  const [event, setEvent] = useState<{ title: string; timezone: string }>();
  const wide = width >= WIDE;

  useEffect(() => {
    if (preview) {
      setEvent(previewEvent);
      return;
    }
    if (!reader || !slug) return;
    let active = true;
    void reader.public.live.snapshot
      .query({ slug })
      .then((answer) => {
        if (active && answer.changed) setEvent(answer.event);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [preview, reader, slug]);

  const search = useLiveSearch<PlayerSearchResult>(async (query, signal) => {
    if (preview) return previewSearch(query, Date.now());
    if (!reader) return [];
    const answer = await reader.public.live.eventPlayers.query(
      { slug, query },
      { signal },
    );
    return answer.results;
  });
  // Preview builds: a first search from the link, for screenshots.
  const seed = preview ? entry?.prompt : undefined;
  const setQuery = search.setQuery;
  useEffect(() => {
    if (seed) setQuery(seed);
  }, [seed, setQuery]);

  const shown = useMemo(
    () =>
      onlyPlaying
        ? search.results.filter(
            (result) =>
              result.status.kind === "live" || result.status.kind === "called",
          )
        : search.results,
    [onlyPlaying, search.results],
  );
  const reference = useMemo(
    () =>
      search.status === "failed"
        ? report(search.error, { event: "player.live.search.failed" })
        : undefined,
    [search.status, search.error],
  );
  const timezone =
    event?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const open = (result: PlayerSearchResult) => {
    const subject = subjectOf(result);
    if (wide) setChosen(subject);
    else
      shell.open("eventPlayer", {
        targetId: slug,
        subject: subjectKey(subject),
        push: true,
      });
  };

  const list = (
    <ScrollView
      contentContainerStyle={{
        paddingTop: tokens.space["4"],
        paddingLeft: edges.left + tokens.space["4"],
        paddingRight: (wide ? 0 : edges.right) + tokens.space["4"],
        paddingBottom: edges.bottom + tokens.space["8"],
        gap: tokens.space["3"],
      }}
      keyboardDismissMode="on-drag"
      keyboardShouldPersistTaps="handled"
      style={wide ? styles.listWide : styles.flex}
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
          accessibilityLabel="Search players and teams"
          autoCapitalize="words"
          autoCorrect={false}
          autoFocus={!seed}
          clearButtonMode="while-editing"
          onChangeText={search.setQuery}
          placeholder="A first name, a last name or a team"
          returnKeyType="search"
          style={styles.input}
          testID="player-search-input"
          value={search.query}
        />
      </View>
      <View style={[styles.row, styles.wrap, { gap: tokens.space["2"] }]}>
        {(
          [
            [false, "Everyone"],
            [true, "Playing now"],
          ] as const
        ).map(([value, label]) => {
          const selected = onlyPlaying === value;
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected }}
              key={label}
              onPress={() => {
                if (!selected) haptics.selection();
                setOnlyPlaying(value);
              }}
              style={[
                styles.filter,
                {
                  borderRadius: tokens.radius.pill,
                  borderColor: selected ? colors.action : colors.line,
                  backgroundColor: selected ? colors.surface : "transparent",
                  borderWidth: selected ? 1.5 : 1,
                },
              ]}
            >
              <Text variant="phone-meta" weight={600}>
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <UpdatingLine active={search.status === "loading"} label="Searching" />
      {search.status === "failed" ? (
        <ErrorState
          compact
          onRetry={search.retry}
          reference={reference}
          text="We couldn't search the event. Earlier results are still below."
          title="Search did not go through"
        />
      ) : null}
      {search.status === "short" ? (
        <EmptyState
          compact
          text="Type two letters. Each result shows the court and whether they are playing now."
          title="Who are you looking for?"
        />
      ) : shown.length ? (
        <Rise trigger={search.answered}>
          <View testID="player-results">
            {shown.map((result) => {
              const subject = subjectOf(result);
              return (
                <ResultRow
                  key={subjectKey(subject)}
                  onOpen={() => open(result)}
                  result={result}
                  selected={
                    wide &&
                    chosen !== null &&
                    subjectKey(chosen) === subjectKey(subject)
                  }
                  timezone={timezone}
                />
              );
            })}
          </View>
        </Rise>
      ) : search.status === "ready" ? (
        <EmptyState
          compact
          text={
            onlyPlaying && search.results.length
              ? "Nobody matching is on court right now. Choose Everyone to see them all."
              : "Search matches the start of a first name, a last name or a team. A junior is found by first name or team."
          }
          title={`No one found for "${search.answered ?? search.query.trim()}"`}
        />
      ) : null}
      {search.answered && shown.length ? (
        <Text tone="text-2" variant="phone-meta">
          {`Showing ${shown.length} for "${search.answered}". Juniors show by first name and last initial.`}
        </Text>
      ) : null}
    </ScrollView>
  );

  return (
    <View
      onLayout={(layout: LayoutChangeEvent) =>
        setWidth(layout.nativeEvent.layout.width)
      }
      style={[styles.fill, { backgroundColor: colors.ground }]}
      testID="find-player"
    >
      {/* The same top as the event day: Back on the Night court surface. */}
      {chrome.onBack ? null : (
        <View style={{ height: edges.top + tokens.space["2"] }} />
      )}
      <Surface
        radius={chrome.onBack ? "none" : "panel"}
        style={{
          paddingTop: (chrome.onBack ? edges.top : 0) + tokens.space["2"],
          paddingLeft: (chrome.onBack ? edges.left : 0) + tokens.space["4"],
          paddingRight: (chrome.onBack ? edges.right : 0) + tokens.space["4"],
          paddingBottom: tokens.space["4"],
          gap: tokens.space["2"],
          ...(chrome.onBack
            ? {}
            : {
                marginLeft: tokens.space["4"],
                marginRight: edges.right + tokens.space["4"],
              }),
        }}
        testID="find-player-band"
        variant="night-court"
      >
        <SurfaceTopRow />
        <Title style={{ color: colors["on-sf"] }}>Find a player</Title>
        <Text style={{ color: colors["on-sf-muted"] }} variant="phone-meta">
          {event?.title ?? "Anyone in the event, and their court"}
        </Text>
      </Surface>
      <View style={[styles.fill, wide ? styles.split : null]}>
        {list}
        {wide ? (
          <ScrollView
            contentContainerStyle={{
              paddingRight: edges.right + tokens.space["4"],
              paddingLeft: tokens.space["2"],
              paddingBottom: edges.bottom + tokens.space["8"],
            }}
            style={styles.flex}
          >
            {chosen ? (
              <PlayerDay embedded slug={slug} subject={chosen} />
            ) : (
              <EmptyState
                text="Their day, what happens next and their results show here."
                title="Choose a player or a team"
              />
            )}
          </ScrollView>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  flex: { flex: 1, minWidth: 0 },
  split: { flexDirection: "row" },
  listWide: { flex: 0, flexBasis: 360, flexGrow: 0, flexShrink: 0 },
  row: { flexDirection: "row", alignItems: "center" },
  wrap: { flexWrap: "wrap" },
  rowStacked: { alignItems: "flex-start" },
  field: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 52,
    borderWidth: 1,
  },
  input: { flex: 1, minHeight: 48 },
  filter: { minHeight: 40, paddingHorizontal: 14, justifyContent: "center" },
  photo: { width: 44, height: 44, borderRadius: 22 },
});
