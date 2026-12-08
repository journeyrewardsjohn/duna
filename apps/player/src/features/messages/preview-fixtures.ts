/**
 * What Messages shows in a preview build (no signed-in account): the shared
 * Duna Messaging demo (the youth-safe event thread with its schedule card,
 * and Duna Support) plus a club thread, a lesson thread, a match group and
 * an open match's own conversation (its context is the match, so the
 * request to join it shows as a card in the thread, after the system
 * message that announced it), so every kind of thread and card can be seen. Times are relative to now so
 * the day separators read as they will for a person. Nothing here is sent
 * anywhere.
 */
import {
  demoConversationDetail,
  demoMessagingInbox,
  type ConversationDetail,
  type ConversationMessage,
  type ConversationSummary,
  type MessagingInbox,
  type MessagingPrincipal,
} from "@duna/messaging-client";
import { demoSharedIds } from "@duna/core/demo/shared-bookings";

/** The conversation of the demo's open match ("Friday doubles"). */
export const PREVIEW_MATCH_CONVERSATION_ID =
  "5b0e8f43-1f1a-4c55-9a0b-2b7d3c1e9a04";

const ids = {
  openMatch: PREVIEW_MATCH_CONVERSATION_ID,
  club: "5b0e8f43-1f1a-4c55-9a0b-2b7d3c1e9a01",
  lesson: "5b0e8f43-1f1a-4c55-9a0b-2b7d3c1e9a02",
  match: "5b0e8f43-1f1a-4c55-9a0b-2b7d3c1e9a03",
  coach: "7c1f9054-2a2b-4d66-8b1c-3c8e4d2f0b11",
  jordan: "7c1f9054-2a2b-4d66-8b1c-3c8e4d2f0b12",
  casey: "7c1f9054-2a2b-4d66-8b1c-3c8e4d2f0b13",
} as const;

const clubOrg: MessagingPrincipal = {
  type: "organization",
  id: "37f7252f-e9c6-4bf9-8286-4d06eb4767ea",
  displayName: "Duna Beach Club",
};
const coach: MessagingPrincipal = {
  type: "user",
  id: ids.coach,
  displayName: "Sam Ortiz",
  isProfessional: true,
};
const jordan: MessagingPrincipal = {
  type: "user",
  id: ids.jordan,
  displayName: "Jordan Lee",
};
const casey: MessagingPrincipal = {
  type: "user",
  id: ids.casey,
  displayName: "Casey Park",
};
const dunaAgent: MessagingPrincipal = {
  type: "agent",
  id: "7c1f9054-2a2b-4d66-8b1c-3c8e4d2f0b14",
  displayName: "Duna",
};

let counter = 0;
function uuid(seed: number): string {
  const tail = String(seed).padStart(12, "0");
  return `9a1d2c3b-4e5f-4a6b-8c7d-${tail}`;
}

function at(now: Date, minutesAgo: number): string {
  return new Date(now.getTime() - minutesAgo * 60_000).toISOString();
}

function message(
  now: Date,
  conversationId: string,
  seq: number,
  sender: MessagingPrincipal,
  minutesAgo: number,
  fields: Partial<ConversationMessage>,
): ConversationMessage {
  counter += 1;
  return {
    id: uuid(counter * 2),
    conversationId,
    clientMessageId: uuid(counter * 2 + 1),
    seq,
    sender,
    kind: "text",
    widgets: [],
    attachments: [],
    status: "published",
    moderationState: "not-required",
    createdAt: at(now, minutesAgo),
    ...fields,
  };
}

function summary(
  conversation: Omit<
    ConversationSummary,
    "announcementOnly" | "muted" | "safety" | "updatedAt"
  > &
    Partial<ConversationSummary>,
): ConversationSummary {
  return {
    announcementOnly: false,
    muted: false,
    safety: {
      minorPresent: false,
      guardianPresent: false,
      screeningRequired: false,
    },
    updatedAt: conversation.lastMessage?.createdAt ?? new Date().toISOString(),
    ...conversation,
  };
}

interface PreviewThread {
  readonly summary: ConversationSummary;
  readonly detail: ConversationDetail;
}

