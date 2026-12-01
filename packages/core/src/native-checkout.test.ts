import { describe, expect, it } from "vitest";
import {
  BILLING_ADDRESS_REQUIRED_MESSAGE,
  isBillingAddressRequiredMessage,
  paymentChargeAddsUp,
  sheetAmountMatchesQuote,
} from "./native-checkout";

describe("the sheet may open only for the quote the buyer saw", () => {
  const quote = { totalMinor: 8_063, currency: "USD" };
  it("matches to the cent and by currency", () => {
    expect(
      sheetAmountMatchesQuote({
        quote,
        sheet: { amountMinor: 8_063, currency: "usd" },
      }),
    ).toBe(true);
  });
  it.each([
    [{ amountMinor: 8_064, currency: "usd" }],
    [{ amountMinor: 8_062, currency: "usd" }],
    [{ amountMinor: 8_063, currency: "eur" }],
    [{ amountMinor: 80.64, currency: "usd" }],
    [{ amountMinor: Number.NaN, currency: "usd" }],
  ])("aborts on any mismatch: %o", (sheet) => {
    expect(sheetAmountMatchesQuote({ quote, sheet })).toBe(false);
  });
  it("accepts the same charge reported in whole units", () => {
    expect(
      sheetAmountMatchesQuote({
        quote,
        sheet: { amountMinor: 80.63, currency: "usd" },
      }),
    ).toBe(true);
  });
});

describe("a charge", () => {
  it("adds up when its lines and tax equal its total", () => {
    const charge = {
      lines: [
        { label: "Membership", amountMinor: 7_500 },
        { label: "Service fee", amountMinor: 563 },
      ],
      taxMinor: 665,
      totalMinor: 8_728,
      currency: "USD",
    };
    expect(paymentChargeAddsUp(charge)).toBe(true);
    expect(paymentChargeAddsUp({ ...charge, totalMinor: 8_727 })).toBe(false);
  });
});

describe("the billing-location answer", () => {
  it("is recognised by the app, and nothing else is", () => {
    expect(
      isBillingAddressRequiredMessage(BILLING_ADDRESS_REQUIRED_MESSAGE),
    ).toBe(true);
    expect(
      isBillingAddressRequiredMessage(
        "That billing postal code was not recognised. Check it and try again.",
      ),
    ).toBe(true);
    expect(isBillingAddressRequiredMessage("Card declined")).toBe(false);
    expect(isBillingAddressRequiredMessage(undefined)).toBe(false);
  });
});
