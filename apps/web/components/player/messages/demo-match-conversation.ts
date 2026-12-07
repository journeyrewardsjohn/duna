/**
 * Demo mode without a database: the demo match's own conversation, so the
 * join request inside a match's thread can be seen and walked. The demo
 * inbox (`@duna/messaging-client`) has no match conversation and the demo
 * requests (`@duna/core/demo/shared-bookings`) name none, so this file adds
 * one conversation to the inbox and points the demo match's requests and
 * notices at it. With a database none of this runs: the server's own
 * `conversationId` and `messageId` are used as sent.
 */
import { isWorkOSAuthKitConfigured } from "@duna/api/workos-environment";
import { demoSharedIds } from "@duna/core/demo/shared-bookings";
import type {
  ConversationDetail,
  ConversationSummary,
  MessagingPrincipal,
} from "@duna/messaging-client";

const id = (suffix: string) =>
  `5d000000-0000-4000-8000-${suffix.padStart(12, "0")}`;

export const demoMatchConversationIds = {
  conversation: id("1"),
  /** The system message that says Leo asked to join. */
  requestMessage: id("12"),
} as const;

const MATCH_TITLE = "Friday doubles";

/** Whether the demo match conversation stands in (no auth, no database). */
export function demoMatchConversationOn(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return !isWorkOSAuthKitConfigured(env) && !env.DATABASE_URL;
}

/**
 * Points the demo match's requests (or its join-request notice) at the demo
 * conversation. Anything that already names a conversation, or belongs to
 * another match, is returned as it came.
 */
export function inDemoMatchConversation<
  T extends {
    readonly pickupSessionId?: string | undefined;
    readonly conversationId?: string | undefined;
  },
>(row: T, env: Readonly<Record<string, string | undefined>> = process.env): T {
  if (
    !demoMatchConversationOn(env) ||
    row.conversationId ||
    row.pickupSessionId !== demoSharedIds.match
  ) {
    return row;
  }
  return {
    ...row,
    conversationId: demoMatchConversationIds.conversation,
    messageId: demoMatchConversationIds.requestMessage,
  };
}

export function demoMatchConversation(
  viewer: MessagingPrincipal,
  now: Date,
): {
  readonly summary: ConversationSummary;
  readonly detail: ConversationDetail;
} {
  const conversationId = demoMatchConversationIds.conversation;
  const maya: MessagingPrincipal = {
    type: "user",
    id: id("21"),
    displayName: "Maya Reyes",
  };
  const jonah: MessagingPrincipal = {
    type: "user",
    id: id("22"),
    displayName: "Jonah Kim",
  };
  const duna: MessagingPrincipal = {
    type: "agent",
    id: "duna-match-updates",
    displayName: "Duna",
  };
  const at = (minutesAgo: number) =>
    new Date(now.getTime() - minutesAgo * 60_000).toISOString();
  const message = (
    seq: number,
    key: string,
    sender: MessagingPrincipal,
    kind: "text" | "system",
    body: string,
    minutesAgo: number,
  ) => ({
    id: key,
    conversationId,
    clientMessageId: id(`3${seq}`),
    seq,
    sender,
    kind,
    body,
    widgets: [],
    attachments: [],
    status: "published" as const,
    moderationState: "not-required" as const,
    createdAt: at(minutesAgo),
  });
  const messages = [
    message(
      1,
      id("11"),
      maya,
      "text",
      "Court 2 is held for us. One more and it is locked in.",
      95,
    ),
    message(
      2,
      demoMatchConversationIds.requestMessage,
      duna,
      "system",
      "Leo Marin asked to join. Their Duna Rating is outside this match’s range, so the owner, or two players, decide.",
      60,
    ),
    message(3, id("13"), jonah, "text", "I played with Leo in August.", 40),
  ];
  const summary: ConversationSummary = {
    id: conversationId,
    type: "group",
    title: MATCH_TITLE,
    context: {
      type: "match",
      id: `pickup-${demoSharedIds.match}`,
      label: MATCH_TITLE,
    },
    participants: [viewer, maya, jonah],
    lastMessage: messages[messages.length - 1]!,
    unreadCount: 0,
    announcementOnly: false,
    muted: false,
    safety: {
      minorPresent: false,
      guardianPresent: false,
      screeningRequired: false,
    },
    updatedAt: at(40),
  };
  const member = (principal: MessagingPrincipal) => ({
    principal,
    role: "member" as const,
    canPost: true,
    lastReadSeq: 3,
    lastDeliveredSeq: 3,
  });
  return {
    summary,
    detail: {
      conversation: summary,
      participants: [member(viewer), member(maya), member(jonah)],
      messages,
      permissions: {
        canPost: false,
        canAddParticipants: false,
        canManageConversation: false,
        canBlock: false,
        reason: "This is a sample conversation, so nothing can be sent.",
      },
    },
  };
}
