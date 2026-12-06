import {
  demoBalancesOwed,
  demoOperatorSharedBooking,
  demoSharedIds,
  resetDemoSharedBookings,
} from "@duna/core/demo/shared-bookings";
import { beforeEach, describe, expect, it } from "vitest";
import {
  balanceRows,
  deskConfirm,
  isShared,
  refusalWords,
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

describe("recording a share paid at the desk", () => {
  const quote = {
    participantId: "p-1",
    displayName: "Jonah Kim",
    amountMinor: 2000,
    currency: "USD",
    payable: true,
  };

  it("shows the server's one amount in the confirmation", () => {
    const confirm = deskConfirm({ kind: "ready", quote }, "Jonah");
    expect(confirm.title).toBe("Record $20.00 from Jonah Kim");
    expect(confirm.verb).toBe("Record $20.00");
    expect(confirm.amount).toBe("$20.00");
    expect(confirm.ready).toBe(true);
    expect(confirm.hint).toBeUndefined();
  });

  it("cannot be confirmed before the amount arrives, and never shows one of its own", () => {
    for (const state of [undefined, { kind: "loading" as const }]) {
      const confirm = deskConfirm(state, "Jonah");
      expect(confirm.ready).toBe(false);
      expect(confirm.amount).toBeUndefined();
      expect(confirm.title).not.toMatch(/\$/);
      expect(confirm.name).toBe("Jonah");
    }
  });

  it("says the server's words when it refuses, and why a paid share can't be recorded", () => {
    const refused = deskConfirm(
      { kind: "refused", message: "That share was not found." },
      "Jonah",
    );
    expect(refused.ready).toBe(false);
    expect(refused.hint).toBe("That share was not found.");
    const paid = deskConfirm(
      { kind: "ready", quote: { ...quote, payable: false } },
      "Jonah",
    );
    expect(paid.ready).toBe(false);
    expect(paid.hint).toContain("already paid");
  });

  it("offers the desk action for an unpaid share, and asks the server when it sent no state", () => {
    const manager = splitRows(split({ amounts: true, paidState: true }));
    expect(manager.every((row) => (row.desk === "unpaid") === row.unpaid)).toBe(
      true,
    );
    // A coach gets names only: no amount in the list, and the sheet asks.
    const status = split({ amounts: false, paidState: false });
    const coach = splitRows(status);
    expect(coach.every((row) => row.amount === undefined)).toBe(true);
    coach.forEach((row, index) => {
      expect(row.desk).toBe(status.shares[index]!.owner ? undefined : "ask");
    });
  });

  it("keeps Duna's sentence from a refusal and falls back otherwise", () => {
    expect(refusalWords(new Error("The share is already paid."), "x")).toBe(
      "The share is already paid.",
    );
    expect(refusalWords(new Error('{"code":500}'), "Try again.")).toBe(
      "Try again.",
    );
    expect(refusalWords(undefined, "Try again.")).toBe("Try again.");
  });
});
