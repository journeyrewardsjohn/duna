/**
 * After a match is created (M-TOUR): the flow ends on a receipt the host
 * can act from. It restates the match, what it costs to join and what the
 * court cost, and offers the next thing: invite players and review requests.
 */
import { View } from "react-native";
import { Rise, Text, useTheme } from "@duna/ui/native";
import { shareBooking } from "../../../booking-share";
import { bookingDateTime } from "../../../booking-share-message";
import { BandGlass } from "../../app/BrandBand";
import { Card } from "../../app/ui";
import { Button } from "../messages/parts";
import { DetailLine, Hairline } from "./parts";
import { SheetBand, SheetFooter, SheetScroll } from "./sheet";
import type { PublishedPickup } from "./use-pickup-host";

export function PickupPublished({
  published,
  onDone,
  onOpenHost,
}: {
  readonly published: PublishedPickup;
  readonly onDone: () => void;
  readonly onOpenHost: () => void;
}) {
  const { colors, tokens } = useTheme();
  const { details, receipt } = published;
  const when = bookingDateTime(details);
  const players = details.playerNames?.filter(Boolean).join(", ");
  return (
    <View
      style={{ flex: 1, backgroundColor: colors.ground }}
      testID="pickup-published"
    >
      <SheetScroll
        band={
          <SheetBand
            closeLabel="Done"
            line={`${published.title} is on.`}
            onClose={onDone}
            title="Match booked"
          >
            <BandGlass>
              <Text variant="phone-body">
                Your match is live in Duna. Invite players and review anyone who
                asks to join.
              </Text>
            </BandGlass>
          </SheetBand>
        }
      >
        <Rise>
          <View style={{ gap: tokens.space["3"] }}>
            <Card>
              <Text accessibilityRole="header" variant="phone-heading">
                {details.title}
              </Text>
              <DetailLine label="Date" value={when.date} />
              <DetailLine label="Time" value={when.time} />
              {details.locationName ? (
                <DetailLine label="Location" value={details.locationName} />
              ) : null}
              {details.address ? (
                <DetailLine label="Address" value={details.address} />
              ) : null}
              {details.courtName ? (
                <DetailLine label="Court" value={details.courtName} />
              ) : null}
              {details.organizationName ? (
                <DetailLine
                  label="Organization"
                  value={details.organizationName}
                />
              ) : null}
              {players ? <DetailLine label="Players" value={players} /> : null}
              <Hairline />
              {receipt.map((row) => (
                <DetailLine
                  key={row.label}
                  label={row.label}
                  value={row.value}
                />
              ))}
            </Card>
            <Button
              icon="send"
              kind="quiet"
              label="Share booking"
              onPress={() => void shareBooking(details)}
            />
            <Button kind="quiet" label="Done" onPress={onDone} />
          </View>
        </Rise>
      </SheetScroll>
      <SheetFooter>
        <Button
          icon="user-plus"
          label="Invite players & requests"
          onPress={onOpenHost}
          testID="pickup-open-host"
        />
      </SheetFooter>
    </View>
  );
}