function previewThreads(me: MessagingPrincipal, now: Date): PreviewThread[] {
  counter = 0;
  const clubMessages = [
    message(now, ids.club, 1, me, 60 * 26, {
      body: "Hi! Can I move Saturday's court to the afternoon?",
    }),
    message(now, ids.club, 2, clubOrg, 60 * 25, {
      body: "Court 3 is free from 3 PM. We've held it for you.",
    }),
    message(now, ids.club, 3, clubOrg, 38, {
      kind: "payment-request",
      body: "Here's the balance for the court change.",
      widgets: [
        {
          kind: "payment-request",
          title: "Court 3 · Saturday 3 PM",
          amountMinor: 1800,
          currency: "USD",
          paymentPath: "/app/payments",
          status: "open",
        },
      ],
    }),
  ];
  const lessonMessages = [
    message(now, ids.lesson, 1, coach, 60 * 30, {
      body: "Great session today. Here's the footwork plan we talked about.",
      widgets: [
        {
          kind: "resource-card",
          resourceType: "practice-plan",
          title: "Footwork: split step to first move",
          detail: "Three drills, 20 minutes.",
          action: { label: "Open plan", href: "/app/training" },
        },
      ],
    }),
    message(now, ids.lesson, 2, me, 60 * 29, {
      body: "Thanks Sam! I'll do it before Thursday.",
    }),
  ];
  const matchMessages = [
    message(now, ids.match, 1, jordan, 95, {
      body: "Who's in for doubles tomorrow?",
    }),
    message(now, ids.match, 2, jordan, 94, {
      widgets: [
        {
          kind: "poll",
          id: "time",
          title: "Which time works?",
          options: [
            {
              id: "am",
              label: "8:00 AM",
              voteCount: 2,
              voterNames: ["Jordan", "Casey"],
            },
            {
              id: "pm",
              label: "5:30 PM",
              voteCount: 1,
              voterNames: ["Jordan"],
            },
          ],
          allowMultipleAnswers: true,
          hideVoterNames: false,
          totalVoters: 2,
        },
      ],
    }),
    message(now, ids.match, 3, casey, 12, {
      body: "Morning works for me. I'll bring balls.",
    }),
  ];
  const openMatchMessages = [
    message(now, ids.openMatch, 1, jordan, 60 * 5, {
      body: "Court 2 is held for us. One more and it's locked.",
    }),
    message(now, ids.openMatch, 2, casey, 60 * 4, {
      body: "I asked around at the club. Should fill today.",
    }),
    message(now, ids.openMatch, 3, dunaAgent, 60, {
      kind: "system",
      body: "Leo Marin asked to join. His Duna Rating is outside this match's range, so the host, or two players, can approve.",
    }),
  ];
  const participant = (
    principal: MessagingPrincipal,
    role: "member" | "moderator" | "guardian",
    readSeq: number,
  ) => ({
    principal,
    role,
    canPost: true,
    lastReadSeq: readSeq,
    lastDeliveredSeq: Math.max(readSeq, 3),
  });
  const clubSummary = summary({
    id: ids.club,
    type: "dm",
    title: "Duna Beach Club",
    context: {
      type: "organization",
      id: clubOrg.id,
      label: "Duna Beach Club",
      organizationId: clubOrg.id,
    },
    participants: [clubOrg, me],
    lastMessage: clubMessages.at(-1)!,
    unreadCount: 1,
  });
  const lessonSummary = summary({
    id: ids.lesson,
    type: "group",
    title: "Private lesson with Sam",
    context: {
      type: "lesson",
      id: "lesson-preview",
      label: "Private lesson · Thursdays",
      organizationId: clubOrg.id,
    },
    participants: [coach, clubOrg, me],
    lastMessage: lessonMessages.at(-1)!,
    unreadCount: 0,
  });
  const matchSummary = summary({
    id: ids.match,
    type: "group",
    title: "Saturday doubles",
    participants: [jordan, casey, me],
    lastMessage: matchMessages.at(-1)!,
    unreadCount: 3,
  });
  const openMatchSummary = summary({
    id: ids.openMatch,
    type: "group",
    title: "Friday doubles",
    context: {
      type: "match",
      id: `pickup-${demoSharedIds.match}`,
      label: "Open match · Court 2",
    },
    participants: [jordan, casey, me],
    lastMessage: openMatchMessages.at(-1)!,
    unreadCount: 1,
  });
  return [
    {
      summary: openMatchSummary,
      detail: {
        conversation: openMatchSummary,
        participants: [
          participant(jordan, "member", 3),
          participant(casey, "member", 3),
          participant(me, "member", 2),
        ],
        messages: openMatchMessages,
        permissions: {
          canPost: true,
          canAddParticipants: false,
          canManageConversation: false,
          canBlock: true,
        },
      },
    },
    {
      summary: clubSummary,
      detail: {
        conversation: clubSummary,
        participants: [
          participant(clubOrg, "moderator", 1),
          participant(me, "member", 3),
        ],
        messages: clubMessages,
        permissions: {
          canPost: true,
          canAddParticipants: false,
          canManageConversation: false,
          canBlock: true,
        },
      },
    },
    {
      summary: lessonSummary,
      detail: {
        conversation: lessonSummary,
        participants: [
          participant(coach, "moderator", 2),
          participant(clubOrg, "moderator", 2),
          participant(me, "member", 2),
        ],
        messages: lessonMessages,
        permissions: {
          canPost: true,
          canAddParticipants: false,
          canManageConversation: false,
          canBlock: true,
        },
      },
    },
    {
      summary: matchSummary,
      detail: {
        conversation: matchSummary,
        participants: [
          participant(jordan, "member", 3),
          participant(casey, "member", 3),
          participant(me, "member", 0),
        ],
        messages: matchMessages,
        permissions: {
          canPost: true,
          canAddParticipants: true,
          canManageConversation: false,
          canBlock: true,
        },
      },
    },
  ];
}

