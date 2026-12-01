/**
 * Adding a guest by name (M-TOUR): no email or phone is asked. The place is
 * the guest's to claim when the match result is reported.
 */
import { View } from "react-native";
import { Text, useTheme } from "@duna/ui/native";
import { Card } from "../../app/ui";
import { Button } from "../messages/parts";
import { ErrorNote, TextField } from "./parts";
import { SheetBand, SheetFooter, SheetScroll } from "./sheet";
import type { PickupHost } from "./use-pickup-host";

export function PickupGuestEditor({ host }: { readonly host: PickupHost }) {
  const { colors } = useTheme();
  return (
    <View
      style={{ flex: 1, backgroundColor: colors.ground }}
      testID="pickup-guest-editor"
    >
      <SheetScroll
        band={
          <SheetBand
            back={{ to: "Match players", onPress: host.closeGuestEditor }}
            line="Guest player"
            title="Add by name"
          />
        }
      >
        <Text accessibilityRole="header" variant="phone-heading">
          Who is playing?
        </Text>
        <Text tone="text-2" variant="phone-body">
          No email or phone is required. Their place remains private and can be
          claimed when the match result is reported.
        </Text>
        <Card>
          <TextField
            autoCapitalize="words"
            autoComplete="off"
            label="First name"
            onChangeText={host.setGuestGivenName}
            placeholder="First name"
            value={host.guestGivenName}
          />
          <TextField
            autoCapitalize="words"
            autoComplete="off"
            label="Last name"
            onChangeText={host.setGuestFamilyName}
            placeholder="Last name"
            value={host.guestFamilyName}
          />
        </Card>
      </SheetScroll>
      <SheetFooter>
        {host.error ? <ErrorNote message={host.error} /> : null}
        <Button
          label="Add guest player"
          onPress={host.addGuest}
          testID="pickup-guest-add"
        />
      </SheetFooter>
    </View>
  );
}
