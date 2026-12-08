/**
 * The host flow's steps on the reading ground (M-TOUR): what the match is,
 * when and where, access, and the review. Each is white cards on the page;
 * the live player preview sits on glass in the band above them. The players
 * step is `PickupPlayersStep`.
 */
import { DateTimePicker } from "@expo/ui/community/datetime-picker";
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { Icon, Text, useHaptics, useTheme } from "@duna/ui/native";
import { dunaWebUrl } from "../../../mobile-api";
import { MobilePlacePicker } from "../../../components/mobile-place-picker";
import { Card } from "../../app/ui";
import { Notice } from "../score/parts";
import {
  ChoiceCard,
  ChoiceChips,
  DetailLine,
  Hairline,
  Label,
  TextField,
  ToggleRow,
} from "./parts";
import { useLegacyPalette } from "./sheet";
import {
  courtWhenText,
  dayChoices,
  formatLabel,
  genderLabel,
  matchTypeLabel,
  PICKUP_DURATIONS,
  PICKUP_FORMATS,
  PICKUP_TIMES,
  placesOpen,
  placesTaken,
  startIsPast,
  timeText,
  visibilityLabel,
  whenText,
} from "./pickup-model";
import type { PickupHost } from "./use-pickup-host";

const PRESSED = { opacity: 0.72 } as const;

/** A step's question and the sentence under it. */
export function StepLead({
  title,
  body,
}: {
  readonly title: string;
  readonly body: string;
}) {
  const { tokens } = useTheme();
  return (
    <View style={{ gap: tokens.space["1"] }}>
      <Text accessibilityRole="header" variant="phone-heading">
        {title}
      </Text>
      <Text tone="text-2" variant="phone-body">
        {body}
      </Text>
    </View>
  );
}

export function MatchStep({ host }: { readonly host: PickupHost }) {
  const { tokens } = useTheme();
  return (
    <>
      <StepLead
        body="Start with the game. You can add the place, players, and access rules next."
        title="What are you hosting?"
      />
      <Card>
        <TextField
          autoFocus
          label="Match name"
          onChangeText={host.setTitle}
          placeholder="e.g. Saturday doubles at Hermosa"
          testID="pickup-title"
          value={host.title}
        />
      </Card>
      <Card>
        <Label>Match feel</Label>
        <View accessibilityRole="radiogroup" style={{ gap: tokens.space["2"] }}>
          {(["competitive", "casual"] as const).map((option) => (
            <ChoiceCard
              body={
                option === "competitive"
                  ? "Verified results can affect Duna Rating."
                  : "Social play without rating impact."
              }
              key={option}
              onPress={() => host.setMatchType(option)}
              selected={host.matchType === option}
              title={matchTypeLabel(option)}
            />
          ))}
        </View>
      </Card>
      <Card>
        <ChoiceChips
          label="Format"
          onChange={host.setFormat}
          options={PICKUP_FORMATS.map((value) => ({
            value,
            label: formatLabel(value),
          }))}
          value={host.format}
        />
      </Card>
    </>
  );
}