/** The shared demo's dates moved to now (it is written for August 2026). */
function shiftDemo<T>(value: T, offsetMs: number): T {
  return JSON.parse(JSON.stringify(value), (key, field: unknown) =>
    (key === "createdAt" || key === "updatedAt") && typeof field === "string"
      ? new Date(Date.parse(field) + offsetMs).toISOString()
      : field,
  ) as T;
}

const DEMO_NOW = Date.parse("2026-08-11T16:20:00.000Z");

export function previewInbox(
  me: MessagingPrincipal,
  now = new Date(),
): MessagingInbox {
  const shared = shiftDemo(
    demoMessagingInbox(me),
    now.getTime() - DEMO_NOW - 3 * 60 * 60_000,
  );
  const extra = previewThreads(me, now).map((thread) => thread.summary);
  const conversations = [...extra, ...shared.conversations];
  return {
    ...shared,
    principal: me,
    conversations,
    totalUnread: conversations.reduce(
      (total, conversation) => total + conversation.unreadCount,
      0,
    ),
    syncedAt: now.toISOString(),
  };
}

export function previewConversation(
  conversationId: string,
  me: MessagingPrincipal,
  now = new Date(),
): ConversationDetail {
  const extra = previewThreads(me, now).find(
    (thread) => thread.summary.id === conversationId,
  );
  if (extra) return extra.detail;
  const detail = shiftDemo(
    demoConversationDetail(conversationId),
    now.getTime() - DEMO_NOW - 3 * 60 * 60_000,
  );
  // The demo's player is "Alex"; in a preview the signed-in person is `me`.
  const demoPlayerId = "fbe95134-0e3f-4f8a-a466-b12e3da4e3f0";
  const swap = (principal: MessagingPrincipal) =>
    principal.type === "user" && principal.id === demoPlayerId ? me : principal;
  return {
    ...detail,
    conversation: {
      ...detail.conversation,
      participants: detail.conversation.participants.map(swap),
    },
    participants: detail.participants.map((entry) => ({
      ...entry,
      principal: swap(entry.principal),
    })),
    messages: detail.messages.map((entry) => ({
      ...entry,
      sender: swap(entry.sender),
    })),
  };
}

export const PREVIEW_COMPOSE_CANDIDATES = [
  {
    principal: {
      type: "user" as const,
      id: coach.id,
      displayName: coach.displayName,
      isProfessional: true,
    },
    isMinor: false,
  },
  {
    principal: {
      type: "user" as const,
      id: jordan.id,
      displayName: jordan.displayName,
    },
    isMinor: false,
  },
  {
    principal: {
      type: "user" as const,
      id: "1dc66d99-ec02-4d10-8845-788ee74c63ac",
      displayName: "Mia Rivera",
    },
    isMinor: true,
  },
];
