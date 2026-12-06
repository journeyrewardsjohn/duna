import {
  demoJoinRequests,
  demoMatchStatus,
  demoMySharedBookings,
  demoSharedIds,
  demoSharedNotices,
  resetDemoSharedBookings,
} from "@duna/core/demo/shared-bookings";
import { beforeEach, describe, expect, it } from "vitest";
import {
  actionLabel,
  byUrgency,
  canRequestToJoin,
  countdownTickMs,
  countdownWords,
  courtFacts,
  noteCount,
  orderNotices,
  paidTally,
  removableShares,
  requestNote,
  requestsThread,
  requestView,
  serverMessage,
  sharedBookingPushLink,
  shareRow,
  unreadNoticeIds,
  type JoinRequest,
  type MatchStatus,
  type SharedBooking,
  type SharedNotice,
} from "./shared-booking-model";

const now = new Date("2026-12-05T18:00:00.000Z");
const mine = () =>
  demoMySharedBookings(now) as unknown as readonly SharedBooking[];

beforeEach(() => resetDemoSharedBookings());

describe("the countdown only counts down to the server's instant", () => {
  const at = now.getTime();
  const plus = (ms: number) => new Date(at + ms).toISOString();
  it("says the time left in days, hours and minutes", () => {
    expect(countdownWords(plus(26 * 3_600_000 + 60_000), at)).toBe(
      "1 d 2 h left",
    );
    expect(countdownWords(plus(2 * 3_600_000 + 14 * 60_000), at)).toBe(
      "2 h 14 min left",
    );
    expect(countdownWords(plus(45 * 60_000), at)).toBe("45 min left");
    expect(countdownWords(plus(20_000), at)).toBe("Under a minute left");
  });
  it("says so once the deadline has passed, and never a negative time", () => {
    expect(countdownWords(plus(0), at)).toBe("Deadline passed");
    expect(countdownWords(plus(-5 * 60_000), at)).toBe("Deadline passed");
    expect(countdownWords("not a date", at)).toBe("");
  });
  it("ticks each second in the last hour, otherwise each half minute", () => {
    expect(countdownTickMs(plus(30 * 60_000), at)).toBe(1_000);
    expect(countdownTickMs(plus(3 * 3_600_000), at)).toBe(30_000);
    expect(countdownTickMs(plus(-1), at)).toBe(30_000);
  });
});

describe("shares are shown as the server sent them", () => {
  it("a share has a name, a word with an icon and its amount", () => {
    const booking = mine()[0]!;
    const rows = booking.shares.map((share) =>
      shareRow(share, booking.currency),
    );
    expect(rows.length).toBe(booking.shares.length);
    for (const row of rows) expect(row.label).toContain(row.name);
    const paid = booking.shares.find((share) => share.state === "paid");
    if (paid?.shareMinor !== undefined)
      expect(shareRow(paid, "USD")).toMatchObject({
        state: { word: "Paid", icon: "success" },
        tone: "ok",
      });
  });
  it("never shows zero for an amount or a state the server left out", () => {
    const row = shareRow(
      {
        participantId: "p",
        displayName: "Sam",
        owner: false,
        isViewer: false,
      },
      "USD",
    );
    expect(row.amount).toBeUndefined();
    expect(row.state).toBeUndefined();
    expect(row.label).toBe("Sam");
    expect(
      paidTally({ ...mine()[0]!, paidCount: undefined } as SharedBooking),
    ).toBeUndefined();
  });
  it("marks the viewer and the booker", () => {
    const base = { participantId: "p", displayName: "Sam" };
    expect(shareRow({ ...base, owner: true, isViewer: true }, "USD").name).toBe(
      "Sam (you)",
    );
    expect(
      shareRow({ ...base, owner: true, isViewer: false }, "USD").name,
    ).toBe("Sam (booked it)");
  });
  it("counts paid of all shares from the server's counts", () => {
    expect(
      paidTally({
        ...mine()[0]!,
        paidCount: 2,
        unpaidCount: 2,
      } as SharedBooking),
    ).toBe("2 of 4 paid");
  });
  it("only the owner sees Remove, and only beside an unpaid player", () => {
    const booking = {
      ...mine()[0]!,
      viewerRole: "owner",
      shares: [
        {
          participantId: "a",
          displayName: "Me",
          owner: true,
          isViewer: true,
          state: "paid",
        },
        {
          participantId: "b",
          displayName: "Paid",
          owner: false,
          isViewer: false,
          state: "paid",
        },
        {
          participantId: "c",
          displayName: "Unpaid",
          owner: false,
          isViewer: false,
          state: "unpaid",
        },
      ],
    } as SharedBooking;
    expect(
      removableShares(booking).map((share) => share.participantId),
    ).toEqual(["c"]);
    expect(removableShares({ ...booking, viewerRole: "player" })).toEqual([]);
  });
});

