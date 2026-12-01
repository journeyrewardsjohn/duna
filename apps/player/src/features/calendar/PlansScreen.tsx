/**
 * Play → Plans (M-P8), rebuilt from the old "Plans." list on Salt. A Night
 * Court band carries the one title and the next thing the player is doing:
 * what, when (and how soon), where, who they are playing with (avatars, the
 * player among them) and until when they can cancel, with the one primary
 * action, opening the booking. Below on the reading ground: the rest coming
 * up and past plans (one switch), the full calendar, the player's next
 * practice, hosted games nearby and creating a match.
 *
 * Everything the old screen offered is here: create a match, the training
 * card, every upcoming booking, the calendar, hosted matches nearby with
 * "See all". Past plans are new.
 */
import { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import type { BookingSummary, EventSummary } from "@duna/core";
import { demoBookings, demoEvents, demoPlayer } from "@duna/core/demo";
import {
  EmptyState,
  Icon,
  OfflineState,
  Rally,
  Rise,
  Text,
  useHaptics,
  useTheme,
} from "@duna/ui/native";
import { PlayerCalendarModal } from "../../../player-calendar";
import { usePlayerRuntime } from "../../../runtime";
import { ScreenBand } from "../../app/ScreenBand";
import { useNightTile } from "../../shared/night-tile";
import { useShell } from "../../app/ShellContext";
import { SectionHead, usePaneEdges } from "../../app/ui";
import { AvatarStack } from "../../shared/AvatarStack";
import { linkedHomeEvent, shiftPreviewSchedule } from "../home/home-model";
import { Button, Chip, useLargeText } from "../messages/parts";
import { previewTraining } from "../training/preview-training";
import { buildPlans, peopleLine, type PlanItem } from "./plans-model";

const PRESSED = { opacity: 0.86, transform: [{ scale: 0.98 }] } as const;
const deviceTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

/**
 * Preview builds: the demo bookings at times around now, with the
 * cancellation fields every live booking carries (changes close when it
 * starts; a booking with nothing paid is free).
 */
function previewBookings(now: number): BookingSummary[] {
  return shiftPreviewSchedule(demoBookings, now).map((booking) => ({
    ...booking,
    cancellationDeadline: booking.startsAt,
    canCancel: true,
    paymentStatus: booking.amount.amountMinor === 0 ? "free" : "paid",
  }));
}

function stateTone(item: PlanItem) {
  return item.state === "confirmed"
    ? ({ tone: "positive", wash: "positive-wash", icon: "check" } as const)
    : item.state === "needs-action"
      ? ({ tone: "warning", wash: "warning-wash", icon: "alert" } as const)
      : ({ tone: "text-2", wash: "surface-sunken", icon: "clock" } as const);
}

/** The next plan, on the band. */
function NextUp({ item }: { readonly item: PlanItem }) {
  const shell = useShell();
  const { tokens } = useTheme();
  const large = useLargeText();
  const look = stateTone(item);
  return (
    <Rise delay={80}>
      <View
        accessibilityLabel={`Next up: ${item.title}. ${item.day}, ${item.timeRange}. ${item.place}. ${peopleLine(item.people)}. ${item.cancel}. ${item.stateLabel}.`}
        style={[
          styles.next,
          {
            borderRadius: tokens.radius.xl,
            padding: tokens.space["4"],
            gap: tokens.space["3"],
            backgroundColor: "rgba(244,242,236,0.1)",
            borderColor: "rgba(244,242,236,0.24)",
          },
        ]}
        testID="plans-next"
      >
        <View
          style={[
            large ? styles.stacked : styles.rowTop,
            { gap: tokens.space["2"] },
          ]}
        >
          <Text
            style={[large ? null : styles.flex, { color: tokens.brand.dune }]}
            variant="phone-meta"
            weight={600}
          >
            {`Next up · ${item.when}`}
          </Text>
          <Chip
            icon={look.icon}
            label={item.stateLabel}
            tone={look.tone}
            wash={look.wash}
          />
        </View>
        <View style={{ gap: tokens.space["1"] }}>
          <Text tone="text" variant="phone-heading">
            {item.title}
          </Text>
          <Text tone="text" variant="phone-body" weight={600}>
            {`${item.day} · ${item.timeRange}`}
          </Text>
          <Text style={{ color: tokens.brand.dune }} variant="phone-meta">
            {item.place}
          </Text>
        </View>
        <View
          style={[
            large ? styles.stacked : styles.people,
            { gap: tokens.space["2"] },
          ]}
        >
          <AvatarStack
            ground={tokens.brand["night-court"]}
            people={item.people}
            size={36}
          />
          <Text style={styles.flex} tone="text" variant="phone-meta">
            {peopleLine(item.people)}
          </Text>
        </View>
        <View style={[styles.cancel, { gap: tokens.space["2"] }]}>
          <Icon color={tokens.brand.dune} name="clock" size="inline" />
          <Text
            style={[styles.flex, { color: tokens.brand.dune }]}
            testID="plans-next-cancel"
            variant="phone-meta"
          >
            {item.cancel}
          </Text>
        </View>
        <Button
          label="Open booking"
          onPress={() => shell.openBooking(item.bookingId)}
          testID="plans-open-next"
        />
      </View>
    </Rise>
  );
}

/** A plan on the reading ground: date tile, words, people, state. */
function PlanRow({ item }: { readonly item: PlanItem }) {
  const shell = useShell();
  const haptics = useHaptics();
  const { colors, tokens } = useTheme();
  const look = stateTone(item);
  return (
    <Pressable
      accessibilityHint="Opens the booking"
      accessibilityLabel={`${item.title}. ${item.past ? item.when : `${item.day}, ${item.timeRange}`}. ${item.place}. ${peopleLine(item.people)}. ${item.past ? "" : item.stateLabel}`}
      accessibilityRole="button"
      onPress={() => {
        haptics.confirmed(0);
        shell.openBooking(item.bookingId);
      }}
      style={({ pressed }) => [
        styles.plan,
        {
          borderRadius: tokens.radius.xl,
          padding: tokens.space["3"],
          gap: tokens.space["3"],
          marginBottom: tokens.space["2"],
          backgroundColor: colors.surface,
          borderColor: colors.line,
          opacity: item.past ? 0.92 : 1,
        },
        pressed ? PRESSED : null,
      ]}
      testID={`plan-${item.bookingId}`}
    >
      <View
        style={[
          styles.tile,
          {
            borderRadius: tokens.radius.lg,
            backgroundColor: item.past
              ? colors["surface-sunken"]
              : tokens.brand["night-court"],
          },
        ]}
      >
        <Text
          maxFontSizeMultiplier={1.3}
          style={{ color: item.past ? colors["text-2"] : tokens.brand.dune }}
          variant="micro"
          weight={600}
        >
          {item.weekday}
        </Text>
        <Text
          maxFontSizeMultiplier={1.3}
          style={{ color: item.past ? colors.text : tokens.brand.salt }}
          tabular
          variant="phone-heading"
        >
          {item.dayOfMonth}
        </Text>
      </View>
      <View style={[styles.flex, { gap: tokens.space["1"] }]}>
        <Text variant="phone-body" weight={600}>
          {item.title}
        </Text>
        <Text tone="text-2" variant="phone-meta">
          {item.past ? item.when : `${item.day} · ${item.timeRange}`}
        </Text>
        <Text tone="text-2" variant="phone-meta">
          {item.place}
        </Text>
        <View style={[styles.people, { gap: tokens.space["2"] }]}>
          <AvatarStack ground={colors.surface} people={item.people} size={26} />
          {item.past ? null : (
            <Chip
              icon={look.icon}
              label={item.stateLabel}
              tone={look.tone}
              wash={look.wash}
            />
          )}
        </View>
      </View>
      <Icon name="chevron-right" size="inline" tone="text-3" />
    </Pressable>
  );
}

/** A hosted game nearby. */
function GameRow({
  event,
  onOpen,
}: {
  readonly event: EventSummary;
  readonly onOpen: () => void;
}) {
  const haptics = useHaptics();
  const { colors, tokens } = useTheme();
  const nightTile = useNightTile();
  const start = new Date(event.startsAt);
  const weekday = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    timeZone: event.timezone,
  })
    .format(start)
    .toUpperCase();
  const day = new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    timeZone: event.timezone,
  }).format(start);
  const time = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: event.timezone,
  }).format(start);
  const level = event.ratingRange
    ? `Sand Rating ${event.ratingRange[0].toFixed(1)}–${event.ratingRange[1].toFixed(1)}`
    : "Open to all levels";
  const spots =
    event.spotsRemaining > 0
      ? `${event.spotsRemaining} spot${event.spotsRemaining === 1 ? "" : "s"} left`
      : "Full";
  return (
    <Pressable
      accessibilityLabel={`${event.title}. ${weekday} ${day}, ${time}. ${event.venueName}. ${level}. ${spots}`}
      accessibilityRole="button"
      onPress={() => {
        haptics.confirmed(0);
        onOpen();
      }}
      style={({ pressed }) => [
        styles.plan,
        {
          borderRadius: tokens.radius.xl,
          padding: tokens.space["3"],
          gap: tokens.space["3"],
          marginBottom: tokens.space["2"],
          backgroundColor: colors.surface,
          borderColor: colors.line,
        },
        pressed ? PRESSED : null,
      ]}
    >
      <View
        style={[
          styles.tile,
          {
            borderRadius: tokens.radius.lg,
            backgroundColor: nightTile,
          },
        ]}
      >
        <Text
          maxFontSizeMultiplier={1.3}
          style={{ color: tokens.brand.salt }}
          variant="micro"
          weight={600}
        >
          {weekday}
        </Text>
        <Text
          maxFontSizeMultiplier={1.3}
          style={{ color: tokens.brand.salt }}
          tabular
          variant="phone-heading"
        >
          {day}
        </Text>
      </View>
      <View style={[styles.flex, { gap: tokens.space["1"] }]}>
        <Text variant="phone-body" weight={600}>
          {event.title}
        </Text>
        <Text tone="text-2" variant="phone-meta">
          {`${time} · ${event.venueName}`}
        </Text>
        <Text tone="text-2" variant="phone-meta">
          {`${level} · ${spots}`}
        </Text>
      </View>
      <Icon name="chevron-right" size="inline" tone="text-3" />
    </Pressable>
  );
}

