/**
 * A pickup match inside a booking's sheet (M-TOUR). A player sees the
 * roster's numbers and, when the host allows it, finds Duna players to
 * invite or to pay for. The host gets the host panel, reports who showed
 * up after play, and edits the match: name, venue, spots, note, waitlist,
 * approval and discovery.
 */
import { pickupInviteActionLabel, pickupInviteExplanation } from "@duna/core";
import { StyleSheet, View } from "react-native";
import { Text, useTheme } from "@duna/ui/native";
import type { DunaApiClient } from "../../../mobile-api";
import { MatchHostPanel } from "../../../match-host-panel";
import { Card } from "../../app/ui";
import { Button, useLargeText } from "../messages/parts";
import {
  Hairline,
  Label,
  PersonRow,
  RowAction,
  TextField,
  ToggleRow,
} from "../pickup/parts";
import { useLegacyPalette } from "../pickup/sheet";
import { Segmented } from "../score/parts";
import {
  attendanceLine,
  minimumSpots,
  pickupRosterLine,
  reportableParticipants,
  type ManagedBooking,
} from "./manage-model";
import type { ManageBooking } from "./use-manage-booking";

type Pickup = NonNullable<ManagedBooking["pickup"]>;

interface Props {
  readonly booking: ManagedBooking;
  readonly pickup: Pickup;
  readonly manage: ManageBooking;
  /** This section's save or pay is the sheet's one dark button. */
  readonly primary: boolean;
}

function Attendance({ booking, manage }: Omit<Props, "pickup" | "primary">) {
  const people = reportableParticipants(booking);
  return (
    <Card testID="booking-attendance">
      <Label>Match attendance</Label>
      <Text accessibilityRole="header" variant="phone-heading">
        Who showed up?
      </Text>
      <Text tone="text-2" variant="phone-body">
        Report this after play. Only attended and no-show results affect
        reliability; cancellations do not.
      </Text>
      {people.map((participant, index) => (
        <View key={participant.id}>
          {index > 0 ? <Hairline /> : null}
          <PersonRow
            meta={attendanceLine(participant)}
            name={participant.displayName}
            photoUrl={participant.avatarUrl}
            trailing={
              <>
                <RowAction
                  accessibilityLabel={`Mark ${participant.displayName} as attended`}
                  disabled={manage.busy}
                  label="Here"
                  onPress={() =>
                    void manage.reportPickupAttendance(
                      participant.id,
                      "attended",
                    )
                  }
                  selected={participant.attendanceStatus === "attended"}
                />
                <RowAction
                  accessibilityLabel={`Mark ${participant.displayName} as a no-show`}
                  disabled={manage.busy}
                  label="No-show"
                  onPress={() =>
                    void manage.reportPickupAttendance(
                      participant.id,
                      "no-show",
                    )
                  }
                  selected={participant.attendanceStatus === "no-show"}
                />
              </>
            }
          />
        </View>
      ))}
    </Card>
  );
}

function MatchEditor({ pickup, manage, primary }: Omit<Props, "booking">) {
  const draft = manage.pickupDraft;
  const set = manage.setPickupDraft;
  return (
    <Card testID="booking-pickup-editor">
      <TextField
        label="Match name"
        maxLength={140}
        onChangeText={(title) => set((current) => ({ ...current, title }))}
        placeholder="Match name"
        value={draft.title}
      />
      <TextField
        label="Venue"
        maxLength={180}
        onChangeText={(venueName) =>
          set((current) => ({ ...current, venueName }))
        }
        placeholder="Venue or court"
        value={draft.venueName}
      />
      <TextField
        hint={`At least ${minimumSpots(pickup.confirmedCount)} for players already confirmed. Pickup formats may have more than four people.`}
        keyboardType="number-pad"
        label="Total spots"
        maxLength={3}
        onChangeText={(capacity) =>
          set((current) => ({
            ...current,
            capacity: capacity.replace(/\D/g, ""),
          }))
        }
        value={draft.capacity}
      />
      <TextField
        label="Note"
        maxLength={2000}
        multiline
        onChangeText={(note) => set((current) => ({ ...current, note }))}
        placeholder="What should players know?"
        value={draft.note}
      />
      <Hairline />
      <ToggleRow
        body="Players can line up after confirmed places fill."
        onChange={(waitlistEnabled) =>
          set((current) => ({ ...current, waitlistEnabled }))
        }
        title="Enable waitlist"
        value={draft.waitlistEnabled}
      />
      <ToggleRow
        body="Invited and paid-for players keep their direct path."
        onChange={(approvalRequired) =>
          set((current) => ({ ...current, approvalRequired }))
        }
        title="Approve join requests"
        value={draft.approvalRequired}
      />
      <Hairline />
      <Segmented
        label="Discovery"
        onChange={(visibility) =>
          set((current) => ({ ...current, visibility }))
        }
        options={[
          { value: "public", label: "Public" },
          { value: "unlisted", label: "Unlisted" },
        ]}
        value={draft.visibility}
      />
      <Button
        busy={manage.busy}
        kind={primary ? "primary" : "quiet"}
        label={manage.busy ? "Saving…" : "Save match changes"}
        onPress={() => void manage.savePickupDetails()}
        testID="booking-pickup-save"
      />
    </Card>
  );
}

