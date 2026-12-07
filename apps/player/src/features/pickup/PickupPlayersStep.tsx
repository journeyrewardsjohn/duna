/**
 * Who is playing (M-TOUR): the host is in; they add Duna players, name a
 * guest without contact details, invite someone who is looking to play at
 * that time, or leave places open. Adding a looking-to-play player sends an
 * invitation they still accept or decline.
 */
import { StyleSheet, View } from "react-native";
import {
  EmptyState,
  LoadingState,
  NumberRoll,
  StatusChip,
  Text,
  useTheme,
} from "@duna/ui/native";
import { Card, Row } from "../../app/ui";
import { Button, useLargeText } from "../messages/parts";
import { ChoiceChips, Hairline, PersonRow, RowAction } from "./parts";
import {
  candidateLine,
  genderLabel,
  PICKUP_GENDERS,
  placesOpen,
  placesTaken,
  rosterFull,
} from "./pickup-model";
import { StepLead } from "./PickupSteps";
import type { PickupHost } from "./use-pickup-host";

export function PlayersStep({ host }: { readonly host: PickupHost }) {
  const { tokens } = useTheme();
  const large = useLargeText();
  const selectedCount = host.selectedPlayers.length;
  const guestCount = host.guestPlayers.length;
  const taken = placesTaken(selectedCount, guestCount);
  const open = placesOpen(host.capacity, selectedCount, guestCount);
  const full = rosterFull(host.capacity, selectedCount, guestCount);
  const openRows = Math.min(4, Math.max(0, open));
  return (
    <>
      <StepLead
        body="You are already in. Add Duna players, name a guest without an email or phone, or leave places open for discovery."
        title="Who is playing?"
      />
      <Card testID="pickup-roster-summary">
        <View
          accessibilityLabel={`${taken} of ${host.capacity} places taken. ${open} places available.`}
          accessible
          style={{ gap: 2 }}
        >
          <View style={[styles.count, { gap: tokens.space["2"] }]}>
            <NumberRoll value={taken} variant="figure" />
            <Text variant="phone-body" weight={600}>
              of {host.capacity} places taken
            </Text>
          </View>
          <Text tabular tone="text-2" variant="phone-meta">
            {open} places available
          </Text>
        </View>
        <Button
          disabled={full}
          icon="user-plus"
          kind="quiet"
          label="Add players"
          onPress={() => host.setShowPlayerPicker(true)}
          testID="pickup-add-players"
        />
        <Button
          disabled={full}
          kind="quiet"
          label="Add guest without contact details"
          onPress={host.openGuestEditor}
          testID="pickup-add-guest"
        />
      </Card>

      <Card testID="pickup-looking">
        <View
          style={[
            large ? styles.stack : styles.head,
            { gap: tokens.space["2"] },
          ]}
        >
          <Text
            accessibilityRole="header"
            style={large ? null : styles.fill}
            variant="phone-heading"
          >
            Players available for this match
          </Text>
          {host.lookingCandidates.length > 0 ? (
            <StatusChip>{`${host.lookingCandidates.length} looking to play`}</StatusChip>
          ) : null}
        </View>
        <Text tone="text-2" variant="phone-meta">
          These players explicitly opted in for an overlapping time and match.
          Adding one sends an invitation. They still have to accept or decline.
        </Text>
        <LoadingState
          label="Finding players who are looking to play"
          loading={host.lookingCandidatesLoading}
          skeleton="row"
        >
          {host.lookingCandidates.length === 0 ? (
            <EmptyState
              compact
              text="You can still add someone you know."
              title="No opted-in players match this exact place and time yet"
            />
          ) : (
            host.lookingCandidates.map((candidate, index) => {
              const selected = host.selectedPlayers.some(
                (player) => player.id === candidate.person.id,
              );
              return (
                <View key={candidate.postId}>
                  {index > 0 ? <Hairline /> : null}
                  <PersonRow
                    badge={
                      selected ? { icon: "check", tone: "positive" } : undefined
                    }
                    meta={candidateLine({
                      rating: candidate.person.rating.display,
                      reliabilityScore: candidate.reliability.score,
                      reliabilityLabel: candidate.reliability.label,
                    })}
                    name={candidate.person.displayName}
                    note={candidate.note ?? undefined}
                    photoUrl={candidate.person.avatarUrl}
                    rating={candidate.person.rating.display}
                    trailing={
                      <RowAction
                        accessibilityLabel={
                          selected
                            ? `${candidate.person.displayName} added`
                            : `Invite ${candidate.person.displayName}`
                        }
                        disabled={selected || full}
                        label={selected ? "Added" : "Invite"}
                        onPress={() =>
                          host.setSelectedPlayers((current) => [
                            ...current,
                            candidate.person,
                          ])
                        }
                      />
                    }
                  />
                </View>
              );
            })
          )}
        </LoadingState>
      </Card>

      <Card testID="pickup-roster">
        {[host.host, ...host.selectedPlayers].map((player, index) => (
          <View key={player.id}>
            {index > 0 ? <Hairline /> : null}
            <PersonRow
              meta={
                index === 0
                  ? "Host"
                  : `${player.homeMarket} · Duna Rating ${player.rating.display.toFixed(2)}`
              }
              name={player.displayName}
              photoUrl={player.avatarUrl}
              rating={player.rating.display}
              trailing={
                index > 0 ? (
                  <RowAction
                    accessibilityLabel={`Remove ${player.displayName}`}
                    icon="close"
                    label="Remove"
                    onPress={() =>
                      host.setSelectedPlayers((current) =>
                        current.filter(
                          (candidate) => candidate.id !== player.id,
                        ),
                      )
                    }
                  />
                ) : undefined
              }
            />
          </View>
        ))}
        {host.guestPlayers.map((guest) => {
          const displayName = `${guest.givenName} ${guest.familyName}`;
          return (
            <View key={guest.id}>
              <Hairline />
              <PersonRow
                meta="Guest · claim after the result is reported"
                name={displayName}
                trailing={
                  <RowAction
                    accessibilityLabel={`Remove ${displayName}`}
                    icon="close"
                    label="Remove"
                    onPress={() =>
                      host.setGuestPlayers((current) =>
                        current.filter(
                          (candidate) => candidate.id !== guest.id,
                        ),
                      )
                    }
                  />
                }
              />
            </View>
          );
        })}
        {Array.from({ length: openRows }).map((_, index) => (
          <View key={`open-${index}`}>
            <Hairline />
            <Row
              accessibilityHint={`Add player to place ${index + taken + 1}`}
              icon="user-plus"
              onPress={() => host.setShowPlayerPicker(true)}
              title="Available place"
            />
          </View>
        ))}
      </Card>

      <Card>
        <ChoiceChips
          label="Who can join"
          onChange={host.setGenderPreference}
          options={PICKUP_GENDERS.map((value) => ({
            value,
            label: genderLabel(value),
          }))}
          value={host.genderPreference}
        />
      </Card>
    </>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  head: { flexDirection: "row", alignItems: "center" },
  stack: { flexDirection: "column", alignItems: "flex-start" },
  count: { flexDirection: "row", alignItems: "baseline", flexWrap: "wrap" },
});
