import type {
  ConversationDetail,
  ConversationMessage,
  ConversationParticipant,
  ConversationSummary,
  MessagingPrincipal,
} from "@duna/messaging-client";
import { describe, expect, it } from "vitest";
import {
  admitAttachments,
  attachmentKind,
  audienceSentence,
  buildThreadItems,
  matchOfConversation,
  placeJoinRequests,
  calendarDaysBetween,
  dayLabel,
  deliveryLabel,
  deliveryState,
  filterThreads,
  localFromOutbox,
  messagePreview,
  pairedResponseId,
  reportableMessage,
  routesThroughConcierge,
  sortThreads,
  threadAudience,
  threadCounterpart,
  threadKind,
  threadPreview,
  type ChosenAttachment,
  type ThreadItem,
} from "./messages-model";
import {
  PREVIEW_MATCH_CONVERSATION_ID,
  previewConversation,
  previewInbox,
} from "./preview-fixtures";

const me: MessagingPrincipal = {
  type: "user",
  id: "me",
  displayName: "Alex Morgan",
};
const club: MessagingPrincipal = {
  type: "organization",
  id: "club",
  displayName: "Duna Beach Club",
};
const jordan: MessagingPrincipal = {
  type: "user",
  id: "jordan",
  displayName: "Jordan Lee",
};
const casey: MessagingPrincipal = {
  type: "user",
  id: "casey",
  displayName: "Casey Park",
};

let seq = 0;
function message(
  sender: MessagingPrincipal,
  createdAt: string,
  fields: Partial<ConversationMessage> = {},
): ConversationMessage {
  seq += 1;
  return {
    id: `00000000-0000-4000-8000-${String(seq).padStart(12, "0")}`,
    conversationId: "c",
    clientMessageId: `10000000-0000-4000-8000-${String(seq).padStart(12, "0")}`,
    seq,
    sender,
    kind: "text",
    body: `message ${seq}`,
    widgets: [],
    attachments: [],
    status: "published",
    moderationState: "not-required",
    createdAt,
    ...fields,
  };
}

function summary(fields: Partial<ConversationSummary>): ConversationSummary {
  return {
    id: "c",
    type: "dm",
    title: "Thread",
    participants: [me, jordan],
    unreadCount: 0,
    announcementOnly: false,
    muted: false,
    safety: {
      minorPresent: false,
      guardianPresent: false,
      screeningRequired: false,
    },
    updatedAt: "2026-11-28T10:00:00.000Z",
    ...fields,
  };
}

function participant(
  principal: MessagingPrincipal,
  read: number,
  delivered = read,
  role: ConversationParticipant["role"] = "member",
): ConversationParticipant {
  return {
    principal,
    role,
    canPost: true,
    lastReadSeq: read,
    lastDeliveredSeq: delivered,
  };
}

describe("threadKind", () => {
  it("reads the Concierge kinds from the context, then the type", () => {
    expect(threadKind(summary({ type: "support" }))).toBe("duna");
    expect(
      threadKind(
        summary({ context: { type: "lesson", id: "l", label: "Lesson" } }),
      ),
    ).toBe("lesson");
    expect(
      threadKind(
        summary({ context: { type: "division", id: "d", label: "Open" } }),
      ),
    ).toBe("tournament");
    expect(
      threadKind(
        summary({ context: { type: "rental", id: "r", label: "Court 3" } }),
      ),
    ).toBe("club");
    expect(threadKind(summary({ type: "league" }))).toBe("league");
    expect(threadKind(summary({ participants: [club, me] }))).toBe("club");
    expect(
      threadKind(summary({ type: "group", participants: [me, jordan, casey] })),
    ).toBe("people");
  });
});

describe("routesThroughConcierge", () => {
  it("sends to clubs through the Concierge, member chats and support directly", () => {
    expect(routesThroughConcierge(summary({ participants: [club, me] }))).toBe(
      true,
    );
    expect(
      routesThroughConcierge(
        summary({
          type: "event",
          context: { type: "event", id: "e", label: "Open" },
        }),
      ),
    ).toBe(true);
    expect(
      routesThroughConcierge(summary({ participants: [me, jordan] })),
    ).toBe(false);
    expect(routesThroughConcierge(summary({ type: "support" }))).toBe(false);
  });
});

