"use server";

import { headers } from "next/headers";
import { getServerCaller } from "@/lib/api";

function applicationOrigin(headersValue: Headers): string {
  const protocol = headersValue.get("x-forwarded-proto") ?? "https";
  const host =
    headersValue.get("x-forwarded-host") ??
    headersValue.get("host") ??
    "localhost:3000";
  return `${protocol}://${host}`;
}

export async function startCourtCheckoutAction(input: {
  readonly venueId: string;
  readonly courtId: string;
  readonly subjectPersonId?: string;
  readonly localStartsAt: string;
  readonly durationMinutes: number;
  readonly paymentMode: "full" | "split";
  readonly participants: readonly {
    readonly personId?: string;
    readonly name?: string;
    readonly email?: string;
    readonly phoneE164?: string;
  }[];
  readonly expectedPayNowMinor: number;
  readonly expectedTotalMinor: number;
  readonly policyAccepted: boolean;
  readonly policyFullScrollConfirmed: boolean;
  /** Sharing: the owner agreed to cover unpaid shares, up to the quote's cap. */
  readonly ownerGuarantee?: {
    readonly accepted: true;
    readonly capMinor: number;
  };
  readonly checkoutIntent: "private" | "host";
  readonly idempotencyKey: string;
}) {
  try {
    const incoming = await headers();
    const requestHeaders = new Headers();
    incoming.forEach((value, key) => requestHeaders.set(key, value));
    const origin = applicationOrigin(requestHeaders);
    const intentQuery = input.checkoutIntent === "host" ? "&intent=host" : "";
    const caller = await getServerCaller();
    const result = await caller.player.startCourtCheckout({
      courtId: input.courtId,
      subjectPersonId: input.subjectPersonId,
      localStartsAt: input.localStartsAt,
      durationMinutes: input.durationMinutes,
      paymentMode: input.paymentMode,
      createMatch: input.checkoutIntent === "host",
      participants: [...input.participants],
      // The booker sends each invitation from their own phone or computer:
      // the server makes the invitation and its link and texts no one.
      inviteDelivery: "self",
      expectedPayNowMinor: input.expectedPayNowMinor,
      expectedTotalMinor: input.expectedTotalMinor,
      policyAccepted: input.policyAccepted,
      policyFullScrollConfirmed: input.policyFullScrollConfirmed,
      ...(input.ownerGuarantee ? { ownerGuarantee: input.ownerGuarantee } : {}),
      successUrl: `${origin}/app/venues/${input.venueId}?checkout=success&session_id={CHECKOUT_SESSION_ID}${intentQuery}`,
      cancelUrl: `${origin}/app/venues/${input.venueId}?checkout=cancelled`,
      idempotencyKey: input.idempotencyKey,
    });
    return { ok: true as const, result };
  } catch (error) {
    return {
      ok: false as const,
      error:
        error instanceof Error
          ? error.message
          : "Court checkout could not start.",
    };
  }
}

export async function quoteCourtCheckoutAction(input: {
  readonly courtId: string;
  readonly subjectPersonId?: string;
  readonly localStartsAt: string;
  readonly durationMinutes: number;
  readonly paymentMode: "full" | "split";
  readonly participants: readonly {
    readonly personId?: string;
    readonly name?: string;
    readonly email?: string;
    readonly phoneE164?: string;
  }[];
}) {
  try {
    const caller = await getServerCaller();
    const result = await caller.player.courtCheckoutQuote({
      courtId: input.courtId,
      subjectPersonId: input.subjectPersonId,
      localStartsAt: input.localStartsAt,
      durationMinutes: input.durationMinutes,
      paymentMode: input.paymentMode,
      participants: [...input.participants],
    });
    return { ok: true as const, result };
  } catch (error) {
    return {
      ok: false as const,
      error:
        error instanceof Error
          ? error.message
          : "Duna could not confirm the court price.",
    };
  }
}

export async function loadCourtAvailabilityAction(input: {
  readonly venueId: string;
  readonly date: string;
  readonly durationMinutes: number;
}) {
  try {
    const caller = await getServerCaller();
    const availability = await caller.public.courtAvailability(input);
    return { ok: true as const, availability };
  } catch (error) {
    return {
      ok: false as const,
      error:
        error instanceof Error
          ? error.message
          : "Court availability is unavailable.",
    };
  }
}

export async function createAvailabilityAlertAction(input: {
  readonly venueId: string;
  readonly courtId?: string;
  readonly targetDate: string;
  readonly durationMinutes: number;
}) {
  try {
    const caller = await getServerCaller();
    const result = await caller.player.createAvailabilityAlert({
      venueId: input.venueId,
      courtId: input.courtId,
      targetDate: input.targetDate,
      durationMinutes: input.durationMinutes,
      earliestMinute: 0,
      latestMinute: 1_440,
      channel: "push",
    });
    return { ok: true as const, result };
  } catch (error) {
    return {
      ok: false as const,
      error:
        error instanceof Error
          ? error.message
          : "The priority alert could not be created.",
    };
  }
}

export async function courtCheckoutStatusAction(checkoutSessionId: string) {
  try {
    const caller = await getServerCaller();
    const status = await caller.player.courtCheckoutStatus({
      checkoutSessionId,
    });
    return { ok: true as const, status };
  } catch (error) {
    return {
      ok: false as const,
      error:
        error instanceof Error
          ? error.message
          : "Court checkout status is unavailable.",
    };
  }
}

/** A shared booking's state after checkout: who has paid, and the deadline. */
export async function loadSharedBookingAction(bookingId: string) {
  try {
    const caller = await getServerCaller();
    const booking = await caller.player.sharedBookings.booking({ bookingId });
    return { ok: true as const, booking };
  } catch {
    return { ok: false as const };
  }
}

type OpenMatchSlot = {
  readonly courtId: string;
  readonly localStartsAt: string;
  readonly durationMinutes: number;
  readonly format: "2s" | "3s" | "4s" | "6s";
};

/** What a place in a new open match at this court and time would cost. */
export async function quoteOpenMatchAction(input: OpenMatchSlot) {
  try {
    const caller = await getServerCaller();
    const quote = await caller.player.sharedBookings.quoteOpenMatch(input);
    return { ok: true as const, quote };
  } catch (error) {
    return {
      ok: false as const,
      error:
        error instanceof Error
          ? error.message
          : "Duna could not confirm the price of a place.",
    };
  }
}

/**
 * Create a public match at a club's court where every player, the host
 * included, pays a place. The server refuses if the place price moved.
 */
export async function createOpenMatchAction(
  input: OpenMatchSlot & {
    readonly matchType: "competitive" | "casual";
    readonly ratingMinimum?: number;
    readonly ratingMaximum?: number;
    readonly expectedPlacePriceMinor: number;
    readonly idempotencyKey: string;
  },
) {
  try {
    const caller = await getServerCaller();
    const match = await caller.player.sharedBookings.createOpenMatch(input);
    return { ok: true as const, match };
  } catch (error) {
    return {
      ok: false as const,
      error:
        error instanceof Error
          ? error.message
          : "The match was not created. Nothing was charged.",
    };
  }
}