describe("the one next action", () => {
  it("puts what must be paid before what can be chased, then the nearest deadline", () => {
    const base = mine()[0]!;
    const make = (
      bookingId: string,
      kind: SharedBooking["nextAction"]["kind"],
      shareDeadlineAt?: string,
    ) =>
      ({
        ...base,
        bookingId,
        shareDeadlineAt,
        nextAction: { kind, label: kind },
      }) as SharedBooking;
    const ordered = byUrgency([
      make("none", "none"),
      make("nudge", "nudge", "2026-12-05T20:00:00.000Z"),
      make("share-late", "pay-share", "2026-12-06T20:00:00.000Z"),
      make("share-soon", "pay-share", "2026-12-05T19:00:00.000Z"),
      make("balance", "pay-balance"),
      make("invite", "invite"),
    ]).map((booking) => booking.bookingId);
    expect(ordered).toEqual([
      "balance",
      "share-soon",
      "share-late",
      "nudge",
      "invite",
      "none",
    ]);
  });
  it("uses the server's label and adds its amount once", () => {
    const base = mine()[0]!;
    expect(
      actionLabel({
        ...base,
        currency: "USD",
        nextAction: {
          kind: "pay-share",
          label: "Pay my share",
          amountMinor: 2000,
        },
      }),
    ).toBe("Pay my share · $20.00");
    expect(
      actionLabel({
        ...base,
        currency: "USD",
        nextAction: {
          kind: "pay-share",
          label: "Pay $20.00",
          amountMinor: 2000,
        },
      }),
    ).toBe("Pay $20.00");
    expect(
      actionLabel({ ...base, nextAction: { kind: "nudge", label: "Nudge 2" } }),
    ).toBe("Nudge 2");
  });
});

describe("refusals", () => {
  it("keeps the server's words, with a fallback that still helps", () => {
    expect(
      serverMessage(new Error("Shared payment is not offered."), "x"),
    ).toBe("Shared payment is not offered.");
    expect(serverMessage(new Error(" "), "Try again.")).toBe("Try again.");
    expect(serverMessage("nope", "Try again.")).toBe("Try again.");
  });
  it("offers Request to join only when the server's error says so", () => {
    expect(canRequestToJoin(new Error("A 3.00 minimum Sand Rating"))).toBe(
      false,
    );
    expect(canRequestToJoin({ data: { canRequestToJoin: true } })).toBe(true);
    expect(
      canRequestToJoin({ data: { details: { canRequestToJoin: true } } }),
    ).toBe(true);
    expect(
      canRequestToJoin({ shape: { data: { canRequestToJoin: true } } }),
    ).toBe(true);
    expect(
      canRequestToJoin({ cause: { details: { canRequestToJoin: true } } }),
    ).toBe(true);
    expect(canRequestToJoin({ data: { canRequestToJoin: false } })).toBe(false);
    expect(canRequestToJoin(undefined)).toBe(false);
  });
  it("a note is optional, trimmed and at most 140 characters", () => {
    expect(requestNote("   ")).toBeUndefined();
    expect(requestNote("  hi  ")).toBe("hi");
    expect(requestNote("x".repeat(200))).toHaveLength(140);
    expect(noteCount("hello")).toBe("5 of 140");
  });
});