describe("thread list lines", () => {
  it("shows the club for a club thread and the other person for a chat", () => {
    expect(
      threadCounterpart(summary({ participants: [me, jordan, club] }), me),
    ).toEqual(club);
    expect(
      threadCounterpart(summary({ participants: [me, jordan] }), me),
    ).toEqual(jordan);
    // A lesson is with its coach, not the club.
    const coach = { ...jordan, isProfessional: true };
    expect(
      threadCounterpart(
        summary({
          participants: [club, coach, me],
          context: { type: "lesson", id: "l", label: "Lesson" },
        }),
        me,
      ),
    ).toEqual(coach);
  });

  it("prefixes your own last line and a group member's first name", () => {
    const mine = message(me, "2026-11-28T10:00:00.000Z", { body: "On my way" });
    expect(threadPreview(summary({ lastMessage: mine }), me)).toBe(
      "You: On my way",
    );
    const theirs = message(jordan, "2026-11-28T10:00:00.000Z", {
      body: "Court 2",
    });
    expect(
      threadPreview(
        summary({
          type: "group",
          participants: [me, jordan, casey],
          lastMessage: theirs,
        }),
        me,
      ),
    ).toBe("Jordan: Court 2");
    expect(threadPreview(summary({ lastMessage: theirs }), me)).toBe("Court 2");
    expect(threadPreview(summary({}), me)).toBe("No messages yet");
  });

  it("says what a card or a file is when there are no words", () => {
    expect(
      messagePreview(
        message(club, "2026-11-28T10:00:00.000Z", {
          body: undefined,
          widgets: [
            {
              kind: "schedule-change",
              title: "Check-in moved",
              startsAt: "2026-11-29T08:00:00.000Z",
              acknowledgementRequired: true,
            },
          ],
        }),
      ),
    ).toBe("Schedule update: Check-in moved");
    expect(
      messagePreview(
        message(jordan, "2026-11-28T10:00:00.000Z", {
          body: undefined,
          attachments: [
            {
              id: "00000000-0000-4000-8000-0000000000aa",
              kind: "image",
              mediaType: "image/jpeg",
              fileName: "a.jpg",
              byteSize: 10,
              safetyStatus: "safe",
            },
          ],
        }),
      ),
    ).toBe("Photo");
    expect(
      messagePreview(
        message(jordan, "2026-11-28T10:00:00.000Z", { status: "removed" }),
      ),
    ).toBe("Message removed");
  });

  it("searches titles, people, contexts and kinds", () => {
    const threads = [
      summary({
        id: "a",
        title: "Saturday doubles",
        participants: [me, jordan],
      }),
      summary({
        id: "b",
        title: "Golden Hour Open",
        type: "event",
        participants: [club, me],
        context: { type: "event", id: "e", label: "Golden Hour Open" },
      }),
    ];
    expect(filterThreads(threads, "jordan").map((t) => t.id)).toEqual(["a"]);
    expect(filterThreads(threads, "event").map((t) => t.id)).toEqual(["b"]);
    expect(filterThreads(threads, "  ").length).toBe(2);
  });

  it("sorts newest first with Duna Support last", () => {
    const sorted = sortThreads([
      summary({
        id: "support",
        type: "support",
        updatedAt: "2026-11-28T12:00:00.000Z",
      }),
      summary({ id: "old", updatedAt: "2026-11-20T12:00:00.000Z" }),
      summary({ id: "new", updatedAt: "2026-11-28T11:00:00.000Z" }),
    ]);
    expect(sorted.map((t) => t.id)).toEqual(["new", "old", "support"]);
  });
});

describe("days", () => {
  const now = new Date(2026, 10, 28, 15, 0);
  it("labels today, yesterday and older days", () => {
    expect(dayLabel(new Date(2026, 10, 28, 8, 0).toISOString(), now)).toBe(
      "Today",
    );
    expect(dayLabel(new Date(2026, 10, 27, 23, 0).toISOString(), now)).toBe(
      "Yesterday",
    );
    expect(dayLabel(new Date(2026, 10, 24, 9, 0).toISOString(), now)).toMatch(
      /Tuesday/,
    );
    expect(calendarDaysBetween(new Date(2026, 10, 27, 23, 59), now)).toBe(1);
  });
});

