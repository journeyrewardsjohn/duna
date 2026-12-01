"use server";

/**
 * What a person can do from Messages (`/app/messages`): send into a
 * conversation (or ask Duna Support), answer a card in a message, start a
 * conversation, open Duna Support, write to a club, and stop messages from
 * someone. Each one answers with an `ActionResult` and never throws to the
 * client. The `…Form` twins are the same actions for a form posted without
 * script: they redirect to the conversation, or back with a reference.
 *
 * A message's text is passed to the API and nowhere else: it is never
 * logged, reported or put in an address.
 */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionResult } from "@/components/player/action-result";
import { runAction } from "@/components/player/server-action";
import { getServerCaller } from "@/lib/api";

const MESSAGES = "/app/messages";

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

/** Where a posted form lands when its action was refused or failed. */
function failedHref(base: string, result: { readonly reference?: string }) {
  const separator = base.includes("?") ? "&" : "?";
  return `${base}${separator}failed=${encodeURIComponent(result.reference ?? "refused")}`;
}

export async function sendMessageAction(input: {
  readonly conversationId: string;
  readonly body: string;
  /** The idempotency key of this send: the same on a retry. */
  readonly clientMessageId: string;
  /** Duna Support answers in the same conversation, under this key. */
  readonly responseClientMessageId?: string;
  readonly support: boolean;
}): Promise<ActionResult<{ readonly conversationId: string }>> {
  const result = await runAction("web.messages.send_failed", async () => {
    const caller = await getServerCaller();
    if (input.support) {
      await caller.messaging.askDuna({
        conversationId: input.conversationId,
        question: input.body,
        clientMessageId: input.clientMessageId,
        responseClientMessageId:
          input.responseClientMessageId ?? crypto.randomUUID(),
      });
    } else {
      await caller.messaging.send({
        asPrincipal: "user",
        message: {
          conversationId: input.conversationId,
          clientMessageId: input.clientMessageId,
          kind: "text",
          body: input.body,
          widgets: [],
          attachmentUploadIds: [],
        },
      });
    }
    return { conversationId: input.conversationId };
  });
  if (result.ok) revalidatePath(MESSAGES);
  return result;
}

export async function sendMessageForm(formData: FormData): Promise<void> {
  const conversationId = text(formData, "conversationId");
  const thread = `${MESSAGES}?thread=${encodeURIComponent(conversationId)}`;
  const responseClientMessageId = text(formData, "responseClientMessageId");
  const result = await sendMessageAction({
    conversationId,
    body: text(formData, "body"),
    clientMessageId: text(formData, "clientMessageId"),
    ...(responseClientMessageId ? { responseClientMessageId } : {}),
    support: formData.get("support") === "true",
  });
  redirect(result.ok ? thread : failedHref(thread, result));
}

type MessageActionType = "acknowledge" | "quick-action" | "poll-vote";

function messageActionType(value: string): MessageActionType | null {
  return value === "acknowledge" ||
    value === "quick-action" ||
    value === "poll-vote"
    ? value
    : null;
}

/** "Got it", a quick reply or a poll vote on a card inside a message. */
export async function recordMessageAction(input: {
  readonly messageId: string;
  readonly actionId: string;
  readonly actionType: MessageActionType;
}): Promise<ActionResult<{ readonly message: string }>> {
  const result = await runAction(
    "web.messages.card_action_failed",
    async () => {
      const caller = await getServerCaller();
      const answer = await caller.messaging.act({
        messageId: input.messageId,
        actionId: input.actionId,
        actionType: input.actionType,
      });
      return { message: answer.message };
    },
  );
  if (result.ok) revalidatePath(MESSAGES);
  return result;
}

export async function recordMessageActionForm(
  formData: FormData,
): Promise<void> {
  const conversationId = text(formData, "conversationId");
  const thread = conversationId
    ? `${MESSAGES}?thread=${encodeURIComponent(conversationId)}`
    : MESSAGES;
  const actionType = messageActionType(text(formData, "actionType"));
  if (!actionType) redirect(failedHref(thread, {}));
  const result = await recordMessageAction({
    messageId: text(formData, "messageId"),
    actionId: text(formData, "actionId"),
    actionType,
  });
  redirect(result.ok ? thread : failedHref(thread, result));
}

/** Opens the person's Duna Support conversation, creating it the first time. */
export async function openSupportAction(): Promise<
  ActionResult<{ readonly conversationId: string }>