describe("an open match's court", () => {
  it("shows the server's line, who is needed and the times it sent", () => {
    const status = demoMatchStatus(
      demoSharedIds.match,
      now,
    ) as unknown as MatchStatus;
    const facts = courtFacts(status.court!);
    expect(facts.line).toBe(status.court!.line);
    expect(facts.chip).toMatchObject({ word: "Court held", tone: "ok" });
    expect(facts.players).toBe("3 of 4 players in · 1 needed");
    expect(facts.heldUntil).toMatch(/^Held until /);
    expect(facts.cancels).toMatch(
      /^Cancels automatically .* if it is not full$/,
    );
    expect(facts.label).toContain("Court 2");
  });
  it("a locked court has no hold or cancel time", () => {
    const status = demoMatchStatus(
      demoSharedIds.match,
      now,
    ) as unknown as MatchStatus;
    const facts = courtFacts({
      ...status.court!,
      state: "locked",
      playersNeeded: 0,
      confirmedPlayers: 4,
    });
    expect(facts.heldUntil).toBeUndefined();
    expect(facts.cancels).toBeUndefined();
    expect(facts.players).toBe("4 of 4 players in");
  });
});

describe("join requests", () => {
  const requests = () =>
    demoJoinRequests(now) as unknown as readonly JoinRequest[];
  it("shows the tally while waiting and Sand Rating as two words", () => {
    const request = requests()[0]!;
    const view = requestView(request);
    expect(view.status.word).toBe(request.tally);
    expect(view.outcome).toBe("waiting");
    expect(view.meta).toContain("Sand Rating");
  });
  it("is kind about a decline and clear about an approval", () => {
    const request = requests()[0]!;
    expect(requestView({ ...request, status: "declined" }).status.word).toBe(
      "Not this time",
    );
    expect(requestView({ ...request, status: "approved" }).outcome).toBe(
      "approved",
    );
    expect(requestView({ ...request, status: "expired" }).status.word).toBe(
      "Expired",
    );
    expect(requestView({ ...request, viewerIsRequester: true }).title).toMatch(
      /^Your request · /,
    );
  });
  it("the Messages row is unread while any request needs an answer", () => {
    expect(requestsThread([])).toBeUndefined();
    const list = requests();
    const thread = requestsThread(list)!;
    expect(thread.unread).toBe(list.some((request) => request.mayDecide));
    expect(thread.count).toBe(
      list.filter((request) => request.mayDecide).length,
    );
    const answered = list.map((request) => ({ ...request, mayDecide: false }));
    expect(requestsThread(answered)).toMatchObject({ unread: false, count: 0 });
    const two = [list[0]!, { ...list[0]!, id: "other", mayDecide: true }].map(
      (request) => ({ ...request, mayDecide: true }),
    );
    expect(requestsThread(two)!.preview).toBe("2 requests need your answer");
  });
});

describe("notices and pushes", () => {
  it("opens a shared-booking push at its link and ignores everything else", () => {
    expect(
      sharedBookingPushLink({
        type: "duna.shared-booking",
        deepLink: "duna://booking/b1",
      }),
    ).toBe("duna://booking/b1");
    expect(
      sharedBookingPushLink({
        type: "duna.shared-booking",
        deepLink: "https://example.com",
      }),
    ).toBeUndefined();
    expect(
      sharedBookingPushLink({ type: "other", deepLink: "duna://booking/b1" }),
    ).toBeUndefined();
    expect(sharedBookingPushLink(undefined)).toBeUndefined();
  });
  it("lists unread first, then newest, and knows which to mark read", () => {
    const notices = demoSharedNotices(
      now,
    ) as unknown as readonly SharedNotice[];
    const ordered = orderNotices(notices);
    expect(ordered).toHaveLength(notices.length);
    const firstRead = ordered.findIndex((notice) => notice.read);
    if (firstRead >= 0)
      expect(ordered.slice(firstRead).every((notice) => notice.read)).toBe(
        true,
      );
    expect(unreadNoticeIds(notices)).toEqual(
      notices.filter((notice) => !notice.read).map((notice) => notice.id),
    );
    for (const notice of notices)
      expect(notice.deepLink).toMatch(/^duna:\/\/(booking|match\/pickup-)/);
  });
});
