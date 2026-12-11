"use server";

/**
 * The partner board's writes: post (or update) "looking for a partner",
 * take a post down, team up with someone's post, ask to team up (outside a
 * Duna Rating range, or an adult with a junior), and approve, decline or
 * withdraw a request. A guardian acts for their junior with
 * `subjectPersonId`. Each one runs after a confirmation in the page.
 */
import { headers } from "next/headers";
import type { ActionResult } from "@/components/player/action-result";
import type {
  PartnerPostJoin,
  PartnerRequestStatus,
} from "@/components/player/api-types";
import { runAction } from "@/components/player/server-action";
import { getServerCaller } from "@/lib/api";

function applicationOrigin(headersValue: Headers): string {
  const protocol = headersValue.get("x-forwarded-proto") ?? "https";
  const host =
    headersValue.get("x-forwarded-host") ??
    headersValue.get("host") ??
    "localhost:3000";
  return `${protocol}://${host}`;
}

export async function postForPartnerAction(input: {
  readonly divisionId: string;
  readonly subjectPersonId?: string;
  readonly ratingMinimum?: number;
  readonly ratingMaximum?: number;
  readonly note?: string;
  readonly idempotencyKey: string;
}): Promise<
  ActionResult<{ readonly id: string; readonly kind: "team" | "player" }>
> {
  return runAction("web.partner_board.post_failed", async () => {
    const caller = await getServerCaller();
    return caller.player.postForPartner(input);
  });
}

export async function closePartnerPostAction(input: {
  readonly postId: string;
  readonly idempotencyKey: string;
}): Promise<ActionResult<{ readonly closed: boolean }>> {
  return runAction("web.partner_board.close_failed", async () => {
    const caller = await getServerCaller();
    return caller.player.closePartnerPost(input);
  });
}

export async function joinPartnerPostAction(input: {
  readonly postId: string;
  readonly subjectPersonId?: string;
  readonly idempotencyKey: string;
}): Promise<ActionResult<PartnerPostJoin>> {
  return runAction("web.partner_board.join_failed", async () => {
    const origin = applicationOrigin(new Headers(await headers()));
    const caller = await getServerCaller();
    return caller.player.joinPartnerPost({
      postId: input.postId,
      ...(input.subjectPersonId
        ? { subjectPersonId: input.subjectPersonId }
        : {}),
      confirmed: true,
      applicationOrigin: origin,
      idempotencyKey: input.idempotencyKey,
    });
  });
}

export async function requestPartnerPostAction(input: {
  readonly postId: string;
  readonly subjectPersonId?: string;
  readonly note?: string;
  readonly idempotencyKey: string;
}): Promise<
  ActionResult<{ readonly id: string; readonly status: PartnerRequestStatus }>
> {
  return runAction("web.partner_board.request_failed", async () => {
    const caller = await getServerCaller();
    return caller.player.requestPartnerPost(input);
  });
}

export async function decidePartnerRequestAction(input: {
  readonly requestId: string;
  readonly approve: boolean;
  readonly idempotencyKey: string;
}): Promise<ActionResult<{ readonly status: PartnerRequestStatus }>> {
  return runAction("web.partner_board.decide_failed", async () => {
    const caller = await getServerCaller();
    return caller.player.decidePartnerRequest({ ...input, confirmed: true });
  });
}

export async function withdrawPartnerRequestAction(input: {
  readonly requestId: string;
  readonly idempotencyKey: string;
}): Promise<ActionResult<{ readonly withdrawn: boolean }>> {
  return runAction("web.partner_board.withdraw_failed", async () => {
    const caller = await getServerCaller();
    return caller.player.withdrawPartnerRequest(input);
  });
}
