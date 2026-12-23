/**
 * The checkout card of a club product (M-TOUR): the price, then each
 * choice the product offers (option, billing, a payment plan, a session,
 * the way to pay), the membership it may need, the notices to agree to, a
 * promo code and the one dark button. The amounts, the choices and when the
 * button is off are the old card's; the purchase is confirmed in the
 * payment sheet as before.
 */
import { StyleSheet, View } from "react-native";
import { variantChoiceGroups } from "@duna/core";
import { Numerals, StatusChip, Text, useTheme } from "@duna/ui/native";
import { Card } from "../../../app/ui";
import { Button } from "../../messages/parts";
import { DunaTextInput } from "../../score/duna-text";
import { RequirementAnchor } from "../../payments/RequirementAnchor";
import { requirementRowLabel } from "../../payments/requirements";
import { productPayButton } from "./club-checkout";
import {
  catalogPrice,
  money,
  occurrenceLabel,
  paymentKindLabel,
  paymentNote,
  priceLabel,
  variantLabel,
  type CatalogItem,
} from "./club-page-model";
import { Choice, GroupLabel } from "./parts";
import type { ClubProduct } from "./use-club-page";

export function PurchaseCard({
  product,
  membershipOffer,
}: {
  readonly product: ClubProduct;
  /** The membership a members-only product adds to the order. */
  readonly membershipOffer?: CatalogItem;
}) {
  const { colors, tokens } = useTheme();
  const { item, facts, eligibility, paymentKind } = product;
  if (!item || !facts) return null;
  const group = { gap: tokens.space["2"] };
  const button = productPayButton({
    facts,
    requirements: product.requirements,
    paymentKind,
    included: Boolean(eligibility?.included),
  });
  /** A required row: its state, and an outline when the button pointed here. */
  const required = (id: string, note?: string) => {
    const requirement = product.requirements.find((entry) => entry.id === id);
    const pointed = product.attention?.id === id && !requirement?.satisfied;
    return {
      note: [requirement ? requirementRowLabel(requirement) : undefined, note]
        .filter(Boolean)
        .join(" · "),
      // The button pointed here: scroll to it, outline it, say what to do.
      pointedAt: pointed ? product.attention?.nonce : undefined,
    };
  };
  const session = required("session");
  const addMembership = required(
    "add-membership",
    membershipOffer
      ? "charged first; this purchase completes when it is paid"
      : "not configured",
  );
  const recording = required(
    "recording",
    "This Meet is configured to record and transcribe. Duna stores the recording, transcript, AI summary, and action items with your session record.",
  );
  const terms = required(
    "membership-terms",
    "This membership renews on the billing schedule shown. You can manage renewal and cancellation from Duna.",
  );
  return (
    <Card testID="club-purchase">
      <View style={[styles.topline, { gap: tokens.space["3"] }]}>
        <View style={styles.flex}>
          <GroupLabel>Your option</GroupLabel>
          <Numerals family="ui" variant="figure-sm" weight={600}>
            {priceLabel(facts.activePrice)}
          </Numerals>
        </View>
        {eligibility?.included ? (
          <StatusChip tone="ok">Included</StatusChip>
        ) : null}
      </View>

      {variantChoiceGroups(item.options, item.variants, facts.variant?.id).map(
        (choices) => (
          <View
            accessibilityLabel={choices.name}
            accessibilityRole="radiogroup"
            key={choices.code}
            style={group}
          >
            <GroupLabel>{choices.name}</GroupLabel>
            {choices.choices.map((choice) => (
              <Choice
                checked={choice.selected}
                disabled={choice.soldOut}
                key={choice.value}
                onPress={() => {
                  if (choice.variant) product.setVariantId(choice.variant.id);
                }}
                title={
                  choice.soldOut
                    ? `${variantLabel(choice.value)} · Sold out`
                    : variantLabel(choice.value)
                }
              />
            ))}
          </View>
        ),
      )}

      {paymentKind === "card" && facts.cardPrices.length > 1 ? (
        <View accessibilityRole="radiogroup" style={group}>
          <GroupLabel>Choose billing</GroupLabel>
          {facts.cardPrices.map((candidate) => {
            const annual = candidate.recurringInterval === "year";
            return (
              <Choice
                amount={priceLabel(candidate)}
                checked={candidate.id === facts.activePrice?.id}
                chip={
                  annual && facts.annualSavings > 0
                    ? `Save ${facts.annualSavings}%`
                    : undefined
                }
                key={candidate.id}
                note={
                  annual
                    ? "Full-year credits and included bookings issued now"
                    : undefined
                }
                onPress={() => product.setPriceId(candidate.id)}
                title={annual ? "Annual prepay" : "Monthly"}
              />
            );
          })}
        </View>
      ) : null}

      {facts.installmentsAvailable ? (
        <View accessibilityRole="radiogroup" style={group}>
          <GroupLabel>Choose how to pay</GroupLabel>
          <Choice
            amount={priceLabel(facts.activePrice)}
            checked={product.paymentOption === "upfront"}
            onPress={() => product.setPaymentOption("upfront")}
            title="Pay upfront"
          />
          <Choice
            amount={`${money(
              facts.installmentAmountMinor,
              facts.activePrice?.currency ?? "USD",
            )} each`}
            checked={product.paymentOption === "installments"}
            note={`Automatic, fixed, and ends after payment ${facts.installmentCount}`}
            onPress={() => product.setPaymentOption("installments")}
            title={`${facts.installmentCount} monthly payments`}
          />
        </View>
      ) : null}

      {facts.fixedSession ? (
        <RequirementAnchor
          message={button.label}
          pointedAt={session.pointedAt}
          style={group}
          testID="requirement-session"
        >
          <GroupLabel>Choose your session</GroupLabel>
          <Text tone="text-2" variant="phone-meta">
            {session.note}
          </Text>
          {item.upcomingOccurrences.map((occurrence) => (
            <Choice
              checked={product.occurrenceId === occurrence.key}
              key={occurrence.key}
              onPress={() => product.setOccurrenceId(occurrence.key)}
              title={occurrenceLabel(occurrence)}
            />
          ))}
          {item.upcomingOccurrences.length === 0 ? (
            <Text tone="text-2" variant="phone-meta">
              No coach-supported sessions are available right now.
            </Text>
          ) : null}
        </RequirementAnchor>
      ) : null}

      {facts.paymentKinds.length > 1 ? (
        <View accessibilityRole="radiogroup" style={group}>
          <GroupLabel>Pay with</GroupLabel>
          {facts.paymentKinds.map((kind) => (
            <Choice
              checked={paymentKind === kind}
              key={kind}
              onPress={() => product.setPaymentKind(kind)}
              title={paymentKindLabel(kind)}
            />
          ))}
        </View>
      ) : null}

      {facts.requiresMembership ? (
        <RequirementAnchor
          message={button.label}
          pointedAt={addMembership.pointedAt}
          testID="requirement-add-membership"
        >
          <Choice
            amount={membershipOffer ? catalogPrice(membershipOffer) : undefined}
            checked={product.addMembership}
            kind="checkbox"
            note={addMembership.note}
            onPress={() => product.setAddMembership(!product.addMembership)}
            title={`Add ${membershipOffer?.title ?? "club membership"}`}
          />
        </RequirementAnchor>
      ) : null}

      {facts.requiresRecordingConsent ? (
        <RequirementAnchor
          message={button.label}
          pointedAt={recording.pointedAt}
          testID="requirement-recording"
        >
          <Choice
            checked={product.recordingConsentAccepted}
            kind="checkbox"
            note={recording.note}
            onPress={() =>
              product.setRecordingConsentAccepted(
                !product.recordingConsentAccepted,
              )
            }
            title="Recording and transcript notice"
          />
        </RequirementAnchor>
      ) : null}

      {paymentKind === "card" ? (
        <View style={{ gap: tokens.space["1"] }}>
          <GroupLabel>Promo code</GroupLabel>
          <DunaTextInput
            accessibilityLabel="Promo code"
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={48}
            onChangeText={(value) => product.setPromoCode(value.toUpperCase())}
            placeholder="Enter code"
            style={[
              styles.input,
              {
                backgroundColor: colors.surface,
                borderColor: colors["border-control"],
                borderRadius: tokens.radius.md,
              },
            ]}
            testID="club-promo-code"
            value={product.promoCode}
          />
        </View>
      ) : null}

      {facts.isMembershipOffer || facts.requiresMembership ? (
        <RequirementAnchor
          message={button.label}
          pointedAt={terms.pointedAt}
          testID="requirement-membership-terms"
        >
          <Choice
            checked={product.membershipTermsAccepted}
            kind="checkbox"
            note={terms.note}
            onPress={() =>
              product.setMembershipTermsAccepted(
                !product.membershipTermsAccepted,
              )
            }
            title="I agree to the membership terms"
          />
        </RequirementAnchor>
      ) : null}

      {button.remaining ? (
        <Text accessibilityLiveRegion="polite" variant="phone-meta">
          {button.remaining}
        </Text>
      ) : null}
      <Button
        busy={product.busy}
        disabled={product.blocked && !product.busy}
        label={button.label}
        onPress={() => void product.buy()}
        testID="club-buy"
      />
      <Text tone="text-2" variant="phone-meta">
        {paymentNote(paymentKind)}
      </Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  topline: { flexDirection: "row", alignItems: "flex-start" },
  input: {
    borderWidth: 1,
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
});
