import {
  demoBalancesOwed,
  demoOperatorSharedBooking,
  demoSharedIds,
  resetDemoSharedBookings,
} from "@duna/core/demo/shared-bookings";
import { beforeEach, describe, expect, it } from "vitest";
import {
  balanceRows,
  isShared,
  refusedForRole,
  splitFacts,
  splitRows,
  waiveReasonReady,
  type BalanceOwed,
  type OperatorSplit,
} from "./shared-split-model";

const now = new Date("2026-12-05T18:00:00.000Z");
const split = (money: { amounts: boolean; paidState: boolean }) =>
  demoOperatorSharedBooking(
    demoSharedIds.ownerBooking,
    now,
    money,
  ) as unknown as OperatorSplit;

beforeEach(() => resetDemoSharedBookings());

describe("a booking's split is rendered as the server sent it", () => {
  it("a manager sees who paid and each amount", () => {
    const status = split({ amounts: true, paidState: true });
    const rows = splitRows(status);
    expect(rows.length).toBe(status.shares.length);
    expect(rows.every((row) => row.amount && row.state)).toBe(true);
    expect(splitFacts(status).tally).toMatch(/^\d+ of \d+ paid$/);
    expect(splitFacts(status).deadline).toMatch(/^Shares (are|were) due /);
  });
  it("the front desk sees paid or unpaid and never an amount or a zero", () => {
    const status = split({ amounts: false, paidState: true });
    const rows = splitRows(status);
    expect(rows.every((row) => row.amount === undefined)).toBe(true);
    expect(rows.some((row) => row.state)).toBe(true);
    expect(rows.map((row) => row.label).join(" ")).not.toMatch(/\$|\b0\b/);
    expect(splitFacts(status).unpaid).toBeUndefined();
  });
  it("a coach sees names only: no state, no amount, no tally, nothing to record", () => {
    const status = split({ amounts: false, paidState: false });
    const rows = splitRows(status);
    for (const row of rows) {
      expect(row.state).toBeUndefined();
      expect(row.amount).toBeUndefined();
      expect(row.unpaid).toBe(false);
      expect(row.label).toBe(row.name);
    }
    expect(splitFacts(status).tally).toBeUndefined();
    expect(splitFacts(status).unpaid).toBeUndefined();
  });
  it("only an unpaid share can be recorded at the desk", () => {
    const rows = splitRows(split({ amounts: true, paidState: true }));
    for (const row of rows)
      expect(row.unpaid).toBe(row.state?.word === "Not paid");
  });
  it("a booking paid in full is not a split", () => {
    const status = split({ amounts: true, paidState: true });
    expect(isShared(status)).toBe(true);
    expect(isShared({ ...status, rule: "full" })).toBe(false);
    expect(isShared(undefined)).toBe(false);
  });
  it("says a settlement's state, with its amount only when sent", () => {
    const status = split({ amounts: true, paidState: true });
    expect(
      splitFacts({
        ...status,
        settlement: { status: "owed", amountMinor: 4000 },
      }).settlement,
    ).toBe("Owed by the booker: $40.00");
    expect(
      splitFacts({ ...status, settlement: { status: "owed" } }).settlement,
    ).toBe("Owed by the booker");
  });
});

describe("balances owed", () => {
  const rows = () => demoBalancesOwed(now) as unknown as readonly BalanceOwed[];
  it("lists who owes what, in the venue's time, oldest game first", () => {
    const list = balanceRows(rows());
    expect(list.length).toBe(rows().length);
    for (const row of list) {
      expect(row.amount).toMatch(/^\$/);
      expect(row.label).toContain(row.title);
    }
    const starts = [...rows()]
      .sort(
        (a, b) => Date.parse(a.bookingStartsAt) - Date.parse(b.bookingStartsAt),
      )
      .map((row) => row.bookingId);
    expect(list.map((row) => row.bookingId)).toEqual(starts);
  });
  it("a waived balance cannot be waived again and shows its reason", () => {
    const base = rows()[0]!;
    const [row] = balanceRows([
      { ...base, status: "waived", waiveReason: "Court flooded" },
    ]);
    expect(row!.canWaive).toBe(false);
    expect(row!.status.word).toBe("Waived");
    expect(row!.meta).toContain("Waived: Court flooded");
  });
  it("a waiver needs a reason of at least three characters", () => {
    expect(waiveReasonReady("  ok ")).toBe(false);
    expect(waiveReasonReady("Rain")).toBe(true);
  });
  it("hides for a role the server refuses, and only then", () => {
    expect(refusedForRole({ data: { code: "FORBIDDEN" } })).toBe(true);
    expect(refusedForRole({ data: { code: "UNAUTHORIZED" } })).toBe(true);
    expect(refusedForRole({ data: { code: "INTERNAL_SERVER_ERROR" } })).toBe(
      false,
    );
    expect(refusedForRole(new Error("offline"))).toBe(false);
  });
});
