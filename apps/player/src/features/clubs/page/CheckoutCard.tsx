/**
 * A club purchase from the button to where it is used (PAY-NATIVE): the
 * billing location tax needs, a review of every line and charge before
 * anything is taken, "Confirming your payment", then a confirmation that
 * ends where the purchase is used, or exactly what happened and that nothing
 * was charged. "Add credits" lives here too: the club's own packs, one tap
 * each, and the balance rolling up to the server's new number.
 */
import type { PaymentCharge } from "@duna/core";
import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { NumberRoll, Numerals, Text, useTheme } from "@duna/ui/native";
import { Card } from "../../../app/ui";
import { Button } from "../../messages/parts";
import { DunaTextInput } from "../../score/duna-text";
import { EverydayPuff } from "../../moments/EverydayPuff";
import { shortfallLine, type NextStep } from "./club-checkout";
import { money } from "./club-page-model";
import { Choice, GroupLabel } from "./parts";
import type { ClubPage, CreditPack } from "./use-club-page";

function recurringLine(charge: PaymentCharge): string | undefined {
  const recurring = charge.recurring;
  if (!recurring) return undefined;
  const every =
    recurring.intervalCount === 1
      ? `every ${recurring.interval}`
      : `every ${recurring.intervalCount} ${recurring.interval}s`;
  return recurring.paymentCount
    ? `${recurring.paymentCount} automatic payments, one ${every}. It ends after the last one.`
    : `Renews ${every} until you cancel.`;
}

function ChargeLines({
  charge,
  totalLabel,
}: {
  readonly charge: PaymentCharge;
  readonly totalLabel: string;
}) {
  const { colors, tokens } = useTheme();
  const row = (label: string, amountMinor: number, strong = false) => (
    <View key={label} style={styles.row}>
      <Text
        style={styles.flex}
        tone={strong ? undefined : "text-2"}
        variant="phone-body"
      >
        {label}
      </Text>
      <Numerals family="ui" variant="figure-sm" weight={strong ? 600 : 500}>
        {money(amountMinor, charge.currency)}
      </Numerals>
    </View>
  );
  const recurring = recurringLine(charge);
  return (
    <View style={{ gap: tokens.space["2"] }}>
      {charge.lines.map((line) => row(line.label, line.amountMinor))}
      {charge.taxMinor > 0 ? row("Tax", charge.taxMinor) : null}
      <View style={{ borderTopColor: colors.line, borderTopWidth: 1 }} />
      {row(totalLabel, charge.totalMinor, true)}
      {recurring ? (
        <Text tone="text-2" variant="phone-meta">
          {recurring}
        </Text>
      ) : null}
    </View>
  );
}

function AddressStep({ page }: { readonly page: ClubPage }) {
  const { colors, tokens } = useTheme();
  const state = page.checkout.state;
  const [country, setCountry] = useState("US");
  const [postalCode, setPostalCode] = useState("");
  if (state.phase !== "address") return null;
  const input = [
    styles.input,
    {
      backgroundColor: colors.surface,
      borderColor: colors["border-control"],
      borderRadius: tokens.radius.md,
    },
  ];
  const valid =
    /^[A-Za-z]{2}$/.test(country.trim()) && postalCode.trim().length >= 2;
  return (
    <Card testID="checkout-address">
      <Text variant="phone-heading">Where is your card billed?</Text>
      <Text tone="text-2" variant="phone-body">
        Tax on this purchase depends on your billing location. It is asked once
        and saved with your payment details.
      </Text>
      {state.message ? (
        <Text tone="danger" variant="phone-meta">
          {state.message}
        </Text>
      ) : null}
      <View style={{ gap: tokens.space["1"] }}>
        <GroupLabel>Country (two letters)</GroupLabel>
        <DunaTextInput
          accessibilityLabel="Billing country, two letters"
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={2}
          onChangeText={(value) => setCountry(value.toUpperCase())}
          style={input}
          testID="checkout-country"
          value={country}
        />
      </View>
      <View style={{ gap: tokens.space["1"] }}>
        <GroupLabel>Postal code</GroupLabel>
        <DunaTextInput
          accessibilityLabel="Billing postal code"
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={16}
          onChangeText={setPostalCode}
          style={input}
          testID="checkout-postal-code"
          textContentType="postalCode"
          value={postalCode}
        />
      </View>
      <Button
        busy={page.product.busy}
        label={valid ? "Continue" : "Enter your postal code to continue"}
        onPress={() => {
          if (valid) {
            page.checkout.submitAddress({
              country: country.trim().toUpperCase(),
              postalCode: postalCode.trim(),
            });
          }
        }}
        testID="checkout-address-continue"
      />
      <Button kind="quiet" label="Not now" onPress={page.checkout.dismiss} />
    </Card>
  );
}

