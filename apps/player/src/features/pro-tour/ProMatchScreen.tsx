/**
 * A Pro Tour match (M-TOUR; there was no such screen): the two teams and
 * the score by set on the Night court surface, its state in words, the pick
 * on it, and the way onward: each team's path and the tournament. A match
 * the event does not hold is "not available", with Back still above it.
 */
import * as WebBrowser from "expo-web-browser";
import { useContext, useMemo } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import Svg, { Polyline } from "react-native-svg";
import {
  EmptyState,
  ErrorState,
  LoadingState,
  Rise,
  StatusChip,
  SyncStatus,
  Text,
  UpdatingLine,
  useTheme,
} from "@duna/ui/native";
import { dunaWebUrl } from "../../../mobile-api";
import { RouteEntryContext, useShell } from "../../app/ShellContext";
import { Card, Row, usePaneEdges } from "../../app/ui";
import { Section } from "../event-day/parts";
import { Button } from "../messages/parts";
import { CreditsNote } from "../predictions/CreditsNote";
import { PickCard } from "../predictions/PickCard";
import { crowdSplit, type PickMarket } from "../predictions/pick-model";
import { useTourPicks } from "../predictions/use-picks";
import { tourFreshness, tourMatchView } from "./tour-model";
import {
  ScoreRow,
  SourceLine,
  TourGlass,
  TourTop,
  useTourInset,
} from "./tour-parts";
import { useProEvent } from "./use-pro-event";
import { useTourFollow } from "./use-tour-follow";

