/**
 * Event day (M-LIVE), replacing the old tournament panel. The answer first,
 * on a Night court surface a player can read while walking: the court, the
 * time, the opponent, how soon, and the lit court among all of the event's.
 * Below on the reading ground: the day in order, what the format fixes next
 * (no odds), the pool, and the bracket as "my path" plus one round at a time.
 *
 * A guardian sees it for their junior (`personId`). Someone not entered sees
 * the event without "my" answer. A court move turns the number over once,
 * moves the lit court, floats one notice and gives one haptic. Offline shows
 * the saved answer with its time. Loading draws the shape of the answer.
 */
import { StatusBar } from "expo-status-bar";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  View,
  type LayoutChangeEvent,
  type ScrollViewInstance,
} from "react-native";
import {
  BracketMatch,
  BracketRoundList,
  CourtMap,
  ErrorState,
  FloatingAction,
  Glass,
  Icon,
  NoticePill,
  NumberRoll,
  PathBranch,
  PoolTable,
  Rise,
  StatusChip,
  Surface,
  SyncStatus,
  Text,
  TimelineRow,
  Title,
  UpdatingLine,
  bracketMatchLabel,
  useDelayedVisible,
  useFloatingCollapse,
  useHaptics,
  useTheme,
} from "@duna/ui/native";
import { report } from "@duna/observability";
import { usePlayerRuntime } from "../../../runtime";
import {
  RouteChromeContext,
  RouteEntryContext,
  useShell,
} from "../../app/ShellContext";
import { usePaneEdges } from "../../app/ui";
import { Button, useLargeText } from "../messages/parts";
import { CourtSheet } from "./CourtSheet";
import {
  courtChangeText,
  eventDayView,
  opponentSide,
  sideName,
  teamOfMatch,
  type EntryView,
  type EventDayView,
} from "./day-model";
import { PlacingPane } from "./EventResultsScreen";
import { KobStanding, useKobStandings } from "./KobStanding";
import { myPlacings } from "./live-2-model";
import { Section, MatchLink, SurfaceTopRow, TeamAvatars } from "./parts";
import { useEventDay } from "./use-event-day";
import { useFinalResults } from "./use-final-results";

/** The pane is wide enough for the day beside what happens next. */
const WIDE = 700;
const NOTICE_MS = 8_000;