function ReviewStep({ page }: { readonly page: ClubPage }) {
  const { tokens } = useTheme();
  const state = page.checkout.state;
  if (state.phase !== "review") return null;
  const { attempt } = state;
  const { result } = attempt;
  const bundle = result.requiredMembership;
  const cardItem = Boolean(result.paymentSheet && result.charge);
  const total =
    (bundle?.charge?.totalMinor ?? 0) + (result.charge?.totalMinor ?? 0);
  const currency =
    bundle?.charge?.currency ?? result.charge?.currency ?? result.currency;
  return (
    <Card testID="checkout-review">
      <Text variant="phone-heading">Confirm your purchase</Text>
      <Text tone="text-2" variant="phone-body">
        Nothing has been charged yet.
      </Text>
      {bundle?.charge ? (
        <View style={{ gap: tokens.space["2"] }}>
          <GroupLabel>1 · Membership, charged first</GroupLabel>
          <ChargeLines charge={bundle.charge} totalLabel="Charged now" />
        </View>
      ) : bundle?.checkoutUrl ? (
        <View style={{ gap: tokens.space["2"] }}>
          <GroupLabel>1 · Membership, paid first</GroupLabel>
          <Text tone="text-2" variant="phone-body">
            {`${bundle.title} is paid on a secure payment page, which shows its total before you pay.`}
          </Text>
        </View>
      ) : null}
      <View style={{ gap: tokens.space["2"] }}>
        <GroupLabel>
          {bundle
            ? `2 · ${attempt.item.title}, when the membership is paid`
            : attempt.item.title}
        </GroupLabel>
        {result.charge ? (
          <ChargeLines
            charge={result.charge}
            totalLabel={bundle ? "Charged after the membership" : "Charged now"}
          />
        ) : (
          <View style={styles.row}>
            <Text style={styles.flex} tone="text-2" variant="phone-body">
              {attempt.item.title}
            </Text>
            <Numerals family="ui" variant="figure-sm" weight={600}>
              {result.creditsApplied > 0
                ? `${result.creditsApplied} credit${result.creditsApplied === 1 ? "" : "s"}`
                : attempt.priceLabel}
            </Numerals>
          </View>
        )}
      </View>
      {bundle ? (
        <Text tone="text-2" variant="phone-meta">
          {cardItem
            ? `You confirm two payments, one after the other. ${attempt.item.title} is only authorised until the membership is paid; if the membership is not paid, nothing is taken for either.`
            : result.creditsApplied > 0
              ? "Your place and your credits are held now. If the membership is not paid, the credits return to your wallet and nothing is taken."
              : "Your place is held now. If the membership is not paid, it is released and nothing is taken."}
        </Text>
      ) : null}
      <Button
        busy={page.product.busy}
        label={
          total > 0
            ? `Pay ${money(total, currency)}`
            : bundle?.checkoutUrl
              ? "Continue to payment"
              : "Confirm"
        }
        onPress={page.checkout.confirm}
        testID="checkout-confirm"
      />
      <Button
        kind="quiet"
        label="Not now"
        onPress={page.checkout.dismiss}
        testID="checkout-dismiss"
      />
    </Card>
  );
}

