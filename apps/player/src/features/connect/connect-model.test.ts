import type { MessagingPrincipal } from "@duna/messaging-client";
import { describe, expect, it } from "vitest";
import { previewInbox } from "../messages/preview-fixtures";
import { buildConnectModel, type ConnectInput } from "./connect-model";

const me: MessagingPrincipal = {
  type: "user",
  id: "me",
  displayName: "Alex Morgan",
};
const now = new Date("2026-11-28T18:00:00.000Z");

function input(overrides: Partial<ConnectInput> = {}): ConnectInput {
  return {
    personName: "Alex Morgan",
    me,
    inbox: { state: "ok", conversations: [], totalUnread: 0 },
    needsYou: [],
    cardCount: 0,
    preview: false,
    now,
    ...overrides,
  };
}

describe("buildConnectModel", () => {
  it("says nothing is waiting only when the inbox loaded and is clear", () => {
    const model = buildConnectModel(input());
    expect(model.allClear).toBe(true);
    expect(model.headline).toBe("Alex · nothing waiting");
    expect(model.latest).toBeUndefined();
    expect(model.doors.messages.line).toBe("Clubs, coaches and your groups");
  });

  it("never calls a failed or offline inbox empty", () => {
    const failed = buildConnectModel(
      input({ inbox: { state: "error", reference: "err_1" } }),
    );
    expect(failed.allClear).toBe(false);
    expect(failed.doors.messages.line).toBe("Could not check for new messages");
    const offline = buildConnectModel(input({ inbox: { state: "offline" } }));
    expect(offline.allClear).toBe(false);
    expect(offline.headline).toBe("Alex · nothing waiting");
    const loading = buildConnectModel(input({ inbox: { state: "loading" } }));
    expect(loading.headline).toBe("Alex");
  });

  it("shows the newest unread thread with its sender", () => {
    const inbox = previewInbox(me, now);
    const model = buildConnectModel(
      input({
        inbox: {
          state: "ok",
          conversations: inbox.conversations,
          totalUnread: inbox.totalUnread,
        },
      }),
    );
    const unreadThreads = inbox.conversations.filter(
      (thread) => thread.unreadCount > 0,
    );
    expect(model.unread).toBe(inbox.totalUnread);
    expect(model.latest).toBeDefined();
    expect(unreadThreads.map((thread) => thread.id)).toContain(
      model.latest!.conversationId,
    );
    const newest = Math.max(
      ...unreadThreads.map((thread) =>
        Date.parse(thread.lastMessage?.createdAt ?? thread.updatedAt),
      ),
    );
    const shown = unreadThreads.find(
      (thread) => thread.id === model.latest!.conversationId,
    )!;
    expect(Date.parse(shown.lastMessage?.createdAt ?? shown.updatedAt)).toBe(
      newest,
    );
    expect(model.moreUnread).toBe(unreadThreads.length - 1);
    expect(model.headline).toContain("new message");
    expect(model.doors.messages.line).toBe(`${model.unread} unread`);
  });

  it("counts bookings that need the player and the wallet balance", () => {
    const model = buildConnectModel(
      input({
        needsYou: [
          {
            id: "b1",
            bookingId: "b1",
            title: "Court 2",
            when: "Sat",
            meta: "",
          },
        ],
        availableMinor: 2450,
        organizationName: "South Bay Volleyball Club",
      }),
    );
    expect(model.allClear).toBe(false);
    expect(model.headline).toBe("Alex · 1 booking needs you");
    expect(model.doors.wallet.line).toBe("$24.50 available");
    expect(model.doors.account.line).toBe("South Bay Volleyball Club");
  });

  it("is honest about preview builds and empty wallets", () => {
    const model = buildConnectModel(input({ preview: true, cardCount: 2 }));
    expect(model.doors.account.line).toBe("Sign-in is off in this preview");
    expect(model.doors.wallet.line).toBe("2 club cards");
  });
});