function Answer({
  view,
  myTeam,
  wide,
}: {
  readonly view: EventDayView;
  readonly myTeam?: string;
  readonly wide: boolean;
}) {
  const { colors, tokens } = useTheme();
  const large = useLargeText();
  const { answer } = view;
  const muted = { color: colors["on-sf-muted"] };
  const night = tokens.brand["night-court"];
  const numbered = answer.kind === "court" && typeof answer.court === "number";
  const title =
    answer.kind === "court"
      ? numbered
        ? "Court"
        : /\d/.test(answer.courtName)
          ? "Your court"
          : answer.courtName
      : answer.kind === "no-court"
        ? "No court yet"
        : answer.kind === "done"
          ? answer.headline
          : view.live
            ? "Live now"
            : view.before
              ? "Schedule"
              : "Event day";
  const sentence =
    answer.kind === "court" || answer.kind === "no-court"
      ? [answer.time, `against ${answer.opponent}`].filter(Boolean).join(", ")
      : answer.kind === "done"
        ? answer.line
        : view.before
          ? "Courts, times, pools and the bracket. Find anyone in the event."
          : "Courts in play, pools and the bracket. Find anyone in the event.";
  const label = view.label;
  const delayed =
    answer.kind === "court" || answer.kind === "no-court"
      ? answer.delayed
      : undefined;
  return (
    <View
      accessibilityLabel={`${label ? `${label}. ` : ""}${
        answer.kind === "court" ? answer.courtName : title
      }. ${sentence}. ${delayed ? `${delayed}. ` : ""}${view.up ?? view.published ?? ""}`}
      accessible
      style={{ gap: tokens.space["3"], flex: wide ? 1 : undefined }}
      testID="event-answer"
    >
      <View style={{ gap: tokens.space["1"] }}>
        <Text maxFontSizeMultiplier={1.6} style={muted} variant="phone-meta">
          {view.line}
        </Text>
        {label ? (
          <View style={styles.labelRow}>
            <Text
              maxFontSizeMultiplier={1.6}
              style={muted}
              variant="phone-meta"
              weight={600}
            >
              {label}
            </Text>
            {answer.kind === "court" && answer.state === "live" ? (
              <StatusChip size="sm" tone="live">
                Live
              </StatusChip>
            ) : null}
          </View>
        ) : null}
      </View>
      <View style={styles.courtLine}>
        <Title
          maxFontSizeMultiplier={1.3}
          size={numbered ? 52 : 34}
          style={{ color: colors["on-sf"] }}
        >
          {title}
        </Title>
        {answer.kind === "court" && numbered ? (
          <NumberRoll
            announce
            label="Court"
            maxFontSizeMultiplier={1.3}
            style={[styles.courtNumber, { color: colors["on-sf"] }]}
            testID="event-court-number"
            value={answer.court}
            variant="display"
            weight={500}
          />
        ) : null}
      </View>
      {answer.kind === "court" && !numbered && /\d/.test(answer.courtName) ? (
        <Text style={{ color: colors["on-sf"] }} variant="heading-24">
          {answer.courtName}
        </Text>
      ) : null}
      <View
        style={[
          large ? styles.stack : styles.people,
          { gap: tokens.space["3"] },
        ]}
      >
        {answer.kind === "court" || answer.kind === "no-court" ? (
          <View style={styles.people}>
            {myTeam ? <TeamAvatars ground={night} name={myTeam} ring /> : null}
            <Text
              style={[muted, { marginHorizontal: tokens.space["2"] }]}
              variant="micro"
            >
              v
            </Text>
            <TeamAvatars ground={night} name={answer.opponent} />
          </View>
        ) : null}
        <Text
          style={[styles.flex, { color: colors["on-sf"] }]}
          variant="phone-body"
          weight={500}
        >
          {sentence}
        </Text>
      </View>
      {delayed ? (
        <View style={styles.labelRow} testID="event-delayed">
          <StatusChip size="sm" tone="warn">
            {delayed}
          </StatusChip>
        </View>
      ) : null}
      {view.published ? (
        <Glass variant="compact">
          <View style={[styles.upRow, { gap: tokens.space["2"] }]}>
            <Icon color={colors["on-sf"]} name="calendar" size="inline" />
            <Text
              style={[styles.flex, { color: colors["on-sf"] }]}
              testID="event-published"
              variant="phone-meta"
              weight={600}
            >
              {view.published}
            </Text>
          </View>
        </Glass>
      ) : null}
      {view.up ? (
        <Glass variant="compact">
          <View style={[styles.upRow, { gap: tokens.space["2"] }]}>
            <Icon color={colors["on-sf"]} name="clock" size="inline" />
            <Text
              style={[styles.flex, { color: colors["on-sf"] }]}
              testID="event-up"
              variant="phone-meta"
              weight={600}
            >
              {view.up}
            </Text>
          </View>
        </Glass>
      ) : null}
    </View>
  );
}

/** The shape of the answer while it loads: never a spinner on a blank page. */
function AnswerSkeleton() {
  const { colors, tokens } = useTheme();
  const visible = useDelayedVisible(true);
  const block = (width: number | `${number}%`, height: number) => (
    <View
      style={{
        width,
        height,
        borderRadius: tokens.radius.md,
        backgroundColor: colors["glass-fill"],
      }}
    />
  );
  return (
    <View
      accessibilityLabel="Loading your day"
      accessibilityRole="progressbar"
      accessible
      style={{ gap: tokens.space["3"], opacity: visible ? 1 : 0 }}
      testID="event-skeleton"
    >
      {block("54%", 14)}
      {block("62%", 54)}
      {block("78%", 18)}
      {block("100%", 44)}
      <View style={{ gap: 5, marginTop: tokens.space["2"] }}>
        {[0, 1].map((row) => (
          <View key={row} style={styles.mapRow}>
            {Array.from({ length: 8 }, (_unused, index) => (
              <View
                key={index}
                style={{
                  flex: 1,
                  aspectRatio: 3 / 4,
                  borderRadius: 7,
                  backgroundColor: colors["glass-fill"],
                }}
              />
            ))}
          </View>
        ))}
      </View>
    </View>
  );
}

