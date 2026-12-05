/**
 * Courts (M-LIVE): running a live event from the sand, replacing the old
 * tournament desk. A Night court band says how the day stands (live, delayed,
 * minutes behind); below, one row per court, filtered to what needs the
 * person: assign the ready match to an open court, call the teams, move,
 * delay, forfeit, enter a score. "Next free court" proposals come as a card
 * a person approves. King / Queen of the Beach heats keep their controls.
 *
 * Roles are the server's: a scorer's desk holds only their court and offers
 * only the score sheet; a director sees every court. No money here.
 *
 * Wide (iPad, the open Duo): the list beside the chosen court.
 */
import * as Crypto from "expo-crypto";
import { useEffect, useMemo, useState } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  AdaptiveSheet,
  EmptyState,
  ErrorState,
  FloatingAction,
  Glass,
  Icon,
  LoadingState,
  NumberRoll,
  PermissionDeniedState,
  Rise,
  StatusChip,
  Surface,
  SyncStatus,
  Text,
  Title,
  UpdatingLine,
  useFloatingCollapse,
  useHaptics,
  useTheme,
  CloseControl,
} from "@duna/ui/native";
import { useProRuntime } from "../../../runtime";
import { useShell } from "../../app/ShellContext";
import { peekDevParam } from "../dev/dev-params";
import { ConfirmSheet } from "../session/ConfirmSheet";
import { classifyFailure } from "../session/failure";
import { ActionButton, Notice } from "../session/parts";
import {
  CourtActionSheets,
  CourtDetail,
  type PendingAction,
} from "./CourtActions";
import {
  ACTION_LABELS,
  clubEventsToday,
  countChips,
  courtRows,
  deskCounts,
  filterRows,
  proposalLines,
  scorableMatches,
  versus,
  waitingQueue,
  waitingWords,
  type CourtFilter,
  type CourtRow,
} from "./desk-model";
import { FindPlayer } from "./FindPlayer";
import { EventControls, notLiveWords } from "./event";
import { KobHeats, useCompetition } from "./KobHeats";
import { ChoiceChips, SurfaceTopRow } from "./parts";
import { TeamArrivals } from "./TeamArrivals";
import { previewDeskEvent } from "./preview-desk";
import type { LiveDesk } from "./types";
import { useDesk } from "./use-desk";
import { WalkInSheet } from "./WalkInSheet";

const WIDE = 760;
const PRESSED = { opacity: 0.86, transform: [{ scale: 0.99 }] } as const;

