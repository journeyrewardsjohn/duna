/**
 * A match of an event (M-NAV): what every row of a day, a schedule and a
 * bracket opens. The two teams and the score, its state in words, and the
 * way onward: each team's page, the court among the event's courts, and the
 * event's day. Read from the event's public snapshot, so it shows exactly
 * what this viewer may see; a match that is not there is "not available",
 * in plain words, with Back still above it.
 *
 * M-LIVE-2: points as they are called and one line for who is keeping score
 * (exactly as returned); "Keep score" when the server says this person may,
 * or why not in plain words; a score waiting for the other team, with the
 * confirm action for the team it waits on; and the "corrected" mark with its
 * time, with what a correction changed for this person when a notice said.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { report } from "@duna/observability";
import * as Crypto from "expo-crypto";
import * as Network from "expo-network";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import {
  EmptyState,
  ErrorState,
  Icon,
  LoadingState,
  NumberRoll,
  Numerals,
  refusalWords,
  Rise,
  StatusChip,
  SyncStatus,
  Text,
  Title,
  UpdatingLine,
  useHaptics,
  useLivePoll,
  useTheme,
  type ScoreSide,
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
import { Button } from "../messages/parts";
import { CourtSheet } from "./CourtSheet";
import { loadDayCache } from "./day-cache";
import { beforeLive, clockText, courtsView, publishedText } from "./day-model";
import {
  activityLine,
  confirmStanding,
  correctedMark,
  keeperLine,
  phaseWords,
  pointTrail,
  WAITING_TO_CONFIRM,
} from "./live-2-model";
import { MatchStreamsCard } from "./MatchStreamsCard";
import { matchNotice, type MatchNotice } from "./notice-link";
import { previewMatchStreams, type MatchStreams } from "./streams-model";
import {
  eventMatchView,
  findEventMatch,
  type EventMatchSide,
} from "./match-model";
import {
  previewLiveDay,
  previewMatchPoints,
  withoutCourts,
  type PreviewScenario,
} from "./preview-event-day";
import type { EventSnapshot, MatchPoints, ScoringStanding } from "./types";

const PREVIEWS: readonly PreviewScenario[] = [
  "normal",
  "bracket",
  "changed",
  "called",
  "guardian",
  "pending",
  "confirmed",
  "published",
  "delayed",
  "states",
];
const PRESSED = { opacity: 0.6 } as const;

type Load =
  | { readonly kind: "loading" }
  | {
      readonly kind: "ready";
      readonly snapshot: EventSnapshot;
      /** When this answer was last good (ISO). */
      readonly goodAt: string;
      /** The last read failed: what is shown is the last good answer. */
      readonly stale?: "offline" | "failed";
      readonly reference?: string;
    }
  | { readonly kind: "error"; readonly reference: string };

async function isOffline(): Promise<boolean> {
  const state = await Network.getNetworkStateAsync().catch(() => undefined);
  return Boolean(
    state && (!state.isConnected || state.isInternetReachable === false),
  );
}