function EntrySections({
  entry,
  many,
  before,
  onOpenMatch,
}: {
  readonly entry: EntryView;
  readonly many: boolean;
  /** The event has not gone live: nothing is in play. */
  readonly before: boolean;
  readonly onOpenMatch: (matchId: string) => void;
}) {
  const { tokens } = useTheme();
  const prefix = many ? `${entry.division}: ` : "";
  return (
    <>
      {entry.next ? (
        <Section
          note={
            entry.next.summary ??
            "Only what the format fixes. No odds and no predictions."
          }
          testID="event-next"
          title={`${prefix}What happens next`}
        >
          <View style={{ gap: tokens.space["2"] }}>
            {entry.next.branches.map((branch) => (
              <PathBranch
                condition={branch.condition}
                detail={branch.detail}
                key={branch.id}
                lead={branch.lead}
                outcome={branch.outcome}
                then={branch.then}
              />
            ))}
          </View>
        </Section>
      ) : null}
      {entry.pool ? (
        <Section
          note={entry.pool.note}
          testID="event-pool"
          title={`${prefix}${entry.pool.caption}`}
        >
          <PoolTable
            advance={entry.pool.advance}
            caption={entry.pool.caption}
            rows={entry.pool.rows}
          />
        </Section>
      ) : null}
      {entry.bracket?.path.length ? (
        <Section testID="event-path" title={`${prefix}Your path`}>
          <View style={{ gap: tokens.space["2"] }}>
            {entry.bracket.path.map((match) => (
              <MatchLink
                key={match.id}
                label={bracketMatchLabel(match)}
                onOpen={() => onOpenMatch(match.id)}
                testID={`path-match-${match.id}`}
              >
                <BracketMatch match={match} />
              </MatchLink>
            ))}
          </View>
        </Section>
      ) : null}
      {entry.bracket?.rounds.length ? (
        <Section
          note={
            before
              ? "One round at a time."
              : "One round at a time. The match in play carries the live ring."
          }
          testID="event-bracket"
          title={`${prefix}Bracket`}
        >
          <BracketRoundList
            label={entry.bracket.label}
            onOpenMatch={onOpenMatch}
            rounds={entry.bracket.rounds}
          />
        </Section>
      ) : null}
    </>
  );
}