/** Find Duna players, choose some, then invite them or pay for them. */
function AddPlayers({ pickup, manage, primary }: Omit<Props, "booking">) {
  const { tokens } = useTheme();
  const paidMatch = pickup.pricePerPerson.amountMinor > 0;
  const chosen = manage.pickupPlayers;
  const tooMany = chosen.length > pickup.spotsRemaining;
  return (
    <Card testID="booking-add-players">
      <TextField
        autoCapitalize="words"
        autoCorrect={false}
        label="Search Duna players"
        onChangeText={(value) => void manage.search(value)}
        placeholder="Search Duna players"
        value={manage.query}
      />
      {manage.results.map((result, index) => {
        const selected = chosen.some(
          ({ person }) => person.id === result.person.id,
        );
        return (
          <View key={result.person.id}>
            {index > 0 ? <Hairline /> : null}
            <PersonRow
              badge={selected ? { icon: "check", tone: "positive" } : undefined}
              meta={`Duna Rating ${result.person.rating.display.toFixed(2)}`}
              name={result.person.displayName}
              photoUrl={result.person.avatarUrl}
              rating={result.person.rating.display}
              trailing={
                <RowAction
                  accessibilityLabel={`${selected ? "Remove" : "Add"} ${result.person.displayName}`}
                  disabled={!result.eligible}
                  label={
                    selected
                      ? "Selected"
                      : result.eligible
                        ? "Select"
                        : "Not eligible"
                  }
                  onPress={() => manage.togglePickupPlayer(result)}
                  selected={selected}
                />
              }
            />
          </View>
        );
      })}
      {chosen.length > 0 ? (
        <View style={{ gap: tokens.space["2"] }}>
          <Text tone="text-2" variant="phone-meta">
            {pickupInviteExplanation(paidMatch)}
          </Text>
          <Button
            disabled={manage.busy}
            icon="send"
            kind={primary && !paidMatch ? "primary" : "quiet"}
            label={pickupInviteActionLabel(chosen.length)}
            onPress={() => void manage.invitePickupSelection()}
            testID="booking-invite-players"
          />
          {paidMatch ? (
            <Button
              disabled={manage.busy || tooMany}
              icon="wallet"
              kind={primary ? "primary" : "quiet"}
              label={`Pay & confirm ${chosen.length}`}
              onPress={() => void manage.finishPickupCheckout(chosen)}
              testID="booking-pay-players"
            />
          ) : null}
        </View>
      ) : null}
    </Card>
  );
}

export function PickupSection({
  booking,
  pickup,
  manage,
  primary,
  client,
  onUpdated,
}: Props & {
  readonly client?: DunaApiClient;
  readonly onUpdated: () => Promise<void>;
}) {
  const { tokens } = useTheme();
  const large = useLargeText();
  const palette = useLegacyPalette();
  const reportable = reportableParticipants(booking);
  return (
    <>
      {!pickup.isCreator ? (
        <Card testID="booking-pickup-roster">
          <View
            style={[
              large ? styles.stack : styles.head,
              { gap: tokens.space["2"] },
            ]}
          >
            <View style={[large ? null : styles.fill, { gap: 2 }]}>
              <Label>Match roster</Label>
              <Text accessibilityRole="header" tabular variant="phone-heading">
                {pickup.confirmedCount} confirmed · {pickup.spotsRemaining} open
              </Text>
            </View>
            {pickup.canAddPlayers ? (
              <RowAction
                icon={manage.editing ? undefined : "user-plus"}
                label={manage.editing ? "Done" : "Add players"}
                onPress={() => manage.setEditing((current) => !current)}
                testID="booking-add-players-toggle"
              />
            ) : null}
          </View>
          <Text tabular tone="text-2" variant="phone-meta">
            {pickupRosterLine(pickup)}
          </Text>
        </Card>
      ) : null}
      {pickup.isCreator && booking.sessionId ? (
        <MatchHostPanel
          client={client}
          onRosterChanged={() => void onUpdated()}
          palette={palette}
          pickupSessionId={booking.sessionId}
        />
      ) : null}
      {pickup.canReportAttendance && reportable.length > 0 ? (
        <Attendance booking={booking} manage={manage} />
      ) : null}
      {pickup.isCreator ? (
        <Button
          kind="quiet"
          label={manage.editingPickupDetails ? "Close editor" : "Edit match"}
          onPress={() => manage.setEditingPickupDetails((current) => !current)}
          testID="booking-pickup-edit"
        />
      ) : null}
      {manage.editingPickupDetails && pickup.isCreator ? (
        <MatchEditor manage={manage} pickup={pickup} primary={primary} />
      ) : null}
      {manage.editing && !pickup.isCreator && pickup.canAddPlayers ? (
        <AddPlayers manage={manage} pickup={pickup} primary={primary} />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  head: { flexDirection: "row", alignItems: "center" },
  stack: { flexDirection: "column", alignItems: "flex-start" },
});
