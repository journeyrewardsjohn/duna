import { describe, expect, it, vi } from "vitest";
import {
  notifyMomentsShareRevoked,
  onMomentsShareRevoked,
} from "./revoke-hook";

describe("the share revoke hook", () => {
  it("runs every clean-up with the token before it returns", async () => {
    const seen: string[] = [];
    const off = onMomentsShareRevoked(async (token) => {
      await Promise.resolve();
      seen.push(token);
    });
    await notifyMomentsShareRevoked("token-1");
    expect(seen).toEqual(["token-1"]);
    off();
    await notifyMomentsShareRevoked("token-2");
    expect(seen).toEqual(["token-1"]);
  });

  it("reports a failed clean-up and never throws", async () => {
    const report = vi.fn();
    const off = onMomentsShareRevoked(() => {
      throw new Error("storage");
    });
    await expect(
      notifyMomentsShareRevoked("token-3", report),
    ).resolves.toBeUndefined();
    expect(report).toHaveBeenCalledTimes(1);
    off();
  });
});