/** "Hide me from event search": the person's own switch (a guardian's for a junior). */
function HideFromSearch({ personId }: { readonly personId?: string }) {
  const runtime = usePlayerRuntime();
  const haptics = useHaptics();
  const { colors, tokens } = useTheme();
  const [hidden, setHidden] = useState<boolean | null>(
    runtime.mode === "preview" ? false : null,
  );
  const [problem, setProblem] = useState<string>();
  const client = runtime.client;
  useEffect(() => {
    if (!client) return;
    let active = true;
    void client.player.live.settings
      .query(personId ? { personId } : {})
      .then((settings) => {
        if (active) setHidden(settings.hideFromEventSearch);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [client, personId]);
  if (hidden === null) return null;
  const set = (next: boolean) => {
    haptics.selection();
    setHidden(next);
    setProblem(undefined);
    if (!client) return;
    void client.player.live.setHideFromEventSearch
      .mutate({ hidden: next, ...(personId ? { personId } : {}) })
      .then((settings) => setHidden(settings.hideFromEventSearch))
      .catch((reason: unknown) => {
        haptics.refused();
        setHidden(!next);
        setProblem(
          `That did not save. Try again. Reference ${report(reason, {
            event: "player.live.hide-from-search.failed",
          })}`,
        );
      });
  };
  return (
    <View
      style={[
        styles.privacy,
        {
          gap: tokens.space["3"],
          padding: tokens.space["4"],
          borderRadius: tokens.radius["2xl"],
          backgroundColor: colors["surface-subtle"],
        },
      ]}
      testID="event-privacy"
    >
      <View style={[styles.flex, { gap: tokens.space["1"] }]}>
        <Text variant="phone-body" weight={600}>
          {personId
            ? "Hide them from event search"
            : "Hide me from event search"}
        </Text>
        <Text tone="text-2" variant="phone-meta">
          {problem ??
            "People can't find the name or open a player page. Matches still show under the team name."}
        </Text>
      </View>
      <Switch
        accessibilityLabel="Hide from event search"
        onValueChange={set}
        trackColor={{ true: colors.action, false: colors["surface-sunken"] }}
        value={hidden}
      />
    </View>
  );
}

export function EventDayScreen() {
  const entry = useContext(RouteEntryContext);
  const chrome = useContext(RouteChromeContext);
  const shell = useShell();
  const runtime = usePlayerRuntime();
  const haptics = useHaptics();
  const edges = usePaneEdges();
  const { colors, tokens } = useTheme();
  const target = entry?.targetId ?? "";
  const personId = entry?.personId;
  // Preview links: "offline", or "bracket+700" to open scrolled (screenshots
  // on a simulator without touch). Live builds carry no prompt here.
  const [step, offset] = (entry?.prompt ?? "").split("+");
  const scroller = useRef<ScrollViewInstance | null>(null);
  const data = useEventDay({
    target,
    ...(personId ? { personId } : {}),
    ...(step ? { step } : {}),
  });
  // A match's detail is read from the event's public page, by its link name.
  const eventSlug = data.snapshot?.event.slug ?? target;
  const openMatch = (matchId: string) =>
    shell.openEventMatch(eventSlug, matchId);
  const previewOffset = data.preview ? Number(offset) || 0 : 0;
  const ready = data.phase === "ready";
  useEffect(() => {
    if (!previewOffset || !ready) return;
    const timer = setTimeout(
      () => scroller.current?.scrollTo({ y: previewOffset, animated: false }),
      600,
    );
    return () => clearTimeout(timer);
  }, [previewOffset, ready]);
  const [width, setWidth] = useState(0);
  const [courtOpen, setCourtOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const { collapsed, onScroll } = useFloatingCollapse();
  // Once the band has scrolled away, the status bar sits over the reading
  // ground: it gets that ground and dark text back.
  const [bandHeight, setBandHeight] = useState(0);
  const [pastBand, setPastBand] = useState(false);
  const wide = width >= WIDE;
  const large = useLargeText();
  const self = !personId && step !== "guardian";
  const view = useMemo(
    () =>
      eventDayView({
        ...(data.day ? { day: data.day } : {}),
        ...(data.snapshot ? { snapshot: data.snapshot } : {}),
        self,
      }),
    [data.day, data.snapshot, self],
  );

  // King / Queen of the Beach: the player's points and rank, when the event
  // has such a division (or a heat on the day).
  const event = data.day?.event ?? data.snapshot?.event;
  const kob = useKobStandings({
    sessionId: event?.id,
    version: data.snapshot?.version ?? data.day?.version,
    personId,
    timezone: event?.timezone ?? "UTC",
    enabled: Boolean(
      data.day &&
      (data.day.entries.some(
        (item) =>
          item.division.format.startsWith("kob") ||
          item.matches.some((match) => match.heat),
      ) ||
        data.snapshot?.divisions.some((division) =>
          division.format.startsWith("kob"),
        )),
    ),
  });

  // A court move: one haptic, one notice for a while. Neither gates anything.
  const change = data.courtChange;
  const changeKey = change ? `${change.matchId}:${change.to}` : null;
  const dismissChange = data.dismissCourtChange;
  useEffect(() => {
    if (!changeKey) return;
    haptics.confirmed(1);
    const timer = setTimeout(dismissChange, NOTICE_MS);
    return () => clearTimeout(timer);
  }, [changeKey, dismissChange, haptics]);

  // Seeing the day with a call on it is opening the call.
  const call = data.day?.call;
  const openedCall = useRef<string | null>(null);
  useEffect(() => {
    if (!call || call.openedAt || openedCall.current === call.id) return;
    openedCall.current = call.id;
    void runtime.client?.player.live.openCourtCall
      .mutate({ callId: call.id })
      .catch(() => undefined);
  }, [call, runtime.client]);

  useEffect(() => {
    if (data.sync !== "updating") setRefreshing(false);
  }, [data.sync]);

  const next = view?.nextMatch;
  const myTeamId =
    next && data.day ? teamOfMatch(data.day.entries, next.id) : undefined;
  const myTeam = data.day?.entries.find(
    (candidate) => candidate.team?.id === myTeamId,
  )?.team?.name;
  const sideBySide = !chrome.onBack;
  const pad = tokens.space["4"];
  // M-LIVE-2: a finished event ends with the person's placing.
  const eventPhase = event?.phase;
  const ended = eventPhase === "finished" || eventPhase === "confirmed";
  const final = useFinalResults({
    slug: eventSlug,
    enabled: ended,
    ...(step ? { step } : {}),
  });
  const placings = myPlacings(final.results, data.day, final.prizes, self);
  const hasCourt = view?.answer.kind === "court";

  const band = (
    <Surface
      radius={sideBySide ? "panel" : "none"}
      style={{
        paddingTop: (sideBySide ? 0 : edges.top) + tokens.space["2"],
        paddingLeft: (sideBySide ? 0 : edges.left) + pad,
        paddingRight: (sideBySide ? 0 : edges.right) + pad,
        paddingBottom: tokens.space["5"],
        gap: tokens.space["4"],
        ...(sideBySide
          ? {
              marginTop: edges.top + tokens.space["2"],
              marginRight: edges.right + pad,
              marginLeft: pad,
            }
          : {}),
      }}
      testID="event-band"
      variant="night-court"
    >
      <SurfaceTopRow
        action={
          target && data.phase === "ready"
            ? {
                label: "Find a player",
                icon: "search",
                testID: "event-find-player",
                onPress: () =>
                  shell.open("eventPlayers", {
                    targetId: data.snapshot?.event.slug ?? target,
                  }),
              }
            : undefined
        }
      />
      {view ? (
        <View
          style={[
            wide ? styles.bandWide : null,
            { gap: wide ? tokens.space["6"] : tokens.space["4"] },
          ]}
        >
          <Answer myTeam={myTeam} view={view} wide={wide} />
          {ended ? (
            <View style={{ gap: tokens.space["3"] }} testID="event-ended">
              {placings.map((placing) => (
                <Rise key={placing.divisionId}>
                  <PlacingPane
                    placing={placing}
                    testID={`day-placing-${placing.divisionId}`}
                  />
                </Rise>
              ))}
              {placings.length === 0 ? (
                <Text
                  style={{ color: colors["on-sf-muted"] }}
                  variant="phone-body"
                >
                  {eventPhase === "confirmed"
                    ? "The results are confirmed."
                    : "The event is finished. Placings show once the club confirms the results."}
                </Text>
              ) : null}
              <Pressable
                accessibilityLabel="Final results"
                accessibilityRole="button"
                onPress={() => {
                  haptics.selection();
                  shell.openEventResults(eventSlug);
                }}
                style={({ pressed }) => [
                  styles.resultsDoor,
                  {
                    backgroundColor: colors["glass-fill"],
                    borderColor: colors["glass-edge"],
                    opacity: pressed ? 0.72 : 1,
                  },
                ]}
                testID="event-final-results"
              >
                <Icon color={colors["on-sf"]} name="podium" size="control" />
                <Text
                  style={[styles.flex, { color: colors["on-sf"] }]}
                  variant="phone-body"
                  weight={600}
                >
                  Final results
                </Text>
                <Icon
                  color={colors["on-sf"]}
                  name="chevron-right"
                  size="inline"
                />
              </Pressable>
            </View>
          ) : null}
          {view.courts ? (
            <View style={wide ? styles.mapWide : null}>
              <CourtMap
                columns={8}
                courts={view.courts.courts}
                endLabel={
                  view.courts.live.length
                    ? `${view.courts.live.length} in play`
                    : undefined
                }
                live={view.courts.live}
                mine={view.courts.mine}
                startLabel={`${view.courts.courts.length} courts`}
              />
            </View>
          ) : view.courtsHidden ? (
            <View
              style={[styles.upRow, { gap: tokens.space["2"] }]}
              testID="event-courts-hidden"
            >
              <Icon color={colors["on-sf-muted"]} name="court" size="inline" />
              <Text
                style={[styles.flex, { color: colors["on-sf-muted"] }]}
                variant="phone-meta"
              >
                The club shows court numbers to players in the event only.
              </Text>
            </View>
          ) : null}
        </View>
      ) : data.phase === "failed" ? (
        <View style={{ gap: tokens.space["2"] }}>
          <Title style={{ color: colors["on-sf"] }}>Event day</Title>
          <Text style={{ color: colors["on-sf-muted"] }} variant="phone-body">
            The day could not be loaded.
          </Text>
        </View>
      ) : (
        <AnswerSkeleton />
      )}
      {view ? (
        <View style={{ gap: tokens.space["2"] }}>
          <UpdatingLine active={data.sync === "updating"} />
          <SyncStatus
            asOf={data.asOf}
            failedText="We couldn't refresh the schedule."
            reference={data.reference}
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

  const dayColumn = view?.rows.length ? (
    <Section
      note={self ? undefined : `${data.day?.person.name}'s matches, in order.`}
      testID="event-day-rows"
      title={self ? "Your day" : "The day"}
    >
      <View>
        {view.rows.map((row, index) => (
          <MatchLink
            key={row.id}
            label={`${row.time}. ${row.title}. ${row.detail}. ${row.status.text}.`}
            onOpen={() => openMatch(row.id)}
            testID={`day-match-${row.id}`}
          >
            <TimelineRow
              detail={row.detail}
              last={index === view.rows.length - 1}
              state={row.state}
              status={
                <StatusChip size="sm" tone={row.status.tone}>
                  {row.status.text}
                </StatusChip>
              }
              time={row.time}
              title={row.title}
            />
          </MatchLink>
        ))}
      </View>
      {self && data.day && !ended && !view.before ? (
        <View style={[styles.scoreRow, { gap: tokens.space["2"] }]}>
          {/* Keeping score of an event match is the event's own score
              sheet (M-LIVE-2); the server says there whether this person
              may. */}
          {view.nextMatch ? (
            <View style={styles.flex}>
              <Button
                icon="score"
                kind="quiet"
                label="Keep score"
                onPress={() =>
                  shell.openEventScore(eventSlug, view.nextMatch!.id)
                }
                testID="event-keep-score"
              />
            </View>
          ) : null}
          <View style={styles.flex}>
            <Button
              icon="trophy"
              kind="quiet"
              label="Add a result"
              onPress={() => shell.addResult()}
              testID="event-add-result"
            />
          </View>
        </View>
      ) : null}
    </Section>
  ) : null;

  const detailColumn = view ? (
    <>
      {kob.map((item) => (
        <KobStanding key={item.divisionId} view={item} />
      ))}
      {view.entries.map((item) => (
        <EntrySections
          entry={item}
          key={item.id}
          before={view.before}
          many={view.entries.length > 1}
          onOpenMatch={openMatch}
        />
      ))}
    </>
  ) : null;

  return (
    <View
      onLayout={(event: LayoutChangeEvent) =>
        setWidth(event.nativeEvent.layout.width)
      }
      style={[styles.fill, { backgroundColor: colors.ground }]}
      testID="event-day"
    >
      <ScrollView
        contentContainerStyle={{ paddingBottom: edges.bottom + 112 }}
        onScroll={(event) => {
          onScroll(event);
          const past =
            bandHeight > 0 &&
            event.nativeEvent.contentOffset.y > bandHeight - edges.top - 8;
          if (past !== pastBand) setPastBand(past);
        }}
        ref={scroller}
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
        <View
          onLayout={(event: LayoutChangeEvent) =>
            setBandHeight(event.nativeEvent.layout.height)
          }
        >
          {band}
        </View>
        {data.phase === "failed" ? (
          <ErrorState
            onRetry={data.refresh}
            reference={data.reference}
            style={{ margin: pad }}
            text="We couldn't reach the schedule. Your registration is not affected."
            title="Could not load the day"
          />
        ) : null}
        {view ? (
          <Rise>
            <View
              style={[
                wide ? styles.columns : null,
                {
                  paddingTop: tokens.space["5"],
                  paddingLeft: (sideBySide ? 0 : edges.left) + pad,
                  paddingRight: edges.right + pad,
                  gap: tokens.space["6"],
                },
              ]}
            >
              {view.answer.kind === "watching" ? (
                <Text tone="text-2" variant="phone-body">
                  {view.published
                    ? `You are not entered in this event. ${view.published}`
                    : "You are not entered in this event. Follow a team from Find a player to keep it on your day."}
                </Text>
              ) : null}
              {wide ? (
                <>
                  <View style={[styles.flex, { gap: tokens.space["6"] }]}>
                    {dayColumn}
                    {data.day ? <HideFromSearch personId={personId} /> : null}
                  </View>
                  <View style={[styles.flex, { gap: tokens.space["6"] }]}>
                    {detailColumn}
                  </View>
                </>
              ) : (
                <>
                  {dayColumn}
                  {detailColumn}
                  {data.day ? <HideFromSearch personId={personId} /> : null}
                </>
              )}
            </View>
          </Rise>
        ) : null}
      </ScrollView>
      {pastBand && chrome.ownsStatusBar ? (
        <View
          pointerEvents="none"
          style={[
            styles.statusStrip,
            { height: edges.top, backgroundColor: colors.ground },
          ]}
        >
          <StatusBar style="auto" />
        </View>
      ) : null}
      {change ? (
        <NoticePill
          aboveBar={hasCourt}
          bottomInset={edges.bottom}
          floating
          icon={<Icon name="court" size="inline" />}
          testID="event-court-changed"
        >
          {courtChangeText(change)}
        </NoticePill>
      ) : null}
      {view && view.answer.kind === "court" && next ? (
        <>
          <FloatingAction
            bottomInset={edges.bottom}
            collapsed={collapsed || large}
            concealed={courtOpen}
            icon={
              <Icon
                color={colors["on-action"]}
                name="directions"
                size="control"
              />
            }
            label="Take me there"
            onPress={() => setCourtOpen(true)}
            testID="event-take-me-there"
          />
          <CourtSheet
            courtName={view.answer.courtName}
            courts={view.courts}
            line={[
              view.answer.time,
              `against ${sideName(opponentSide(next, myTeamId))}`,
            ]
              .filter(Boolean)
              .join(", ")}
            onClose={() => setCourtOpen(false)}
            up={view.up}
            visible={courtOpen}
          />
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  statusStrip: { position: "absolute", top: 0, left: 0, right: 0 },
  flex: { flex: 1, minWidth: 0 },
  labelRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  courtLine: { flexDirection: "row", alignItems: "baseline", gap: 12 },
  courtNumber: { fontSize: 56, lineHeight: 60 },
  people: { flexDirection: "row", alignItems: "center" },
  stack: { alignItems: "flex-start" },
  upRow: { flexDirection: "row", alignItems: "center" },
  mapRow: { flexDirection: "row", gap: 5 },
  bandWide: { flexDirection: "row", alignItems: "flex-end" },
  mapWide: { flex: 1, maxWidth: 420 },
  columns: { flexDirection: "row", alignItems: "flex-start" },
  scoreRow: { flexDirection: "row" },
  resultsDoor: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 56,
    paddingHorizontal: 16,
    borderRadius: 999,
    borderWidth: 1,
  },
  privacy: { flexDirection: "row", alignItems: "center" },
});
