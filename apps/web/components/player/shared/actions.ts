"use server";

/**
 * Shared bookings, join requests and open-match courts: the player's own
 * actions, each through its procedure (`player.sharedBookings.*`) with a
 * fresh idempotency key from the control that asked. A refusal comes back
 * in the server's own words (`runAction`); nothing here decides a rule.
 */
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { getServerCaller } from "@/lib/api";
import type { ActionResult } from "../action-result";
import { runAction } from "../server-action";
import type { JoinRequest, SharedBooking } from "./shared-model";

async function origin(): Promise<string> {
  const incoming = await headers();
  const protocol = incoming.get("x-forwarded-proto") ?? "https";
  const host =
    incoming.get("x-forwarded-host") ?? incoming.get("host") ?? "localhost";
  return `${protocol}://${host}`;
}

function refresh() {
  revalidatePath("/app/play");
  revalidatePath("/app/messages");
}

/** Reminds the players who have not paid; answers the booking as it is now. */
export async function nudgeUnpaidAction(input: {
  readonly bookingId: string;
  readonly idempotencyKey: string;
}): Promise<
  ActionResult<{ readonly nudged: number; readonly booking: SharedBooking }>
> {
  return runAction("web.shared.nudge_failed", async () => {
    const caller = await getServerCaller();
    const { nudged } = await caller.player.sharedBookings.nudge(input);
    const booking = await caller.player.sharedBookings.booking({
      bookingId: input.bookingId,
    });
    refresh();
    return { nudged, booking };
  });
}

/** Takes an unpaid player off; their share stays with the owner. */
export async function removeSharedPlayerAction(input: {
  readonly bookingId: string;
  readonly participantId: string;
  readonly idempotencyKey: string;
}): Promise<
  ActionResult<{
    readonly ownerNowCoversMinor: number;
    readonly booking: SharedBooking;
  }>
> {
  return runAction("web.shared.remove_player_failed", async () => {
    const caller = await getServerCaller();
    const { ownerNowCoversMinor } =
      await caller.player.sharedBookings.removePlayer(input);
    const booking = await caller.player.sharedBookings.booking({
      bookingId: input.bookingId,
    });
    refresh();
    return { ownerNowCoversMinor, booking };
  });
}

/** "Pay now" for a balance an automatic charge could not take: hosted checkout. */
export async function payBalanceAction(input: {
  readonly bookingId: string;
  readonly idempotencyKey: string;
}): Promise<
  ActionResult<{ readonly checkoutUrl?: string; readonly amountMinor: number }>
> {
  return runAction("web.shared.pay_balance_failed", async () => {
    const caller = await getServerCaller();
    const base = await origin();
    const result = await caller.player.sharedBookings.payBalance({
      bookingId: input.bookingId,
      paymentSurface: "hosted",
      successUrl: `${base}/app/play?balance=paid`,
      cancelUrl: `${base}/app/play?balance=cancelled`,
      idempotencyKey: input.idempotencyKey,
    });
    refresh();
    return {
      amountMinor: result.amountMinor,
      ...(result.checkoutUrl ? { checkoutUrl: result.checkoutUrl } : {}),
    };
  });
}

/** Approve or decline a request to join; answers the request as it is now. */
export async function voteOnJoinRequestAction(input: {
  readonly requestId: string;
  readonly vote: "approve" | "decline";
  readonly idempotencyKey: string;
}): Promise<ActionResult<JoinRequest>> {
  return runAction("web.shared.vote_failed", async () => {
    const caller = await getServerCaller();
    const request = await caller.player.sharedBookings.voteOnJoinRequest(input);
    refresh();
    return request;
  });
}

/** Ask to join a match outside its Duna Rating range, with one short note. */
export async function requestToJoinAction(input: {
  readonly pickupSessionId: string;
  readonly subjectPersonId?: string;
  readonly note?: string;
  readonly idempotencyKey: string;
}): Promise<ActionResult<{ readonly id: string; readonly status: string }>> {
  return runAction("web.shared.request_to_join_failed", async () => {
    const caller = await getServerCaller();
    const note = input.note?.trim();
    const result = await caller.player.sharedBookings.requestToJoin({
      pickupSessionId: input.pickupSessionId,
      ...(input.subjectPersonId
        ? { subjectPersonId: input.subjectPersonId }
        : {}),
      ...(note ? { note } : {}),
      idempotencyKey: input.idempotencyKey,
    });
    refresh();
    return result;
  });
}

/** The updates the person has now seen. */
export async function markNoticesReadAction(input: {
  readonly noticeIds: readonly string[];
}): Promise<ActionResult<{ readonly ok: true }>> {
  return runAction("web.shared.notices_read_failed", async () => {
    if (input.noticeIds.length === 0) return { ok: true as const };
    const caller = await getServerCaller();
    return caller.player.sharedBookings.markNoticesRead({
      noticeIds: input.noticeIds.slice(0, 100),
    });
  });
}