function Row({
  row,
  selected,
  onOpen,
  onPrimary,
}: {
  readonly row: CourtRow;
  readonly selected: boolean;
  readonly onOpen: () => void;
  readonly onPrimary: () => void;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const numbered = /^\d+$/.test(row.courtLabel);
  const quick = row.primary === "assign" || row.primary === "call";
  return (
    <Pressable
      accessibilityHint="Opens this court"
      accessibilityLabel={`${row.courtName}. ${row.title}. ${row.detail}.${row.match?.streams ? ` ${row.match.streams === 1 ? "1 stream" : `${row.match.streams} streams`}.` : ""}${row.score ? ` Score ${row.score}.` : ""}${row.chip ? ` ${row.chip.text}.` : ""}`}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={() => {
        haptics.selection();
        onOpen();
      }}
      style={({ pressed }) => [
        styles.row,
        {
          gap: tokens.space["3"],
          paddingVertical: tokens.space["3"],
          paddingHorizontal: tokens.space["3"],
          borderRadius: tokens.radius.xl,
          backgroundColor: selected ? colors["surface-subtle"] : "transparent",
          borderBottomColor: colors.line,
          borderBottomWidth: selected ? 0 : StyleSheet.hairlineWidth,
        },
        pressed ? PRESSED : null,
      ]}
      testID={`court-row-${row.courtLabel}`}
    >
      <View style={styles.number}>
        {numbered ? (
          <Text tabular variant="heading-24" weight={500}>
            {row.courtLabel}
          </Text>
        ) : (
          <Icon name="court" size="nav" tone="text-2" />
        )}
      </View>
      <View style={styles.flex}>
        {numbered ? null : (
          <Text tone="text-2" variant="micro" weight={600}>
            {row.courtName}
          </Text>
        )}
        <Text variant="phone-body" weight={row.kind === "open" ? 400 : 600}>
          {row.title}
        </Text>
        <Text tone="text-2" variant="phone-meta">
          {row.detail}
        </Text>
        {row.match?.streams ? (
          <View
            style={styles.streams}
            testID={`court-row-streams-${row.courtLabel}`}
          >
            <Icon name="film" size="chip" tone="text-2" />
            <Text tone="text-2" variant="phone-meta">
              {row.match.streams === 1
                ? "1 stream"
                : `${row.match.streams} streams`}
            </Text>
          </View>
        ) : null}
      </View>
      {row.score ? (
        <View style={styles.scoreBox}>
          {row.score.split(", ").map((value, index) => (
            <NumberRoll
              family="mono"
              key={index}
              value={value}
              variant="heading-20"
            />
          ))}
        </View>
      ) : null}
      {row.chip ? (
        <StatusChip size="sm" tone={row.chip.tone}>
          {row.chip.text}
        </StatusChip>
      ) : row.kind === "live" && !row.score ? (
        <StatusChip size="sm" tone="live">
          Live
        </StatusChip>
      ) : null}
      {quick ? (
        <Pressable
          accessibilityLabel={`${ACTION_LABELS[row.primary!]}: ${row.courtName}`}
          accessibilityRole="button"
          hitSlop={8}
          onPress={() => {
            haptics.confirmed(0);
            onPrimary();
          }}
          style={({ pressed }) => [
            styles.quick,
            {
              borderRadius: tokens.radius.pill,
              borderColor: colors["line-strong"],
              backgroundColor: colors.surface,
            },
            pressed ? PRESSED : null,
          ]}
          testID={`court-quick-${row.courtLabel}`}
        >
          <Text variant="phone-meta" weight={600}>
            {row.primary === "assign" ? "Assign" : "Call teams"}
          </Text>
        </Pressable>
      ) : null}
    </Pressable>
  );
}

function Proposals({
  desk,
  onApplied,
  applyPreview,
}: {
  readonly desk: LiveDesk;
  readonly onApplied: (note: string) => void;
  readonly applyPreview: (change: string) => void;
}) {
  const { client, mode } = useProRuntime();
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const lines = proposalLines(desk);
  const signature = lines
    .map((line) => `${line.matchId}>${line.courtId}`)
    .join();
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  if (!lines.length || dismissed === signature) return null;
  const approve = () => {
    setBusy(true);
    setProblem(undefined);
    const done =
      mode === "preview"
        ? Promise.resolve().then(() =>
            lines.forEach((line) => applyPreview(`assign:${line.matchId}`)),
          )
        : client!.operator.live.applyCourtProposals
            .mutate({
              sessionId: desk.event.id,
              proposals: lines.map(({ matchId, courtId }) => ({
                matchId,
                courtId,
              })),
              confirmed: true,
              idempotencyKey: Crypto.randomUUID(),
            })
            .then(() => undefined);
    void done
      .then(() => {
        haptics.confirmed(1);
        onApplied(
          lines.length === 1
            ? "Match sent to its court. Both teams are told."
            : `${lines.length} matches sent to their courts. The teams are told.`,
        );
      })
      .catch((error: unknown) => {
        haptics.refused();
        const failure = classifyFailure(error, "pro.live.proposals.failed");
        setProblem(
          failure.kind === "offline"
            ? "No connection. Nothing was changed."
            : (failure.message ??
                `Nothing was changed. Reference ${failure.reference ?? "unknown"}.`),
        );
      })
      .finally(() => setBusy(false));
  };
  return (
    <Rise>
      <View
        style={{
          gap: tokens.space["3"],
          padding: tokens.space["4"],
          borderRadius: tokens.radius["2xl"],
          backgroundColor: colors["surface-subtle"],
        }}
        testID="court-proposals"
      >
        <View style={[styles.inline, { gap: tokens.space["2"] }]}>
          <Icon name="court-free" size="control" />
          <Text style={styles.flex} variant="phone-heading">
            Next free court
          </Text>
        </View>
        <Text tone="text-2" variant="phone-meta">
          Duna proposes; nothing moves until you approve. Each team is told its
          court.
        </Text>
        {lines.map((line) => (
          <Text key={line.matchId} variant="phone-body">
            {line.text}
          </Text>
        ))}
        {problem ? <Notice title={problem} tone="danger" /> : null}
        <View style={[styles.inline, { gap: tokens.space["2"] }]}>
          <ActionButton
            busy={busy}
            kind="primary"
            label="Approve"
            onPress={approve}
            style={styles.flex}
            testID="proposals-approve"
          />
          <ActionButton
            disabled={busy}
            label="Not now"
            onPress={() => setDismissed(signature)}
            style={styles.flex}
            testID="proposals-not-now"
          />
        </View>
      </View>
    </Rise>
  );
}

/**
 * "Send the next match to a free court automatically": off by default. A
 * person turns it on (or off) through a confirmation that says what it does.
 */
function AutoAssign({
  desk,
  onChanged,
  applyPreview,
}: {
  readonly desk: LiveDesk;
  readonly onChanged: (note: string) => void;
  readonly applyPreview: (change: string) => void;
}) {
  const { client, mode } = useProRuntime();
  const { colors, tokens } = useTheme();
  const [asking, setAsking] = useState(false);
  const on = desk.autoAssignCourts;
  if (!desk.can.assignCourts) return null;
  return (
    <View
      style={[
        styles.inline,
        {
          gap: tokens.space["3"],
          padding: tokens.space["4"],
          borderRadius: tokens.radius["2xl"],
          borderWidth: 1,
          borderColor: colors.line,
        },
      ]}
      testID="courts-auto-assign"
    >
      <View style={styles.flex}>
        <Text variant="phone-body" weight={600}>
          Assign the next free court automatically
        </Text>
        <Text tone="text-2" variant="phone-meta">
          {on
            ? "On. After each result Duna sends the next match to a free court and tells the teams."
            : "Off. Duna proposes; you approve each one."}
        </Text>
      </View>
      <Switch
        accessibilityLabel="Assign the next free court automatically"
        onValueChange={() => setAsking(true)}
        trackColor={{ true: colors.action, false: colors["surface-sunken"] }}
        value={on}
      />
      <ConfirmSheet
        description={
          on
            ? "Duna goes back to proposing. Nothing moves to a court until a person approves it. Matches already on a court stay there."
            : "After each result, Duna sends the match planned for a free court (or the first ready match in the queue) to that court without asking, and tells both teams. Each one is recorded as automatic. You can still move any match, and turn this off at any time."
        }
        event="pro.live.auto-assign.failed"
        onClose={() => setAsking(false)}
        onDone={() =>
          onChanged(
            on
              ? "Automatic court assignment is off."
              : "Automatic court assignment is on.",
          )
        }
        perform={async (idempotencyKey) => {
          if (mode === "preview")
            return applyPreview(on ? "auto:off" : "auto:on");
          await client!.operator.live.setAutoAssignCourts.mutate({
            sessionId: desk.event.id,
            enabled: !on,
            confirmed: true,
            idempotencyKey,
          });
        }}
        testID="auto-assign-sheet"
        tier={1}
        title={
          on
            ? "Turn off automatic court assignment?"
            : "Assign the next free court automatically?"
        }
        verb={on ? "Turn off" : "Turn on"}
        visible={asking}
      />
    </View>
  );
}

export function CourtsScreen({
  initialSessionId,
  onClose,
}: {
  readonly initialSessionId?: string;
  readonly onClose: () => void;
}) {
  const runtime = useProRuntime();
  const shell = useShell();
  const insets = useSafeAreaInsets();
  const haptics = useHaptics();
  const { colors, tokens } = useTheme();
  const preview = runtime.mode === "preview";
  const events = useMemo(() => {
    if (preview)
      return [
        {
          sessionId: previewDeskEvent.id,
          title: previewDeskEvent.title,
          live: true,
        },
      ];
    const sessions = (runtime.workspace?.sessions ?? []).filter(
      (session) => session.kind === "tournament" || session.kind === "league",
    );
    const today = clubEventsToday(sessions, Date.now());
    const rest = sessions
      .filter(
        (session) => !today.some((entry) => entry.sessionId === session.id),
      )
      .map((session) => ({
        sessionId: session.id,
        title: session.title,
        live: false,
      }));
    return [...today, ...rest];
  }, [preview, runtime.workspace?.sessions]);
  const [sessionId, setSessionId] = useState<string | undefined>(
    initialSessionId ?? events[0]?.sessionId,
  );
  useEffect(() => {
    if (!sessionId && events[0]) setSessionId(events[0].sessionId);
  }, [events, sessionId]);

  const data = useDesk(sessionId);
  const desk = data.desk;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const [width, setWidth] = useState(0);
  const [filter, setFilter] = useState<CourtFilter | null>(() => {
    // Preview links can open on a filter (screenshots without touch).
    const asked = preview ? peekDevParam("filter") : undefined;
    return asked === "needs" ||
      asked === "live" ||
      asked === "next" ||
      asked === "open"
      ? asked
      : null;
  });
  const [view, setView] = useState<"courts" | "find">(
    preview && peekDevParam("view") === "find" ? "find" : "courts",
  );
  const [selected, setSelected] = useState<string | null>(null);
  const [action, setAction] = useState<PendingAction | null>(null);
  const [notes, setNotes] = useState<Readonly<Record<string, string>>>({});
  const [banner, setBanner] = useState<string>();
  const [picking, setPicking] = useState(false);
  const [walkIn, setWalkIn] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const { collapsed, onScroll } = useFloatingCollapse();
  const wide = width >= WIDE;
  const { fontScale } = useWindowDimensions();

  const rows = useMemo(() => (desk ? courtRows(desk, now) : []), [desk, now]);
  const counts = useMemo(
    () => (desk ? deskCounts(desk, rows, now) : null),
    [desk, rows, now],
  );
  // Opens on what needs the person, when anything does.
  const active: CourtFilter =
    filter ?? (counts && counts.needs > 0 ? "needs" : "live");
  const shown = useMemo(() => filterRows(rows, active), [rows, active]);
  const queue = desk ? waitingQueue(desk) : [];
  const scorable = desk ? scorableMatches(desk) : [];
  const director = desk?.scope === "all";
  const { competition, reload } = useCompetition(
    sessionId,
    desk?.version,
    Boolean(desk) && !preview,
  );
  const selectedRow = rows.find((row) => row.courtId === selected) ?? null;
  useEffect(() => {
    if (data.sync !== "updating") setRefreshing(false);
  }, [data.sync]);
  // Preview builds: open a court from the link, for screenshots.
  useEffect(() => {
    if (!preview || !desk) return;
    const court = peekDevParam("court");
    const found = rows.find((row) => row.courtLabel === court);
    if (found && selected === null) setSelected(found.courtId);
  }, [preview, desk, rows, selected]);

  const openScore = (matchId: string, end = false) =>
    shell.open("scoreSheet", {
      matchId,
      ...(sessionId ? { entryId: sessionId } : {}),
      ...(end ? { intent: "end" } : {}),
      push: true,
    });
  const changed = (note: string, courtId?: string) => {
    if (courtId) setNotes((value) => ({ ...value, [courtId]: note }));
    else setBanner(note);
    data.refresh();
    reload();
  };
  const primary = (row: CourtRow) => {
    if (row.primary === "assign" || row.primary === "call")
      setAction({ kind: row.primary, row });
    else setSelected(row.courtId);
  };
  const event =
    desk?.event ?? events.find((entry) => entry.sessionId === sessionId);
  const pad = tokens.space["4"];

  const band = (
    <Surface
      radius="none"
      style={{
        paddingTop: insets.top + tokens.space["2"],
        paddingLeft: insets.left + pad,
        paddingRight: insets.right + pad,
        paddingBottom: tokens.space["5"],
        gap: tokens.space["3"],
      }}
      testID="courts-band"
      variant="night-court"
    >
      <SurfaceTopRow
        action={
          desk
            ? view === "find"
              ? {
                  label: "Courts",
                  icon: "court",
                  testID: "courts-show-courts",
                  onPress: () => setView("courts"),
                }
              : {
                  label: "Find a player",
                  icon: "search",
                  testID: "courts-find-player",
                  onPress: () => setView("find"),
                }
            : undefined
        }
        backLabel="Today"
        onBack={onClose}
      />
      <View style={{ gap: tokens.space["1"] }}>
        <Text
          maxFontSizeMultiplier={1.6}
          style={{ color: colors["on-sf-muted"] }}
          variant="phone-meta"
        >
          {event?.title ?? "Event day"}
        </Text>
        <Title style={{ color: colors["on-sf"] }}>
          {view === "find" ? "Find a player" : "Courts"}
        </Title>
      </View>
      {counts ? (
        <View style={[styles.wrap, { gap: tokens.space["2"] }]}>
          {countChips(counts).map((chip) => (
            <Glass key={chip} variant="compact">
              <Text
                maxFontSizeMultiplier={1.6}
                style={{ color: colors["on-sf"] }}
                tabular
                variant="phone-meta"
                weight={600}
              >
                {chip}
              </Text>
            </Glass>
          ))}
        </View>
      ) : null}
      {events.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View style={[styles.inline, { gap: tokens.space["2"] }]}>
            {events.map((entry) => {
              const on = entry.sessionId === sessionId;
              return (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  key={entry.sessionId}
                  onPress={() => {
                    if (!on) haptics.selection();
                    setSessionId(entry.sessionId);
                    setSelected(null);
                    setFilter(null);
                  }}
                  style={[
                    styles.eventChip,
                    {
                      borderColor: on ? colors["on-sf"] : colors["glass-edge"],
                      backgroundColor: on
                        ? colors["glass-fill"]
                        : "transparent",
                    },
                  ]}
                >
                  <Text
                    numberOfLines={1}
                    style={{ color: colors["on-sf"] }}
                    variant="phone-meta"
                    weight={600}
                  >
                    {entry.live ? `${entry.title}, live` : entry.title}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </ScrollView>
      ) : null}
      {desk ? (
        <View style={{ gap: tokens.space["2"] }}>
          <UpdatingLine active={data.sync === "updating"} />
          <SyncStatus
            asOf={data.asOf}
            failedText="We couldn't refresh the courts."
            reference={data.failure?.reference}
            state={
              data.sync === "offline"
                ? "offline"
                : data.sync === "failed"
                  ? "failed"
                  : "ready"
            }
          />
        </View>
      ) : null}
    </Surface>
  );

  let body;
  if (!sessionId) {
    body = (
      <EmptyState
        style={{ margin: pad }}
        text="Courts opens when your club has a tournament or league. Build the draw and publish it live in Duna HQ, then run the day from here."
        title="No event to run"
      />
    );
  } else if (!desk && data.phase === "failed") {
    body =
      data.failure?.kind === "denied" ? (
        <PermissionDeniedState
          style={{ margin: pad }}
          what="this event's courts"
          who="a director at your club"
        />
      ) : (
        <ErrorState
          onRetry={data.refresh}
          reference={data.failure?.reference}
          style={{ margin: pad }}
          text={
            data.failure?.kind === "offline"
              ? "No connection, and this event has not been opened on this phone before."
              : "We couldn't reach the courts. Nothing was changed."
          }
          title="Could not load the courts"
        />
      );
  } else if (!desk) {
    body = (
      <View style={{ padding: pad }}>
        <LoadingState
          count={5}
          label="Loading the courts"
          loading
          skeleton="row"
        />
      </View>
    );
  } else if (view === "find") {
    body = (
      <View style={{ padding: pad }}>
        <FindPlayer
          applyPreview={data.applyPreview}
          desk={desk}
          onChanged={() => data.refresh()}
          onCheckIn={() => shell.open("checkin")}
        />
      </View>
    );
  } else {
    const list = (
      <View style={{ gap: tokens.space["4"] }}>
        {desk.event.status === "live" ? null : (
          <Notice
            testID="courts-not-live"
            {...notLiveWords(desk.event, desk.can.assignCourts)}
            tone="info"
          />
        )}
        {banner ? <Notice title={banner} tone="positive" /> : null}
        <Proposals
          applyPreview={data.applyPreview}
          desk={desk}
          onApplied={(note) => changed(note)}
        />
        <ChoiceChips
          label="Show"
          onChange={(value: CourtFilter) => setFilter(value)}
          options={[
            ...(director
              ? [
                  {
                    value: "needs" as const,
                    label: "Needs me",
                    count: counts!.needs,
                  },
                ]
              : []),
            { value: "live" as const, label: "Live", count: counts!.live },
            { value: "next" as const, label: "Up next", count: counts!.next },
            { value: "open" as const, label: "Open", count: counts!.open },
          ]}
          testID="courts-filter"
          value={active}
        />
        {active === "needs" && desk.can.recordResults
          ? desk.needsDecision.map((match) => (
              <Pressable
                accessibilityHint="Opens the match to decide its result"
                accessibilityLabel={`${versus(match)}. ${match.divisionName} ${match.label}.`}
                accessibilityRole="button"
                key={match.id}
                onPress={() => openScore(match.id, true)}
                style={[
                  styles.row,
                  {
                    gap: tokens.space["3"],
                    padding: tokens.space["3"],
                    borderRadius: tokens.radius.xl,
                    backgroundColor: colors["warning-wash"],
                  },
                ]}
                testID={`needs-decision-${match.id}`}
              >
                <Icon name="alert" size="control" tone="warning" />
                <View style={styles.flex}>
                  <Text variant="phone-body" weight={600}>
                    {versus(match)}
                  </Text>
                  <Text tone="text-2" variant="phone-meta">
                    {match.state === "disputed"
                      ? "A player disputed the score. You decide."
                      : match.state === "stopped"
                        ? "Stopped part-way. You decide."
                        : "Reported by the players, not confirmed. You decide."}
                  </Text>
                </View>
                <Icon name="chevron-right" size="inline" tone="text-2" />
              </Pressable>
            ))
          : null}
        {shown.length ? (
          <View>
            {shown.map((row) => (
              <Row
                key={row.courtId}
                onOpen={() => setSelected(row.courtId)}
                onPrimary={() => primary(row)}
                row={row}
                selected={wide && selected === row.courtId}
              />
            ))}
          </View>
        ) : active === "needs" && desk.needsDecision.length ? null : (
          <EmptyState
            compact
            text={
              active === "needs"
                ? "Nothing needs you right now. Open courts with a ready match, delays and scores to rule on show here."
                : active === "live"
                  ? "No match is in play. Matches show here the moment the first point is scored."
                  : active === "next"
                    ? "No match is waiting on a court."
                    : "Every court has a match on it or planned."
            }
            title={
              active === "needs"
                ? "All caught up"
                : active === "live"
                  ? "No matches on court yet"
                  : active === "next"
                    ? "Nothing up next"
                    : "No open courts"
            }
          />
        )}
        {director &&
        (active === "next" || active === "needs") &&
        queue.length ? (
          <View style={{ gap: tokens.space["2"] }} testID="courts-queue">
            <Text accessibilityRole="header" variant="phone-heading">
              Waiting for a court
            </Text>
            {queue.map((entry) => {
              const words = `${entry.match.divisionName} ${entry.match.label}. ${waitingWords(entry, desk)}`;
              const line = (
                <>
                  <Text
                    style={styles.position}
                    tabular
                    tone="text-2"
                    variant="phone-meta"
                  >
                    {String(entry.position)}
                  </Text>
                  <View style={styles.flex}>
                    <Text variant="phone-body" weight={600}>
                      {versus(entry.match)}
                    </Text>
                    <Text tone="text-2" variant="phone-meta">
                      {words}
                    </Text>
                  </View>
                </>
              );
              // A person who keeps score opens the match from its row.
              return desk.can.score ? (
                <Pressable
                  accessibilityHint="Opens the match's score sheet"
                  accessibilityLabel={`${entry.position}. ${versus(entry.match)}. ${words}`}
                  accessibilityRole="button"
                  key={entry.match.id}
                  onPress={() => {
                    haptics.selection();
                    openScore(entry.match.id);
                  }}
                  style={({ pressed }) => [
                    styles.row,
                    styles.queueRow,
                    { gap: tokens.space["3"] },
                    pressed ? PRESSED : null,
                  ]}
                  testID={`queue-match-${entry.match.id}`}
                >
                  {line}
                  <Icon name="chevron-right" size="inline" tone="text-2" />
                </Pressable>
              ) : (
                <View
                  key={entry.match.id}
                  style={[styles.row, { gap: tokens.space["3"] }]}
                >
                  {line}
                </View>
              );
            })}
          </View>
        ) : null}
        {director && sessionId && !preview ? (
          <TeamArrivals
            onChanged={(text) => changed(text)}
            sessionId={sessionId}
          />
        ) : null}
        <KobHeats
          canScore={desk.can.score}
          competition={competition}
          onChanged={() => {
            reload();
            data.refresh();
          }}
        />
        {director ? (
          <AutoAssign
            applyPreview={data.applyPreview}
            desk={desk}
            onChanged={(note) => changed(note)}
          />
        ) : null}
        {/* Correct a result, finish and confirm, prize awards, a non-member
            (M-LIVE-2): only what this person's role may do. */}
        <EventControls desk={desk} onChanged={(text) => changed(text)} />
        {director && desk.can.assignCourts && !preview ? (
          <ActionButton
            icon="user-plus"
            label="Add a walk-in team"
            onPress={() => setWalkIn(true)}
            testID="courts-walk-in"
          />
        ) : null}
        {desk.scope === "assigned" ? (
          <Text tone="text-2" variant="phone-meta">
            You see the court of the match assigned to you. A director sees
            every court.
          </Text>
        ) : null}
      </View>
    );
    const detail = selectedRow ? (
      <CourtDetail
        desk={desk}
        note={notes[selectedRow.courtId]}
        onAction={setAction}
        onChanged={(text) => changed(text, selectedRow.courtId)}
        onScore={openScore}
        row={selectedRow}
      />
    ) : null;
    body = wide ? (
      <View style={[styles.split, { padding: pad, gap: tokens.space["5"] }]}>
        <View style={styles.listPane}>{list}</View>
        <View
          style={[
            styles.flex,
            {
              padding: tokens.space["4"],
              borderRadius: tokens.radius["2xl"],
              borderWidth: 1,
              borderColor: colors.line,
              backgroundColor: colors.surface,
            },
          ]}
        >
          {detail ?? (
            <EmptyState
              text="Its match, who was called, and what you can do about it show here."
              title="Choose a court"
            />
          )}
        </View>
      </View>
    ) : (
      <View style={{ padding: pad }}>{list}</View>
    );
  }

  return (
    <View
      onLayout={(layout: LayoutChangeEvent) =>
        setWidth(layout.nativeEvent.layout.width)
      }
      style={[styles.fill, { backgroundColor: colors.ground }]}
      testID="courts-screen"
    >
      <ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + 112 }}
        keyboardShouldPersistTaps="handled"
        onScroll={onScroll}
        refreshControl={
          <RefreshControl
            onRefresh={() => {
              setRefreshing(true);
              data.refresh();
            }}
            refreshing={refreshing}
            tintColor={colors["text-3"]}
          />
        }
        scrollEventThrottle={16}
      >
        {band}
        {body}
      </ScrollView>
      {desk && view === "courts" && scorable.length ? (
        <FloatingAction
          bottomInset={insets.bottom}
          collapsed={collapsed || fontScale >= 1.6}
          concealed={
            Boolean(action) || picking || (!wide && Boolean(selectedRow))
          }
          icon={<Icon color={colors["on-action"]} name="plus" size="control" />}
          label="Enter a score"
          onPress={() => {
            if (scorable.length === 1) openScore(scorable[0]!.id);
            else setPicking(true);
          }}
          testID="courts-enter-score"
        />
      ) : null}
      {/* Phone: the chosen court opens as a sheet; wide, it is the right pane. */}
      {desk && !wide ? (
        <AdaptiveSheet
          accessibilityLabel={selectedRow?.courtName ?? "Court"}
          kind="dialog"
          onClose={() => setSelected(null)}
          visible={Boolean(selectedRow) && !action}
        >
          <ScrollView
            contentContainerStyle={{
              padding: tokens.space["5"],
              gap: tokens.space["3"],
            }}
          >
            <View style={styles.sheetClose}>
              <CloseControl onPress={() => setSelected(null)} />
            </View>
            {selectedRow ? (
              <CourtDetail
                desk={desk}
                note={notes[selectedRow.courtId]}
                onAction={setAction}
                onChanged={(text) => changed(text, selectedRow.courtId)}
                onScore={(matchId, end) => {
                  setSelected(null);
                  openScore(matchId, end);
                }}
                row={selectedRow}
              />
            ) : null}
          </ScrollView>
        </AdaptiveSheet>
      ) : null}
      {desk ? (
        <AdaptiveSheet
          accessibilityLabel="Choose a match to score"
          kind="dialog"
          onClose={() => setPicking(false)}
          visible={picking}
        >
          <ScrollView
            contentContainerStyle={{
              padding: tokens.space["5"],
              gap: tokens.space["2"],
            }}
            testID="score-picker"
          >
            <View style={[styles.inline, { gap: tokens.space["3"] }]}>
              <Text
                accessibilityRole="header"
                style={styles.flex}
                variant="phone-heading"
              >
                Which match?
              </Text>
              <CloseControl onPress={() => setPicking(false)} />
            </View>
            {scorable.map((match) => (
              <ActionButton
                key={match.id}
                label={`${match.court?.name ?? "No court"}: ${versus(match)}`}
                onPress={() => {
                  setPicking(false);
                  openScore(match.id);
                }}
                testID={`score-pick-${match.id}`}
              />
            ))}
          </ScrollView>
        </AdaptiveSheet>
      ) : null}
      {desk ? (
        <CourtActionSheets
          action={action}
          applyPreview={data.applyPreview}
          desk={desk}
          onClose={() => setAction(null)}
          onDone={(note) => changed(note, action?.row.courtId)}
        />
      ) : null}
      <WalkInSheet
        competition={competition}
        onClose={() => setWalkIn(false)}
        onDone={(note) => changed(note)}
        visible={walkIn}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  streams: { flexDirection: "row", alignItems: "center", gap: 6 },
  fill: { flex: 1 },
  flex: { flex: 1, minWidth: 0 },
  row: { flexDirection: "row", alignItems: "center" },
  inline: { flexDirection: "row", alignItems: "center" },
  wrap: { flexDirection: "row", flexWrap: "wrap" },
  number: { width: 40, alignItems: "center" },
  position: { width: 24, textAlign: "center" },
  queueRow: { minHeight: 48 },
  scoreBox: { flexDirection: "row", gap: 10 },
  quick: {
    minHeight: 40,
    paddingHorizontal: 14,
    justifyContent: "center",
    borderWidth: 1,
  },
  eventChip: {
    minHeight: 40,
    maxWidth: 260,
    paddingHorizontal: 14,
    justifyContent: "center",
    borderWidth: 1,
    borderRadius: 999,
  },
  split: { flexDirection: "row", alignItems: "flex-start" },
  listPane: { flex: 1.1, minWidth: 0 },
  sheetClose: { alignItems: "flex-end" },
});
