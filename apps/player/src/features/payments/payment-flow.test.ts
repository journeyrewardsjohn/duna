import { describe, expect, it, vi } from "vitest";
import {
  addPendingPayment,
  paymentResultCopy,
  resumePendingPayments,
  settlePayment,
  singleFlight,
  type ServerOutcome,
} from "./payment-flow";

const outcome = (
  value: ServerOutcome["outcome"],
  extra: Partial<ServerOutcome> = {},
): ServerOutcome => ({
  orderId: "order-1",
  outcome: value,
  receipt: {
    lines: [{ label: "3 credits", amountMinor: 3000 }],
    taxMinor: 0,
    totalMinor: 3000,
    currency: "USD",
    creditsApplied: 0,
  },
  ...extra,
});

function clock() {
  let time = 0;
  return {
    now: () => time,
    sleep: async (milliseconds: number) => {
      time += milliseconds;
    },
  };
}

describe("after the payment sheet", () => {
  it("resolves from the server's order once it is paid", async () => {
    const readOutcome = vi
      .fn()
      .mockResolvedValueOnce(outcome("pending"))
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(outcome("paid"));
    const onConfirming = vi.fn();
    const result = await settlePayment({
      present: async () => "completed",
      readOutcome,
      cancel: vi.fn(),
      onConfirming,
      ...clock(),
    });
    expect(result).toMatchObject({ kind: "paid" });
    expect(onConfirming).toHaveBeenCalledOnce();
    expect(readOutcome).toHaveBeenCalledTimes(3);
  });

  it("closing the sheet cancels on the server and says nothing was charged", async () => {
    const cancel = vi.fn().mockResolvedValue(outcome("cancelled"));
    const readOutcome = vi.fn();
    const result = await settlePayment({
      present: async () => "cancelled",
      readOutcome,
      cancel,
    });
    expect(result).toEqual({ kind: "not-charged", reason: "cancelled" });
    expect(cancel).toHaveBeenCalledOnce();
    expect(readOutcome).not.toHaveBeenCalled();
    expect(paymentResultCopy(result, "3 credits").body).toContain(
      "Nothing was charged",
    );
  });

  it("never reports cancelled for a payment that went through", async () => {
    const result = await settlePayment({
      present: async () => "cancelled",
      readOutcome: vi.fn(),
      cancel: async () => outcome("paid"),
    });
    expect(result.kind).toBe("paid");
  });

  it("a decline is reported as not charged", async () => {
    const result = await settlePayment({
      present: async () => "completed",
      readOutcome: async () => outcome("failed"),
      cancel: vi.fn(),
      ...clock(),
    });
    expect(result).toEqual({ kind: "not-charged", reason: "declined" });
  });

  it("stops waiting after a bounded time and says it will appear by itself", async () => {
    const time = clock();
    const readOutcome = vi.fn().mockResolvedValue(outcome("pending"));
    const result = await settlePayment({
      present: async () => "completed",
      readOutcome,
      cancel: vi.fn(),
      maxWaitMs: 10_000,
      ...time,
    });
    expect(result.kind).toBe("confirming");
    expect(time.now()).toBeLessThanOrEqual(10_000);
    expect(paymentResultCopy(result, "Membership").body).toContain(
      "appear by itself",
    );
  });

  it("a double tap opens one payment", async () => {
    const run = singleFlight<string>();
    const present = vi.fn(
      () => new Promise<string>((resolve) => setTimeout(() => resolve("x"), 5)),
    );
    const [first, second] = await Promise.all([run(present), run(present)]);
    expect(present).toHaveBeenCalledOnce();
    expect(first).toBe(second);
    await run(present);
    expect(present).toHaveBeenCalledTimes(2);
  });
});

describe("payments still being confirmed when the app closed", () => {
  const started = "2026-12-01T12:00:00.000Z";
  const now = Date.parse(started) + 60_000;

  it("are asked about again on the next open and forgotten once answered", async () => {
    let list = addPendingPayment([], {
      orderId: "a",
      title: "Membership",
      startedAt: started,
    });
    list = addPendingPayment(list, {
      paymentIntentId: "pi_b",
      title: "Court",
      startedAt: started,
    });
    list = addPendingPayment(list, {
      orderId: "a",
      title: "Membership",
      startedAt: started,
    });
    expect(list).toHaveLength(2);
    const result = await resumePendingPayments({
      list,
      now,
      readOutcome: async (payment) =>
        payment.orderId === "a" ? outcome("paid") : outcome("pending"),
    });
    expect(result.resolved.map((entry) => entry.payment.title)).toEqual([
      "Membership",
    ]);
    expect(result.remaining.map((entry) => entry.title)).toEqual(["Court"]);
  });

  it("keeps a payment it could not ask about, and drops one too old to matter", async () => {
    const result = await resumePendingPayments({
      list: [
        { orderId: "a", title: "A", startedAt: started },
        { orderId: "old", title: "Old", startedAt: "2026-11-01T00:00:00.000Z" },
      ],
      now,
      readOutcome: async () => {
        throw new Error("offline");
      },
    });
    expect(result.remaining.map((entry) => entry.title)).toEqual(["A"]);
    expect(result.resolved).toHaveLength(0);
  });
});
