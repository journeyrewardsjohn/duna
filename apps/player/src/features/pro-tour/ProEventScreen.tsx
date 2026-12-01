/**
 * A pro tournament, presented as a Duna Live event (M-TOUR; owner: "in many
 * ways these are tournaments, just not hosted by us"). On the Night court
 * surface: the event, its state in words, the match on court now on glass,
 * and one honest line: these are the tour's published results, and this is
 * when Duna last heard from them. Below: the day's matchups with their
 * picks, the draw (the Duna Live bracket and pool parts), the order of play
 * and results by day, the field (each team opens its path), the person's
 * picks on the event, and everything about the event itself.
 *
 * Only what the app already reads. A field the tour did not publish shows
 * nothing. A feed that has gone quiet stops saying "Live".
 */
import { googleMapsSearchUrl, nativeMapUrl } from "@duna/core";
import * as Clipboard from "expo-clipboard";
import * as WebBrowser from "expo-web-browser";
import { useContext, useEffect, useMemo, useState } from "react";
import {
  Image,
  Linking,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import {
  BracketRoundList,
  EmptyState,
  ErrorState,
  Icon,
  LoadingState,
  PoolTable,
  Rise,
  StatusChip,
  SyncStatus,
  Text,
  UpdatingLine,
  useHaptics,
  useTheme,
} from "@duna/ui/native";
import { dunaWebUrl } from "../../../mobile-api";
import { proEventMediaUrl } from "../../../pro-tour";
import { RouteEntryContext, useShell } from "../../app/ShellContext";
import { Card, Row, usePaneEdges } from "../../app/ui";
import { Section } from "../event-day/parts";
import { Button } from "../messages/parts";
import { CreditsNote } from "../predictions/CreditsNote";
import { PickCard } from "../predictions/PickCard";
import {
  myPicksView,
  pickOutcomeText,
  settledOnEarlierResult,
  viewerPicks,
  type PickMarket,
  type PickRow,
} from "../predictions/pick-model";
import { useTourPicks } from "../predictions/use-picks";
import { countryFlag, formatProEventDates } from "./pro-tour-format";
import {
  TOUR_TAB_LABELS,
  defaultDay,
  onCourtNow,
  orderOfPlay,
  tourBracket,
  tourField,
  tourFreshness,
  tourMatchView,
  tourPools,
  tourTabs,
  type TourEvent,
  type TourMatch,
  type TourTab,
} from "./tour-model";
import {
  Columns,
  MatchCard,
  ScoreRow,
  SourceLine,
  TabStrip,
  TourGlass,
  TourTop,
  useTourInset,
} from "./tour-parts";
import { useProEvent } from "./use-pro-event";
import { useTourFollow, type TourFollow } from "./use-tour-follow";

const PRESSED = { opacity: 0.72 } as const;

function isTab(value: string | undefined): value is TourTab {
  return Boolean(value && value in TOUR_TAB_LABELS);
}

function venueOf(event: TourEvent) {
  const venue = event.editorial.venue;
  const address =
    venue?.formattedAddress ??
    event.editorial.venueAddress ??
    [
      venue?.addressLine1,
      venue?.addressLine2,
      venue?.locality,
      venue?.administrativeArea,
      venue?.postalCode,
      venue?.countryCode,
    ]
      .filter(Boolean)
      .join(", ");
  const name = event.editorial.venueName ?? event.location ?? undefined;
  return { name, address: address || undefined, venue };
}

/** The viewer's pick on a match, said under its score. */
function PickLines({
  market,
  match,
}: {
  readonly market: PickMarket | undefined;
  readonly match: TourMatch;
}) {
  if (!market) return null;
  const picks = viewerPicks(market);
  if (!picks.length) return null;
  const winner =
    match.winnerSide === "A"
      ? "yes"
      : match.winnerSide === "B"
        ? "no"
        : undefined;
  const corrected = settledOnEarlierResult({ market, winner });
  const settledOn =
    market.resolvedSide === "yes"
      ? market.yesLabel
      : market.resolvedSide === "no"
        ? market.noLabel
        : undefined;
  return (
    <View testID={`tour-pick-line-${match.id}`}>
      {picks.map((pick) => (
        <Text key={pick.side} tone="text-2" variant="phone-meta">
          {pickOutcomeText(pick, { corrected, settledOn })}
        </Text>
      ))}
    </View>
  );
}

function FollowMatch({
  match,
  follow,
}: {
  readonly match: TourMatch;
  readonly follow: TourFollow;
}) {
  const haptics = useHaptics();
  const { colors, tokens } = useTheme();
  if (!follow.canFollowMatch(match)) return null;
  const following = follow.followedMatchId === match.id;
  return (
    <Pressable
      accessibilityLabel={
        following
          ? "Following this match on your Lock Screen"
          : "Follow this match"
      }
      accessibilityRole="button"
      accessibilityState={{ disabled: following }}
      disabled={following}
      onPress={() => {
        haptics.selection();
        void follow.followMatch(match);
      }}
      style={({ pressed }) => [
        styles.follow,
        {
          borderRadius: tokens.radius.pill,
          borderColor: colors.line,
          gap: tokens.space["1"],
        },
        pressed ? PRESSED : null,
      ]}
    >
      <Icon name={following ? "check" : "watch"} size="inline" tone="text-2" />
      <Text variant="phone-meta" weight={600}>
        {following
          ? "Following"
          : match.status === "live"
            ? "Follow live"
            : "Follow"}
      </Text>
    </Pressable>
  );
}

function PickRowLink({
  row,
  onOpen,
}: {
  readonly row: PickRow;
  readonly onOpen?: () => void;
}) {
  const { tokens } = useTheme();
  return (
    <Card
      accessibilityHint={onOpen ? "Opens the match" : undefined}
      accessibilityLabel={row.sentence}
      onPress={onOpen}
      style={{ gap: tokens.space["2"] }}
      testID={`pick-row-${row.id}`}
    >
      <View style={[styles.row, { gap: tokens.space["2"] }]}>
        <Text
          numberOfLines={2}
          style={styles.flex}
          variant="phone-body"
          weight={600}
        >
          {row.title}
        </Text>
        <StatusChip size="sm" tone={row.chip.tone}>
          {row.chip.text}
        </StatusChip>
      </View>
      <Text tone="text-2" variant="phone-meta">
        {row.line}
      </Text>
    </Card>
  );
}

export function ProEventScreen() {
  const entry = useContext(RouteEntryContext);
  const shell = useShell();
  const edges = usePaneEdges();
  const inset = useTourInset();
  const haptics = useHaptics();
  const { colors, tokens } = useTheme();
  const slug = entry?.targetId ?? "";
  const data = useProEvent(slug);
  const event = data.event;
  const follow = useTourFollow(event);
  const [tab, setTab] = useState<TourTab>(
    isTab(entry?.subject) ? entry.subject : "today",
  );
  const [day, setDay] = useState<string>();
  const [winnerOpen, setWinnerOpen] = useState<string>();
  const [copied, setCopied] = useState(false);
  const [posterFailed, setPosterFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (data.sync !== "updating") setRefreshing(false);
  }, [data.sync]);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2400);
    return () => clearTimeout(timer);
  }, [copied]);

  const freshness = useMemo(
    () => (event ? tourFreshness(event, data.now) : undefined),
    [data.now, event],
  );
  const stale = Boolean(event?.live && freshness?.stale);
  const timezone = event?.editorial.timezone;
  const days = useMemo(() => (event ? orderOfPlay(event) : []), [event]);
  const todayKey = useMemo(
    () => defaultDay(days, data.now, timezone),
    [data.now, days, timezone],
  );
  const today = days.find((candidate) => candidate.key === todayKey);
  const shownDay = days.find(
    (candidate) => candidate.key === (day ?? todayKey),
  );
  const live = useMemo(
    () => (event ? onCourtNow(event, stale) : []),
    [event, stale],
  );
  // Picks are asked for on what is about to be played, then today's rest.
  const askIds = useMemo(() => {
    const upcoming = (event?.matches ?? [])
      .filter((match) => match.status !== "completed")
      .sort((a, b) =>
        (a.scheduledAt ?? "9999").localeCompare(b.scheduledAt ?? "9999"),
      )
      .map((match) => match.id);
    return [...upcoming, ...(today?.matches ?? []).map((match) => match.id)];
  }, [event?.matches, today?.matches]);
  const picks = useTourPicks(event, askIds, {
    preview: data.preview,
    winner: true,
  });
  const mine = useMemo(() => myPicksView(picks.mine), [picks.mine]);
  const hasPicks =
    Object.keys(picks.markets).length > 0 ||
    picks.winner.length > 0 ||
    picks.mine.length > 0;
  const tabs = useMemo(
    () => (event ? tourTabs(event, { picks: hasPicks }) : (["today"] as const)),
    [event, hasPicks],
  );
  const shownTab = tabs.includes(tab) ? tab : "today";

  if (data.phase === "missing") {
    return (
      <View style={[styles.fill, { backgroundColor: colors.ground }]}>
        <TourTop title="Pro Tour" />
        <EmptyState
          text="It may have been removed from the tour's calendar."
          title="This event isn't available"
        />
      </View>
    );
  }
  if (!event || !freshness) {
    return (
      <View style={[styles.fill, { backgroundColor: colors.ground }]}>
        <TourTop title="Pro Tour" />
        {data.phase === "failed" ? (
          <ErrorState
            onRetry={data.refresh}
            reference={data.reference}
            style={{ margin: tokens.space["4"] }}
            text="The event could not load."
          />
        ) : (
          <View style={{ padding: tokens.space["4"] }}>
            <LoadingState loading label="Loading the event" skeleton="card" />
          </View>
        )}
      </View>
    );
  }

  const openMatch = (matchId: string) =>
    shell.open("proMatch", { targetId: event.slug, subject: matchId });
  const openTeam = (teamKey: string) =>
    shell.open("proTeam", { targetId: event.slug, subject: teamKey });
  const view = (match: TourMatch) => tourMatchView(match, { timezone, stale });
  const dates = formatProEventDates(event.startsOn, event.endsOn);
  const place = venueOf(event);
  const headline = live[0];
  const headlineView = headline ? view(headline) : undefined;
  const chip = event.live
    ? stale
      ? ({ tone: "warn", text: "Results delayed" } as const)
      : ({ tone: "live", text: "Live now" } as const)
    : ({
        tone: "neutral",
        text:
          event.status === "completed"
            ? "Finished"
            : event.status === "upcoming"
              ? "Upcoming"
              : event.status.replace(/^./, (c) => c.toUpperCase()),
      } as const);

  const afterPick = (match: TourMatch) => {
    // As before: a pick on a match that is not over puts it on the Lock
    // Screen, once.
    if (follow.canFollowMatch(match) && follow.followedMatchId !== match.id)
      void follow.followMatch(match);
  };

  const matchup = (match: TourMatch) => {
    const market = picks.markets[match.id];
    const matchView = view(match);
    if (market && market.status === "open") {
      return (
        <PickCard
          balance={picks.balance}
          canPick={picks.canPick}
          cannotPickText={picks.cannotPickText}
          key={match.id}
          line={[matchView.line, matchView.day].filter(Boolean).join(" · ")}
          market={market}
          onOpen={() => openMatch(match.id)}
          onPick={async (side, credits, limit) => {
            const result = await picks.pickMatch(
              match.id,
              side,
              credits,
              limit,
            );
            if (result.ok) afterPick(match);
            return result;
          }}
          status={matchView.status}
          testID={`tour-pick-${match.id}`}
        />
      );
    }
    const pickLines = <PickLines market={market} match={match} />;
    const followButton = <FollowMatch follow={follow} match={match} />;
    return (
      <MatchCard
        footer={
          <>
            {pickLines}
            {followButton}
          </>
        }
        key={match.id}
        onOpen={() => openMatch(match.id)}
        testID={`tour-match-${match.id}`}
        view={matchView}
      />
    );
  };

  const todayTab = (
    <View style={{ gap: tokens.space["5"] }}>
      {today ? (
        <Section
          note={
            today.key === "unscheduled"
              ? undefined
              : "In playing order. Tap a matchup for its detail."
          }
          testID="tour-today"
          title={
            today.key === todayKey &&
            today.matches.some((m) => m.status !== "completed")
              ? `Matchups, ${today.label}`
              : `Results, ${today.label}`
          }
        >
          <Columns>{today.matches.map(matchup)}</Columns>
        </Section>
      ) : (
        <EmptyState
          compact
          text="Matchups show here when the tour publishes its order of play."
          title="No matches published yet"
        />
      )}
      {Object.keys(picks.markets).length ? (
        <CreditsNote
          balance={picks.balance}
          preview={data.preview}
          testID="tour-credits"
        />
      ) : null}
    </View>
  );

  const bracket = tourBracket(event, { stale });
  const pools = tourPools(event);
  const podium = [
    ["Champion", event.podium.champion],
    ["Runner-up", event.podium.runnerUp],
    ["Third place", event.podium.thirdPlace],
  ] as const;
  const drawTab = (
    <View style={{ gap: tokens.space["6"] }}>
      {podium.some(([, team]) => team) ? (
        <Section testID="tour-podium" title="Final standing">
          <View style={{ gap: tokens.space["1"] }}>
            {podium.map(([place_, team]) =>
              team ? (
                <Row
                  icon={place_ === "Champion" ? "trophy" : "medal"}
                  key={place_}
                  onPress={() => openTeam(team.key)}
                  summary={place_}
                  title={team.label}
                />
              ) : null,
            )}
          </View>
        </Section>
      ) : null}
      {bracket.length ? (
        <Section
          note="One round at a time. A match in play carries the live ring."
          testID="tour-bracket"
          title="Bracket"
        >
          <BracketRoundList
            label={`${event.name} bracket`}
            onOpenMatch={openMatch}
            rounds={bracket}
          />
        </Section>
      ) : null}
      {pools.map((pool) => (
        <Section
          key={pool.id}
          note={pool.progress}
          testID={`tour-pool-${pool.id}`}
          title={pool.caption}
        >
          <PoolTable caption={pool.caption} rows={pool.rows} />
        </Section>
      ))}
    </View>
  );

  const scheduleTab = (
    <View style={{ gap: tokens.space["4"] }}>
      {days.length > 1 ? (
        <TabStrip
          labels={Object.fromEntries(
            days.map((candidate) => [candidate.key, candidate.label]),
          )}
          onChange={setDay}
          tabs={days.map((candidate) => candidate.key)}
          value={shownDay?.key ?? days[0]!.key}
        />
      ) : null}
      {shownDay ? (
        <Section
          note={`${shownDay.matches.length} ${shownDay.matches.length === 1 ? "match" : "matches"}, in playing order.`}
          testID="tour-schedule"
          title={shownDay.label}
        >
          <Columns>
            {shownDay.matches.map((match) => (
              <MatchCard
                footer={
                  <>
                    <PickLines market={picks.markets[match.id]} match={match} />
                    <FollowMatch follow={follow} match={match} />
                  </>
                }
                key={match.id}
                onOpen={() => openMatch(match.id)}
                testID={`tour-schedule-${match.id}`}
                view={view(match)}
              />
            ))}
          </Columns>
        </Section>
      ) : null}
    </View>
  );

  const field = tourField(event);
  const teamsTab = (
    <View style={{ gap: tokens.space["6"] }}>
      {event.liveStandings.length ? (
        <Section
          note="Matches won and lost so far."
          testID="tour-standings"
          title="Standings"
        >
          <View>
            {event.liveStandings.slice(0, 24).map((standing, index) => (
              <Row
                key={standing.team.key}
                onPress={() => openTeam(standing.team.key)}
                summary={`${standing.wins} won, ${standing.losses} lost`}
                title={`${index + 1}. ${standing.team.label}`}
              />
            ))}
          </View>
        </Section>
      ) : null}
      {field.length ? (
        <Section
          note="A team with a match opens its path through the event."
          testID="tour-field"
          title={`The field, ${field.length} ${field.length === 1 ? "team" : "teams"}`}
        >
          <View>
            {field.map((team) => (
              <Row
                key={team.key ?? team.label}
                onPress={team.key ? () => openTeam(team.key!) : undefined}
                summary={[
                  team.seed ? `Seed ${team.seed}` : null,
                  team.players.join(" / ") !== team.label
                    ? team.players.join(" / ")
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
                title={[countryFlag(team.countryCode), team.label]
                  .filter(Boolean)
                  .join(" ")}
              />
            ))}
          </View>
        </Section>
      ) : null}
    </View>
  );

  const openPickRow = (row: PickRow) =>
    row.destination.kind === "pro-match"
      ? () =>
          openMatch(
            row.destination.kind === "pro-match" ? row.destination.matchId : "",
          )
      : undefined;
  const picksTab = (
    <View style={{ gap: tokens.space["6"] }}>
      <CreditsNote
        balance={picks.balance}
        preview={data.preview}
        testID="tour-picks-credits"
      />
      {mine.open.length ? (
        <Section testID="tour-picks-open" title="Open">
          <View style={{ gap: tokens.space["3"] }}>
            {mine.open.map((row) => (
              <PickRowLink key={row.id} onOpen={openPickRow(row)} row={row} />
            ))}
          </View>
        </Section>
      ) : null}
      {mine.settled.length ? (
        <Section
          note={mine.record ?? undefined}
          testID="tour-picks-settled"
          title="Settled"
        >
          <View style={{ gap: tokens.space["3"] }}>
            {mine.settled.map((row) => (
              <PickRowLink key={row.id} onOpen={openPickRow(row)} row={row} />
            ))}
          </View>
        </Section>
      ) : null}
      {!mine.open.length && !mine.settled.length ? (
        <EmptyState
          compact
          text="Choose an answer on a matchup under Today. Your picks on this event show here."
          title="No picks on this event yet"
        />
      ) : null}
      {picks.winner.length ? (
        <Section
          note="One question a team: does it win the event? Tap a team to answer."
          testID="tour-winner"
          title="Who wins it"
        >
          <View style={{ gap: tokens.space["3"] }}>
            {picks.winner.slice(0, 12).map(({ externalTeamId, market }) => {
              const entryOf = event.winnerPrediction?.entries.find(
                (candidate) => candidate.externalTeamId === externalTeamId,
              );
              if (!entryOf) return null;
              if (winnerOpen === externalTeamId) {
                return (
                  <PickCard
                    balance={picks.balance}
                    canPick={picks.canPick}
                    cannotPickText={picks.cannotPickText}
                    key={externalTeamId}
                    market={market}
                    onPick={(side, credits, limit) =>
                      picks.pickWinner(externalTeamId, side, credits, limit)
                    }
                    testID={`tour-winner-${externalTeamId}`}
                  />
                );
              }
              const held = viewerPicks(market);
              return (
                <Row
                  key={externalTeamId}
                  onPress={() => setWinnerOpen(externalTeamId)}
                  summary={
                    held.length
                      ? held.map((pick) => pickOutcomeText(pick)).join(" ")
                      : market.participantCount > 0
                        ? `${Math.round(market.yesPriceBps / 100)} out of 100 lean this way`
                        : "Nobody has picked yet"
                  }
                  title={[countryFlag(entryOf.countryCode), entryOf.label]
                    .filter(Boolean)
                    .join(" ")}
                />
              );
            })}
          </View>
        </Section>
      ) : null}
      <Row
        icon="podium"
        onPress={() => shell.open("predictions")}
        summary="Every event, your record and your balance"
        testID="tour-all-picks"
        title="All my picks"
      />
    </View>
  );

  const mapHref =
    place.address &&
    googleMapsSearchUrl({
      address: place.address,
      googlePlaceId: place.venue?.googlePlaceId,
    });
  const openMap = async () => {
    if (!place.address || !mapHref) return;
    const platform =
      Platform.OS === "ios"
        ? "ios"
        : Platform.OS === "android"
          ? "android"
          : "web";
    try {
      if (platform === "web") await WebBrowser.openBrowserAsync(mapHref);
      else
        await Linking.openURL(
          nativeMapUrl({
            address: place.address,
            label: place.name,
            latitude: place.venue?.latitude,
            longitude: place.venue?.longitude,
            platform,
          }),
        );
    } catch {
      await WebBrowser.openBrowserAsync(mapHref);
    }
  };
  const mapImage = place.address
    ? `${dunaWebUrl}/api/places/map?${
        place.venue?.latitude !== undefined &&
        place.venue.longitude !== undefined
          ? `latitude=${encodeURIComponent(String(place.venue.latitude))}&longitude=${encodeURIComponent(String(place.venue.longitude))}`
          : `address=${encodeURIComponent(place.address)}`
      }`
    : undefined;
  const watch = [
    ...(event.watchOptions ?? []),
    ...event.matches.flatMap((match) => match.watchOptions),
  ].filter(
    (option, index, all) =>
      all.findIndex((candidate) => candidate.id === option.id) === index,
  );
  const poster =
    event.editorial.media && !posterFailed
      ? proEventMediaUrl({ editorial: { media: event.editorial.media } })
      : undefined;
  const played = event.matches.filter((m) => m.status === "completed").length;
  const aboutTab = (
    <View style={{ gap: tokens.space["6"] }}>
      <View style={{ gap: tokens.space["2"] }}>
        {event.editorial.summary ? (
          <Text variant="phone-body">{event.editorial.summary}</Text>
        ) : null}
        <Text tone="text-2" variant="phone-meta">
          {[
            event.teamCount ? `${event.teamCount} teams` : null,
            event.matchCount
              ? `${played} of ${event.matchCount} matches played`
              : null,
            event.category,
          ]
            .filter(Boolean)
            .join(" · ")}
        </Text>
      </View>

      <View style={{ gap: tokens.space["2"] }}>
        <Button
          disabled={follow.followingEvent}
          icon={follow.followingEvent ? "check" : "watch"}
          kind={follow.followingEvent ? "quiet" : "primary"}
          label={
            follow.followingEvent ? "Following this event" : "Follow this event"
          }
          onPress={() => void follow.followEvent()}
          testID="tour-follow-event"
        />
        <Text tone="text-2" variant="phone-meta">
          {Platform.OS === "ios"
            ? "Scores, round changes and the final on your Lock Screen."
            : "Keeps this event with the ones you follow."}
        </Text>
      </View>

      {place.name && place.address ? (
        <Section testID="tour-venue" title="Where">
          <Card style={{ gap: tokens.space["3"] }}>
            {mapImage ? (
              <Pressable
                accessibilityHint="Opens this place in your maps app"
                accessibilityLabel={`Map of ${place.name}`}
                accessibilityRole="button"
                onPress={() => void openMap()}
                style={({ pressed }) => (pressed ? PRESSED : null)}
              >
                <Image
                  accessibilityIgnoresInvertColors
                  source={{ uri: mapImage }}
                  style={[
                    styles.map,
                    {
                      borderRadius: tokens.radius.field,
                      backgroundColor: colors["surface-sunken"],
                    },
                  ]}
                />
              </Pressable>
            ) : null}
            <View style={{ gap: tokens.space["1"] }}>
              <Text variant="phone-body" weight={600}>
                {place.name}
              </Text>
              <Text tone="text-2" variant="phone-meta">
                {place.address}
              </Text>
              {timezone ? (
                <Text tone="text-2" variant="phone-meta">
                  {`Times are shown in ${timezone}.`}
                </Text>
              ) : null}
            </View>
            <View style={[styles.actions, { gap: tokens.space["2"] }]}>
              <View style={styles.flex}>
                <Button
                  icon="directions"
                  kind="quiet"
                  label="Open in Maps"
                  onPress={() => void openMap()}
                />
              </View>
              <View style={styles.flex}>
                <Button
                  icon={copied ? "check" : undefined}
                  kind="quiet"
                  label={copied ? "Copied" : "Copy address"}
                  onPress={() => {
                    void Clipboard.setStringAsync(place.address ?? "").then(
                      () => setCopied(true),
                    );
                  }}
                />
              </View>
            </View>
          </Card>
        </Section>
      ) : null}

      {watch.length ? (
        <Section testID="tour-watch" title="Where to watch">
          <View>
            {watch.map((option) => (
              <Row
                icon="media-play"
                key={option.id}
                onPress={
                  option.url
                    ? () => void WebBrowser.openBrowserAsync(option.url!)
                    : undefined
                }
                summary={
                  option.channelName ??
                  (option.url ? "Opens the stream" : "Broadcast announced")
                }
                title={option.label}
              />
            ))}
          </View>
        </Section>
      ) : null}

      <View>
        {event.editorial.ticketUrl ? (
          <Row
            icon="pass"
            onPress={() =>
              void WebBrowser.openBrowserAsync(event.editorial.ticketUrl!)
            }
            summary="Opens the organiser's ticket page"
            testID="tour-tickets"
            title="Tickets"
          />
        ) : null}
        {event.sourceUrl ? (
          <Row
            icon="info"
            onPress={() => void WebBrowser.openBrowserAsync(event.sourceUrl!)}
            summary="The tour's own page for this event"
            testID="tour-official"
            title="Official source"
          />
        ) : null}
        {event.sibling ? (
          <Row
            icon="tournament"
            onPress={() =>
              shell.open("proEvent", { targetId: event.sibling!.slug })
            }
            summary="The same event's other division"
            testID="tour-sibling"
            title={event.sibling.name}
          />
        ) : null}
      </View>

      {poster ? (
        <Image
          accessibilityLabel={`${event.name} poster`}
          onError={() => setPosterFailed(true)}
          resizeMode="cover"
          source={{ uri: poster }}
          style={[
            styles.poster,
            {
              borderRadius: tokens.radius.card,
              backgroundColor: colors["surface-sunken"],
            },
          ]}
        />
      ) : null}
    </View>
  );

  const body =
    shownTab === "draw"
      ? drawTab
      : shownTab === "schedule"
        ? scheduleTab
        : shownTab === "teams"
          ? teamsTab
          : shownTab === "picks"
            ? picksTab
            : shownTab === "about"
              ? aboutTab
              : todayTab;

  return (
    <View
      style={[styles.fill, { backgroundColor: colors.ground }]}
      testID="pro-event"
    >
      <ScrollView
        contentContainerStyle={{
          paddingBottom: edges.bottom + tokens.space["8"],
        }}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          data.preview ? undefined : (
            <RefreshControl
              onRefresh={() => {
                setRefreshing(true);
                data.refresh();
                picks.refresh();
              }}
              refreshing={refreshing}
              tintColor={colors["text-2"]}
            />
          )
        }
      >
        <TourTop
          action={{
            label: "Find a player",
            icon: "search",
            testID: "tour-find-player",
            onPress: () => shell.open("proPlayers", { targetId: event.slug }),
          }}
          line={[event.genderCategory, dates, place.name]
            .filter(Boolean)
            .join(" · ")}
          testID="pro-event-band"
          title={event.name}
        >
          <View style={[styles.chips, { gap: tokens.space["2"] }]}>
            <StatusChip tone={chip.tone}>{chip.text}</StatusChip>
            <Text style={{ color: colors["on-sf-muted"] }} variant="phone-meta">
              Pro Tour, not run on Duna
            </Text>
          </View>
          {headline && headlineView ? (
            <Rise>
              <Pressable
                accessibilityHint="Opens the match"
                accessibilityLabel={`On court now. ${headlineView.sentence}`}
                accessibilityRole="button"
                onPress={() => {
                  haptics.selection();
                  openMatch(headline.id);
                }}
                style={({ pressed }) => (pressed ? PRESSED : null)}
                testID="tour-on-court"
              >
                <TourGlass style={{ gap: tokens.space["1"] }}>
                  <Text
                    style={{ color: colors["on-sf-muted"] }}
                    variant="phone-meta"
                  >
                    {["On court now", headlineView.line]
                      .filter(Boolean)
                      .join(" · ")}
                  </Text>
                  <ScoreRow live onSurface side={headlineView.sides[0]} />
                  <ScoreRow live onSurface side={headlineView.sides[1]} />
                  {live.length > 1 ? (
                    <Text
                      style={{ color: colors["on-sf-muted"] }}
                      variant="phone-meta"
                    >
                      {`${live.length - 1} more in play, under Today.`}
                    </Text>
                  ) : null}
                </TourGlass>
              </Pressable>
            </Rise>
          ) : null}
          <View style={{ gap: tokens.space["2"] }}>
            <UpdatingLine active={data.sync === "updating"} />
            <SyncStatus
              asOf={data.asOf}
              failedText="We couldn't refresh this event."
              reference={data.reference}
              state={
                data.sync === "offline"
                  ? "offline"
                  : data.sync === "failed"
                    ? "failed"
                    : "ready"
              }
            />
            <SourceLine freshness={freshness} onSurface />
          </View>
        </TourTop>

        <View
          style={{
            paddingTop: tokens.space["4"],
            paddingLeft: edges.left + inset,
            paddingRight: edges.right + inset,
            gap: tokens.space["5"],
          }}
        >
          <TabStrip
            counts={{
              picks: mine.open.length || undefined,
            }}
            labels={TOUR_TAB_LABELS}
            onChange={setTab}
            tabs={tabs}
            value={shownTab}
          />
          {follow.notice ? (
            <Text
              accessibilityLiveRegion="polite"
              tone={follow.notice.kind === "problem" ? "danger" : "text-2"}
              variant="phone-meta"
            >
              {follow.notice.text}
            </Text>
          ) : null}
          <Rise trigger={shownTab}>{body}</Rise>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  flex: { flex: 1, minWidth: 0 },
  row: { flexDirection: "row", alignItems: "center" },
  chips: { flexDirection: "row", alignItems: "center", flexWrap: "wrap" },
  actions: { flexDirection: "row" },
  follow: {
    alignSelf: "flex-start",
    minHeight: 44,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
  },
  map: { width: "100%", height: 140 },
  poster: { width: "100%", aspectRatio: 4 / 5 },
});
