/**
 * Marketing in demo mode (no Duna Database), the way CI and Playwright run
 * it: the payment audience is hidden from a coach and shown to an owner,
 * and a campaign's review sends nothing until a confirm with its hash.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApiContext, createDemoActor } from "../../context";
import { createCaller } from "../../router";
import { resetDemoCampaigns } from "./demo";

const caller = (role: "owner" | "coach" | "front-desk") =>
  createCaller(createApiContext({ actor: createDemoActor([role]) }));

beforeEach(() => {
  vi.stubEnv("DATABASE_URL", "");
  resetDemoCampaigns();
});
afterEach(() => vi.unstubAllEnvs());

describe("marketing in demo mode", () => {
  it("hides a payment audience's rule and members from a coach only", async () => {
    const owner = await caller("owner").operator.marketing.audiences();
    const coach = await caller("coach").operator.marketing.audiences();
    const ownerView = owner.audiences.find((a) => a.usesPaymentFacts)!;
    const coachView = coach.audiences.find((a) => a.usesPaymentFacts)!;
    expect(ownerView).toMatchObject({ restricted: false });
    expect(ownerView.ruleAst).toBeDefined();
    expect(coachView).toMatchObject({ restricted: true, members: [] });
    expect(coachView.ruleAst).toBeUndefined();
    expect(owner.canUseRules).toBe(true);
    expect(coach.canUseRules).toBe(false);
    await expect(
      caller("coach").operator.marketing.reviewCampaign({
        name: "Reminder",
        audienceId: coachView.id,
        body: "Hello",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("reviews, refuses a changed hash, and sends only on confirm", async () => {
    const api = caller("owner").operator.marketing;
    const { audiences } = await api.audiences();
    const players = audiences.find((a) => !a.usesPaymentFacts)!;
    const review = await api.reviewCampaign({
      name: "Spring clinics",
      audienceId: players.id,
      body: "Spring clinics open on Monday.",
    });
    expect(review.recipientCount).toBe(players.estimatedSize);
    expect(review.recipients.every((r) => r.channel === "duna")).toBe(true);
    const before = await api.campaign({ campaignId: review.campaignId });
    expect(before).toMatchObject({ status: "ready", deliveries: [] });
    await expect(
      api.confirmCampaign({
        campaignId: review.campaignId,
        reviewHash: "0".repeat(64),
        idempotencyKey: crypto.randomUUID(),
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    const sent = await api.confirmCampaign({
      campaignId: review.campaignId,
      reviewHash: review.reviewHash,
      idempotencyKey: crypto.randomUUID(),
    });
    expect(sent.status).toBe("sent");
    expect(sent.deliveries).toHaveLength(review.recipientCount);
    const { campaigns } = await api.campaigns();
    expect(campaigns).toEqual([
      expect.objectContaining({ name: "Spring clinics", status: "sent" }),
    ]);
  });

  it("reaches a junior's guardian when everyone is chosen", async () => {
    const review = await caller("owner").operator.marketing.reviewCampaign({
      name: "Club news",
      audienceId: "everyone",
      body: "The courts reopen on Saturday.",
    });
    expect(
      review.recipients.find((r) => r.guardianOf === "Ava Patel"),
    ).toMatchObject({ displayName: "Elena Patel", channel: "duna" });
    expect(review.guardianNote).toBeTruthy();
  });

  it("refuses a role that can't propose messages", async () => {
    await expect(
      caller("front-desk").operator.marketing.reviewCampaign({
        name: "Club news",
        audienceId: "everyone",
        body: "Hello",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
