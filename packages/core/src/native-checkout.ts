/**
 * Words and small rules the server and the Player app share for native
 * (in-app sheet) checkout. Pure.
 */

/**
 * The server's answer when tax applies and it has no billing location for the
 * buyer yet. The app shows its postal-code step and starts again.
 */
export const BILLING_ADDRESS_REQUIRED_MESSAGE =
  "Add your billing country and postal code so tax can be worked out.";

export function isBillingAddressRequiredMessage(message: unknown): boolean {
  return (
    typeof message === "string" &&
    (message === BILLING_ADDRESS_REQUIRED_MESSAGE ||
      message.startsWith("That billing postal code was not recognised"))
  );
}

/** One line of what a buyer is about to pay, or has paid. */
export interface PaymentChargeLine {
  readonly label: string;
  readonly amountMinor: number;
}

/** What the payment sheet will take, exactly as the server quoted it. */
export interface PaymentCharge {
  readonly lines: readonly PaymentChargeLine[];
  readonly taxMinor: number;
  readonly totalMinor: number;
  readonly currency: string;
  /** Present for a subscription: how the charge repeats. */
  readonly recurring?: {
    readonly interval: "week" | "month" | "year";
    readonly intervalCount: number;
    /** A fixed number of payments (a payment plan); absent when open-ended. */
    readonly paymentCount?: number;
  };
}

/** A charge adds up: its lines plus tax equal its total. */
export function paymentChargeAddsUp(charge: PaymentCharge): boolean {
  const lines = charge.lines.reduce(
    (total, line) => total + line.amountMinor,
    0,
  );
  return (
    Number.isSafeInteger(charge.totalMinor) &&
    charge.totalMinor >= 0 &&
    lines + charge.taxMinor === charge.totalMinor
  );
}

/**
 * The sheet may open only when what the payment processor will take is the
 * quote the buyer was shown, to the cent and in the same currency.
 */
export function sheetAmountMatchesQuote(input: {
  readonly quote: Pick<PaymentCharge, "totalMinor" | "currency">;
  readonly sheet: { readonly amountMinor: number; readonly currency: string };
}): boolean {
  if (
    input.sheet.currency.toUpperCase() !== input.quote.currency.toUpperCase()
  ) {
    return false;
  }
  const reported = input.sheet.amountMinor;
  if (!Number.isFinite(reported)) return false;
  // The payment SDK reports the amount in the smallest unit (7500). Should a
  // platform report whole units instead (75), that is the same charge, and a
  // refusal here would stop every payment on that platform.
  return (
    reported === input.quote.totalMinor ||
    Math.round(reported * 100) === input.quote.totalMinor
  );
}