/** How the lean moved, as a line: the picture of the sheet this replaced. */
function LeanHistory({ market }: { readonly market: PickMarket }) {
  const { colors, tokens } = useTheme();
  const history = market.history ?? [];
  if (history.length < 2 || !crowdSplit(market)) return null;
  const first = Math.round(history[0]!.yesPriceBps / 100);
  const last = Math.round(history.at(-1)!.yesPriceBps / 100);
  const width = 280;
  const height = 56;
  const points = history
    .map((point, index) => {
      const x = (index / (history.length - 1)) * width;
      const y = height - (point.yesPriceBps / 10_000) * height;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <Card style={{ gap: tokens.space["2"] }} testID="match-lean-history">
      <Text variant="phone-meta" weight={600}>
        How the lean moved
      </Text>
      <View
        accessibilityLabel={`The lean toward ${market.yesLabel} moved from ${first} to ${last} out of 100.`}
        accessibilityRole="image"
        accessible
      >
        <Svg
          height={height}
          preserveAspectRatio="none"
          viewBox={`0 0 ${width} ${height}`}
          width="100%"
        >
          <Polyline
            fill="none"
            points={points}
            stroke={colors.action}
            strokeLinecap="square"
            strokeWidth={1.75}
          />
        </Svg>
      </View>
      <Text tone="text-2" variant="phone-meta">
        {`Toward ${market.yesLabel}: ${first} at first, ${last} now, out of 100.`}
      </Text>
    </Card>
  );
}

export function ProMatchScreen() {
  const entry = useContext(RouteEntryContext);
  const shell = useShell();
  const edges = usePaneEdges();
  const inset = useTourInset();
  const { colors, tokens } = useTheme();
  const slug = entry?.targetId ?? "";
  const matchId = entry?.subject ?? "";
  const data = useProEvent(slug);
  const event = data.event;
  const match = event?.matches.find((candidate) => candidate.id === matchId);
  const askIds = useMemo(() => (matchId ? [matchId] : []), [matchId]);
  const picks = useTourPicks(event, askIds, { preview: data.preview });
  const follow = useTourFollow(event);
  const freshness = useMemo(
    () => (event ? tourFreshness(event, data.now) : undefined),
    [data.now, event],
  );

  if (!event || !freshness) {
    return (
      <View style={[styles.fill, { backgroundColor: colors.ground }]}>
        <TourTop title="Match" />
        {data.phase === "failed" ? (
          <ErrorState
            onRetry={data.refresh}
            reference={data.reference}
            style={{ margin: tokens.space["4"] }}
            text="The match could not load."
          />
        ) : data.phase === "missing" ? (
          <EmptyState
            text="Its event is no longer on the tour's calendar."
            title="This match isn't available"
          />
        ) : (
          <View style={{ padding: tokens.space["4"] }}>
            <LoadingState loading label="Loading the match" skeleton="card" />
          </View>
        )}
      </View>
    );
  }
  if (!match) {
    return (
      <View
        style={[styles.fill, { backgroundColor: colors.ground }]}
        testID="pro-match-unavailable"
      >
        <TourTop line={event.name} title="Match" />
        <EmptyState
          action={{
            label: "Open the event",
            onPress: () => shell.open("proEvent", { targetId: event.slug }),
          }}
          text="It may have been removed from the draw."
          title="This match isn't available"
        />
      </View>
    );
  }

  const stale = event.live && freshness.stale;
  const view = tourMatchView(match, {
    timezone: event.editorial.timezone,
    stale,
  });
  const market = picks.markets[match.id];
  const winner =
    match.winnerSide === "A"
      ? "yes"
      : match.winnerSide === "B"
        ? "no"
        : undefined;
  const live = view.status.tone === "live";
  const following = follow.followedMatchId === match.id;
  const watch = match.watchOptions;
  const canonical = `${dunaWebUrl}/events/${encodeURIComponent(event.slug)}`;

  return (
    <View
      style={[styles.fill, { backgroundColor: colors.ground }]}
      testID="pro-match"
    >
      <ScrollView
        contentContainerStyle={{
          paddingBottom: edges.bottom + tokens.space["8"],
        }}
        keyboardShouldPersistTaps="handled"
      >
        <TourTop
          line={[
            view.line,
            view.day,
            view.state === "scheduled" ? view.time : null,
          ]
            .filter(Boolean)
            .join(" · ")}
          testID="pro-match-band"
          title={view.title}
        >
          <StatusChip tone={view.status.tone}>
            {view.state === "scheduled" ? "Not started" : view.status.text}
          </StatusChip>
          <Rise>
            <TourGlass style={{ gap: 0 }} testID="pro-match-score">
              <View accessibilityLabel={view.sentence} accessible>
                <ScoreRow live={live} onSurface side={view.sides[0]} />
                <View
                  style={[
                    styles.net,
                    { backgroundColor: colors["glass-edge"] },
                  ]}
                />
                <ScoreRow live={live} onSurface side={view.sides[1]} />
              </View>
              {!match.sets.length ? (
                <Text
                  style={{ color: colors["on-sf-muted"] }}
                  variant="phone-meta"
                >
                  No score yet.
                </Text>
              ) : null}
            </TourGlass>
          </Rise>
          <View style={{ gap: tokens.space["2"] }}>
            <UpdatingLine active={data.sync === "updating"} />
            <SyncStatus
              asOf={data.asOf}
              failedText="We couldn't refresh this match."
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
            paddingTop: tokens.space["5"],
            paddingLeft: edges.left + inset,
            paddingRight: edges.right + inset,
            gap: tokens.space["6"],
          }}
        >
          {market ? (
            <Section testID="pro-match-pick" title="Your pick">
              <View style={{ gap: tokens.space["3"] }}>
                <PickCard
                  balance={picks.balance}
                  canPick={picks.canPick}
                  cannotPickText={picks.cannotPickText}
                  market={market}
                  onPick={async (side, credits, limit) => {
                    const result = await picks.pickMatch(
                      match.id,
                      side,
                      credits,
                      limit,
                    );
                    if (result.ok && follow.canFollowMatch(match) && !following)
                      void follow.followMatch(match);
                    return result;
                  }}
                  testID="pro-match-pick-card"
                  winner={winner}
                />
                <LeanHistory market={market} />
                <CreditsNote balance={picks.balance} preview={data.preview} />
              </View>
            </Section>
          ) : null}

          <Section testID="pro-match-links" title="Teams and tournament">
            <View>
              {view.sides.map((side) =>
                side.known ? (
                  <Row
                    icon="users"
                    key={side.key}
                    onPress={() =>
                      shell.open("proTeam", {
                        targetId: event.slug,
                        subject: side.key,
                      })
                    }
                    summary={[
                      side.seed ? `Seed ${side.seed}` : null,
                      "Its path through the event",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                    testID={`pro-match-team-${side.key}`}
                    title={side.name}
                  />
                ) : null,
              )}
              <Row
                icon="tournament"
                onPress={() => shell.open("proEvent", { targetId: event.slug })}
                summary="Matchups, the draw and the schedule"
                testID="pro-match-event"
                title={event.name}
              />
            </View>
          </Section>

          {follow.canFollowMatch(match) ? (
            <View style={{ gap: tokens.space["2"] }}>
              <Button
                disabled={following}
                icon={following ? "check" : "watch"}
                kind="quiet"
                label={
                  following
                    ? "Following on your Lock Screen"
                    : live
                      ? "Follow live on your Lock Screen"
                      : "Follow on your Lock Screen"
                }
                onPress={() => void follow.followMatch(match)}
                testID="pro-match-follow"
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
            </View>
          ) : null}

          {watch.length ? (
            <Section testID="pro-match-watch" title="Where to watch">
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

          {data.preview ? null : (
            <Row
              icon="info"
              onPress={() => void WebBrowser.openBrowserAsync(canonical)}
              summary="Match history and everything else about this event"
              testID="pro-match-web"
              title="Open on duna.coach"
            />
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  net: { height: StyleSheet.hairlineWidth },
});
