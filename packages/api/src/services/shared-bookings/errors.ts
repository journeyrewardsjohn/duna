/** A refusal of the shared-bookings domain, with words fit to show. */
export class SharedBookingError extends Error {
  constructor(
    readonly code:
      | "NOT_FOUND"
      | "FORBIDDEN"
      | "SHARED_PAYMENT_NOT_OFFERED"
      | "SHARED_PAYMENT_CONSENT_REQUIRED"
      | "BALANCE_OWED"
      | "PAYMENT_IN_PROGRESS"
      | "PAYMENTS_NOT_READY"
      | "NOT_AVAILABLE"
      | "ALREADY_DECIDED"
      | "INVALID",
    message: string,
  ) {
    super(message);
    this.name = "SharedBookingError";
  }
}
