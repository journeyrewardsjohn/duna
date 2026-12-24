export type OperatorEventPaymentTreatment = "complimentary" | "to-be-paid";

export function operatorEventPaymentTreatment(
  decision: unknown,
): OperatorEventPaymentTreatment | undefined {
  if (!decision || typeof decision !== "object" || Array.isArray(decision)) {
    return undefined;
  }
  const value = (decision as Record<string, unknown>).paymentTreatment;
  return value === "complimentary" || value === "to-be-paid"
    ? value
    : undefined;
}

export function eventCaptainPaymentComplete(input: {
  readonly eligibilityDecision: unknown;
  readonly orderStatus?: string | null;
  readonly registrationStatus: string;
}): boolean {
  if (
    input.orderStatus === "paid" ||
    input.orderStatus === "partially-refunded"
  ) {
    return true;
  }
  const treatment = operatorEventPaymentTreatment(input.eligibilityDecision);
  if (treatment === "complimentary") return true;
  if (treatment === "to-be-paid") return false;
  return (
    input.registrationStatus === "confirmed" ||
    input.registrationStatus === "checked-in"
  );
}

/**
 * How an entry the club let in without a Duna payment is described:
 * "complimentary" (no charge) or "paid-outside" (paid to the club another
 * way). Undefined when Duna took the payment or nothing was decided.
 */
export function eventEntryPaymentNote(input: {
  readonly eligibilityDecision: unknown;
  readonly orderStatus?: string | null;
}): "complimentary" | "paid-outside" | undefined {
  if (
    input.orderStatus === "paid" ||
    input.orderStatus === "partially-refunded"
  ) {
    return undefined;
  }
  if (
    operatorEventPaymentTreatment(input.eligibilityDecision) !== "complimentary"
  )
    return undefined;
  const payment = (input.eligibilityDecision as Record<string, unknown>)
    .payment;
  return payment === "paid-outside" ? "paid-outside" : "complimentary";
}
