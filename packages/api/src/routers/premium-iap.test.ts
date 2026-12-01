import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApiContext, createDemoActor } from "../context";
import { createCaller } from "../router";

// The mount (`player.premium`), its guards, and what it says with no
// database and no Apple credentials: nothing can be bought, and it says so.
describe("player.premium", () => {
  beforeEach(() => {
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_DEMO_MODE", "true");
    // Even with credentials present, the demo has nowhere to record a purchase.
    vi.stubEnv("APPLE_IAP_ISSUER_ID", "issuer");
    vi.stubEnv("APPLE_IAP_KEY_ID", "key");
    vi.stubEnv("APPLE_IAP_PRIVATE_KEY", "private");
  });
  afterEach(() => vi.unstubAllEnvs());

  const demo = () =>
    createCaller(createApiContext({ actor: createDemoActor() }));

  it("says in-app purchase is not available, and lists the plans without a price", async () => {
    const status = await demo().player.premium.status();
    expect(status.purchase).toMatchObject({
      available: false,
      reason: "not_configured",
    });
    expect(status.purchase.message).toMatch(/not available yet/);
    expect(status.entitlement).toMatchObject({ active: false, source: "none" });
    expect(status.appStore).toBeNull();
    expect(status.products.map((product) => product.productId)).toEqual([
      "com.duna.player.premium.monthly",
      "com.duna.player.premium.yearly",
      "com.duna.player.premiumplus.monthly",
      "com.duna.player.premiumplus.yearly",
    ]);
    expect(status.plans.map((plan) => plan.name)).toEqual([
      "Premium",
      "Premium+",
    ]);
    // No price anywhere in what the server sends: the app shows StoreKit's.
    expect(JSON.stringify(status)).not.toMatch(/\$|price|9\.99|999|2999/i);
  });

  it("lists only what the server enforces, with the plan's own hours", async () => {
    const [premium, plus] = (await demo().player.premium.status()).plans;
    expect(premium!.includes).toContain(
      "8 hours of uploaded video each month (4 hours without Premium)",
    );
    expect(premium!.includes).toContain(
      "2 hours of live broadcasting each month",
    );
    expect(plus!.includes).toContain(
      "30 hours of uploaded video each month (4 hours without Premium)",
    );
    expect(plus!.includes).toContain("8 hours of live broadcasting each month");
    // The picks grant is the server's own numbers, and says what credits are.
    expect(premium!.includes).toContain(
      "1,000 free-play credits for picks each month (100 without Premium). Free-play credits have no cash value",
    );
    for (const line of [...premium!.includes, ...plus!.includes]) {
      expect(line).not.toMatch(/insight|priority|rating history/i);
    }
  });

  it("answers a presented purchase with 'not available' and records nothing", async () => {
    const result = await demo().player.premium.verify({
      signedTransaction: "aaaaaaaaaa.bbbbbbbbbb.cccccccccc",
    });
    expect(result.outcome).toBe("unavailable");
  });

  it("needs a signed-in person, and an adult to present a purchase", async () => {
    const anonymous = createCaller(createApiContext({ useDemoActor: false }));
    await expect(anonymous.player.premium.status()).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    const junior = createCaller(
      createApiContext({
        actor: { ...createDemoActor(), ageBand: "13-17" as never },
      }),
    );
    await expect(
      junior.player.premium.verify({
        signedTransaction: "aaaaaaaaaa.bbbbbbbbbb.cccccccccc",
      }),
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    expect((await junior.player.premium.status()).purchase.available).toBe(
      false,
    );
  });
});
