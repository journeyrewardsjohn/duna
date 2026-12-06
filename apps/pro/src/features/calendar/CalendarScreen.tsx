/**
 * The full calendar (the route under Schedule): every session, booking,
 * pickup and block of the organization, by day (Agenda), by week or by
 * month, filtered to everything, what has a court or what has a coach. From
 * here a person adds a session, blocks time (once, or every week from a
 * sentence Duna drafts and the person confirms), scans passes, links a
 * personal calendar that stays on the phone, and opens the scorer for a
 * match on the club's courts. A session opens its own screen; a booking or a
 * block opens its details with Message roster and Record notes.
 *
 * The route's header draws the one title; this screen draws its own ground.
 * It shows no amounts to anyone (see `calendar-model.ts`).
 */
import * as Crypto from "expo-crypto";
import { useEffect, useMemo, useState } from "react";
import {
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import {
  EmptyState,
  Icon,
  LoadingState,
  StatusChip,
  Text,
  useHaptics,
  useTheme,
} from "@duna/ui/native";
import { usePane } from "@duna/ui/native/layout";
import { DayStrip } from "@duna/ui/native/time";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  type ProCalendarConnection,
  type ProPersonalCalendarEvent,
  connectProCalendar,
  loadProPersonalEvents,
  readProCalendarConnection,
} from "../../../pro-calendar-integration";
import { useProRuntime } from "../../../runtime";
import { Card, SectionHead } from "../../app/ui";
import {
  calendarDateKey,
  formatCalendarTime,
  zonedLocalToIso,
} from "../../shared/calendar-time";
import { EventSheet, Pair } from "../live/event/sheet-parts";
import { ChoiceChips } from "../live/parts";
import { classifyFailure, errorMessage } from "../session/failure";
import { ActionButton, Notice } from "../session/parts";
import { BlockState } from "../today/parts";
import { useDay } from "../today/use-day";
import { BlockSheet, useBlockForm, type CalendarNotice } from "./BlockSheet";
import { CourtMatches } from "./CourtMatches";
import { SharedSplit } from "../shared-bookings/SharedSplit";
import { entryLabel } from "./calendar-format";
import {
  CALENDAR_VIEWS,
  RECURRING_DAYS,
  RESOURCE_FILTERS,
  blockReason,
  countsByDay,
  dayCountWords,
  entriesOn,
  filterEntries,
  isBlock,
  longDate,
  monthTitle,
  monthWeeks,
  nearestWeather,
  rowView,
  shiftDate,
  statusWords,
  stepDate,
  weatherView,
  weekOf,
  type CalendarView,
} from "./calendar-model";
import {
  type CalendarResourceFilter,
  type CalendarSheetMode,
  type ProCalendarEntry,
} from "./calendar-types";
import { EntryRow, MonthGrid, Segments } from "./parts";
import { previewCalendarEntries } from "./preview-calendar";

const CONTENT_WIDTH = 760;
/** From this pane width the courts and the personal calendar sit beside the agenda. */
const WIDE = 900;

/** The chosen day, midnight to midnight, in the club's time zone. */
const dayRange = (date: string, timezone: string) =>
  [
    new Date(zonedLocalToIso(date, 0, 0, timezone)),
    new Date(zonedLocalToIso(shiftDate(date, 1), 0, 0, timezone)),
  ] as const;

const byStart = (
  left: ProPersonalCalendarEvent,
  right: ProPersonalCalendarEvent,
) => Date.parse(String(left.startDate)) - Date.parse(String(right.startDate));

