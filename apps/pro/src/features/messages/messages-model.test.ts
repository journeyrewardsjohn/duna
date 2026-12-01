import type {
  ConversationDetail,
  ConversationMessage,
  MessagingPrincipal,
  OutboxItem,
} from "@duna/messaging-client";
import { describe, expect, it } from "vitest";
import {
  SPECIFIC_PEOPLE,
  WHOLE_CLUB,
  admitAttachments,
  buildAudiences,
  buildRelatedPeople,
  buildThreadItems,
  createInput,
  emptyNewDraft,
  messageStatusWords,
  newDraftIssues,
  newDraftReach,
  pollRows,
  threadReach,
} from "./messages-model";

const ORG = "37f7252f-e9c6-4bf9-8286-4d06eb4767ea";
const club: MessagingPrincipal = {
  type: "organization",
  id: ORG,
  displayName: "Sand Club",
};
const person = (id: string, displayName: string): MessagingPrincipal => ({
  type: "user",
  id,
  displayName,
});
const now = new Date("2026-12-01T18:00:00.000Z");

function message(
  seq: number,
  sender: MessagingPrincipal,
  createdAt: string,
  extra: Partial<ConversationMessage> = {},
): ConversationMessage {
  return {
    id: `m${seq}`,
    conversationId: "c1",
    clientMessageId: `client-${seq}`,
    seq,
    sender,
    kind: "text",
    body: `Message ${seq}`,
    widgets: [],
    attachments: [],
    status: "published",
    moderationState: "not-required",
    createdAt,
    ...extra,
  };
}

function detail(others: readonly MessagingPrincipal[]): ConversationDetail {
  const participant = (principal: MessagingPrincipal) => ({
    principal,
    role: "member" as const,
    canPost: true,
    lastReadSeq: 0,
    lastDeliveredSeq: 0,
  });
  return {
    conversation: {
      id: "c1",
      type: "group",
      title: "Saturday clinic",
      participants: [club, ...others].slice(0, 8),
      unreadCount: 0,
      announcementOnly: false,
      muted: false,
      safety: {
        minorPresent: false,
        guardianPresent: false,
        screeningRequired: false,
      },
      updatedAt: now.toISOString(),
    },
    participants: [club, ...others].map(participant),
    messages: [],
    permissions: {
      canPost: true,
      canAddParticipants: false,
      canManageConversation: true,
      canBlock: false,
    },
  };
}

describe("who a message reaches", () => {
  it("sends to one person without a second look", () => {
    const reach = threadReach(detail([person("u1", "Maya Chen")]), club);
    expect(reach).toMatchObject({ count: 1, confirm: false, to: "Maya Chen" });
  });

  it("asks a person to confirm a send to more than one person", () => {
    const two = threadReach(
      detail([person("u1", "Maya Chen"), person("u2", "Jordan Lee")]),
      club,
    );
    expect(two).toMatchObject({ count: 2, confirm: true });
    expect(two.to).toBe("Maya Chen and Jordan Lee");
    const many = threadReach(
      detail(["a", "b", "c", "d", "e"].map((id) => person(id, `P ${id}`))),
      club,
    );
    expect(many.confirm).toBe(true);
    expect(many.to).toBe("5 people in Saturday clinic");
  });

  it("confirms a new conversation unless it is for one chosen person", () => {
    const audiences = buildAudiences({ organizationId: ORG });
    const specific = audiences.find((item) => item.key === SPECIFIC_PEOPLE)!;
    const everyone = audiences.find((item) => item.key === WHOLE_CLUB)!;
    const people = buildRelatedPeople({
      people: [
        { personId: "u1", displayName: "Maya Chen", isMinor: false, roles: [] },
        { personId: "u2", displayName: "Jo Lee", isMinor: true, roles: [] },
      ],
    });
    const one = { ...emptyNewDraft(), personIds: ["u1"] };
    expect(newDraftReach(one, specific, people)).toEqual({
      confirm: false,
      to: "Maya Chen",
    });
    const two = { ...emptyNewDraft(), personIds: ["u1", "u2"] };
    expect(newDraftReach(two, specific, people).confirm).toBe(true);
    expect(newDraftReach(one, everyone, people)).toEqual({
      confirm: true,
      to: "Everyone at the club",
    });
  });
});

