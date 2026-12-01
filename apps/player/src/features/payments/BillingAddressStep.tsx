/**
 * The one question the native sheet needs when tax applies: where the
 * buyer's card is billed. A flow wraps its "start checkout" call in `run`;
 * when the server answers that it needs a billing location, this asks for
 * country and postal code and starts again with them. The server saves the
 * location with the buyer's payment details, so it is asked once.
 */
import { isBillingAddressRequiredMessage } from "@duna/core";
import { useCallback, useRef, useState, type ReactElement } from "react";
import { Modal, StyleSheet, View } from "react-native";
import { Text, useTheme } from "@duna/ui/native";
import { Button } from "../messages/parts";
import { DunaTextInput } from "../score/duna-text";

export interface BillingAddress {
  readonly country: string;
  readonly postalCode: string;
}

/** The buyer chose not to give a billing location. Nothing was charged. */
export class BillingAddressDeclinedError extends Error {
  constructor() {
    super("Checkout needs your billing postal code. Nothing was charged.");
    this.name = "BillingAddressDeclinedError";
  }
}

export function useBillingAddressStep(): {
  readonly element: ReactElement;
  readonly run: <Result>(
    start: (billingAddress?: BillingAddress) => Promise<Result>,
  ) => Promise<Result>;
} {
  const { colors, tokens } = useTheme();
  const [open, setOpen] = useState<{ readonly message?: string }>();
  const [country, setCountry] = useState("US");
  const [postalCode, setPostalCode] = useState("");
  const answer = useRef<(address: BillingAddress | undefined) => void>(
    undefined,
  );

  const ask = useCallback(
    (message?: string) =>
      new Promise<BillingAddress | undefined>((resolve) => {
        answer.current = resolve;
        setOpen({ message });
      }),
    [],
  );

  const run = useCallback(
    async <Result,>(
      start: (billingAddress?: BillingAddress) => Promise<Result>,
    ): Promise<Result> => {
      let billingAddress: BillingAddress | undefined;
      for (let attempt = 0; ; attempt += 1) {
        try {
          return await start(billingAddress);
        } catch (reason) {
          const message = reason instanceof Error ? reason.message : "";
          if (!isBillingAddressRequiredMessage(message) || attempt >= 3) {
            throw reason;
          }
          billingAddress = await ask(attempt === 0 ? undefined : message);
          if (!billingAddress) throw new BillingAddressDeclinedError();
        }
      }
    },
    [ask],
  );

  const close = (address: BillingAddress | undefined) => {
    setOpen(undefined);
    answer.current?.(address);
    answer.current = undefined;
  };
  const valid =
    /^[A-Za-z]{2}$/.test(country.trim()) && postalCode.trim().length >= 2;
  const input = [
    styles.input,
    {
      backgroundColor: colors.surface,
      borderColor: colors["border-control"],
      borderRadius: tokens.radius.md,
      color: colors.text,
    },
  ];
  const element = (
    <Modal
      animationType="fade"
      onRequestClose={() => close(undefined)}
      transparent
      visible={Boolean(open)}
    >
      <View style={[styles.scrim, { padding: tokens.space["4"] }]}>
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors["surface-raised"],
              borderRadius: tokens.radius.card,
              gap: tokens.space["3"],
              padding: tokens.space["4"],
            },
          ]}
          testID="billing-address"
        >
          <Text variant="phone-heading">Where is your card billed?</Text>
          <Text tone="text-2" variant="phone-body">
            Tax on this purchase depends on your billing location. It is asked
            once and saved with your payment details. Nothing is charged yet.
          </Text>
          {open?.message ? (
            <Text tone="danger" variant="phone-meta">
              {open.message}
            </Text>
          ) : null}
          <DunaTextInput
            accessibilityLabel="Billing country, two letters"
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={2}
            onChangeText={(value) => setCountry(value.toUpperCase())}
            placeholder="Country (two letters)"
            style={input}
            testID="billing-country"
            value={country}
          />
          <DunaTextInput
            accessibilityLabel="Billing postal code"
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={16}
            onChangeText={setPostalCode}
            placeholder="Postal code"
            style={input}
            testID="billing-postal-code"
            textContentType="postalCode"
            value={postalCode}
          />
          <Button
            label={valid ? "Continue" : "Enter your postal code to continue"}
            onPress={() => {
              if (valid) {
                close({
                  country: country.trim().toUpperCase(),
                  postalCode: postalCode.trim(),
                });
              }
            }}
            testID="billing-continue"
          />
          <Button
            kind="quiet"
            label="Not now"
            onPress={() => close(undefined)}
          />
        </View>
      </View>
    </Modal>
  );
  return { element, run };
}

const styles = StyleSheet.create({
  scrim: {
    flex: 1,
    justifyContent: "center",
    backgroundColor: "rgba(14, 26, 34, 0.55)",
  },
  card: { width: "100%", maxWidth: 440, alignSelf: "center" },
  input: {
    borderWidth: 1,
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
});