/** Upcoming or past: one switch, its choice remembered while the screen lives. */
function WhenSwitch({
  value,
  counts,
  onChange,
}: {
  readonly value: "upcoming" | "past";
  readonly counts: { readonly upcoming: number; readonly past: number };
  readonly onChange: (value: "upcoming" | "past") => void;
}) {
  const haptics = useHaptics();
  const { colors, tokens } = useTheme();
  return (
    <View
      accessibilityRole="tablist"
      style={[
        styles.switch,
        {
          backgroundColor: colors["surface-sunken"],
          borderRadius: tokens.radius.pill,
        },
      ]}
    >
      {(["upcoming", "past"] as const).map((option) => {
        const selected = value === option;
        const label = `${option === "upcoming" ? "Coming up" : "Past"} · ${counts[option]}`;
        return (
          <Pressable
            accessibilityLabel={label}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            key={option}
            onPress={() => {
              if (!selected) haptics.selection();
              onChange(option);
            }}
            style={[
              styles.switchOption,
              {
                borderRadius: tokens.radius.pill,
                backgroundColor: selected ? colors.surface : "transparent",
              },
            ]}
            testID={`plans-${option}`}
          >
            <Text
              maxFontSizeMultiplier={1.6}
              tone={selected ? "text" : "text-2"}
              variant="phone-meta"
              weight={selected ? 600 : 500}
            >
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function PlansScreen() {
  const runtime = usePlayerRuntime();
  const shell = useShell();
  const haptics = useHaptics();
  const edges = usePaneEdges();
  const { colors, tokens } = useTheme();
  const [when, setWhen] = useState<"upcoming" | "past">("upcoming");
  const [calendarOpen, setCalendarOpen] = useState(false);
  const preview = runtime.mode === "preview";
  // Stable for the screen's life, so plans do not reshuffle as it is read.
  const [now] = useState(() => Date.now());
  const bookings = useMemo(
    () =>
      preview ? previewBookings(now) : (runtime.dashboard?.bookings ?? []),
    [now, preview, runtime.dashboard?.bookings],
  );
  const events = useMemo(
    () =>
      preview
        ? shiftPreviewSchedule(demoEvents, now)
        : (runtime.dashboard?.events ?? []),
    [now, preview, runtime.dashboard?.events],
  );
  const player = runtime.dashboard?.player ?? demoPlayer;
  const model = useMemo(
    () =>
      buildPlans({
        bookings,
        player,
        now,
        timeZone: deviceTimeZone,
      }),
    [bookings, now, player],
  );
  const training = runtime.training ?? (preview ? previewTraining() : null);
  const practice = training?.nextPractice;
  // Games the player is already booked into are their plans, not offers.
  const booked = new Set(
    bookings.flatMap((booking) => {
      const event = linkedHomeEvent(booking, events);
      return event ? [event.id] : [];
    }),
  );
  const games = events
    .filter(
      (event) =>
        !booked.has(event.id) &&
        (event.kind === "pickup" || event.kind === "open-play") &&
        Date.parse(event.endsAt) > now &&
        event.lifecycleStatus !== "cancelled",
    )
    .slice(0, 6);
  const loading = !preview && !runtime.dashboard;
  const list = when === "upcoming" ? model.upcoming : model.past;

  return (
    <>
      <ScrollView
        contentContainerStyle={{
          paddingBottom: edges.bottom + tokens.space["8"],
        }}
        style={{ backgroundColor: colors.ground }}
        testID="plans-screen"
      >
        <ScreenBand
          line={
            loading
              ? "Loading your plans"
              : model.next
                ? `${model.upcoming.length + 1} coming up`
                : "Nothing booked yet"
          }
          testID="plans-band"
          title="Plans"
          trailing={
            <Pressable
              accessibilityHint="Opens Create a match"
              accessibilityLabel="Create a match"
              accessibilityRole="button"
              hitSlop={6}
              onPress={() => {
                haptics.confirmed(0);
                shell.createMatch();
              }}
              style={({ pressed }) => [
                styles.round,
                { backgroundColor: "rgba(244,242,236,0.14)" },
                pressed ? PRESSED : null,
              ]}
              testID="plans-create"
            >
              <Icon color={tokens.brand.salt} name="plus" size="control" />
            </Pressable>
          }
        >
          {model.next ? (
            <NextUp item={model.next} />
          ) : loading ? null : (
            <Rise delay={80}>
              <View style={{ gap: tokens.space["3"] }}>
                <Text tone="text" variant="phone-body">
                  When you book a court, join a game or register for a session,
                  it shows here with who is playing and until when you can
                  cancel.
                </Text>
                <Button
                  label="Find a game"
                  onPress={() =>
                    shell.open("discover", { intent: "find-match" })
                  }
                  testID="plans-find"
                />
              </View>
            </Rise>
          )}
        </ScreenBand>

        <View
          style={{
            paddingTop: tokens.space["5"],
            paddingLeft: edges.left + tokens.space["4"],
            paddingRight: edges.right + tokens.space["4"],
            gap: tokens.space["6"],
          }}
        >
          {runtime.isOffline ? (
            <OfflineState
              compact
              lastFreshAt={
                runtime.lastSuccessfulSyncAt
                  ? new Date(runtime.lastSuccessfulSyncAt)
                  : null
              }
            />
          ) : null}

          <View style={{ gap: tokens.space["3"] }}>
            <SectionHead
              action="Calendar"
              onAction={() => {
                haptics.confirmed(0);
                setCalendarOpen(true);
              }}
              title="Your plans"
            />
            <WhenSwitch
              counts={{
                upcoming: model.upcoming.length,
                past: model.past.length,
              }}
              onChange={setWhen}
              value={when}
            />
            {list.length ? (
              <Rally key={when}>
                {list.map((item) => (
                  <PlanRow item={item} key={item.bookingId} />
                ))}
              </Rally>
            ) : (
              <EmptyState
                compact
                text={
                  when === "upcoming"
                    ? model.next
                      ? "Nothing else booked after your next plan."
                      : "Book a court or join a game and it appears here."
                    : "Plans you have played appear here once they end."
                }
                title={
                  when === "upcoming"
                    ? "Nothing else coming up"
                    : "No past plans yet"
                }
              />
            )}
          </View>

          {practice ? (
            <Pressable
              accessibilityHint="Opens Training"
              accessibilityLabel={`Your training. ${practice.title}. ${new Date(practice.startsAt).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: practice.timezone })}`}
              accessibilityRole="button"
              onPress={() => {
                haptics.confirmed(0);
                shell.open("training");
              }}
              style={({ pressed }) => [
                styles.plan,
                {
                  borderRadius: tokens.radius.xl,
                  padding: tokens.space["4"],
                  gap: tokens.space["3"],
                  backgroundColor: colors.surface,
                  borderColor: colors.line,
                },
                pressed ? PRESSED : null,
              ]}
              testID="plans-training"
            >
              <View
                style={[
                  styles.tile,
                  {
                    borderRadius: tokens.radius.lg,
                    backgroundColor: colors["surface-sunken"],
                  },
                ]}
              >
                <Icon name="whistle" size="nav" />
              </View>
              <View style={[styles.flex, { gap: tokens.space["1"] }]}>
                <Text tone="text-2" variant="phone-meta" weight={600}>
                  {training?.programs[0]?.title ?? "Your training"}
                </Text>
                <Text variant="phone-body" weight={600}>
                  {practice.title}
                </Text>
                <Text tone="text-2" variant="phone-meta">
                  {new Date(practice.startsAt).toLocaleString("en-US", {
                    weekday: "short",
                    month: "short",
                    day: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                    timeZone: practice.timezone,
                  })}
                  {practice.focusArea ? ` · ${practice.focusArea}` : ""}
                </Text>
              </View>
              <Icon name="chevron-right" size="inline" tone="text-3" />
            </Pressable>
          ) : null}

          <View style={{ gap: tokens.space["3"] }}>
            <SectionHead
              action="See all"
              onAction={() => {
                haptics.confirmed(0);
                shell.open("discover", { intent: "find-match" });
              }}
              title="Games near you"
            />
            {games.length ? (
              <Rally>
                {games.map((event) => (
                  <GameRow
                    event={event}
                    key={event.id}
                    onOpen={() => shell.openEvent(event)}
                  />
                ))}
              </Rally>
            ) : (
              <EmptyState
                compact
                text="No hosted games nearby right now. Host one and nearby players at your level can join."
                title="Nothing nearby yet"
              />
            )}
            <Button
              icon="plus"
              kind="quiet"
              label="Create a match"
              onPress={shell.createMatch}
              testID="plans-create-bottom"
            />
          </View>
        </View>
      </ScrollView>
      <PlayerCalendarModal
        bookings={bookings}
        initialDate={new Date()}
        onClose={() => setCalendarOpen(false)}
        onOpenBooking={(bookingId) => {
          setCalendarOpen(false);
          shell.openBooking(bookingId);
        }}
        visible={calendarOpen}
      />
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  next: { borderWidth: StyleSheet.hairlineWidth },
  rowTop: { flexDirection: "row", alignItems: "center" },
  people: { flexDirection: "row", alignItems: "center" },
  stacked: { flexDirection: "column", alignItems: "flex-start" },
  cancel: { flexDirection: "row", alignItems: "center" },
  plan: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: StyleSheet.hairlineWidth,
  },
  tile: {
    width: 54,
    minHeight: 58,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 6,
  },
  round: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  switch: { flexDirection: "row", padding: 3, alignSelf: "flex-start" },
  switchOption: {
    minHeight: 38,
    paddingHorizontal: 16,
    justifyContent: "center",
    alignItems: "center",
  },
});
