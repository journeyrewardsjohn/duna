/**
 * Where a club's place in a division stands. The registration is the only
 * record of it (docs/product/club-entries.md); this names it for people.
 */
export type PlaceStatus =
  "held" | "entered" | "waitlisted" | "released" | "withdrawn";

export function placeStatus(input: {
  readonly status: string;
  readonly holdExpiresAt: Date | null;
  readonly withdrawnAt: Date | null;
  /** Paid (or nothing was due): the place no longer hangs on the hold. */
  readonly paid: boolean;
  readonly now: Date;
}): PlaceStatus {
  if (input.withdrawnAt || input.status === "refunded") return "withdrawn";
  switch (input.status) {
    case "confirmed":
    case "checked-in":
    case "completed":
      return "entered";
    case "waitlisted":
      return "waitlisted";
    case "pending":
      // Paid, and the host still picks the field (seeding by rating).
      if (input.paid) return "waitlisted";
      return input.holdExpiresAt && input.holdExpiresAt > input.now
        ? "held"
        : "released";
    default:
      return "released";
  }
}

/** Money arrived, whatever was given back since. */
export const isPaidOrder = (status: string): boolean =>
  status === "paid" || status === "partially-refunded" || status === "refunded";