function DayStrip({ host }: { readonly host: PickupHost }) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  return (
    <View style={{ gap: tokens.space["2"] }}>
      <Label>Day</Label>
      <ScrollView
        accessibilityRole="radiogroup"
        contentContainerStyle={{ gap: tokens.space["2"] }}
        horizontal
        showsHorizontalScrollIndicator={false}
      >
        {dayChoices(host.start).map((day) => {
          const selected = day.toDateString() === host.start.toDateString();
          const ink = selected ? colors["on-action"] : colors.text;
          return (
            <Pressable
              accessibilityLabel={day.toLocaleDateString("en-US", {
                weekday: "long",
                month: "long",
                day: "numeric",
              })}
              accessibilityRole="radio"
              accessibilityState={{
                checked: selected,
                disabled: host.linkedCourtLocked,
              }}
              disabled={host.linkedCourtLocked}
              key={day.toISOString()}
              onPress={() => {
                haptics.selection();
                host.chooseDay(day);
              }}
              style={({ pressed }) => [
                styles.day,
                {
                  borderRadius: tokens.radius.lg,
                  backgroundColor: selected ? colors.action : colors.surface,
                  borderColor: selected ? colors.action : colors["line-strong"],
                  opacity: host.linkedCourtLocked && !selected ? 0.45 : 1,
                },
                pressed ? PRESSED : null,
              ]}
            >
              <Text style={{ color: ink }} variant="phone-meta">
                {day.toLocaleDateString("en-US", { weekday: "short" })}
              </Text>
              <Text
                style={{ color: ink }}
                tabular
                variant="phone-heading"
                weight={600}
              >
                {String(day.getDate())}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

export function WhenWhereStep({ host }: { readonly host: PickupHost }) {
  const { colors, tokens, scheme } = useTheme();
  const haptics = useHaptics();
  const palette = useLegacyPalette();
  const { start, linkedCourtLocked, placeSelection } = host;
  const onTheHour = start.getMinutes() === 0 ? start.getHours() : undefined;
  return (
    <>
      <StepLead
        body="Choose a court you already booked or set a clear place and start time."
        title="When and where?"
      />
      {linkedCourtLocked ? (
        <Notice icon="lit-court" title="Court reserved" tone="positive">
          {`${host.venueName} · ${start.toLocaleDateString("en-US", {
            weekday: "long",
            month: "short",
            day: "numeric",
          })} at ${timeText(start)}. This match stays attached to the court you just confirmed.`}
        </Notice>
      ) : null}
      {host.courtReservations.length > 0 ? (
        <View style={{ gap: tokens.space["2"] }}>
          <Label>Your courts</Label>
          <ScrollView
            contentContainerStyle={{ gap: tokens.space["2"] }}
            horizontal
            showsHorizontalScrollIndicator={false}
          >
            {host.courtReservations.map((booking) => {
              const selected = host.courtBookingId === booking.id;
              const when = courtWhenText(booking.startsAt);
              return (
                <Pressable
                  accessibilityLabel={`${booking.venueName}, ${when}`}
                  accessibilityRole="button"
                  accessibilityState={{
                    selected,
                    disabled: linkedCourtLocked,
                  }}
                  disabled={linkedCourtLocked}
                  key={booking.id}
                  onPress={() => {
                    haptics.selection();
                    host.chooseCourtReservation(booking);
                  }}
                  style={({ pressed }) => [
                    styles.court,
                    {
                      borderRadius: tokens.radius.lg,
                      padding: tokens.space["3"],
                      backgroundColor: selected
                        ? colors["action-soft"]
                        : colors.surface,
                      borderColor: selected ? colors.action : colors.line,
                      borderWidth: selected ? 1.5 : StyleSheet.hairlineWidth,
                    },
                    pressed ? PRESSED : null,
                  ]}
                >
                  <View style={styles.courtHead}>
                    <Text
                      numberOfLines={2}
                      style={styles.fill}
                      variant="phone-body"
                      weight={600}
                    >
                      {booking.venueName}
                    </Text>
                    {selected ? <Icon name="check" size="inline" /> : null}
                  </View>
                  <Text tabular tone="text-2" variant="phone-meta">
                    {when}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      ) : null}
      <Card>
        <Label>Place</Label>
        {linkedCourtLocked ? (
          <View
            accessibilityLabel={`${host.venueName}. Confirmed court reservation, time stays locked.`}
            accessible
            style={[styles.row, { gap: tokens.space["3"] }]}
          >
            <Icon name="check" size="control" tone="positive" />
            <View style={[styles.fill, { gap: 2 }]}>
              <Text variant="phone-body" weight={600}>
                {host.venueName}
              </Text>
              <Text tone="text-2" variant="phone-meta">
                Confirmed court reservation · time stays locked
              </Text>
            </View>
          </View>
        ) : (
          <>
            <MobilePlacePicker
              baseUrl={dunaWebUrl}
              description="Search Duna venues first, or choose any beach, club, or address with Google Places."
              dunaVenues={host.venues}
              label="Venue, beach, or court"
              lockedLabel="Location locked · Google"
              onChange={host.choosePlace}
              palette={palette}
              selectedPresentation="map"
              value={placeSelection}
            />
            {placeSelection && !placeSelection.venueId ? (
              <Notice icon="pin" title="Confirmed with Google" tone="info">
                This is not a Duna venue. Duna does not reserve or guarantee
                court availability at this location.
              </Notice>
            ) : null}
          </>
        )}
      </Card>
      <Card>
        <DayStrip host={host} />
        <ChoiceChips
          disabled={linkedCourtLocked}
          label="Start"
          onChange={host.chooseTime}
          options={PICKUP_TIMES.map((time) => ({
            value: time.hour,
            label: time.label,
          }))}
          value={onTheHour}
        />
        {startIsPast(start, Date.now()) ? (
          <Notice tone="warning">Choose a future start time.</Notice>
        ) : null}
        {!linkedCourtLocked && !host.venueId ? (
          <View style={{ gap: tokens.space["2"] }}>
            <Hairline />
            <Label>Any date and start time</Label>
            <Text tone="text-2" variant="phone-meta">
              This is a non-Duna location, so you can choose any future date,
              time, and duration. Joining this match is free in Duna.
            </Text>
            <DateTimePicker
              accentColor={colors.action}
              display={Platform.OS === "ios" ? "inline" : "default"}
              minimumDate={new Date()}
              mode="date"
              onValueChange={(_event, date) => host.chooseDay(date)}
              presentation="inline"
              themeVariant={scheme === "dark" ? "dark" : "light"}
              value={start}
            />
            <DateTimePicker
              accentColor={colors.action}
              display={Platform.OS === "ios" ? "spinner" : "default"}
              mode="time"
              onValueChange={(_event, date) => host.chooseStartTime(date)}
              presentation="inline"
              themeVariant={scheme === "dark" ? "dark" : "light"}
              value={start}
            />
          </View>
        ) : null}
      </Card>
      <Card>
        <ChoiceChips
          disabled={linkedCourtLocked}
          label="Duration"
          onChange={host.setDurationMinutes}
          options={PICKUP_DURATIONS.map((minutes) => ({
            value: minutes,
            label: `${minutes} min`,
          }))}
          value={host.durationMinutes}
        />
      </Card>
    </>
  );
}

export function AccessStep({ host }: { readonly host: PickupHost }) {
  const { tokens } = useTheme();
  return (
    <>
      <StepLead
        body="Set the level and whether the match is discoverable. Court payment is handled only through a Duna venue reservation."
        title="Access and details"
      />
      <Card>
        <Label>Visibility</Label>
        <View accessibilityRole="radiogroup" style={{ gap: tokens.space["2"] }}>
          {(["public", "unlisted"] as const).map((option) => (
            <ChoiceCard
              body={
                option === "public"
                  ? "Eligible players can discover open places."
                  : "Only people with the match link can join."
              }
              key={option}
              onPress={() => host.setVisibility(option)}
              selected={host.visibility === option}
              title={visibilityLabel(option)}
            />
          ))}
        </View>
      </Card>
      <Card>
        {host.matchType === "competitive" ? (
          <>
            <ToggleRow
              body="Keep the level clear for everyone."
              onChange={host.setRatingEnabled}
              title="Duna Rating range"
              value={host.ratingEnabled}
            />
            {host.ratingEnabled ? (
              <View style={[styles.row, { gap: tokens.space["3"] }]}>
                <View style={styles.fill}>
                  <TextField
                    keyboardType="decimal-pad"
                    label="Minimum"
                    onChangeText={host.setRatingMinimum}
                    placeholder="Minimum"
                    value={host.ratingMinimum}
                  />
                </View>
                <View style={styles.fill}>
                  <TextField
                    keyboardType="decimal-pad"
                    label="Maximum"
                    onChangeText={host.setRatingMaximum}
                    placeholder="Maximum"
                    value={host.ratingMaximum}
                  />
                </View>
              </View>
            ) : null}
            <Hairline />
          </>
        ) : null}
        <ToggleRow
          body="Players ask for an open place and you approve or decline each one. Leave this off and eligible players take an open place directly."
          onChange={host.setApprovalRequired}
          title="Approve join requests"
          value={host.approvalRequired}
        />
        <Hairline />
        <ToggleRow
          body="Let confirmed players submit the final score."
          onChange={host.setRecordMatches}
          title="Record results"
          value={host.recordMatches}
        />
      </Card>
      <Card>
        <Label>Cost to join</Label>
        <View style={[styles.row, { gap: tokens.space["3"] }]}>
          <Icon name="check" size="control" tone="positive" />
          <View style={[styles.fill, { gap: 2 }]}>
            <Text variant="phone-body" weight={600}>
              Free in Duna
            </Text>
            <Text tone="text-2" variant="phone-meta">
              Players join without a match fee. A connected Duna venue
              reservation handles any court cost separately.
            </Text>
          </View>
        </View>
      </Card>
      <Card>
        <TextField
          label="Note"
          multiline
          onChangeText={host.setNote}
          placeholder="Parking, court number, what to bring"
          value={host.note}
        />
      </Card>
    </>
  );
}

export function ReviewStep({ host }: { readonly host: PickupHost }) {
  const when = whenText(host.start);
  const selected = host.selectedPlayers.length;
  const guests = host.guestPlayers.length;
  return (
    <>
      <StepLead
        body="Review the match exactly as players will see it."
        title="Ready to create?"
      />
      <Card testID="pickup-review">
        <Text accessibilityRole="header" variant="phone-heading">
          {host.title}
        </Text>
        {when ? <DetailLine label="When" value={when} /> : null}
        <DetailLine label="Place" value={host.venueName} />
        <Hairline />
        <DetailLine
          label="Match"
          value={`${matchTypeLabel(host.matchType)} · ${formatLabel(host.format)}`}
        />
        <DetailLine
          label="Players"
          value={`${placesTaken(selected, guests)} in · ${placesOpen(host.capacity, selected, guests)} available`}
        />
        <DetailLine
          label="Access"
          value={`${visibilityLabel(host.visibility)} · ${genderLabel(host.genderPreference)}`}
        />
        <DetailLine label="Join" value="Free in Duna" />
      </Card>
      <Notice icon="policy" tone="info">
        Added players are locked into the initial roster. They will see that you
        added them when they open the match.
      </Notice>
    </>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  row: { flexDirection: "row", alignItems: "center" },
  day: {
    minWidth: 60,
    minHeight: 64,
    paddingHorizontal: 12,
    paddingVertical: 8,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    gap: 2,
  },
  court: { width: 220, minHeight: 64, gap: 4 },
  courtHead: { flexDirection: "row", alignItems: "center", gap: 8 },
});