describe("a new conversation", () => {
  const audiences = buildAudiences({
    organizationId: ORG,
    organizationName: "Sand Club",
    events: [
      {
        id: "e1",
        title: "Winter Open",
        kind: "tournament",
        attendees: [{}, {}],
        divisions: [{ id: "d1", name: "Mixed A" }],
      },
    ],
    sessions: [
      {
        id: "e1",
        title: "Winter Open",
        kind: "tournament",
        analytics: { registrations: 2 },
      },
      {
        id: "s2",
        title: "Monday league",
        kind: "league",
        programId: "prog-1",
        analytics: { registrations: 1 },
      },
    ],
    entries: [
      {
        id: "b1",
        title: "Court 2",
        sourceType: "booking",
        participantCount: 4,
      },
      { id: "x", title: "Block", sourceType: "block", participantCount: 0 },
    ],
  });

  it("offers a few people first, then the club, events, divisions, sessions and bookings", () => {
    expect(audiences.map((item) => item.key)).toEqual([
      SPECIFIC_PEOPLE,
      WHOLE_CLUB,
      "event:e1",
      "division:d1",
      "event:s2",
      "rental:b1",
    ]);
    expect(audiences.find((item) => item.key === "event:s2")?.context).toEqual({
      type: "league",
      id: "prog-1",
      label: "Monday league",
      organizationId: ORG,
    });
    expect(audiences.find((item) => item.key === "rental:b1")?.meta).toBe(
      "Court booking · 4 people",
    );
  });

  it("says what is missing and sends only a complete draft", () => {
    const specific = audiences[0]!;
    expect(newDraftIssues(emptyNewDraft(), specific, now)).toEqual({
      people: "Choose at least one person.",
      title: "Give the conversation a name.",
      body: "Write the first message.",
    });
    const draft = {
      ...emptyNewDraft(),
      personIds: ["u1"],
      title: " Friday ",
      body: " Courts open at 5. ",
      poll: {
        enabled: true,
        title: "Which time?",
        options: ["5 PM", " ", "6 PM"],
        multiple: false,
        hideNames: true,
        endsAt: "2026-11-01 10:00",
      },
    };
    expect(newDraftIssues(draft, specific, now)).toEqual({
      pollEnd: "The poll's end is in the past.",
    });
    const ready = { ...draft, poll: { ...draft.poll, endsAt: "" } };
    expect(newDraftIssues(ready, specific, now)).toEqual({});
    const input = createInput(ready, specific, {
      pollId: "poll-1",
      clientMessageId: "client-1",
    });
    expect(input).toMatchObject({
      type: "group",
      title: "Friday",
      recipientPersonIds: ["u1"],
      initialMessage: "Courts open at 5.",
      announcementOnly: false,
      followerBroadcast: false,
    });
    expect(input.initialWidgets[0]).toMatchObject({
      kind: "poll",
      options: [
        { id: "option-1", label: "5 PM" },
        { id: "option-3", label: "6 PM" },
      ],
      hideVoterNames: true,
    });
    expect(input.initialWidgets[0]).not.toHaveProperty("endsAt");
  });

  it("sends an audience by its context, never by a list of people", () => {
    const everyone = audiences[1]!;
    const input = createInput(
      { ...emptyNewDraft(), personIds: ["u1"], title: "All", body: "Hello" },
      everyone,
      { pollId: "p", clientMessageId: "c" },
    );
    expect(input.recipientPersonIds).toEqual([]);
    expect(input.context?.type).toBe("organization");
    expect(input.initialWidgets).toEqual([]);
  });
});

describe("a thread", () => {
  const maya = person("u1", "Maya Chen");
  const queued = (id: string, conversationId = "c1"): OutboxItem => ({
    input: {
      conversationId,
      clientMessageId: id,
      kind: "text",
      body: "On my way",
      widgets: [],
      attachmentUploadIds: [],
    },
    status: "queued",
    attempts: 0,
    queuedAt: now.toISOString(),
  });

  it("lines up days, runs and what is still on the phone", () => {
    const items = buildThreadItems(
      [
        message(1, maya, "2026-11-30T15:00:00.000Z"),
        message(2, maya, "2026-11-30T15:01:00.000Z"),
        message(3, club, "2026-12-01T16:00:00.000Z"),
      ],
      [
        queued("client-3"),
        queued("client-9"),
        { ...queued("client-8", "other"), status: "failed" },
      ],
      "c1",
      club,
      now,
    );
    expect(items.map((item) => item.type)).toEqual([
      "day",
      "message",
      "message",
      "day",
      "message",
      "local",
    ]);
    expect(items[1]).toMatchObject({ firstInRun: true, lastInRun: false });
    expect(items[2]).toMatchObject({ firstInRun: false, lastInRun: true });
    expect(items[4]).toMatchObject({ mine: true });
    // A queued message Duna already has is not shown twice.
    expect(items[5]).toMatchObject({ key: "local:client-9", state: "queued" });
  });

  it("says when a message is still being checked", () => {
    expect(
      messageStatusWords(
        message(1, club, now.toISOString(), { status: "held" }),
      ),
    ).toBe("Held for review");
    expect(messageStatusWords(message(1, club, now.toISOString()))).toBe(
      undefined,
    );
  });

  it("shows no share of a poll before the first vote", () => {
    const poll = {
      kind: "poll" as const,
      id: "p",
      title: "Which time?",
      options: [
        { id: "a", label: "5 PM" },
        { id: "b", label: "6 PM" },
      ],
      allowMultipleAnswers: false,
      hideVoterNames: false,
    };
    expect(pollRows(poll).every((row) => row.share === undefined)).toBe(true);
    const voted = pollRows({
      ...poll,
      options: [
        { id: "a", label: "5 PM", voteCount: 3, voterNames: ["Maya", "Jo"] },
        { id: "b", label: "6 PM", voteCount: 1 },
      ],
    });
    expect(voted.map((row) => row.share)).toEqual([75, 25]);
    expect(voted[0]?.voters).toBe("Maya, Jo");
  });
});

describe("attachments", () => {
  it("admits files within the limits and names the first problem", () => {
    let next = 0;
    const result = admitAttachments(
      [],
      [
        { uri: "a", fileName: "a.jpg", mediaType: "image/jpeg", byteSize: 10 },
        { uri: "a", fileName: "a.jpg", mediaType: "image/jpeg", byteSize: 10 },
        {
          uri: "b",
          fileName: "b.exe",
          mediaType: "application/x-msdownload",
          byteSize: 10,
        },
        {
          uri: "c",
          fileName: "c.png",
          mediaType: "image/png",
          byteSize: 60 * 1024 * 1024,
        },
      ],
      () => `id-${next++}`,
    );
    expect(result.added.map((item) => item.fileName)).toEqual(["a.jpg"]);
    expect(result.problem).toBe(
      "Choose a photo, video, PDF, text file or standard office document.",
    );
  });
});
