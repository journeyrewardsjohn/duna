/**
 * Connect's data (M-P7), derived from what the shell already loads: the
 * Messages inbox, the player's money wallet, the bookings that need an
 * answer (Home's model) and the signed-in organisation. No new procedures.
 * Pure and unit-tested (`connect-model.test.ts`).
 *
 * Honest by construction: nothing is "waiting" unless the inbox has an
 * unread thread or a booking says it needs the player. A failed or offline
 * inbox is said as such, never shown as "no messages".
 */
import type {
  ConversationSummary,
  MessagingPrincipal,
} from "@duna/messaging-client";
import {
  listTimeLabel,
  threadCounterpart,
  threadPreview,
} from "../messages/messages-model";

export type InboxState =
  | { readonly state: "loading" }
  | {
      readonly state: "ok";
      readonly conversations: readonly ConversationSummary[];
      readonly totalUnread: number;
    }
  | { readonly state: "offline" }
  | { readonly state: "error"; readonly reference: string };

export interface ConnectNeedsYou {
  readonly id: string;
  readonly bookingId?: string;
  readonly title: string;
  readonly when: string;
  readonly meta: string;
}

export interface ConnectInput {
  readonly personName: string;
  readonly me: MessagingPrincipal;
  readonly inbox: InboxState;
  readonly needsYou: readonly ConnectNeedsYou[];
  /** The money wallet's available balance, in minor units. */
  readonly availableMinor?: number;
  readonly currency?: string;
  readonly cardCount: number;
  readonly organizationName?: string;
  readonly preview: boolean;
  readonly now: Date;
}

export interface ConnectLatest {
  readonly conversationId: string;
  readonly title: string;
  readonly preview: string;
  readonly time: string;
  readonly unreadCount: number;
  readonly counterpart?: MessagingPrincipal;
}

export interface ConnectDoor {
  readonly title: string;
  readonly line: string;
  /** VoiceOver's whole sentence for the door. */
  readonly label: string;
}

export interface ConnectModel {
  readonly firstName: string;
  /** Under the title: who and what is waiting, in one line. */
  readonly headline: string;
  readonly unread: number;
  /** The newest unread thread; absent when nothing is unread. */
  readonly latest?: ConnectLatest;
  /** More unread threads than the one shown. */
  readonly moreUnread: number;
  readonly needsYou: readonly ConnectNeedsYou[];
  /** Nothing unread, nothing to answer, and the inbox did load. */
  readonly allClear: boolean;
  readonly doors: {
    readonly messages: ConnectDoor;
    readonly ai: ConnectDoor;
    readonly wallet: ConnectDoor;
    readonly account: ConnectDoor;
  };
}

export function formatMinor(minor: number, currency = "USD"): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
  }).format(minor / 100);
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

function newestFirst(
  left: ConversationSummary,
  right: ConversationSummary,
): number {
  const at = (conversation: ConversationSummary) =>
    Date.parse(conversation.lastMessage?.createdAt ?? conversation.updatedAt);
  return at(right) - at(left);
}

export function buildConnectModel(input: ConnectInput): ConnectModel {
  const firstName =
    input.personName.trim().split(/\s+/)[0] ?? input.personName.trim();
  const inbox = input.inbox.state === "ok" ? input.inbox : null;
  const unreadThreads = (inbox?.conversations ?? [])
    .filter((conversation) => conversation.unreadCount > 0)
    .sort(newestFirst);
  const unread = inbox
    ? Math.max(
        inbox.totalUnread,
        unreadThreads.reduce((sum, thread) => sum + thread.unreadCount, 0),
      )
    : 0;
  const top = unreadThreads[0];
  const latest: ConnectLatest | undefined = top
    ? {
        conversationId: top.id,
        title: top.title,
        preview: threadPreview(top, input.me),
        time: top.lastMessage
          ? listTimeLabel(top.lastMessage.createdAt, input.now)
          : "",
        unreadCount: top.unreadCount,
        counterpart: threadCounterpart(top, input.me),
      }
    : undefined;

  const waiting: string[] = [];
  if (unread > 0) waiting.push(plural(unread, "new message", "new messages"));
  if (input.needsYou.length)
    waiting.push(
      `${plural(input.needsYou.length, "booking needs", "bookings need")} you`,
    );
  const headline = waiting.length
    ? `${firstName} · ${waiting.join(" · ")}`
    : input.inbox.state === "loading"
      ? firstName
      : `${firstName} · nothing waiting`;

  const messagesLine =
    input.inbox.state === "offline"
      ? "Offline · opens your saved threads"
      : input.inbox.state === "error"
        ? "Could not check for new messages"
        : unread > 0
          ? `${unread} unread`
          : "Clubs, coaches and your groups";
  const walletLine =
    input.availableMinor !== undefined
      ? `${formatMinor(input.availableMinor, input.currency)} available`
      : input.cardCount > 0
        ? plural(input.cardCount, "club card", "club cards")
        : "Passes, memberships and credits";
  const accountLine = input.preview
    ? "Sign-in is off in this preview"
    : (input.organizationName ?? "Sign-in and appearance");

  return {
    firstName,
    headline,
    unread,
    ...(latest ? { latest } : {}),
    moreUnread: Math.max(0, unreadThreads.length - 1),
    needsYou: input.needsYou,
    allClear:
      input.inbox.state === "ok" && unread === 0 && !input.needsYou.length,
    doors: {
      messages: {
        title: "Messages",
        line: messagesLine,
        label: `Messages. ${messagesLine}`,
      },
      ai: {
        title: "Ask Duna",
        line: "Games, bookings and clubs",
        label: "Ask Duna. Ask about your games, bookings and clubs",
      },
      wallet: {
        title: "Wallet",
        line: walletLine,
        label: `Wallet. ${walletLine}`,
      },
      account: {
        title: "Account",
        line: accountLine,
        label: `Account. ${accountLine}`,
      },
    },
  };
}