export function CalendarScreen({
  focusEntryId,
  onCreate,
  onMessageGroup,
  onRecordNotes,
  onOpenSession,
  onScan,
  onScore,
}: {
  readonly focusEntryId?: string;
  readonly onCreate: () => void;
  readonly onMessageGroup: (entry: ProCalendarEntry) => void;
  readonly onRecordNotes: (sessionId: string) => void;
  readonly onOpenSession: (sessionId: string) => void;
  readonly onScan: () => void;
  readonly onScore: (matchId?: string) => void;
}) {
  const { client, dashboard, mode, refresh, workspace } = useProRuntime();
  const day = useDay();
  const haptics = useHaptics();
  const insets = useSafeAreaInsets();
  const pane = usePane();
  const wide = pane.width >= WIDE;
  const { colors, tokens } = useTheme();
  const preview = mode === "preview";
  const timezone =
    workspace?.organization.timezone ??
    dashboard?.organization.timezone ??
    Intl.DateTimeFormat().resolvedOptions().timeZone;
  const today = calendarDateKey(new Date(day.now), timezone);
  const [date, setDate] = useState(today);
  const [view, setView] = useState<CalendarView>("agenda");
  const [resourceFilter, setResourceFilter] =
    useState<CalendarResourceFilter>("all");
  const [selectedId, setSelectedId] = useState<string>();
  const [sheetMode, setSheetMode] = useState<CalendarSheetMode>("session");
  const [busyAction, setBusyAction] = useState<"block" | "recurring-block">();
  const [sheetNotice, setSheetNotice] = useState<CalendarNotice>();
  const [saved, setSaved] = useState<string>();
  const [personalCalendar, setPersonalCalendar] =
    useState<ProCalendarConnection>();
  const [personalEvents, setPersonalEvents] = useState<
    readonly ProPersonalCalendarEvent[]
  >([]);
  const [personalBusy, setPersonalBusy] = useState(false);
  const [personalNotice, setPersonalNotice] = useState<CalendarNotice>();

  const previewHour = preview ? day.now - (day.now % 3_600_000) : 0;
  const entries = useMemo<readonly ProCalendarEntry[]>(
    () =>
      workspace?.calendar.entries ??
      (preview ? previewCalendarEntries(timezone, previewHour) : []),
    [workspace, preview, timezone, previewHour],
  );
  const loading = !preview && !workspace;
  const shown = useMemo(
    () => filterEntries(entries, resourceFilter),
    [entries, resourceFilter],
  );
  const counts = useMemo(() => countsByDay(shown, timezone), [shown, timezone]);
  const week = useMemo(() => weekOf(date), [date]);
  const selectedEntry = entries.find((entry) => entry.id === selectedId);

  const blockForm = useBlockForm({
    court:
      workspace?.venues.flatMap((venue) =>
        venue.courts.map((court) => ({
          id: court.id,
          label: `${venue.name} · ${court.name}`,
        })),
      ) ?? [],
    coach:
      workspace?.staff
        .filter((person) => person.active)
        .map((person) => ({
          id: person.personId,
          label: person.displayName,
        })) ?? [],
  });

  const venueOf = (entry: ProCalendarEntry) =>
    entry.venueId
      ? workspace?.venues.find((venue) => venue.id === entry.venueId)
      : workspace?.venues.find((venue) => venue.name === entry.venueName);
  const weatherOf = (entry: ProCalendarEntry) =>
    nearestWeather(venueOf(entry)?.weather?.hourly, entry.startsAt);

  // A deep link to an entry shows its day; a booking or a block opens too.
  useEffect(() => {
    if (!focusEntryId) return;
    const entry = entries.find((candidate) => candidate.id === focusEntryId);
    if (!entry) return;
    setDate(calendarDateKey(new Date(entry.startsAt), timezone));
    // A session's detail is its own screen; the calendar shows its day.
    if (entry.sourceType === "session") return;
    setSelectedId(entry.id);
    setSheetMode("session");
  }, [entries, focusEntryId, timezone]);

  // The linked personal calendar's events for the chosen day. They are read
  // on this phone and never sent to the organization.
  useEffect(() => {
    let active = true;
    if (Platform.OS === "web") return () => undefined;
    setPersonalBusy(true);
    setPersonalNotice(undefined);
    void (async () => {
      try {
        const connection = await readProCalendarConnection();
        if (!active) return;
        setPersonalCalendar(connection);
        if (!connection) {
          setPersonalEvents([]);
          return;
        }
        const events = await loadProPersonalEvents(...dayRange(date, timezone));
        if (active) setPersonalEvents(events.slice().sort(byStart));
      } catch (reason) {
        if (active)
          setPersonalNotice({
            tone: "warning",
            title: "Your personal calendar could not be read",
            text: errorMessage(reason),
          });
      } finally {
        if (active) setPersonalBusy(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [date, timezone]);

  const connectPersonalCalendar = async () => {
    setPersonalBusy(true);
    setPersonalNotice(undefined);
    try {
      const connection = await connectProCalendar();
      const events = await loadProPersonalEvents(...dayRange(date, timezone));
      setPersonalCalendar(connection);
      setPersonalEvents(events.slice().sort(byStart));
      setPersonalNotice({
        tone: "positive",
        title: `${connection.title} is linked`,
        text: "Personal events stay on this device.",
      });
      haptics.confirmed(1);
    } catch (reason) {
      haptics.refused();
      setPersonalNotice({
        tone: "warning",
        title: "The calendar was not linked",
        text:
          errorMessage(reason) ??
          "Allow calendar access for Duna Pro in Settings, then try again.",
      });
    } finally {
      setPersonalBusy(false);
    }
  };

  const closeSheet = () => {
    setSelectedId(undefined);
    setSheetMode("session");
    setSheetNotice(undefined);
  };

  /** A change to the calendar. A failure stays in the sheet; nothing typed is cleared. */
  const perform = async (
    key: "block" | "recurring-block",
    action: () => Promise<unknown>,
  ) => {
    if (!client || mode !== "live") {
      setSheetNotice({
        tone: "info",
        title: "Preview: nothing is saved",
        text: "Calendar changes are off in preview.",
      });
      return false;
    }
    setBusyAction(key);
    setSheetNotice(undefined);
    try {
      await action();
    } catch (reason) {
      haptics.refused();
      const failure = classifyFailure(reason, `pro.calendar.${key}.failed`);
      setSheetNotice(
        failure.kind === "offline"
          ? {
              tone: "warning",
              title: "No connection",
              text: "Nothing was saved. Your details are still here: try again when you have signal.",
            }
          : failure.kind === "denied"
            ? {
                tone: "warning",
                title: "You don't have permission for this",
                text:
                  failure.message ??
                  "Ask a director or a manager at your club to block this time.",
              }
            : {
                tone: "danger",
                title: "That didn't save",
                text: [
                  failure.message ??
                    errorMessage(reason) ??
                    "Nothing was changed. Your details are still here.",
                  failure.reference
                    ? `Reference ${failure.reference}`
                    : undefined,
                ]
                  .filter(Boolean)
                  .join(" "),
              },
      );
      setBusyAction(undefined);
      return false;
    }
    haptics.confirmed(1);
    setBusyAction(undefined);
    closeSheet();
    setSaved("Saved. Connected people get the update.");
    // The block is saved; a refresh that fails shows in the page's own state.
    await refresh().catch(() => undefined);
    return true;
  };

  const openEntry = (entry: ProCalendarEntry) => {
    // Sessions open the session screen; bookings and blocks keep this sheet.
    if (entry.sourceType === "session") {
      onOpenSession(entry.id);
      return;
    }
    setSelectedId(entry.id);
    setSheetMode("session");
    setSheetNotice(undefined);
  };

  const openBlock = () => {
    setSelectedId(undefined);
    setSheetMode("block");
    blockForm.open();
    setSheetNotice(undefined);
    setSaved(undefined);
  };

  const createBlock = () => {
    if (!blockForm.resourceId) {
      setSheetNotice({
        tone: "warning",
        title: "Choose a court or a coach before blocking time",
      });
      return;
    }
    const startsAt = zonedLocalToIso(
      date,
      Math.floor(blockForm.startMinute / 60),
      blockForm.startMinute % 60,
      timezone,
    );
    const endsAt = new Date(
      Date.parse(startsAt) + blockForm.duration * 60_000,
    ).toISOString();
    void perform("block", () =>
      client!.operator.createCalendarBlock.mutate({
        resourceType: blockForm.resourceType,
        resourceId: blockForm.resourceId,
        startsAt,
        endsAt,
        mode: blockForm.mode,
        reason: blockReason(blockForm.reason, blockForm.mode),
        idempotencyKey: Crypto.randomUUID(),
      }),
    );
  };

  const createRecurringBlocks = () => {
    const draft = blockForm.draft;
    if (!blockForm.resourceId || draft?.status !== "ready") {
      setSheetNotice({
        tone: "warning",
        title: "Choose a court or a coach and draft a complete schedule",
      });
      return;
    }
    if (!blockForm.confirmed) {
      setSheetNotice({
        tone: "warning",
        title: "Check the recurring schedule and confirm it first",
      });
      return;
    }
    void perform("recurring-block", () =>
      client!.operator.createRecurringCalendarBlocks.mutate({
        resourceType: blockForm.resourceType,
        resourceId: blockForm.resourceId,
        blocks: draft.blocks.map((block) => ({
          weekday: block.weekday,
          startsAtMinute: block.startsAtMinute,
          endsAtMinute: block.endsAtMinute,
        })),
        effectiveFrom: date,
        effectiveTo: shiftDate(date, RECURRING_DAYS),
        mode: "blocked",
        reason: draft.reason,
        confirmed: true,
        idempotencyKey: Crypto.randomUUID(),
      }),
    );
  };

  const rows = (dayKey: string) =>
    entriesOn(shown, dayKey, timezone).map((entry) => {
      const weather = weatherOf(entry);
      const row = rowView(entry, timezone, weather);
      return (
        <EntryRow
          forecast={row.blocked ? null : weatherView(weather)}
          key={entry.id}
          onPress={() => openEntry(entry)}
          roster={entry.attendees.map((attendee) => attendee.displayName)}
          row={row}
        />
      );
    });

  const dayEntries = entriesOn(shown, date, timezone);
  const emptyDay = (
    <>
      <EmptyState
        action={{ label: "Add a session", onPress: onCreate }}
        compact
        text={
          resourceFilter === "all"
            ? "Add a clinic, a lesson or an event, or protect time for a coach or a court."
            : "Nothing here matches this filter. Choose Everything to see the whole day."
        }
        title="The day is open"
      />
      <ActionButton
        icon="block"
        label="Block time on this day"
        onPress={openBlock}
        testID="calendar-empty-block"
      />
    </>
  );

  const step = (direction: -1 | 1) => {
    haptics.selection();
    setDate((current) => stepDate(current, view, direction));
  };

  return (
    <View
      style={[styles.fill, { backgroundColor: colors.ground }]}
      testID="calendar-screen"
    >
      <ScrollView
        contentContainerStyle={{
          paddingTop: tokens.space["4"],
          paddingBottom: insets.bottom + tokens.space["8"],
          paddingLeft: insets.left + tokens.space["4"],
          paddingRight: insets.right + tokens.space["4"],
        }}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            onRefresh={() => void day.refresh()}
            refreshing={day.refreshing}
            tintColor={colors["text-2"]}
          />
        }
      >
        <View
          style={[
            styles.content,
            {
              gap: tokens.space["5"],
              maxWidth: wide ? CONTENT_WIDTH * 1.6 : CONTENT_WIDTH,
            },
          ]}
        >
          <BlockState
            lastFreshAt={day.lastFreshAt}
            onRetry={() => void day.refresh()}
            reference={day.failure}
            status={day.status === "loading" ? "ready" : day.status}
            what="The calendar"
          />
          {preview ? (
            <Notice
              text="Example sessions. Nothing you change here is saved."
              title="Preview data"
              tone="info"
            />
          ) : null}
          {saved ? (
            <Notice
              action="OK"
              onAction={() => setSaved(undefined)}
              testID="calendar-saved"
              title={saved}
              tone="positive"
            />
          ) : null}

          <View
            style={[wide ? styles.columns : null, { gap: tokens.space["5"] }]}
          >
            <View
              style={[wide ? styles.main : null, { gap: tokens.space["5"] }]}
            >
              <View style={{ gap: tokens.space["2"] }}>
                <ActionButton
                  icon="plus"
                  kind="primary"
                  label="Add session"
                  onPress={onCreate}
                  testID="calendar-add"
                />
                <View style={[styles.actions, { gap: tokens.space["2"] }]}>
                  <ActionButton
                    icon="block"
                    label="Block time"
                    onPress={openBlock}
                    style={styles.action}
                    testID="calendar-block"
                  />
                  <ActionButton
                    icon="pass"
                    label="Scan passes"
                    onPress={onScan}
                    style={styles.action}
                    testID="calendar-scan"
                  />
                </View>
              </View>

              <View style={{ gap: tokens.space["3"] }}>
                <Segments
                  label="View"
                  onChange={setView}
                  options={CALENDAR_VIEWS}
                  testID="calendar-view"
                  value={view}
                />
                <View style={styles.monthRow}>
                  <Pressable
                    accessibilityLabel={
                      view === "month" ? "Previous month" : "Previous week"
                    }
                    accessibilityRole="button"
                    onPress={() => step(-1)}
                    style={({ pressed }) => [
                      styles.stepper,
                      { opacity: pressed ? 0.6 : 1 },
                    ]}
                    testID="calendar-previous"
                  >
                    <Icon name="chevron-left" size="control" />
                  </Pressable>
                  <View style={styles.monthText}>
                    <Text
                      accessibilityRole="header"
                      style={styles.center}
                      variant="phone-heading"
                    >
                      {monthTitle(date)}
                    </Text>
                    <Text
                      style={styles.center}
                      tone="text-2"
                      variant="phone-meta"
                    >
                      {timezone}
                    </Text>
                  </View>
                  <Pressable
                    accessibilityLabel={
                      view === "month" ? "Next month" : "Next week"
                    }
                    accessibilityRole="button"
                    onPress={() => step(1)}
                    style={({ pressed }) => [
                      styles.stepper,
                      { opacity: pressed ? 0.6 : 1 },
                    ]}
                    testID="calendar-next"
                  >
                    <Icon name="chevron-right" size="control" />
                  </Pressable>
                </View>
                {date === today ? null : (
                  <Pressable
                    accessibilityLabel="Go to today"
                    accessibilityRole="button"
                    onPress={() => {
                      haptics.selection();
                      setDate(today);
                    }}
                    style={styles.todayLink}
                    testID="calendar-today"
                  >
                    <Text tone="action" variant="phone-meta" weight={600}>
                      Go to today
                    </Text>
                  </Pressable>
                )}
                {view === "month" ? (
                  <MonthGrid
                    counts={counts}
                    onSelect={setDate}
                    selected={date}
                    today={today}
                    weeks={monthWeeks(date)}
                  />
                ) : (
                  <DayStrip
                    countLabel={dayCountWords}
                    days={week.map((key) => ({
                      date: key,
                      count: counts.get(key) ?? 0,
                      isToday: key === today,
                    }))}
                    label="Day"
                    onValueChange={setDate}
                    testID="calendar-days"
                    today={today}
                    value={date}
                  />
                )}
                <ChoiceChips
                  label="Show"
                  onChange={setResourceFilter}
                  options={RESOURCE_FILTERS}
                  testID="calendar-filter"
                  value={resourceFilter}
                />
              </View>

              <View style={{ gap: tokens.space["2"] }} testID="calendar-agenda">
                <SectionHead
                  title={
                    view === "week"
                      ? `Week of ${longDate(week[0]!).split(", ")[1] ?? longDate(week[0]!)}`
                      : longDate(date)
                  }
                />
                <LoadingState
                  count={4}
                  label="Loading the calendar"
                  loading={loading}
                  skeleton="row"
                >
                  {view === "week" ? (
                    week.map((key) => {
                      const list = rows(key);
                      return (
                        <View key={key} style={{ gap: tokens.space["2"] }}>
                          <Pressable
                            accessibilityLabel={`${longDate(key)}, ${dayCountWords(list.length)}`}
                            accessibilityRole="button"
                            accessibilityState={{ selected: key === date }}
                            onPress={() => {
                              haptics.selection();
                              setDate(key);
                            }}
                            style={styles.weekDay}
                            testID={`calendar-week-${key}`}
                          >
                            <Text
                              style={styles.flex}
                              variant="phone-body"
                              weight={600}
                            >
                              {key === today
                                ? `Today · ${longDate(key)}`
                                : longDate(key)}
                            </Text>
                            <Text tabular tone="text-2" variant="phone-meta">
                              {dayCountWords(list.length)}
                            </Text>
                          </Pressable>
                          {list}
                        </View>
                      );
                    })
                  ) : dayEntries.length === 0 ? (
                    emptyDay
                  ) : (
                    <>
                      <Text tone="text-2" variant="phone-meta">
                        {`Organization schedule · ${dayCountWords(dayEntries.length)}`}
                      </Text>
                      {rows(date)}
                    </>
                  )}
                </LoadingState>
              </View>
            </View>
            <View
              style={[wide ? styles.aside : null, { gap: tokens.space["5"] }]}
            >
              <CourtMatches date={date} onScore={onScore} timezone={timezone} />

              <Card testID="calendar-personal">
                <View style={styles.cardHead}>
                  <Icon name="schedule" size="control" tone="text-2" />
                  <View style={styles.flex}>
                    <Text variant="phone-body" weight={600}>
                      {personalCalendar
                        ? `${personalCalendar.title} is included`
                        : "See work and personal commitments together"}
                    </Text>
                    <Text tone="text-2" variant="phone-meta">
                      {personalCalendar
                        ? "Duna Pro reads this calendar on your device. Events are not copied to the organization."
                        : "Link a calendar from this device for a clearer coaching schedule. Duna Pro asks for calendar access, reads it only on this phone and sends nothing to the organization."}
                    </Text>
                  </View>
                </View>
                {personalNotice ? (
                  <Notice
                    testID="calendar-personal-notice"
                    text={personalNotice.text}
                    title={personalNotice.title}
                    tone={personalNotice.tone}
                  />
                ) : null}
                <ActionButton
                  busy={personalBusy}
                  hint={
                    personalCalendar
                      ? "Reads the linked calendar again"
                      : "Asks for calendar access on this phone"
                  }
                  label={
                    personalCalendar
                      ? "Refresh personal calendar"
                      : "Link a personal calendar"
                  }
                  onPress={() => void connectPersonalCalendar()}
                  testID="calendar-personal-link"
                />
                {personalCalendar ? (
                  <View style={{ gap: tokens.space["2"] }}>
                    <Text
                      accessibilityRole="header"
                      variant="phone-meta"
                      weight={600}
                    >
                      {`Private commitments · ${longDate(date)}`}
                    </Text>
                    {personalEvents.length === 0 ? (
                      <Text tone="text-2" variant="phone-meta">
                        No personal conflicts on this day.
                      </Text>
                    ) : null}
                    {personalEvents.map((event) => {
                      const time = event.allDay
                        ? "All day"
                        : `${formatCalendarTime(
                            new Date(String(event.startDate)).toISOString(),
                            timezone,
                          )} to ${formatCalendarTime(
                            new Date(String(event.endDate)).toISOString(),
                            timezone,
                          )}`;
                      const where = [event.location, personalCalendar.title]
                        .filter(Boolean)
                        .join(" · ");
                      return (
                        <View
                          accessibilityLabel={`Private. ${time}. ${event.title || "Busy"}. ${where}`}
                          accessible
                          key={event.id}
                          style={styles.personal}
                        >
                          <Text
                            style={styles.personalTime}
                            tabular
                            variant="phone-meta"
                            weight={600}
                          >
                            {time}
                          </Text>
                          <View style={styles.flex}>
                            <Text variant="phone-body" weight={600}>
                              {event.title || "Busy"}
                            </Text>
                            {where ? (
                              <Text tone="text-2" variant="phone-meta">
                                {where}
                              </Text>
                            ) : null}
                          </View>
                          <StatusChip size="sm">Private</StatusChip>
                        </View>
                      );
                    })}
                  </View>
                ) : null}
              </Card>

              <Notice
                text="Roster, time, equipment and cancellation updates go out in the app and as push notifications. Verified guardians get copies for minors."
                title="Every connected change is communicated"
                tone="info"
              />
            </View>
          </View>
        </View>
      </ScrollView>

      <BlockSheet
        busy={busyAction}
        date={date}
        form={blockForm}
        notice={sheetNotice}
        onClose={closeSheet}
        onCreate={createBlock}
        onCreateRecurring={createRecurringBlocks}
        resources={blockForm.resources}
        timezone={timezone}
        visible={sheetMode === "block"}
      />

      <EventSheet
        onClose={closeSheet}
        testID="calendar-entry-sheet"
        title={selectedEntry?.title ?? "Calendar"}
        visible={sheetMode === "session" && Boolean(selectedEntry)}
      >
        {selectedEntry ? (
          <EntryDetails
            entry={selectedEntry}
            forecast={weatherView(weatherOf(selectedEntry))?.words}
            onMessage={() => {
              closeSheet();
              onMessageGroup(selectedEntry);
            }}
            onNotes={() => {
              closeSheet();
              onRecordNotes(selectedEntry.id);
            }}
            timezone={timezone}
          />
        ) : null}
      </EventSheet>
    </View>
  );
}

/** A booking, a pickup or a block: when, where, who, and what to do next. */
function EntryDetails({
  entry,
  timezone,
  forecast,
  onMessage,
  onNotes,
}: {
  readonly entry: ProCalendarEntry;
  readonly timezone: string;
  readonly forecast: string | undefined;
  readonly onMessage: () => void;
  readonly onNotes: () => void;
}) {
  const { tokens } = useTheme();
  const kind = entryLabel(entry);
  return (
    <>
      <View style={[styles.chips, { gap: tokens.space["2"] }]}>
        <StatusChip>{kind[0]!.toUpperCase() + kind.slice(1)}</StatusChip>
        <StatusChip>{statusWords(entry.status)}</StatusChip>
      </View>
      <View style={{ gap: tokens.space["2"] }}>
        <Pair
          label="When"
          value={`${formatCalendarTime(entry.startsAt, timezone)} to ${formatCalendarTime(entry.endsAt, timezone)}`}
        />
        <Pair
          label="Where"
          value={entry.courtName ?? entry.venueName ?? "Not assigned"}
        />
        <Pair label="Coach" value={entry.coachName ?? "Not assigned"} />
        {forecast ? <Pair label="Forecast" value={forecast} /> : null}
        {isBlock(entry) ? null : (
          <Pair
            label="Roster"
            value={
              entry.attendees.length === 1
                ? "1 person"
                : `${entry.attendees.length} people`
            }
          />
        )}
      </View>
      {entry.sourceType === "booking" ? (
        // A shared court booking: who has paid and the desk's own action.
        <SharedSplit bookingId={entry.id} />
      ) : null}
      {isBlock(entry) ? (
        <Notice
          text="This protected time stays visible beside sessions so the organization avoids conflicts."
          title={kind[0]!.toUpperCase() + kind.slice(1)}
          tone="info"
        />
      ) : null}
      <View style={{ gap: tokens.space["2"] }}>
        {entry.attendees.length > 0 ? (
          <ActionButton
            icon="message"
            label="Message roster"
            onPress={onMessage}
            testID="calendar-entry-message"
          />
        ) : null}
        <ActionButton
          icon="thread"
          kind="primary"
          label="Record notes"
          onPress={onNotes}
          testID="calendar-entry-notes"
        />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  flex: { flex: 1, minWidth: 0 },
  center: { textAlign: "center" },
  content: { width: "100%", alignSelf: "center" },
  columns: { flexDirection: "row", alignItems: "flex-start" },
  main: { flex: 3, minWidth: 0 },
  aside: { flex: 2, minWidth: 0 },
  actions: { flexDirection: "row", flexWrap: "wrap" },
  action: { flexGrow: 1, flexBasis: 150 },
  monthRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  monthText: { flex: 1, minWidth: 0, gap: 2 },
  stepper: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  todayLink: {
    minHeight: 44,
    alignSelf: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  weekDay: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
    minHeight: 44,
  },
  cardHead: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  personal: {
    flexDirection: "row",
    alignItems: "flex-start",
    flexWrap: "wrap",
    gap: 12,
    minHeight: 44,
  },
  personalTime: { minWidth: 72 },
  chips: { flexDirection: "row", flexWrap: "wrap" },
});