/** The last points as they were called: one mark per point, a row per team. */
function PointTrail({
  marks,
  sentence,
}: {
  readonly marks: readonly ScoreSide[];
  readonly sentence: string;
}) {
  const { colors } = useTheme();
  return (
    <View
      accessibilityLabel={sentence}
      accessible
      style={styles.trail}
      testID="match-point-trail"
    >
      {(["A", "B"] as const).map((side) => (
        <View key={side} style={styles.trailRow}>
          {marks.map((mark, index) => (
            <View
              key={index}
              style={[
                styles.trailMark,
                {
                  backgroundColor:
                    mark === side ? colors.text : colors["surface-sunken"],
                },
              ]}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

function SideRow({
  side,
  live,
  onOpen,
}: {
  readonly side: EventMatchSide;
  /** The set in play: its points turn over as they are called. */
  readonly live?: boolean;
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
        {side.sets.map((points, index) =>
          live && index === side.sets.length - 1 ? (
            <NumberRoll
              announce
              key={index}
              label={side.name}
              value={points}
              weight={600}
            />
          ) : (
            <Numerals key={index} tone={side.won ? "text" : "text-2"}>
              {String(points)}
            </Numerals>
          ),
        )}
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
  const haptics = useHaptics();
  const client = runtime.mode === "live" ? runtime.client : undefined;
  const myId = runtime.dashboard?.player.id;
  const [points, setPoints] = useState<MatchPoints["points"]>();
  const pointsVersion = useRef<string | undefined>(undefined);
  // STREAMS: the match's streams ride on the same read as its points.
  const [streams, setStreams] = useState<MatchStreams>();
  const [standing, setStanding] = useState<ScoringStanding>();
  const [confirmFacts, setConfirmFacts] =
    useState<Parameters<typeof confirmStanding>[0]>();
  const [confirming, setConfirming] = useState(false);
  const [confirmNote, setConfirmNote] = useState<{
    readonly tone: "ok" | "warn";
    readonly text: string;
    readonly reference?: string;
  }>();
  const [notice, setNotice] = useState<MatchNotice | null>(() =>
    matchNotice(matchId),
  );

  useEffect(() => {
    if (!preview) return;
    const now = Date.now();
    // A preview link can name the day's state ("pending", "confirmed").
    const asked = PREVIEWS.find((scenario) => scenario === entry?.prompt);
    const snapshots = (asked ? [asked, ...PREVIEWS] : PREVIEWS).map(
      (scenario) => previewLiveDay(scenario, now).snapshot,
    );
    const found =
      snapshots.find((snapshot) => findEventMatch(snapshot, matchId)) ??
      snapshots[0]!;
    // "offline" and "courts-hidden" show those states on the example match.
    setLoad(
      entry?.prompt === "offline"
        ? {
            kind: "ready",
            snapshot: found,
            goodAt: new Date(now - 8 * 60_000).toISOString(),
            stale: "offline",
          }
        : {
            kind: "ready",
            snapshot:
              entry?.prompt === "courts-hidden" ? withoutCourts(found) : found,
            goodAt: new Date(now).toISOString(),
          },
    );
  }, [entry?.prompt, matchId, preview]);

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
        if (signal.aborted) return;
        const goodAt = new Date().toISOString();
        setLoad((current) =>
          answer.changed
            ? { kind: "ready", snapshot: answer, goodAt }
            : current.kind === "ready"
              ? { kind: "ready", snapshot: current.snapshot, goodAt }
              : current,
        );
      } catch (reason) {
        if (signal.aborted) return;
        const offline = await isOffline();
        // Nothing on screen yet: the event as the day last saved it, marked
        // with its time, before saying the match could not load.
        const saved = await loadDayCache(
          AsyncStorage,
          slug,
          undefined,
          Date.now(),
        ).catch(() => null);
        if (signal.aborted) return;
        const reference = offline
          ? undefined
          : report(reason, { event: "player.live.match.load_failed" });
        const stale = {
          stale: offline ? ("offline" as const) : ("failed" as const),
          ...(reference ? { reference } : {}),
        };
        setLoad((current) =>
          current.kind === "ready"
            ? { ...current, ...stale }
            : saved?.snapshot && findEventMatch(saved.snapshot, matchId)
              ? {
                  kind: "ready",
                  snapshot: saved.snapshot,
                  goodAt: saved.savedAt,
                  ...stale,
                }
              : {
                  kind: "error",
                  reference:
                    reference ??
                    report(reason, { event: "player.live.match.load_failed" }),
                },
        );
        throw reason;
      }
    },
    { enabled: !preview && focused && Boolean(reader && slug), resetKey: slug },
  );

  const snapshot = load.kind === "ready" ? load.snapshot : undefined;
  const match = findEventMatch(snapshot, matchId);
  const matchState = match?.state;
  const inPlay = matchState === "live";
  const version = snapshot?.version;

  // Point by point, while the match is in play (`public.live.matchScoring`,
  // one cheap query while nothing changed).
  useLivePoll(
    async (signal) => {
      if (!reader || !matchId) return;
      const answer = await reader.public.live.matchScoring.query(
        {
          matchId,
          ...(pointsVersion.current ? { version: pointsVersion.current } : {}),
        },
        { signal },
      );
      if (signal.aborted || !answer.changed) return;
      pointsVersion.current = answer.version;
      setPoints(answer.points);
      setStreams(answer.streams);
    },
    {
      // Read for every match: a stream can be on one that is not in play.
      enabled: !preview && focused && Boolean(reader && matchId && match),
      resetKey: matchId ?? "",
    },
  );
  useEffect(() => {
    if (preview && match && inPlay) setPoints(previewMatchPoints(match));
  }, [inPlay, match, preview]);
  const previewStreams = preview && inPlay && matchId ? matchId : undefined;
  useEffect(() => {
    if (previewStreams) setStreams(previewMatchStreams(previewStreams));
  }, [previewStreams]);
  // Preview: the corrected match opens as its notice would open it.
  useEffect(() => {
    if (preview && match?.corrected && entry?.prompt === "notice")
      setNotice({
        title: "Result corrected · Pool B, match 3",
        body: "Your result against Stone / Reyes was corrected to 19-21 by the club. Reason: the score was entered for the wrong team. Pool B: now 2nd (was 1st). Now in Semi-final 2 against Noa Williams / Kai Ortega (Court 2, 11:20 AM).",
      });
  }, [entry?.prompt, match?.corrected, preview]);

  // May this person keep score, and who holds it: asked again whenever the
  // event moves. Signed out, nothing is asked and nothing is offered.
  const playable =
    matchState === "ready" ||
    matchState === "called" ||
    matchState === "live" ||
    matchState === "stopped";
  useEffect(() => {
    if (preview) {
      // Preview: the person may keep score of a match nobody holds.
      setStanding(undefined);
      return;
    }
    if (!client || !matchId || !playable) {
      setStanding(undefined);
      return;
    }
    let active = true;
    void client.player.live.scoring.state
      .query({ matchId })
      .then((answer) => {
        if (active && answer.changed) setStanding(answer);
      })
      .catch(() => {
        // The sheet itself says why it cannot open; no button here.
        if (active) setStanding(undefined);
      });
    return () => {
      active = false;
    };
  }, [client, matchId, playable, preview, version]);

  // A reported score: is this person on the team it waits on?
  const pendingResult = matchState === "result-pending";
  useEffect(() => {
    if (!pendingResult || !matchId) {
      setConfirmFacts(undefined);
      return;
    }
    if (preview) {
      // Preview: the other team reported; it waits on this person.
      setConfirmFacts({
        teamA: { people: [{ id: "pv-me" }] },
        teamB: { people: [{ id: "pv-them" }] },
        confirmation: { confirmedPersonIds: ["pv-them"] },
      });
      return;
    }
    if (!client) return;
    let active = true;
    void client.player.matchScoringState
      .query({ matchId })
      .then((answer) => {
        if (active) setConfirmFacts(answer);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [client, matchId, pendingResult, preview, version]);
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
  const timezone = snapshot.event.timezone;
  const keeper = match ? keeperLine(match) : null;
  const activity = match ? activityLine(match, timezone) : null;
  const corrected = match ? correctedMark(match, timezone) : null;
  const trail =
    inPlay && points
      ? pointTrail(points, { a: view.sides[0].name, b: view.sides[1].name })
      : null;
  const phase = phaseWords(snapshot.event.phase);
  // A published schedule before the event is live: courts and times only.
  const before = beforeLive(snapshot.event);
  const published = publishedText(snapshot.event, match?.scheduledAt);
  const stale = load.kind === "ready" ? load.stale : undefined;
  const canKeep = before
    ? false
    : preview
      ? playable && !match?.scorekeeper
      : Boolean(standing?.claim.allowed || standing?.you.scorekeeper);
  const refusal =
    standing &&
    !canKeep &&
    !before &&
    standing.claim.refusal !== "match_not_playable" &&
    standing.claim.refusal !== "event_finished"
      ? refusalWords(standing.claim, (iso) => clockText(iso, timezone))
      : null;
  const waitsOn = pendingResult
    ? confirmStanding(confirmFacts, preview ? "pv-me" : myId)
    : null;
  const confirmScore = () => {
    if (confirming) return;
    if (preview) {
      setConfirmNote({ tone: "ok", text: "Preview: nothing is sent." });
      return;
    }
    if (!client || !matchId) return;
    setConfirming(true);
    setConfirmNote(undefined);
    void client.player.confirmMatch
      .mutate({
        matchId,
        decision: "confirmed",
        idempotencyKey: Crypto.randomUUID(),
      })
      .then((result) => {
        haptics.confirmed(2);
        setConfirmNote({
          tone: "ok",
          text:
            result.status === "verified"
              ? "Confirmed. The result stands."
              : "Confirmed for your team.",
        });
        refresh();
      })
      .catch((reason: unknown) => {
        haptics.refused();
        const code = (reason as { data?: { code?: string } }).data?.code;
        setConfirmNote(
          code
            ? {
                tone: "warn",
                text:
                  reason instanceof Error && reason.message
                    ? reason.message
                    : "The score could not be confirmed.",
                reference: report(reason, {
                  event: "player.live.match.confirm_failed",
                }),
              }
            : {
                tone: "warn",
                text: "No connection. Nothing was sent; try again when it returns.",
              },
        );
      })
      .finally(() => setConfirming(false));
  };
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
        <View style={[styles.chips, { gap: tokens.space["2"] }]}>
          <StatusChip tone={view.status.tone}>{view.status.text}</StatusChip>
          {corrected ? (
            <StatusChip tone="neutral">{corrected.chip}</StatusChip>
          ) : null}
          {view.delayed ? (
            <StatusChip tone="warn">{view.delayed}</StatusChip>
          ) : null}
          {phase ? <StatusChip tone="neutral">{phase}</StatusChip> : null}
          {stale && load.kind === "ready" ? (
            <SyncStatus
              asOf={clockText(load.goodAt, timezone)}
              failedText={`We couldn't refresh this match. Showing ${clockText(load.goodAt, timezone)}.`}
              reference={load.reference}
              state={stale}
            />
          ) : null}
        </View>
        {published ? (
          <Text testID="match-published" tone="text-2" variant="phone-meta">
            {published}
          </Text>
        ) : null}
        {snapshot.event.courtsShown === false ? (
          <Text testID="match-courts-hidden" tone="text-2" variant="phone-meta">
            The club shows court numbers to players in the event only.
          </Text>
        ) : null}
        {corrected?.line ? (
          <Text
            testID="match-corrected-after-play"
            tone="text-2"
            variant="phone-meta"
          >
            {corrected.line}
          </Text>
        ) : null}
      </View>

      {notice ? (
        <Rise>
          <Card testID="match-notice">
            <View style={[styles.name, { gap: tokens.space["2"] }]}>
              <Icon name="info" size="control" />
              <Text style={styles.flex} variant="phone-heading">
                {notice.title}
              </Text>
            </View>
            <Text variant="phone-body">{notice.body}</Text>
            <Button
              kind="quiet"
              label="OK"
              onPress={() => setNotice(null)}
              testID="match-notice-ok"
            />
          </Card>
        </Rise>
      ) : null}

      <Card style={{ gap: 0, paddingVertical: tokens.space["1"] }}>
        <SideRow
          live={inPlay}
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
          live={inPlay}
          onOpen={
            view.sides[1].teamId
              ? () =>
                  shell.openEventSubject(slug, `team:${view.sides[1].teamId}`)
              : undefined
          }
          side={view.sides[1]}
        />
      </Card>

      {trail || keeper || activity ? (
        <View style={{ gap: tokens.space["2"] }} testID="match-scoring">
          {trail ? (
            <PointTrail marks={trail.marks} sentence={trail.sentence} />
          ) : null}
          {keeper ? (
            <View style={[styles.name, { gap: tokens.space["2"] }]}>
              <Icon name="whistle" size="inline" tone="text-2" />
              <Text
                style={styles.flex}
                testID="match-scorekeeper"
                tone="text-2"
                variant="phone-meta"
              >
                {keeper}
              </Text>
            </View>
          ) : null}
          {activity ? (
            <Text testID="match-activity" tone="text-3" variant="phone-meta">
              {activity}
            </Text>
          ) : null}
        </View>
      ) : null}

      {streams ? (
        <MatchStreamsCard
          client={client}
          matchId={view.id}
          preview={preview}
          refreshKey={version}
          streams={streams}
        />
      ) : null}

      {pendingResult ? (
        <Card testID="match-pending">
          <Text variant="phone-heading">{WAITING_TO_CONFIRM}</Text>
          <Text tone="text-2" variant="phone-body">
            {waitsOn === "you"
              ? "The other team reported this score. Confirm it if it is right; the bracket moves once both teams agree, or when the desk decides."
              : "The score was reported and the bracket moves once it is confirmed."}
          </Text>
          <UpdatingLine active={confirming} label="Confirming the score" />
          {waitsOn === "you" ? (
            <>
              <Button
                busy={confirming}
                icon="check"
                label="Confirm the score"
                onPress={confirmScore}
                testID="match-confirm-score"
              />
              <Button
                kind="quiet"
                label="It's not right"
                onPress={() => shell.open("result", { targetId: view.id })}
                testID="match-dispute-score"
              />
            </>
          ) : null}
          {confirmNote ? (
            <Text
              accessibilityLiveRegion="polite"
              testID="match-confirm-note"
              tone={confirmNote.tone === "ok" ? "positive" : "danger"}
              variant="phone-meta"
            >
              {confirmNote.reference
                ? `${confirmNote.text} Reference ${confirmNote.reference}.`
                : confirmNote.text}
            </Text>
          ) : null}
        </Card>
      ) : null}

      {canKeep ? (
        <Button
          icon="score"
          label={
            standing?.you.scorekeeper ? "Continue keeping score" : "Keep score"
          }
          onPress={() => shell.openEventScore(slug, view.id)}
          testID="match-keep-score"
        />
      ) : refusal ? (
        <View style={{ gap: tokens.space["1"] }} testID="match-score-refusal">
          <Text variant="phone-body" weight={600}>
            {refusal.title}
          </Text>
          <Text tone="text-2" variant="phone-meta">
            {refusal.text}
          </Text>
        </View>
      ) : null}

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
        {snapshot.event.phase === "confirmed" ? (
          <Row
            icon="podium"
            onPress={() => shell.openEventResults(slug)}
            summary="Placings in every division"
            testID="match-results"
            title="Final results"
          />
        ) : null}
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
  chips: { flexDirection: "row", flexWrap: "wrap", alignItems: "center" },
  trail: { gap: 4 },
  trailRow: { flexDirection: "row", gap: 4 },
  trailMark: { flex: 1, maxWidth: 28, height: 8, borderRadius: 4 },
});
