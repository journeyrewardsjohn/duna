import {
  demoJoinRequests,
  demoMatchStatus,
  demoMySharedBookings,
  demoSharedIds,
  demoSharedNotices,
  resetDemoSharedBookings,
} from "@duna/core/demo/shared-bookings";
import type { MatchStatusOutput } from "@duna/api";
import { beforeEach, describe, expect, it } from "vitest";
import {
  agoWords,
  byUrgency,
  countdownTarget,
  countdownTickMs,
  countdownWords,
  noticeHref,
  ratingRangeWords,
  requestStateWords,
  anchorRequests,
  conversationHref,
  matchConversationSessionId,
  matchPlaceAction,
  shareStateWords,
  type JoinRequest,
} from "./shared-model";

const now = new Date("2026-12-05T18:00:00.000Z");

beforeEach(() => resetDemoSharedBookings());

describe("shared bookings on Play", () => {
  it("puts what needs the person soonest first", () => {
    const ordered = byUrgency(demoMySharedBookings(now));
    expect(ordered.map((booking) => booking.nextAction.kind)).toEqual([
      "pay-balance",
      "pay-share",
      "nudge",
    ]);
  });

  it("breaks a tie on the nearest deadline and leaves the input alone", () => {
    const [first] = demoMySharedBookings(now);
    const later = {
      ...first!,
      bookingId: "later",
      shareDeadlineAt: "2027-01-01T00:00:00.000Z",
    };
    const input = [later, first!];
    expect(byUrgency(input).map((booking) => booking.bookingId)).toEqual([
      first!.bookingId,
      "later",
    ]);
    expect(input[0]).toBe(later);
  });

  it("names a share's state, and nothing when the server sent none", () => {
    expect(shareStateWords("paid")).toMatchObject({
      label: "Paid",
      icon: "check",
    });
    expect(shareStateWords("unpaid")?.label).toBe("Not paid yet");
    expect(shareStateWords("covered")?.label).toBe("Covered by the owner");
    expect(shareStateWords(undefined)).toBeUndefined();
  });

  it("counts down to the server's instant without moving it", () => {
    const at = now.getTime();
    expect(countdownWords(at + 2 * 86_400_000 + 4 * 3_600_000, at)).toBe(
      "2 d 4 h left",
    );
    expect(countdownWords(at + 3 * 3_600_000 + 12 * 60_000, at)).toBe(
      "3 h 12 min left",
    );
    expect(countdownWords(at + 12 * 60_000 + 5_000, at)).toBe(
      "12 min 05 s left",
    );
    expect(countdownWords(at, at)).toBe("Time is up");
    expect(countdownWords(Number.NaN, at)).toBe("Time is up");
    expect(countdownTickMs(at + 59 * 60_000, at)).toBe(1_000);
    expect(countdownTickMs(at + 5 * 3_600_000, at)).toBe(30_000);
  });

  it("counts to the deadline, the late window, or the time to pay a balance", () => {
    const bookings = demoMySharedBookings(now);
    const owner = bookings.find(
      (booking) => booking.bookingId === demoSharedIds.ownerBooking,
    )!;
    expect(countdownTarget(owner)).toEqual({
      at: owner.shareDeadlineAt,
      label: "Shares are due",
    });
    expect(countdownTarget({ ...owner, afterDeadline: true })?.label).toBe(
      "Late payment open until",
    );
    const balance = bookings.find(
      (booking) => booking.bookingId === demoSharedIds.balanceBooking,
    )!;
    expect(countdownTarget(balance)).toEqual({
      at: balance.settlement!.graceEndsAt,
      label: "Pay by",
    });
    expect(
      countdownTarget({
        ...owner,
        settlement: { status: "charged" },
      }),
    ).toBeUndefined();
  });
});

