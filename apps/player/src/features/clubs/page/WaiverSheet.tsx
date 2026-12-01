/**
 * The waiver a purchase may require (M-TOUR, the Duna Live look): the full
 * document, read to its end, the key sections verified, then the legal name
 * and the one button that signs. The rules are the old sheet's: nothing can
 * be verified before the end of the document is reached, and nothing is
 * signed without the person's own confirmation.
 */
import { Modal, ScrollView, StyleSheet, View } from "react-native";
import { Text, TitleRegion, useTheme } from "@duna/ui/native";
import { useBandGround } from "../../../app/BrandBand";
import { NativeMarkdownContent } from "../../../../markdown-content";
import { Button } from "../../messages/parts";
import { SheetColumn, useSheetInset } from "../../pickup/sheet";
import { Field, Notice } from "../../score/parts";
import { signerRoleLabel } from "./club-page-model";
import { Choice, ClubBand } from "./parts";
import type { ClubWaiver } from "./use-club-page";

function WaiverPage({ waiver }: { readonly waiver: ClubWaiver }) {
  const { colors, tokens } = useTheme();
  const inset = useSheetInset();
  const bandGround = useBandGround();
  const { current, requiredSections } = waiver;
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      onScroll={(event) => {
        const { contentOffset, contentSize, layoutMeasurement } =
          event.nativeEvent;
        if (
          contentSize.height - contentOffset.y - layoutMeasurement.height <
          10
        ) {
          waiver.markScrolled();
        }
      }}
      scrollEventThrottle={16}
      style={styles.fill}
      testID="club-waiver"
    >
      <View style={[styles.overscroll, { backgroundColor: bandGround }]} />
      <ClubBand
        closeLabel="Close waiver"
        line="Required waiver"
        onClose={waiver.close}
        title={current?.title ?? "Waiver"}
      />
      <View
        style={{
          paddingHorizontal: inset,
          paddingTop: tokens.space["4"],
          paddingBottom: tokens.space["8"],
          gap: tokens.space["4"],
        }}
      >
        <Text tone="text-2" variant="phone-body">
          Your purchase is complete. Finish this waiver before the player
          participates. Read the complete document, then verify the key sections
          below.
        </Text>
        <NativeMarkdownContent
          color={colors.text}
          linkColor={colors.action}
          markdown={current?.markdown ?? ""}
        />
        <Text
          accessibilityLiveRegion="polite"
          variant="phone-body"
          weight={600}
        >
          {waiver.scrolled
            ? "Full document reviewed. Verify the key sections to continue."
            : "Scroll to the bottom to continue."}
        </Text>
        {!waiver.verified ? (
          <Choice
            checked={false}
            disabled={!waiver.scrolled}
            kind="checkbox"
            onPress={waiver.verify}
            testID="club-waiver-verify"
            title={
              requiredSections.length
                ? `I verify I read ${requiredSections.map((section) => section.title).join(", ")}.`
                : "I verify I read the full waiver."
            }
          />
        ) : (
          <Notice tone="positive">
            Key sections verified. Add the legal name to sign.
          </Notice>
        )}
        {waiver.verified && current?.requiresSignature ? (
          <Field
            label="Type your full legal name to sign"
            onChange={waiver.setName}
            placeholder="Full legal name"
            testID="club-waiver-name"
            value={waiver.name}
          />
        ) : null}
        {waiver.verified ? (
          <Button
            busy={waiver.busy}
            disabled={!waiver.canSign}
            label="Sign and agree"
            onPress={() => void waiver.sign()}
            testID="club-waiver-sign"
          />
        ) : null}
        {waiver.remainingSignerRoles.map((role) => (
          <Button
            icon="send"
            key={role}
            kind="quiet"
            label={`Send completion link to ${signerRoleLabel(role)}`}
            onPress={() => void waiver.shareCompletion(role)}
          />
        ))}
      </View>
    </ScrollView>
  );
}

export function WaiverSheet({ waiver }: { readonly waiver: ClubWaiver }) {
  const { colors } = useTheme();
  return (
    <Modal
      animationType="slide"
      onRequestClose={waiver.close}
      presentationStyle="pageSheet"
      visible={waiver.visible}
    >
      <TitleRegion name="club-waiver">
        <SheetColumn style={{ backgroundColor: colors.ground }}>
          <WaiverPage waiver={waiver} />
        </SheetColumn>
      </TitleRegion>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  overscroll: {
    position: "absolute",
    top: -600,
    left: 0,
    right: 0,
    height: 600,
  },
});
