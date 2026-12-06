/**
 * A lesson bought without a time: choose the coach, the day and the time,
 * then book (PAY-FOLLOW, the Duna Live look). One screen, three choices in
 * order, each narrowing the next; every coach, day and time is the server's
 * (`player.lessons.toSchedule`). The lesson is already paid, so booking
 * takes nothing more. It ends on the booking: add to calendar, directions.
 */
import {
  ANY_COACH,
  lessonButton,
  lessonCoaches,
  lessonDayLabel,
  lessonDays,
  lessonSummary,
  lessonTimeLabel,
  lessonTimesOn,
  reconcileLessonSelection,
  requestedCoach,
  type LessonSelection,
  type LessonStep,
} from "@duna/tideline-core/lesson-times";
import { report } from "@duna/observability";
import { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import {
  ErrorState,
  LoadingState,
  Rise,
  StatusChip,
  Text,
  Title,
  useHaptics,
  useTheme,
} from "@duna/ui/native";
import { Card } from "../../../app/ui";
import type { DunaApiClient } from "../../../../mobile-api";
import { usePlayerRuntime } from "../../../../runtime";
import {
  addToCalendar,
  directionsUrl,
  openDirections,
} from "../../booking/court/calendar-and-places";
import { Button } from "../../messages/parts";
import { RequirementAnchor } from "../../payments/RequirementAnchor";
import { SheetScroll } from "../../pickup/sheet";
import type { Storefront } from "./club-page-model";
import { Choice, ClubBand, GroupLabel } from "./parts";

type Lesson = Awaited<
  ReturnType<DunaApiClient["player"]["lessons"]["toSchedule"]["query"]>
>;
type Booking = NonNullable<Lesson["booking"]>;

type Load =
  | { readonly phase: "loading" }
  | {
      readonly phase: "error";
      readonly text: string;
      readonly reference?: string;
    }
  | { readonly phase: "ready"; readonly lesson: Lesson };

/** One day or time: a pill of at least 48 pt that reads as a radio. */
function Slot({
  label,
  note,
  selected,
  onPress,
  testID,
}: {
  readonly label: string;
  readonly note?: string;
  readonly selected: boolean;
  readonly onPress: () => void;
  readonly testID?: string;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  return (
    <Pressable
      accessibilityLabel={note ? `${label}, ${note}` : label}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      onPress={() => {
        haptics.selection();
        onPress();
      }}
      style={({ pressed }) => [
        styles.slot,
        {
          paddingHorizontal: tokens.space["4"],
          borderRadius: tokens.radius.pill,
          borderColor: selected ? colors.action : colors["border-control"],
          backgroundColor: selected ? colors.action : colors.surface,
          opacity: pressed ? 0.8 : 1,
        },
      ]}
      testID={testID}
    >
      <Text
        style={{
          color: selected ? colors["on-action"] : colors.text,
          fontVariant: ["tabular-nums"],
        }}
        variant="phone-body"
        weight={600}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function LessonTimes({
  orderId,
  storefront,
  onBack,
  onBooked,
  onClose,
}: {
  readonly orderId: string;
  /** The lesson has its time: closing the page now shows the booking. */
  readonly onBooked: (lesson: {
    readonly title: string;
    readonly startsAt: string;
  }) => void;
  readonly storefront: Storefront;
  /** Back to the club page. */
  readonly onBack: () => void;
  readonly onClose: () => void;
}) {
  const { tokens } = useTheme();
  const haptics = useHaptics();
  const { client } = usePlayerRuntime();
  const [load, setLoad] = useState<Load>({ phase: "loading" });
  const [selection, setSelection] = useState<LessonSelection>({});
  const [attention, setAttention] = useState<{
    readonly target: Exclude<LessonStep, "confirm">;
    readonly nonce: number;
  }>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [booked, setBooked] = useState<Booking>();

  const refresh = useCallback(async () => {
    if (!client) return;
    try {
      const lesson = await client.player.lessons.toSchedule.query({ orderId });
      setLoad({ phase: "ready", lesson });
      if (lesson.booking) setBooked(lesson.booking);
      // A time taken while this was open is no longer selected.
      setSelection((current) =>
        reconcileLessonSelection(
          lesson.times,
          lesson.chooseCoach && lesson.coaches.length > 0
            ? current
            : { ...current, coach: ANY_COACH },
        ),
      );
    } catch (reason) {
      setLoad({
        phase: "error",
        text: "These times didn't load. Your lesson is paid and safe.",
        reference: report(reason, { event: "player.lesson_times.load" }),
      });
    }
  }, [client, orderId]);
  useEffect(() => {
    setLoad({ phase: "loading" });
    void refresh();
  }, [refresh]);

  const band = (heading: string, line?: string) => (
    <ClubBand
      back={{ to: "the club", onPress: onBack }}
      closeLabel="Close"
      line={line}
      onClose={onClose}
      testID="lesson-times-band"
      title={heading}
    />
  );

  if (load.phase !== "ready") {
    return (
      <SheetScroll band={band("Pick a time")} testID="lesson-times-state">
        {load.phase === "loading" ? (
          <LoadingState
            count={3}
            label="Finding open times"
            loading
            skeleton="card"
          />
        ) : (
          <ErrorState
            onRetry={() => {
              setLoad({ phase: "loading" });
              void refresh();
            }}
            reference={load.reference}
            text={load.text}
            title="Open times are not ready."
          />
        )}
      </SheetScroll>
    );
  }
  const { lesson } = load;
  const venue = storefront.venues[0];

  if (booked) {
    const summary = lessonSummary({
      time: booked,
      coachName: booked.coachNames.join(" and ") || undefined,
    });
    const directions = venue
      ? directionsUrl({
          name: venue.name,
          latitude: venue.latitude,
          longitude: venue.longitude,
          address: [venue.addressLine1, venue.locality]
            .filter(Boolean)
            .join(", "),
        })
      : undefined;
    return (
      <SheetScroll
        band={band("You're booked", lesson.organizationName)}
        testID="lesson-booked"
      >
        <Rise trigger={booked.occurrenceId}>
          <Card testID="lesson-booking">
            <StatusChip tone="ok">Booked</StatusChip>
            <Text variant="phone-heading">{lesson.title}</Text>
            <Text testID="lesson-booking-when" variant="phone-body">
              {summary}
            </Text>
            <Text tone="text-2" variant="phone-meta">
              {[`${lesson.durationMinutes} min`, venue?.name]
                .filter(Boolean)
                .join(" · ")}
            </Text>
            <Button
              icon="calendar"
              label="Add to calendar"
              onPress={() =>
                void addToCalendar({
                  title: `${lesson.title} · ${lesson.organizationName}`,
                  startsAt: booked.startsAt,
                  endsAt: booked.endsAt,
                  location: venue?.name,
                })
              }
              testID="lesson-add-to-calendar"
            />
            {directions ? (
              <Button
                kind="quiet"
                label="Directions"
                onPress={() => void openDirections(directions)}
                testID="lesson-directions"
              />
            ) : null}
            <Button
              kind="quiet"
              label="Back to the club"
              onPress={onBack}
              testID="lesson-back"
            />
          </Card>
        </Rise>
      </SheetScroll>
    );
  }

  if (lesson.mode !== "pick" || lesson.times.length === 0) {
    return (
      <SheetScroll
        band={band("Your lesson is paid", lesson.organizationName)}
        testID="lesson-times-none"
      >
        <Card>
          <Text variant="phone-heading">
            {lesson.mode === "pick"
              ? "No open times in the next three weeks"
              : `${lesson.organizationName} confirms the time with you`}
          </Text>
          <Text tone="text-2" variant="phone-body">
            {lesson.mode === "pick"
              ? `${lesson.title} stays paid. New times appear here as coaches open them.`
              : `${lesson.title} is paid. This club arranges lesson times directly, so there is nothing to pick here.`}
          </Text>
          {lesson.mode === "pick" ? (
            <Button
              label="Check again"
              onPress={() => void refresh()}
              testID="lesson-times-refresh"
            />
          ) : null}
          <Button kind="quiet" label="Back to the club" onPress={onBack} />
        </Card>
      </SheetScroll>
    );
  }

  const coaches = lesson.chooseCoach
    ? lessonCoaches({ coaches: lesson.coaches, times: lesson.times })
    : [];
  const days = lessonDays(lesson.times, selection.coach);
  const times = lessonTimesOn(lesson.times, selection);
  const chosen = lesson.times.find(
    (time) => time.startsAt === selection.startsAt,
  );
  const button = lessonButton(selection);
  const pointedAt = (step: Exclude<LessonStep, "confirm">) =>
    attention?.target === step && button.target === step
      ? attention.nonce
      : undefined;
  const choose = (next: LessonSelection) => {
    setNotice(undefined);
    setSelection(reconcileLessonSelection(lesson.times, next));
  };
  const coachName =
    selection.coach && selection.coach !== ANY_COACH
      ? coaches.find((coach) => coach.personId === selection.coach)?.displayName
      : undefined;

  async function book() {
    if (!button.ready || !client || !selection.startsAt) {
      if (button.target) {
        haptics.selection();
        setAttention({ target: button.target, nonce: Date.now() });
      }
      return;
    }
    setBusy(true);
    setNotice(undefined);
    try {
      const booking = await client.player.lessons.schedule.mutate({
        orderId,
        startsAt: selection.startsAt,
        coachPersonId: requestedCoach(selection),
      });
      haptics.confirmed(1);
      setBooked(booking);
      onBooked({ title: lesson.title, startsAt: booking.startsAt });
    } catch (reason) {
      haptics.refused();
      const message = reason instanceof Error ? reason.message : "";
      // The server's own words for a time that was just taken; anything
      // else is a failure with a reference.
      setNotice(
        /just taken/i.test(message)
          ? message
          : `That did not book. Nothing changed; try again. Reference ${report(reason, { event: "player.lesson_times.book" })}`,
      );
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <SheetScroll
      band={band(
        "Pick a time",
        `${lesson.title} · ${lesson.durationMinutes} min · already paid`,
      )}
      testID="lesson-times"
    >
      {coaches.length > 0 ? (
        <Rise trigger="coach">
          <Card>
            <RequirementAnchor
              message={button.label}
              pointedAt={pointedAt("coach")}
              style={{ gap: tokens.space["2"] }}
              testID="lesson-coach"
            >
              <GroupLabel>1 · Coach</GroupLabel>
              <View
                accessibilityRole="radiogroup"
                style={{ gap: tokens.space["2"] }}
              >
                <Choice
                  checked={selection.coach === ANY_COACH}
                  note="The club assigns a coach who is free at your time"
                  onPress={() => choose({ ...selection, coach: ANY_COACH })}
                  testID="lesson-coach-any"
                  title="Any coach"
                />
                {coaches.map((coach) => (
                  <Choice
                    checked={selection.coach === coach.personId}
                    key={coach.personId}
                    note={`${coach.openTimes} open time${coach.openTimes === 1 ? "" : "s"}`}
                    onPress={() =>
                      choose({ ...selection, coach: coach.personId })
                    }
                    testID={`lesson-coach-${coach.personId}`}
                    title={coach.displayName}
                  />
                ))}
              </View>
            </RequirementAnchor>
          </Card>
        </Rise>
      ) : null}

      {selection.coach ? (
        <Rise trigger={`day-${selection.coach}`}>
          <Card>
            <RequirementAnchor
              message={button.label}
              pointedAt={pointedAt("day")}
              style={{ gap: tokens.space["2"] }}
              testID="lesson-day"
            >
              <GroupLabel>
                {coaches.length > 0 ? "2 · Day" : "1 · Day"}
              </GroupLabel>
              <View
                accessibilityRole="radiogroup"
                style={[styles.wrap, { gap: tokens.space["2"] }]}
              >
                {days.map((day) => (
                  <Slot
                    key={day.localDate}
                    label={lessonDayLabel(day.localDate)}
                    note={`${day.openTimes} open time${day.openTimes === 1 ? "" : "s"}`}
                    onPress={() =>
                      choose({
                        coach: selection.coach,
                        localDate: day.localDate,
                      })
                    }
                    selected={selection.localDate === day.localDate}
                    testID={`lesson-day-${day.localDate}`}
                  />
                ))}
              </View>
            </RequirementAnchor>
          </Card>
        </Rise>
      ) : null}

      {selection.localDate ? (
        <Rise trigger={`time-${selection.coach}-${selection.localDate}`}>
          <Card>
            <RequirementAnchor
              message={button.label}
              pointedAt={pointedAt("time")}
              style={{ gap: tokens.space["2"] }}
              testID="lesson-time"
            >
              <GroupLabel>
                {coaches.length > 0 ? "3 · Time" : "2 · Time"}
              </GroupLabel>
              <Text tone="text-2" variant="phone-meta">
                {`Times at the club (${lesson.timezone.replaceAll("_", " ")})`}
              </Text>
              <View
                accessibilityRole="radiogroup"
                style={[styles.wrap, { gap: tokens.space["2"] }]}
              >
                {times.map((time) => (
                  <Slot
                    key={time.startsAt}
                    label={lessonTimeLabel(time.localTime)}
                    onPress={() =>
                      choose({ ...selection, startsAt: time.startsAt })
                    }
                    selected={selection.startsAt === time.startsAt}
                    testID={`lesson-time-${time.localTime}`}
                  />
                ))}
              </View>
            </RequirementAnchor>
          </Card>
        </Rise>
      ) : null}

      <Card testID="lesson-confirm">
        {chosen ? (
          <View style={{ gap: tokens.space["1"] }}>
            <Title>{lesson.title}</Title>
            <Text testID="lesson-summary" variant="phone-body" weight={600}>
              {lessonSummary({ time: chosen, coachName })}
            </Text>
            <Text tone="text-2" variant="phone-meta">
              Already paid. Booking this time takes nothing more.
            </Text>
          </View>
        ) : null}
        {notice ? (
          <Text testID="lesson-notice" tone="danger" variant="phone-body">
            {notice}
          </Text>
        ) : null}
        <Button
          busy={busy}
          label={button.label}
          onPress={() => void book()}
          testID="lesson-book"
        />
      </Card>
    </SheetScroll>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: "row", flexWrap: "wrap" },
  slot: {
    minHeight: 48,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});
