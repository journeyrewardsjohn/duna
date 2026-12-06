import {
  demoJoinRequests,
  demoMySharedBookings,
  demoSharedIds,
  demoSharedNotices,
  resetDemoSharedBookings,
} from "@duna/core/demo/shared-bookings";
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
  requestsByMatch,
  requestsSummary,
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

  it("groups by match, with the ones waiting for the person first", () => {
    const groups = requestsByMatch([
      request({
        id: "a",
        pickupSessionId: "m2",
        matchTitle: "Sunday fours",
        mayDecide: false,
        startsAt: "2026-12-06T18:00:00.000Z",
      }),
      request({ id: "b", pickupSessionId: "m1", mayDecide: true }),
      request({ id: "c", pickupSessionId: "m1", mayDecide: false }),
    ]);
    expect(groups.map((group) => group.pickupSessionId)).toEqual(["m1", "m2"]);
    expect(groups[0]!.needsMe).toBe(true);
    expect(groups[0]!.requests.map((entry) => entry.id)).toEqual(["b", "c"]);
    expect(groups[1]!.needsMe).toBe(false);
  });

  it("summarises the inbox item in one line", () => {
    expect(requestsSummary([request({})])).toBe(
      "Leo Marin asked to join Friday doubles",
    );
    expect(requestsSummary([request({ id: "a" }), request({ id: "b" })])).toBe(
      "2 requests wait for you",
    );
    expect(
      requestsSummary([request({ mayDecide: false, viewerIsRequester: true })]),
    ).toBe("Your request to join Friday doubles: 1 of 2 approvals");
    expect(requestsSummary([request({ mayDecide: false })])).toBe("1 request");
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
    expect(notices.map(noticeHref)).toEqual([
      `/app/play#shared-${demoSharedIds.playerBooking}`,
      "/app/messages?thread=match-requests",
      `/app/play#shared-${demoSharedIds.balanceBooking}`,
      `/events/pickup-${demoSharedIds.match}`,
    ]);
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
