/**
 * Final results of an event (M-LIVE-2): the placings of every division as
 * the club confirmed them (`public.live.finalResults`), the person's own
 * placing first, and, where the club publishes prize money, each division's
 * prize table and the total prize pool (`public.live.prizes`). After
 * confirmation the prize sits beside a placing. Nothing is shown for a
 * division the server sends no prize for (a junior division never has one),
 * and no number is worked out here.
 */
import { useContext, useEffect } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import {
  EmptyState,
  ErrorState,
  Glass,
  LoadingState,
  Numerals,
  PlaceMedal,
  Rise,
  StatusChip,
  Surface,
  Text,
  Title,
  UpdatingLine,
  useTheme,
} from "@duna/ui/native";
import { RouteEntryContext } from "../../app/ShellContext";
import { Card, usePaneEdges } from "../../app/ui";
import { useMoments } from "../moments/MomentsHost";
import { useReadableInset } from "../score/parts";
import { clockText } from "./day-model";
import {
  myPlacings,
  phaseWords,
  placeText,
  prizeForPlace,
  prizesView,
  type MyPlacing,
  type PrizeTableView,
} from "./live-2-model";
import { Section, SurfaceTopRow } from "./parts";
import type { EventPrizes, FinalDivision } from "./types";
import { useEventDay } from "./use-event-day";
import { useFinalResults } from "./use-final-results";

/** The person's placing on the Night court band, with its prize beside it. */
export function PlacingPane({
  placing,
  testID,
}: {
  readonly placing: MyPlacing;
  readonly testID?: string;
}) {
  const { colors, tokens } = useTheme();
  return (
    <Glass
      style={{ padding: tokens.space["4"], gap: tokens.space["2"] }}
      testID={testID}
    >
      <View style={styles.row}>
        {/* Only drawn for confirmed results, so the medal is final. */}
        <PlaceMedal final place={placing.place} tied={placing.tied} />
        <Text
          accessibilityRole="header"
          style={[styles.flex, { color: colors["on-sf"] }]}
          variant="phone-heading"
        >
          {placing.sentence}
        </Text>
      </View>
      {placing.prize ? (
        <Text style={{ color: colors["on-sf-muted"] }} variant="phone-body">
          {`Prize: ${placing.prize}. The club pays winners itself.`}
        </Text>
      ) : null}
    </Glass>
  );
}

function PrizeTable({ table }: { readonly table: PrizeTableView }) {
  const { colors, tokens } = useTheme();
  return (
    <Card testID={`prize-table-${table.divisionId}`}>
      <View style={styles.between}>
        <Text variant="phone-heading">Prize money</Text>
        <Numerals
          accessibilityLabel={`Prize pool ${table.pool}`}
          variant="phone-heading"
        >
          {table.pool}
        </Numerals>
      </View>
      {table.basis ? (
        <Text testID="prize-basis" tone="text-2" variant="phone-meta">
          {table.basis}
        </Text>
      ) : null}
      <View>
        {table.rows.map((row, index) => (
          <View
            accessibilityLabel={`${row.place}: ${row.amount} a team${row.share ? `, ${row.share}` : ""}`}
            accessible
            key={row.place}
            style={[
              styles.prizeRow,
              {
                paddingVertical: tokens.space["2"],
                borderTopColor: colors.line,
                borderTopWidth: index === 0 ? 0 : StyleSheet.hairlineWidth,
              },
            ]}
          >
            <View style={styles.flex}>
              <Text variant="phone-body">{row.place}</Text>
              {row.share ? (
                <Text tone="text-2" variant="phone-meta">
                  {row.share}
                </Text>
              ) : null}
            </View>
            <Numerals variant="phone-body">{row.amount}</Numerals>
          </View>
        ))}
      </View>
      <Text tone="text-2" variant="phone-meta">
        Each team finishing in a place gets the amount shown. The club pays
        prize money itself.
      </Text>
    </Card>
  );
}