describe("buildThreadItems", () => {
  const now = new Date(2026, 10, 28, 15, 0);
  const at = (day: number, hour: number, minute: number) =>
    new Date(2026, 10, day, hour, minute).toISOString();

  it("puts a day separator before each day and groups runs by sender", () => {
    const messages = [
      message(jordan, at(27, 9, 0)),
      message(jordan, at(28, 9, 0)),
      message(jordan, at(28, 9, 2)),
      message(me, at(28, 9, 3)),
      message(jordan, at(28, 9, 20)),
    ];
    const items = buildThreadItems(
      messages,
      [],
      [participant(jordan, 0)],
      me,
      now,
    );
    expect(items.map((item) => item.type)).toEqual([
      "day",
      "message",
      "day",
      "message",
      "message",
      "message",
      "message",
    ]);
    const [, first, , second, third, mine, later] = items;
    expect(first).toMatchObject({ firstInRun: true, lastInRun: true });
    expect(second).toMatchObject({ firstInRun: true, lastInRun: false });
    expect(third).toMatchObject({ firstInRun: false, lastInRun: true });
    expect(mine).toMatchObject({ mine: true, firstInRun: true });
    // More than five minutes later starts a new run.
    expect(later).toMatchObject({ firstInRun: true });
  });

  it("adds unsent messages after the stored ones, never twice", () => {
    const stored = message(me, at(28, 9, 0));
    const items = buildThreadItems(
      [stored],
      [
        {
          clientMessageId: stored.clientMessageId,
          conversationId: "c",
          body: "dupe",
          attachments: [],
          state: "sending",
          createdAt: at(28, 9, 0),
        },
        {
          clientMessageId: "pending",
          conversationId: "c",
          body: "new",
          attachments: [],
          state: "queued",
          createdAt: at(28, 9, 1),
        },
      ],
      [],
      me,
      now,
    );
    expect(items.filter((item) => item.type === "local")).toHaveLength(1);
    expect(items.at(-1)).toMatchObject({ type: "local", key: "local:pending" });
  });
});

describe("delivery", () => {
  const mine = message(me, "2026-11-28T10:00:00.000Z");
  it("is read, delivered or sent from the others' cursors", () => {
    expect(
      deliveryState(
        mine,
        [participant(me, mine.seq), participant(jordan, mine.seq)],
        me,
      ),
    ).toEqual({ kind: "read", readers: ["Jordan"] });
    expect(deliveryState(mine, [participant(jordan, 0, mine.seq)], me)).toEqual(
      { kind: "delivered" },
    );
    expect(deliveryState(mine, [participant(jordan, 0, 0)], me)).toEqual({
      kind: "sent",
    });
  });

  it("shows screening and held states", () => {
    expect(deliveryState({ ...mine, status: "screening" }, [], me).kind).toBe(
      "screening",
    );
    expect(deliveryState({ ...mine, status: "held" }, [], me).kind).toBe(
      "held",
    );
  });

  it("words each state", () => {
    expect(deliveryLabel({ kind: "read", readers: ["Jordan"] }, true)).toBe(
      "Read",
    );
    expect(deliveryLabel({ kind: "read", readers: ["Jordan"] }, false)).toBe(
      "Read by Jordan",
    );
    expect(
      deliveryLabel({ kind: "read", readers: ["A", "B", "C"] }, false),
    ).toBe("Read by 3");
    expect(deliveryLabel({ kind: "failed" }, true)).toBe(
      "Not sent · Tap to retry",
    );
  });

  it("maps the outbox to this thread's local messages", () => {
    const local = localFromOutbox(
      [
        {
          input: {
            conversationId: "c",
            clientMessageId: "00000000-0000-4000-8000-0000000000ff",
            kind: "text",
            body: "hi",
            widgets: [],
            attachmentUploadIds: [],
          },
          status: "failed",
          attempts: 1,
          queuedAt: "2026-11-28T10:00:00.000Z",
        },
        {
          input: {
            conversationId: "other",
            clientMessageId: "00000000-0000-4000-8000-0000000000fe",
            kind: "text",
            body: "elsewhere",
            widgets: [],
            attachmentUploadIds: [],
          },
          status: "queued",
          attempts: 0,
          queuedAt: "2026-11-28T10:00:00.000Z",
        },
      ],
      "c",
    );
    expect(local).toHaveLength(1);
    expect(local[0]).toMatchObject({ state: "failed", body: "hi" });
  });
});

