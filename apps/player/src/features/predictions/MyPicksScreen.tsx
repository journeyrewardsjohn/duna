/**
 * My picks (M-TOUR, replacing the prediction portfolio): the balance and
 * the plain sentence about it, the picks still open, the ones settled with
 * the record, credits waiting for the other side, matchups open to pick,
 * and every movement of the balance. Each row opens its match: the Pro Tour
 * match, or the match of a Duna event.
 *
 * Picks are made on the match itself, never here: this is the record.
 */
import { report } from "@duna/observability";
import { useCallback, useMemo, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import {
  EmptyState,
  LoadingState,
  NumberRoll,
  Numerals,
  Rise,
  StatusChip,
  Text,
  useTheme,
} from "@duna/ui/native";
import { usePlayerRuntime } from "../../../runtime";
import { BandGlass } from "../../app/BrandBand";
import { ScreenBand } from "../../app/ScreenBand";
import { useShell } from "../../app/ShellContext";
import { Card, Row, usePaneEdges } from "../../app/ui";
import { Section } from "../event-day/parts";
import {
  PREVIEW_CREDITS,
  PREVIEW_TOUR_SLUG,
  previewTourEvent,
  previewWalletPicks,
} from "../pro-tour/preview-pro-tour";
import { Columns, useTourInset } from "../pro-tour/tour-parts";
import {
  CREDITS_SENTENCE,
  creditsText,
  crowdSplit,
  ledgerKindText,
  myPicksView,
  pathDestination,
  pickDestination,
  type PickDestination,
  type PickRow,
  type WalletPick,
} from "./pick-model";

function PickRowCard({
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
      testID={`my-pick-${row.id}`}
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

export function MyPicksScreen() {
  const runtime = usePlayerRuntime();
  const shell = useShell();
  const edges = usePaneEdges();
  const inset = useTourInset();
  const { colors, tokens } = useTheme();
  const preview = runtime.mode === "preview";
  const wallet = runtime.predictionWallet;
  const [problem, setProblem] = useState<string>();
  const reader = runtime.publicClient ?? runtime.client;

  const positions = useMemo<readonly WalletPick[]>(() => {
    if (wallet) return wallet.positions;
    if (!preview) return [];
    const now = Date.now();
    return previewWalletPicks(previewTourEvent(now, PREVIEW_TOUR_SLUG), now);
  }, [preview, wallet]);
  const view = useMemo(() => myPicksView(positions), [positions]);
  const balance =
    wallet?.availableCredits ?? (preview ? PREVIEW_CREDITS : undefined);

  const open = useCallback(
    (destination: PickDestination): (() => void) | undefined => {
      switch (destination.kind) {
        case "pro-match":
          return () =>
            shell.open("proMatch", {
              targetId: destination.eventSlug,
              subject: destination.matchId,
            });
        case "pro-event":
          return () =>
            shell.open("proEvent", {
              targetId: destination.eventSlug,
              subject: "picks",
            });
        case "event":
          return () =>
            shell.open("eventDay", { targetId: destination.eventSlug });
        case "event-match":
          // The match's event is looked up, then the event match opens.
          return () => {
            if (!reader) return;
            setProblem(undefined);
            void reader.public.live.matchEvent
              .query({ matchId: destination.matchId })
              .then((found) =>
                shell.openEventMatch(found.slug, destination.matchId),
              )
              .catch((reason) => {
                setProblem(
                  `That match could not be opened. Reference ${report(reason, { event: "player.picks.open_match_failed" })}.`,
                );
              });
          };
        default:
          return undefined;
      }
    },
    [reader, shell],
  );

  const discovery = (runtime.predictionDiscovery?.items ?? []).filter(
    (item) => item.market.status === "open",
  );
  const orders = wallet?.openOrders ?? [];
  const activity = wallet?.activity ?? [];

  return (
    <ScrollView
      contentContainerStyle={{
        paddingBottom: edges.bottom + tokens.space["8"],
      }}
      style={{ backgroundColor: colors.ground }}
      testID="my-picks"
    >
      <ScreenBand
        line="Your picks on pro events and competitive Duna events"
        testID="my-picks-band"
        title="My picks"
      >
        <Rise delay={80}>
          <BandGlass style={{ gap: tokens.space["2"] }}>
            {balance === undefined ? (
              <Text style={{ color: colors["on-sf"] }} variant="phone-heading">
                Balance not loaded
              </Text>
            ) : (
              <View style={[styles.balance, { gap: tokens.space["2"] }]}>
                <NumberRoll
                  format={(value) =>
                    Math.floor(Number(value)).toLocaleString("en-US")
                  }
                  style={{ color: colors["on-sf"] }}
                  unit="free-play credits"
                  value={Math.floor(balance)}
                  variant="figure"
                />
                <Text
                  style={{ color: colors["on-sf-muted"] }}
                  variant="phone-meta"
                >
                  free-play credits
                </Text>
              </View>
            )}
            {view.record ? (
              <Text
                style={{ color: colors["on-sf"] }}
                testID="my-picks-record"
                variant="phone-meta"
                weight={600}
              >
                {`Record: ${view.record}`}
              </Text>
            ) : null}
            {wallet ? (
              <Text
                style={{ color: colors["on-sf-muted"] }}
                variant="phone-meta"
              >
                {`${wallet.nextMonthlyGrantCredits.toLocaleString("en-US")} more arrive each month, free.`}
              </Text>
            ) : null}
          </BandGlass>
        </Rise>
      </ScreenBand>

      <View
        style={{
          paddingTop: tokens.space["4"],
          paddingLeft: edges.left + inset,
          paddingRight: edges.right + inset,
          gap: tokens.space["6"],
        }}
      >
        <Text tone="text-2" variant="phone-meta">
          {preview
            ? `${CREDITS_SENTENCE} This is a preview: these picks are examples.`
            : CREDITS_SENTENCE}
        </Text>
        {problem ? (
          <Text
            accessibilityLiveRegion="polite"
            tone="danger"
            variant="phone-meta"
          >
            {problem}
          </Text>
        ) : null}

        {!wallet && !preview ? (
          runtime.client ? (
            <LoadingState loading label="Loading your picks" skeleton="row" />
          ) : (
            <EmptyState
              text="Sign in to see your picks and your balance."
              title="Your picks are with your account"
            />
          )
        ) : (
          <Rise>
            <View style={{ gap: tokens.space["6"] }}>
              <Section testID="my-picks-open" title="Open">
                {view.open.length ? (
                  <Columns>
                    {view.open.map((row) => (
                      <PickRowCard
                        key={row.id}
                        onOpen={open(row.destination)}
                        row={row}
                      />
                    ))}
                  </Columns>
                ) : (
                  <EmptyState
                    action={{
                      label: "Open Pro Tour",
                      onPress: () => shell.open("proTour"),
                    }}
                    compact
                    text="A pick is made on a matchup: open a pro event and choose an answer."
                    title="No open picks"
                  />
                )}
              </Section>

              {orders.length ? (
                <Section
                  note="Credits waiting for someone to take the other side. They come back if nobody does."
                  testID="my-picks-waiting"
                  title="Waiting"
                >
                  <View>
                    {orders.map((order) => (
                      <Row
                        key={order.id}
                        onPress={open(pathDestination(order.marketPath))}
                        summary={`${order.selectedLabel} · ${creditsText(order.reservedCredits)} credits waiting`}
                        title={order.title}
                      />
                    ))}
                  </View>
                </Section>
              ) : null}

              {view.settled.length ? (
                <Section
                  note={view.record ?? undefined}
                  testID="my-picks-settled"
                  title="Settled"
                >
                  <View style={{ gap: tokens.space["3"] }}>
                    {view.settled.map((row) => (
                      <PickRowCard
                        key={row.id}
                        onOpen={open(row.destination)}
                        row={row}
                      />
                    ))}
                  </View>
                </Section>
              ) : null}

              {discovery.length ? (
                <Section
                  note="Matchups you can still pick, on their own screens."
                  testID="my-picks-discover"
                  title="Open to pick"
                >
                  <View>
                    {discovery.slice(0, 6).map((item) => {
                      const split = crowdSplit(item.market);
                      return (
                        <Row
                          key={`${item.market.subjectType}-${item.market.subjectId}`}
                          onPress={open(
                            pickDestination({
                              subjectType: item.market.subjectType,
                              subjectId: item.market.subjectId,
                              marketPath: item.marketPath,
                            }),
                          )}
                          summary={[
                            item.competition,
                            split
                              ? `${split.yes} to ${split.no} out of 100`
                              : "Nobody has picked yet",
                          ].join(" · ")}
                          title={item.market.title}
                        />
                      );
                    })}
                  </View>
                </Section>
              ) : null}

              {activity.length ? (
                <Section
                  note="Every movement of your balance, the latest first."
                  testID="my-picks-activity"
                  title="Activity"
                >
                  <View>
                    {activity.slice(0, 30).map((entry) => (
                      <Row
                        key={entry.id}
                        onPress={
                          entry.marketPath
                            ? open(pathDestination(entry.marketPath))
                            : undefined
                        }
                        summary={[
                          entry.note,
                          new Date(entry.occurredAt).toLocaleDateString(
                            "en-US",
                            { month: "short", day: "numeric", year: "numeric" },
                          ),
                        ].join(" · ")}
                        title={ledgerKindText(entry.kind)}
                        trailing={
                          <Numerals family="ui" variant="phone-body">
                            {`${entry.deltaCredits > 0 ? "+" : ""}${creditsText(entry.deltaCredits)}`}
                          </Numerals>
                        }
                      />
                    ))}
                  </View>
                </Section>
              ) : null}
            </View>
          </Rise>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  row: { flexDirection: "row", alignItems: "center" },
  balance: { flexDirection: "row", alignItems: "baseline", flexWrap: "wrap" },
});