describe("join requests", () => {
  const request = (patch: Partial<JoinRequest>): JoinRequest => ({
    ...demoJoinRequests(now)[0]!,
    ...patch,
  });

  it("places each request after the message that announced it, in its own conversation", () => {
    const conversation = "5d000000-0000-4000-8000-000000000001";
    const anchored = anchorRequests(
      [
        request({ id: "a", conversationId: conversation, messageId: "m2" }),
        request({ id: "b", conversationId: conversation, messageId: "gone" }),
        request({ id: "c", conversationId: conversation }),
        request({ id: "d", conversationId: "another" }),
        request({ id: "e" }),
      ],
      conversation,
      ["m1", "m2", "m3"],
    );
    expect(anchored.after.get("m2")?.map((entry) => entry.id)).toEqual(["a"]);
    expect(anchored.after.size).toBe(1);
    // A message not on screen, or none named: at the end of the thread.
    expect(anchored.atEnd.map((entry) => entry.id)).toEqual(["b", "c"]);
  });

  it("reads the match of a conversation from its context only", () => {
    const match = demoSharedIds.match;
    expect(
      matchConversationSessionId({ type: "match", id: `pickup-${match}` }),
    ).toBe(match);
    expect(
      matchConversationSessionId({ type: "event", id: `pickup-${match}` }),
    ).toBeUndefined();
    expect(
      matchConversationSessionId({ type: "match", id: "pickup-not-an-id" }),
    ).toBeUndefined();
    expect(matchConversationSessionId(undefined)).toBeUndefined();
    expect(conversationHref("abc")).toBe("/app/messages?thread=abc");
  });

  it("names a request's state and the match's range", () => {
    expect(requestStateWords(request({ status: "approved" }))).toEqual({
      label: "Approved",
      tone: "ok",
    });
    expect(requestStateWords(request({ status: "requested" })).tone).toBe(
      "warn",
    );
    expect(requestStateWords(request({ status: "declined" })).label).toBe(
      "Declined",
    );
    expect(ratingRangeWords([3, 4])).toBe("3.0 to 4.0");
    expect(ratingRangeWords(undefined)).toBeUndefined();
  });
});

describe("updates", () => {
  it("opens each notice at its place on the web", () => {
    const notices = demoSharedNotices(now);
    // Without a conversation a request is on the match itself.
    expect(notices.map(noticeHref)).toEqual([
      `/app/play#shared-${demoSharedIds.playerBooking}`,
      `/events/pickup-${demoSharedIds.match}`,
      `/app/play#shared-${demoSharedIds.balanceBooking}`,
      `/events/pickup-${demoSharedIds.match}`,
    ]);
    // With one (the match's own), it opens there.
    expect(noticeHref({ ...notices[1]!, conversationId: "c-1" })).toBe(
      "/app/messages?thread=c-1",
    );
  });

  it("says how long ago in short words", () => {
    const at = now.getTime();
    expect(agoWords(new Date(at - 20_000).toISOString(), at)).toBe("Just now");
    expect(agoWords(new Date(at - 12 * 60_000).toISOString(), at)).toBe(
      "12 min ago",
    );
    expect(agoWords(new Date(at - 5 * 3_600_000).toISOString(), at)).toBe(
      "5 h ago",
    );
    expect(agoWords("2026-11-30T18:00:00.000Z", at)).toMatch(/Nov 30/);
  });
});

describe("an open match at a club court", () => {
  const event = { slug: "pickup-abc", price: { amountMinor: 1800 } };
  const status = (
    court: Partial<NonNullable<MatchStatusOutput["court"]>>,
    nextAction: MatchStatusOutput["nextAction"] = { kind: "none", label: "" },
  ): MatchStatusOutput => ({
    ...demoMatchStatus(demoSharedIds.match, now),
    court: { ...demoMatchStatus(demoSharedIds.match, now).court, ...court },
    joinRequests: [],
    nextAction,
  });

  it("asks a brand-new match's first player to pay their place", () => {
    expect(
      matchPlaceAction(
        status({ state: "not-held", confirmedPlayers: 0, playersNeeded: 4 }),
        event,
      ),
    ).toEqual({ label: "Pay your place", href: "/app/checkout/pickup-abc" });
  });

  it("asks an approved player to pay too, and nobody once it is locked or free", () => {
    expect(
      matchPlaceAction(
        status({}, { kind: "confirm-place", label: "Confirm your place" }),
        event,
      )?.label,
    ).toBe("Pay your place");
    // Players are in and the server names no place to confirm.
    expect(matchPlaceAction(status({}), event)).toBeUndefined();
    expect(
      matchPlaceAction(status({ state: "locked", confirmedPlayers: 0 }), event),
    ).toBeUndefined();
    expect(
      matchPlaceAction(status({ confirmedPlayers: 0 }), {
        ...event,
        price: { amountMinor: 0 },
      }),
    ).toBeUndefined();
    // A private booking opened to the public was paid as a court.
    expect(
      matchPlaceAction(
        status({ origin: "private", confirmedPlayers: 0 }),
        event,
      ),
    ).toBeUndefined();
  });
});