describe("youth-safe threads", () => {
  it("names the guardians and staff who can also read it", () => {
    const parent: MessagingPrincipal = {
      type: "user",
      id: "parent",
      displayName: "Elena Rivera",
    };
    const detail: ConversationDetail = {
      conversation: summary({
        safety: {
          minorPresent: true,
          guardianPresent: true,
          screeningRequired: true,
        },
      }),
      participants: [
        participant(me, 0),
        participant(club, 0, 0, "moderator"),
        participant(jordan, 0),
        participant(parent, 0, 0, "guardian"),
      ],
      messages: [],
      permissions: {
        canPost: true,
        canAddParticipants: false,
        canManageConversation: false,
        canBlock: true,
      },
    };
    const audience = threadAudience(detail, me);
    expect(audience).toEqual({
      guardians: ["Elena Rivera"],
      staff: ["Duna Beach Club"],
      members: 1,
    });
    expect(audienceSentence(audience)).toBe(
      "Also in this thread: guardians (Elena Rivera), Duna Beach Club and 1 other player.",
    );
  });
});

describe("reporting", () => {
  it("reports the latest message that is not yours or Duna's", () => {
    const theirs = message(jordan, "2026-11-28T10:00:00.000Z");
    const mine = message(me, "2026-11-28T10:01:00.000Z");
    const support = message(
      { type: "agent", id: "duna", displayName: "Duna Support" },
      "2026-11-28T10:02:00.000Z",
    );
    const detail = {
      conversation: summary({}),
      participants: [],
      messages: [theirs, mine, support],
      permissions: {
        canPost: true,
        canAddParticipants: false,
        canManageConversation: false,
        canBlock: true,
      },
    } satisfies ConversationDetail;
    expect(reportableMessage(detail, me)?.id).toBe(theirs.id);
  });
});

describe("attachments", () => {
  it("knows the media types the server accepts", () => {
    expect(attachmentKind("image/HEIC")).toBe("image");
    expect(attachmentKind("video/quicktime")).toBe("video");
    expect(attachmentKind("application/pdf; charset=binary")).toBe("file");
    expect(attachmentKind("application/zip")).toBeUndefined();
  });

  it("admits files within the limits and says why one was not added", () => {
    let id = 0;
    const next = () => `id-${++id}`;
    const result = admitAttachments(
      [],
      [
        {
          uri: "a",
          fileName: "a.jpg",
          mediaType: "image/jpeg",
          byteSize: 1000,
        },
        {
          uri: "b",
          fileName: "b.zip",
          mediaType: "application/zip",
          byteSize: 10,
        },
        {
          uri: "a",
          fileName: "a.jpg",
          mediaType: "image/jpeg",
          byteSize: 1000,
        },
      ],
      next,
    );
    expect(result.added.map((item) => item.uri)).toEqual(["a"]);
    expect(result.problem).toMatch(/Choose a photo/);
    const full: ChosenAttachment[] = Array.from({ length: 6 }, (_, index) => ({
      id: `x${index}`,
      uri: `x${index}`,
      fileName: "x.jpg",
      mediaType: "image/jpeg",
      byteSize: 10,
      kind: "image",
      progress: 0,
    }));
    expect(admitAttachments(full, [], next).problem).toMatch(/up to six/);
    expect(
      admitAttachments(
        [],
        [
          {
            uri: "big",
            fileName: "big.jpg",
            mediaType: "image/jpeg",
            byteSize: 60 * 1024 * 1024,
          },
        ],
        next,
      ).problem,
    ).toMatch(/Photos must be 50.0 MB or smaller/);
  });
});

describe("Duna Support", () => {
  it("pairs the answer id with the question id", () => {
    expect(pairedResponseId("abc0")).toBe("abc1");
    expect(pairedResponseId("abc7")).toBe("abc0");
  });
});