function Placings({
  division,
  mine,
  prizes,
  final,
}: {
  /** The club confirmed the results: medals may be drawn. */
  readonly final: boolean;
  readonly division: FinalDivision;
  readonly mine: ReadonlySet<string>;
  readonly prizes: EventPrizes | undefined;
}) {
  const { colors, tokens } = useTheme();
  const prize = prizes?.divisions.find(
    (entry) => entry.divisionId === division.id,
  );
  return (
    <Card style={{ gap: 0 }} testID={`placings-${division.id}`}>
      {division.placings.map((placing, index) => {
        const own = mine.has(placing.team.id);
        const amount = prizeForPlace(prize, placing.place);
        const place = placeText(placing.place, placing.tied);
        return (
          <View
            accessibilityLabel={`${place}: ${placing.team.name}${own ? ", your team" : ""}${amount ? `, prize ${amount}` : ""}`}
            accessible
            key={placing.team.id}
            style={[
              styles.placing,
              {
                gap: tokens.space["3"],
                borderTopColor: colors.line,
                borderTopWidth: index === 0 ? 0 : StyleSheet.hairlineWidth,
              },
            ]}
          >
            <View style={styles.place}>
              <PlaceMedal
                final={final}
                place={placing.place}
                size="sm"
                tied={placing.tied}
              />
            </View>
            <View style={styles.flex}>
              <Text
                numberOfLines={2}
                variant="phone-body"
                weight={own ? 600 : 500}
              >
                {placing.team.name}
              </Text>
              {placing.tied || own ? (
                <Text tone="text-2" variant="phone-meta">
                  {[
                    placing.tied ? "Shared place" : null,
                    own ? "Your team" : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </Text>
              ) : null}
            </View>
            {amount ? (
              <Numerals tone="text-2" variant="phone-body">
                {amount}
              </Numerals>
            ) : null}
          </View>
        );
      })}
    </Card>
  );
}

export function EventResultsScreen() {
  const entry = useContext(RouteEntryContext);
  const edges = usePaneEdges();
  const inset = useReadableInset();
  const { colors, tokens } = useTheme();
  const slug = entry?.targetId ?? "";
  const step = entry?.prompt;
  const personId = entry?.personId;
  // The person's own teams come from their day; the results are public.
  const day = useEventDay({
    target: slug,
    ...(personId ? { personId } : {}),
    step: step === "finished" ? "finished" : "confirmed",
  });
  const data = useFinalResults({ slug, ...(step ? { step } : {}) });
  const results = data.results;
  const event = day.day?.event ?? day.snapshot?.event;
  const timezone = event?.timezone ?? "UTC";
  const placings = myPlacings(results, day.day, data.prizes, !personId);
  const mine = new Set(
    day.day?.entries.flatMap((item) => (item.team ? [item.team.id] : [])) ?? [],
  );
  // The person's own final place asks for its moment (a medal landing, or
  // the quiet place chip from 4th down): shown once, by the host.
  const { check } = useMoments();
  const ownDivisions = personId
    ? ""
    : placings.map((placing) => placing.divisionId).join(",");
  useEffect(() => {
    for (const id of ownDivisions.split(",").filter(Boolean))
      check({ type: "division", id });
  }, [check, ownDivisions]);
  const prizes = prizesView(data.prizes);
  const phase = phaseWords(results?.phase ?? event?.phase);
  const side = {
    paddingLeft: edges.left + inset,
    paddingRight: edges.right + inset,
  };

  let body;
  if (data.phase === "loading") {
    body = (
      <LoadingState
        count={4}
        label="Loading the results"
        loading
        skeleton="row"
      />
    );
  } else if (data.phase === "failed" || !results) {
    body = (
      <ErrorState
        onRetry={data.refresh}
        reference={data.reference}
        text={
          data.offline
            ? "No connection. The results show as soon as it returns."
            : "The results could not load."
        }
        title={data.offline ? "You're offline" : "Something went wrong"}
      />
    );
  } else {
    body = (
      <>
        {data.offline ? (
          <Text
            accessibilityLiveRegion="polite"
            tone="text-2"
            variant="phone-meta"
          >
            Offline. Showing the results as they were last read.
          </Text>
        ) : null}
        {prizes?.total ? (
          <Rise>
            <Card testID="prize-total">
              <View style={styles.between}>
                <Text variant="phone-heading">Total prize pool</Text>
                <Numerals variant="phone-heading">
                  {prizes.total.amount}
                </Numerals>
              </View>
              {prizes.total.projected ? (
                <Text tone="text-2" variant="phone-meta">
                  {[
                    ...new Set(
                      prizes.tables
                        .map((table) => table.basis)
                        .filter((basis): basis is string => Boolean(basis)),
                    ),
                  ].join(" · ") || "Projected"}
                </Text>
              ) : null}
            </Card>
          </Rise>
        ) : null}
        {results.phase !== "confirmed" ? (
          <EmptyState
            text={
              results.phase === "finished"
                ? "The event is finished. Placings show here once the club confirms the results."
                : "Final placings show here after the last match, once the club confirms the results."
            }
            title="Results are not confirmed yet"
          />
        ) : results.divisions.length === 0 ? (
          <EmptyState
            text="The club confirmed the results without any final placings."
            title="No placings"
          />
        ) : null}
        {results.divisions.map((division) => {
          const table = prizes?.tables.find(
            (item) => item.divisionId === division.id,
          );
          return (
            <Section key={division.id} title={division.name}>
              <Placings
                division={division}
                final={results.phase === "confirmed"}
                mine={mine}
                prizes={data.prizes}
              />
              {table ? <PrizeTable table={table} /> : null}
            </Section>
          );
        })}
        {/* Before confirmation the prize tables stand on their own. */}
        {results.phase !== "confirmed"
          ? (prizes?.tables ?? []).map((table) => (
              <Section key={table.divisionId} title={table.division}>
                <PrizeTable table={table} />
              </Section>
            ))
          : null}
      </>
    );
  }

  return (
    <ScrollView
      contentContainerStyle={{
        paddingBottom: edges.bottom + tokens.space["8"],
      }}
      style={{ backgroundColor: colors.ground }}
      testID="event-results"
    >
      <Surface
        radius="none"
        style={{
          paddingTop: edges.top + tokens.space["2"],
          paddingBottom: tokens.space["5"],
          gap: tokens.space["3"],
          ...side,
        }}
        variant="night-court"
      >
        <SurfaceTopRow />
        <Title size={28} style={{ color: colors["on-sf"] }}>
          Final results
        </Title>
        <Text style={{ color: colors["on-sf-muted"] }} variant="phone-body">
          {[
            event?.title,
            results?.confirmedAt
              ? `Confirmed ${clockText(results.confirmedAt, timezone)}`
              : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </Text>
        {phase ? <StatusChip tone="ok">{phase}</StatusChip> : null}
        {placings.map((placing) => (
          <Rise key={placing.divisionId}>
            <PlacingPane
              placing={placing}
              testID={`my-placing-${placing.divisionId}`}
            />
          </Rise>
        ))}
      </Surface>
      <UpdatingLine active={data.updating} label="Updating the results" />
      <View
        style={{
          paddingTop: tokens.space["4"],
          gap: tokens.space["4"],
          ...side,
        }}
      >
        {body}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  between: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  prizeRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  placing: { flexDirection: "row", alignItems: "center", minHeight: 56 },
  place: { width: 56, alignItems: "center" },
});
