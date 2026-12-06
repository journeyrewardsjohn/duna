/**
 * A team entry inside a booking's sheet (M-TOUR): who is on the team, who
 * has paid, and, for the captain, editing it: remove a player, find one
 * who is eligible for the division, or invite by email or mobile number.
 * Nothing changes until "Save & Update"; paid players and claimed spots
 * are kept by the server.
 */
import { View } from "react-native";
import { StatusChip, Text, useTheme } from "@duna/ui/native";
import { Card } from "../../app/ui";
import { Button, useLargeText } from "../messages/parts";
import { EverydayPuff } from "../moments/EverydayPuff";
import {
  Hairline,
  Label,
  PersonRow,
  RowAction,
  TextField,
} from "../pickup/parts";
import {
  memberStatusLabel,
  teamComplete,
  type ManagedBooking,
} from "./manage-model";
import type { ManageBooking } from "./use-manage-booking";

type Team = NonNullable<ManagedBooking["team"]>;

function PaidChip({ paid }: { readonly paid: boolean }) {
  return (
    <StatusChip size="sm" tone={paid ? "ok" : "warn"}>
      {paid ? "Paid" : "To pay"}
    </StatusChip>
  );
}

export function TeamSection({
  booking,
  team,
  manage,
  primary,
}: {
  readonly booking: ManagedBooking;
  readonly team: Team;
  readonly manage: ManageBooking;
  readonly primary: boolean;
}) {
  const { tokens } = useTheme();
  const large = useLargeText();
  const editing = manage.editing;
  const complete = !editing && teamComplete(team);
  // While editing, the list is the draft (the captain, then everyone the
  // save would send), so a removal or an addition shows before it is saved.
  const captains = team.roster.filter((member) => member.status === "captain");
  const rows = editing
    ? [
        ...captains.map((member) => ({
          key: `captain:${member.personId ?? member.displayName}`,
          name: member.displayName,
          status: memberStatusLabel(member.status),
          paid: member.paid,
          remove: undefined as (() => void) | undefined,
        })),
        ...manage.roster.map((member, index) => {
          const saved = team.roster.find(
            (candidate) =>
              candidate.status !== "captain" &&
              candidate.personId === member.personId &&
              candidate.inviteTarget === member.inviteTarget,
          );
          return {
            key: `${String(member.personId ?? member.inviteTarget)}:${index}`,
            name: member.displayName ?? member.inviteTarget ?? "Player",
            status: saved
              ? memberStatusLabel(saved.status)
              : "Added, not saved yet",
            paid: Boolean(member.paid),
            remove: member.editable
              ? () => manage.removeMember(member)
              : undefined,
          };
        }),
      ]
    : team.roster.map((member, index) => ({
        key: `${String(member.personId ?? member.inviteTarget)}:${index}`,
        name: member.displayName,
        status: memberStatusLabel(member.status),
        paid: member.paid,
        remove: undefined as (() => void) | undefined,
      }));
  const found = manage.results.filter(
    (result) =>
      !manage.roster.some((member) => member.personId === result.person.id),
  );
  return (
    <>
      <Card testID="booking-team">
        <View
          style={{
            flexDirection: large ? "column" : "row",
            alignItems: large ? "flex-start" : "center",
            gap: tokens.space["2"],
          }}
        >
          <View style={[large ? null : { flex: 1 }, { gap: 2 }]}>
            <Label>Your team</Label>
            <Text accessibilityRole="header" tabular variant="phone-heading">
              {team.roster.length} of {team.expectedTeamSize} players
            </Text>
          </View>
          {complete ? (
            <View testID="booking-team-complete">
              {/* Once per team: everyone has taken their spot. */}
              <EverydayPuff id={booking.id} kind="team-complete" />
              <StatusChip size="sm" tone="ok">
                Team complete
              </StatusChip>
            </View>
          ) : null}
          {booking.canEdit ? (
            <RowAction
              label={editing ? "Done" : "Edit"}
              onPress={() => manage.setEditing((current) => !current)}
              testID="booking-team-edit"
            />
          ) : null}
        </View>
        {rows.map((row, index) => (
          <View key={row.key}>
            {index > 0 ? <Hairline /> : null}
            <PersonRow
              meta={row.status}
              name={row.name}
              trailing={
                <>
                  <PaidChip paid={row.paid} />
                  {row.remove ? (
                    <RowAction
                      accessibilityLabel={`Remove ${row.name}`}
                      label="Remove"
                      onPress={row.remove}
                      tone="danger"
                    />
                  ) : null}
                </>
              }
            />
          </View>
        ))}
      </Card>
      {editing ? (
        <Card testID="booking-team-editor">
          <TextField
            autoCapitalize="words"
            autoCorrect={false}
            label="Find a player"
            onChangeText={(value) => void manage.search(value)}
            placeholder="Find a player"
            value={manage.query}
          />
          {found.map((result, index) => (
            <View key={result.person.id}>
              {index > 0 ? <Hairline /> : null}
              <PersonRow
                meta={result.person.homeMarket}
                name={result.person.displayName}
                note={
                  result.eligible
                    ? "Eligible for this division"
                    : result.eligibilityReasons.join(" · ") ||
                      "Does not meet the division criteria"
                }
                photoUrl={result.person.avatarUrl}
                trailing={
                  <RowAction
                    accessibilityLabel={
                      result.eligible
                        ? `Add ${result.person.displayName}`
                        : `${result.person.displayName} is not eligible`
                    }
                    disabled={!result.eligible}
                    label={result.eligible ? "Add" : "Not eligible"}
                    onPress={() => manage.addMember(result.person)}
                  />
                }
              />
            </View>
          ))}
          <Hairline />
          <TextField
            autoCapitalize="none"
            autoCorrect={false}
            label="Email or mobile number"
            onChangeText={manage.setInviteTarget}
            placeholder="Email or mobile number"
            value={manage.inviteTarget}
          />
          <Button
            disabled={manage.inviteTarget.trim().length < 3}
            kind="quiet"
            label="Invite"
            onPress={manage.addInviteTarget}
            testID="booking-team-invite"
          />
          <Button
            busy={manage.busy}
            kind={primary ? "primary" : "quiet"}
            label={manage.busy ? "Saving…" : "Save & Update"}
            onPress={() => void manage.save()}
            testID="booking-team-save"
          />
        </Card>
      ) : null}
    </>
  );
}