describe("requests to join sit in the match's own conversation", () => {
  const when = new Date("2026-12-05T18:00:00.000Z");
  const day = { type: "day" as const, key: "day:1", label: "Today" };
  const row = (id: string) =>
    ({
      type: "message" as const,
      key: id,
      message: { id } as ConversationMessage,
      mine: false,
      firstInRun: true,
      lastInRun: true,
    }) satisfies ThreadItem;
  const request = (
    id: string,
    fields: Partial<{
      conversationId: string;
      messageId: string;
      status: string;
      viewerIsRequester: boolean;
      createdAt: string;
    }> = {},
  ) => ({
    id,
    conversationId: "c-1",
    status: "requested",
    viewerIsRequester: false,
    createdAt: when.toISOString(),
    ...fields,
  });
  const keys = (items: readonly { readonly key: string }[]) =>
    items.map((item) => item.key);

  it("reads the match from a match conversation's context, and from nothing else", () => {
    expect(
      matchOfConversation({ context: { type: "match", id: "pickup-ps-1" } }),
    ).toBe("ps-1");
    expect(
      matchOfConversation({ context: { type: "match", id: "ps-1" } }),
    ).toBeUndefined();
    expect(
      matchOfConversation({ context: { type: "lesson", id: "pickup-ps-1" } }),
    ).toBeUndefined();
    expect(matchOfConversation({})).toBeUndefined();
  });

  it("anchors a card after the system message that announced it", () => {
    const items = [day, row("m-1"), row("m-2"), row("m-3")];
    expect(
      keys(
        placeJoinRequests(items, [request("r-1", { messageId: "m-2" })], "c-1"),
      ),
    ).toEqual(["day:1", "m-1", "m-2", "join-request:r-1", "m-3"]);
  });

  it("puts a card at the end when its message is absent or not loaded", () => {
    const items = [day, row("m-1"), row("m-2")];
    expect(
      keys(
        placeJoinRequests(
          items,
          [
            request("r-2", { messageId: "m-older" }),
            request("r-1", { createdAt: "2026-12-05T17:00:00.000Z" }),
          ],
          "c-1",
        ),
      ),
    ).toEqual(["day:1", "m-1", "m-2", "join-request:r-1", "join-request:r-2"]);
  });

  it("leaves out other conversations' requests and requests with no conversation", () => {
    const items = [day, row("m-1")];
    expect(
      placeJoinRequests(
        items,
        [
          request("other", { conversationId: "c-2" }),
          { ...request("none"), conversationId: undefined },
        ],
        "c-1",
      ),
    ).toEqual(items);
  });

  it("shows only what still needs something, and keeps a card answered this visit", () => {
    const items = [day, row("m-1")];
    const decided = [
      request("approved", { status: "approved" }),
      request("declined", { status: "declined" }),
      request("mine", { status: "approved", viewerIsRequester: true }),
    ];
    expect(keys(placeJoinRequests(items, decided, "c-1"))).toEqual([
      "day:1",
      "m-1",
      "join-request:mine",
    ]);
    expect(
      keys(placeJoinRequests(items, decided, "c-1", new Set(["approved"]))),
    ).toEqual(["day:1", "m-1", "join-request:approved", "join-request:mine"]);
  });
});

describe("preview fixtures", () => {
  it("has an open match's conversation whose context is the match", () => {
    const inbox = previewInbox(me);
    const thread = inbox.conversations.find(
      (conversation) => conversation.id === PREVIEW_MATCH_CONVERSATION_ID,
    );
    expect(thread?.context?.type).toBe("match");
    expect(matchOfConversation(thread!)).toBeTruthy();
    const detail = previewConversation(PREVIEW_MATCH_CONVERSATION_ID, me);
    expect(detail.messages.at(-1)?.kind).toBe("system");
  });

  it("has a thread of every kind, a youth-safe one and a card in each", () => {
    const inbox = previewInbox(me);
    const kinds = new Set(inbox.conversations.map((item) => threadKind(item)));
    for (const kind of [
      "club",
      "lesson",
      "people",
      "tournament",
      "duna",
    ] as const)
      expect(kinds.has(kind)).toBe(true);
    expect(inbox.conversations.some((item) => item.safety.minorPresent)).toBe(
      true,
    );
    expect(inbox.totalUnread).toBe(
      inbox.conversations.reduce((sum, item) => sum + item.unreadCount, 0),
    );
    for (const conversation of inbox.conversations) {
      const detail = previewConversation(conversation.id, me);
      expect(detail.conversation.id).toBe(conversation.id);
    }
    const youth = inbox.conversations.find((item) => item.safety.minorPresent)!;
    const detail = previewConversation(youth.id, me);
    // The demo's player becomes the signed-in person.
    expect(
      detail.participants.some((entry) => entry.principal.id === me.id),
    ).toBe(true);
    expect(
      detail.messages.some((entry) =>
        entry.widgets.some((w) => w.kind === "schedule-change"),
      ),
    ).toBe(true);
  });
});