function CreditRoll({
  credits,
  orderId,
}: {
  /** The purchase that added them: the puff plays once for it. */
  readonly orderId?: string;
  readonly credits: {
    readonly before: number;
    readonly after: number;
    readonly club: string;
  };
}) {
  const { tokens } = useTheme();
  // Starts on the old balance and rolls to the server's new one. With
  // reduced motion the roll shows the final number at once.
  const [value, setValue] = useState(credits.before);
  useEffect(() => {
    const timer = setTimeout(() => setValue(credits.after), 350);
    return () => clearTimeout(timer);
  }, [credits.after]);
  const added = credits.after - credits.before;
  return (
    <View
      accessibilityLabel={`${credits.club}: ${credits.after} credits, ${added} added`}
      accessible
      style={{ gap: tokens.space["1"] }}
      testID="credit-roll"
    >
      <GroupLabel>{`${credits.club} credits`}</GroupLabel>
      <View style={[styles.balance, { gap: tokens.space["3"] }]}>
        {added > 0 ? <EverydayPuff id={orderId} kind="credits-added" /> : null}
        <NumberRoll
          label="Credits"
          value={value}
          variant="figure-xl"
          weight={600}
        />
        {added > 0 ? (
          <Text tone="positive" variant="phone-heading">
            {`+${added} credit${added === 1 ? "" : "s"}`}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

function AddCreditsStep({ page }: { readonly page: ClubPage }) {
  const { tokens } = useTheme();
  const state = page.checkout.state;
  if (state.phase !== "add-credits") return null;
  const { packs, shortBy, returnTo } = state;
  const packNote = (pack: CreditPack) =>
    [
      pack.memberPrice
        ? `Members pay ${money(pack.memberPrice.amountMinor, pack.memberPrice.currency)}`
        : pack.price.audience === "member"
          ? "Member price"
          : undefined,
      pack.membershipRequired && !packs.isMember
        ? "Needs a membership: both are shown before you pay"
        : undefined,
      pack.summary,
    ]
      .filter(Boolean)
      .join(" · ") || undefined;
  return (
    <Card testID="add-credits">
      <Text variant="phone-heading">Add credits</Text>
      <View style={[styles.balance, { gap: tokens.space["3"] }]}>
        <Numerals family="ui" variant="figure-xl" weight={600}>
          {String(packs.credits)}
        </Numerals>
        <Text tone="text-2" variant="phone-body">
          {`credit${packs.credits === 1 ? "" : "s"} at ${packs.organizationName}`}
        </Text>
      </View>
      {shortBy > 0 ? (
        <Text variant="phone-body">
          {`${shortfallLine(shortBy)}${returnTo ? ` for ${returnTo.title}` : ""}. Choose a pack and you will come straight back.`}
        </Text>
      ) : null}
      {packs.packs.length === 0 ? (
        <Text tone="text-2" variant="phone-body">
          This club does not sell credit packs in the app yet. Ask the club how
          to add credits.
        </Text>
      ) : (
        <View accessibilityRole="radiogroup" style={{ gap: tokens.space["2"] }}>
          {packs.packs.map((pack) => (
            <Choice
              amount={money(pack.price.amountMinor, pack.price.currency)}
              checked={false}
              chip={
                shortBy > 0 && pack.credits >= shortBy ? "Covers it" : undefined
              }
              disabled={page.product.busy}
              key={pack.catalogVariantId}
              note={packNote(pack)}
              onPress={() => page.checkout.buyPack(pack)}
              testID={`credit-pack-${pack.credits}`}
              title={`${pack.credits} credit${pack.credits === 1 ? "" : "s"} · ${pack.title}`}
            />
          ))}
        </View>
      )}
      <Text tone="text-2" variant="phone-meta">
        One tap opens the payment sheet for the price shown. Credits arrive as
        soon as the payment is confirmed.
      </Text>
      <Button
        kind="quiet"
        label={returnTo ? `Back to ${returnTo.title}` : "Not now"}
        onPress={page.checkout.dismiss}
      />
    </Card>
  );
}

export function CheckoutCard({
  page,
  onNext,
}: {
  readonly page: ClubPage;
  /** Next steps that leave the club page (a court, the calendar, a coach). */
  readonly onNext: (step: NextStep) => void;
}) {
  const { colors, tokens } = useTheme();
  const state = page.checkout.state;
  if (state.phase === "idle") return null;
  if (state.phase === "address") return <AddressStep page={page} />;
  if (state.phase === "review") return <ReviewStep page={page} />;
  if (state.phase === "add-credits") return <AddCreditsStep page={page} />;
  if (state.phase === "paying" || state.phase === "confirming") {
    return (
      <Card testID="checkout-confirming">
        <View style={[styles.row, { gap: tokens.space["3"] }]}>
          <ActivityIndicator color={colors.action} />
          <Text style={styles.flex} variant="phone-heading">
            {state.phase === "paying"
              ? "Waiting for the payment sheet"
              : "Confirming your payment"}
          </Text>
        </View>
        <Text tone="text-2" variant="phone-body">
          {state.phase === "paying"
            ? "Confirm in the payment sheet. Closing it charges nothing."
            : "This usually takes a few seconds. Please keep this open."}
        </Text>
      </Card>
    );
  }
  if (state.phase === "done") {
    const { confirmation, attempt, credits } = state;
    const receipt = attempt.result.requiredMembership?.charge
      ? [attempt.result.requiredMembership.charge, attempt.result.charge]
      : [attempt.result.charge];
    return (
      <Card testID="checkout-done">
        <View style={{ alignSelf: "flex-start" }}>
          {/* A booking that is theirs gets its puff here; added credits
              get theirs on the balance below. */}
          {!credits && confirmation.next.kind === "booking" ? (
            <EverydayPuff
              id={attempt.result.orderId}
              kind="booking-confirmed"
            />
          ) : null}
          <Text variant="phone-heading">{confirmation.heading}</Text>
        </View>
        {credits ? (
          <CreditRoll credits={credits} orderId={attempt.result.orderId} />
        ) : null}
        {confirmation.lines.map((line) => (
          <Text key={line} variant="phone-body">
            {line}
          </Text>
        ))}
        {receipt.map((charge, index) =>
          charge ? (
            <ChargeLines charge={charge} key={index} totalLabel="Paid" />
          ) : null,
        )}
        {attempt.result.creditsApplied > 0 ? (
          <Text tone="text-2" variant="phone-meta">
            {`${attempt.result.creditsApplied} credit${attempt.result.creditsApplied === 1 ? "" : "s"} used.`}
          </Text>
        ) : null}
        <Button
          label={confirmation.next.label}
          onPress={() => {
            const step = confirmation.next;
            if (page.checkout.next(step) !== "handled") onNext(step);
          }}
          testID="checkout-next"
        />
        {confirmation.next.kind === "booking" ? (
          <Button
            kind="quiet"
            label="Back to the club"
            onPress={() => page.checkout.next({ kind: "club", label: "" })}
          />
        ) : null}
      </Card>
    );
  }
  if (state.phase !== "not-charged" && state.phase !== "confirming-later") {
    return null;
  }
  return (
    <Card testID={`checkout-${state.phase}`}>
      <Text variant="phone-heading">{state.copy.heading}</Text>
      <Text variant="phone-body">{state.copy.body}</Text>
      {state.reference ? (
        <Text tone="text-3" variant="phone-meta">
          {`Reference ${state.reference}`}
        </Text>
      ) : null}
      <Button
        label={state.phase === "not-charged" ? "Back to the purchase" : "OK"}
        onPress={page.checkout.dismiss}
        testID="checkout-back"
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  balance: { flexDirection: "row", alignItems: "baseline" },
  input: {
    borderWidth: 1,
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
});
