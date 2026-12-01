/**
 * A match of an event (M-NAV): what every row of a day, a schedule and a
 * bracket opens. The two teams and the score, its state in words, and the
 * way onward: each team's page, the court among the event's courts, and the
 * event's day. Read from the event's public snapshot, so it shows exactly
 * what this viewer may see; a match that is not there is "not available",
 * in plain words, with Back still above it.
 */
import { report } from "@duna/observability";
import { useContext, useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import {
  EmptyState,
  ErrorState,
  Icon,
  LoadingState,
  Numerals,
  StatusChip,
  Text,
  Title,
  useHaptics,
  useLivePoll,
  useTheme,
} from "@duna/ui/native";
import { usePlayerRuntime } from "../../../runtime";
import {
  RouteEntryContext,
  RouteFocusContext,
  useShell,
} from "../../app/ShellContext";
import { Card, Row, usePaneEdges } from "../../app/ui";
import { useReadableInset } from "../score/parts";
import { EventMatchPicks } from "../predictions/EventMatchPicks";
import { CourtSheet } from "./CourtSheet";
import { courtsView } from "./day-model";
import {
  eventMatchView,
  findEventMatch,
  type EventMatchSide,
} from "./match-model";
import { previewLiveDay, type PreviewScenario } from "./preview-event-day";
import type { EventSnapshot } from "./types";

const PREVIEWS: readonly PreviewScenario[] = [
  "normal",
  "bracket",
  "changed",
  "called",
  "guardian",
];
const PRESSED = { opacity: 0.6 } as const;

type Load =
  | { readonly kind: "loading" }
  | { readonly kind: "ready"; readonly snapshot: EventSnapshot }
  | { readonly kind: "error"; readonly reference: string };

function SideRow({
  side,
  onOpen,
}: {
  readonly side: EventMatchSide;
  readonly onOpen?: () => void;
}) {
  const { tokens } = useTheme();
  const haptics = useHaptics();
  const body = (
    <>
      <View style={[styles.name, { gap: tokens.space["2"] }]}>
        <Text
          numberOfLines={2}
          style={styles.flex}
          variant="phone-body"
          weight={side.won ? 600 : 500}
        >
          {side.name}
        </Text>
        {side.won ? <Icon name="check" size="inline" tone="positive" /> : null}
      </View>
      <View style={[styles.sets, { gap: tokens.space["3"] }]}>
        {side.sets.map((points, index) => (
          <Numerals key={index} tone={side.won ? "text" : "text-2"}>
            {String(points)}
          </Numerals>
        ))}
        {onOpen ? (
          <Icon name="chevron-right" size="inline" tone="text-3" />
        ) : null}
      </View>
    </>
  );
  if (!onOpen) return <View style={styles.side}>{body}</View>;
  return (
    <Pressable
      accessibilityHint="Opens the team's day"
      accessibilityLabel={`${side.name}${side.won ? ", won" : ""}`}
      accessibilityRole="button"
      onPress={() => {
        haptics.selection();
        onOpen();
      }}
      style={({ pressed }) => [styles.side, pressed ? PRESSED : null]}
      testID={`match-team-${side.teamId}`}
    >
      {body}
    </Pressable>
  );
}

export function EventMatchScreen() {
  const entry = useContext(RouteEntryContext);
  const focused = useContext(RouteFocusContext);
  const runtime = usePlayerRuntime();
  const shell = useShell();
  const edges = usePaneEdges();
  const inset = useReadableInset();
  const { colors, tokens } = useTheme();
  const slug = entry?.targetId ?? "";
  const matchId = entry?.subject;
  const preview = runtime.mode === "preview";
  const reader = runtime.publicClient ?? runtime.client;
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [courtOpen, setCourtOpen] = useState(false);

  useEffect(() => {
    if (!preview) return;
    const now = Date.now();
    const snapshots = PREVIEWS.map(
      (scenario) => previewLiveDay(scenario, now).snapshot,
    );
    setLoad({
      kind: "ready",
      snapshot:
        snapshots.find((snapshot) => findEventMatch(snapshot, matchId)) ??
        snapshots[0]!,
    });
  }, [matchId, preview]);

  // The event is read again while this screen is the one showing, so a
  // score, a court move or a result arrives without leaving it.
  const { refresh } = useLivePoll(
    async (signal) => {
      if (!reader || !slug) return;
      try {
        const answer = await reader.public.live.snapshot.query(
          { slug },
          { signal },
        );
        if (answer.changed) setLoad({ kind: "ready", snapshot: answer });
      } catch (reason) {
        if (signal.aborted) return;
        setLoad((current) =>
          current.kind === "ready"
            ? current
            : {
                kind: "error",
                reference: report(reason, {
                  event: "player.live.match.load_failed",
                }),
              },
        );
        throw reason;
      }
    },
    { enabled: !preview && focused && Boolean(reader && slug), resetKey: slug },
  );

  const snapshot = load.kind === "ready" ? load.snapshot : undefined;
  const match = findEventMatch(snapshot, matchId);
  const view = useMemo(
    () =>
      match && snapshot ? eventMatchView(match, snapshot.event.timezone) : null,
    [match, snapshot],
  );

  if (load.kind === "error") {
    return (
      <ErrorState
        onRetry={() => {
          setLoad({ kind: "loading" });
          refresh();
        }}
        reference={load.reference}
        text="The match could not load."
      />
    );
  }
  if (load.kind === "loading" && (preview || reader)) {
    return <LoadingState loading label="Loading the match" skeleton="card" />;
  }
  if (!view || !snapshot) {
    return (
      <View style={styles.flex} testID="match-unavailable">
        <EmptyState
          text="It may have been removed from the draw, or it isn't yours to see."
          title="This match isn't available"
        />
      </View>
    );
  }

  // Jost never sets a numeral: a title with one is set in Geist.
  const jost = !/\d/.test(view.title);
  return (
    <ScrollView
      contentContainerStyle={{
        paddingTop: tokens.space["4"],
        paddingBottom: edges.bottom + tokens.space["8"],
        paddingLeft: edges.left + inset,
        paddingRight: edges.right + inset,
        gap: tokens.space["4"],
      }}
      style={{ backgroundColor: colors.ground }}
      testID="event-match"
    >
      <View
        accessibilityLabel={view.sentence}
        style={{ gap: tokens.space["2"] }}
      >
        {jost ? (
          <Title size={26}>{view.title}</Title>
        ) : (
          <Text accessibilityRole="header" variant="phone-heading">
            {view.title}
          </Text>
        )}
        <Text tone="text-2" variant="phone-meta">
          {[view.line, view.time].filter(Boolean).join(" · ")}
        </Text>
        <StatusChip tone={view.status.tone}>{view.status.text}</StatusChip>
      </View>

      <Card style={{ gap: 0, paddingVertical: tokens.space["1"] }}>
        <SideRow
          onOpen={
            view.sides[0].teamId
              ? () =>
                  shell.openEventSubject(slug, `team:${view.sides[0].teamId}`)
              : undefined
          }
          side={view.sides[0]}
        />
        <View style={[styles.net, { backgroundColor: colors.line }]} />
        <SideRow
          onOpen={
            view.sides[1].teamId
              ? () =>
                  shell.openEventSubject(slug, `team:${view.sides[1].teamId}`)
              : undefined
          }
          side={view.sides[1]}
        />
      </Card>

      {/* A pick, only where the server says this match allows one. */}
      <EventMatchPicks
        matchId={view.id}
        winnerSide={
          view.sides[0].won ? "yes" : view.sides[1].won ? "no" : undefined
        }
      />

      <View style={{ gap: tokens.space["1"] }}>
        {view.court ? (
          <Row
            icon="court"
            onPress={() => setCourtOpen(true)}
            summary="Where it is among the event's courts"
            testID="match-court"
            title={view.court.name}
          />
        ) : null}
        <Row
          icon="tournament"
          onPress={() => shell.open("eventDay", { targetId: slug })}
          summary="Courts, the day and the bracket"
          testID="match-event"
          title={snapshot.event.title}
        />
      </View>

      {view.court && courtOpen ? (
        <CourtSheet
          courtName={view.court.name}
          courts={courtsView(snapshot, view.court.name)}
          line={[view.time, view.title].filter(Boolean).join(", ")}
          onClose={() => setCourtOpen(false)}
          up={null}
          visible
        />
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  side: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  name: { flex: 1, flexDirection: "row", alignItems: "center" },
  sets: { flexDirection: "row", alignItems: "center" },
  net: { height: StyleSheet.hairlineWidth },
});