> {
  const result = await runAction("web.messages.support_failed", async () => {
    const caller = await getServerCaller();
    const created = await caller.messaging.create({
      asPrincipal: "user",
      conversation: {
        type: "support",
        title: "Duna Support",
        recipientPersonIds: [],
        announcementOnly: false,
        followerBroadcast: false,
      },
    });
    return { conversationId: created.id };
  });
  if (result.ok) revalidatePath(MESSAGES);
  return result;
}

export async function openSupportForm(): Promise<void> {
  const result = await openSupportAction();
  redirect(
    result.ok
      ? `${MESSAGES}?thread=${encodeURIComponent(result.value.conversationId)}`
      : failedHref(MESSAGES, result),
  );
}

export async function createConversationAction(input: {
  readonly title: string;
  readonly body: string;
  readonly recipientPersonIds: readonly string[];
  /** A Pro's message to everyone who follows them. */
  readonly followerBroadcast: boolean;
  readonly clientMessageId: string;
}): Promise<ActionResult<{ readonly conversationId: string }>> {
  const result = await runAction("web.messages.create_failed", async () => {
    const caller = await getServerCaller();
    const created = await caller.messaging.create({
      asPrincipal: "user",
      conversation: {
        type: input.followerBroadcast
          ? "broadcast"
          : input.recipientPersonIds.length === 1
            ? "dm"
            : "group",
        title: input.title,
        recipientPersonIds: input.followerBroadcast
          ? []
          : [...input.recipientPersonIds],
        announcementOnly: input.followerBroadcast,
        followerBroadcast: input.followerBroadcast,
        initialMessage: input.body,
        clientMessageId: input.clientMessageId,
      },
    });
    return { conversationId: created.id };
  });
  if (result.ok) revalidatePath(MESSAGES);
  return result;
}

export async function createConversationForm(
  formData: FormData,
): Promise<void> {
  const result = await createConversationAction({
    title: text(formData, "title"),
    body: text(formData, "body"),
    recipientPersonIds: formData
      .getAll("recipientPersonId")
      .filter((value): value is string => typeof value === "string"),
    followerBroadcast: formData.get("followerBroadcast") === "true",
    clientMessageId: text(formData, "clientMessageId"),
  });
  redirect(
    result.ok
      ? `${MESSAGES}?thread=${encodeURIComponent(result.value.conversationId)}`
      : failedHref(`${MESSAGES}?compose=new`, result),
  );
}

/** A first message to a club, from its public contact page. */
export async function contactClubAction(input: {
  readonly club: string;
  readonly body: string;
  readonly clientMessageId: string;
}): Promise<ActionResult<{ readonly conversationId: string }>> {
  const result = await runAction(
    "web.messages.contact_club_failed",
    async () => {
      const caller = await getServerCaller();
      const created = await caller.messaging.contactClub({
        club: input.club,
        body: input.body,
        clientMessageId: input.clientMessageId,
      });
      return { conversationId: created.id };
    },
  );
  if (result.ok) revalidatePath(MESSAGES);
  return result;
}

export async function contactClubForm(formData: FormData): Promise<void> {
  const club = text(formData, "club");
  const result = await contactClubAction({
    club,
    body: text(formData, "body"),
    clientMessageId: text(formData, "clientMessageId"),
  });
  redirect(
    result.ok
      ? `${MESSAGES}?thread=${encodeURIComponent(result.value.conversationId)}`
      : failedHref(`${MESSAGES}?club=${encodeURIComponent(club)}`, result),
  );
}

/** Stops future messages from a person or a club. */
export async function blockPrincipalAction(input: {
  readonly principalType: "user" | "organization";
  readonly principalId: string;
}): Promise<ActionResult<{ readonly blocked: true }>> {
  const result = await runAction("web.messages.block_failed", async () => {
    const caller = await getServerCaller();
    await caller.messaging.block({
      blockedPrincipalType: input.principalType,
      blockedPrincipalId: input.principalId,
      blocked: true,
      reason: "Member stopped future messages from this conversation.",
    });
    return { blocked: true as const };
  });
  if (result.ok) revalidatePath(MESSAGES);
  return result;
}

export async function blockPrincipalForm(formData: FormData): Promise<void> {
  const principalType = text(formData, "principalType");
  const conversationId = text(formData, "conversationId");
  const thread = conversationId
    ? `${MESSAGES}?thread=${encodeURIComponent(conversationId)}`
    : MESSAGES;
  if (principalType !== "user" && principalType !== "organization") {
    redirect(failedHref(thread, {}));
  }
  const result = await blockPrincipalAction({
    principalType,
    principalId: text(formData, "principalId"),
  });
  redirect(result.ok ? MESSAGES : failedHref(thread, result));
}
