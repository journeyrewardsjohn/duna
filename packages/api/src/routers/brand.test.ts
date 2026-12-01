import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApiContext, createDemoActor } from "../context";
import { createCaller } from "../router";

// The brand seam in demo mode (no database): mounted, behind sign-in and
// scope, honest about what is set up, and never calling the video service.
describe("brand router seam", () => {
  beforeEach(() => {
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_DEMO_MODE", "true");
    vi.stubEnv("HIGGSFIELD_API_TOKEN", "");
    vi.stubEnv("HIGGSFIELD_WORKSPACE_ID", "");
  });
  afterEach(() => vi.unstubAllEnvs());

  const as = (...roles: Parameters<typeof createDemoActor>[0] & string[]) =>
    createCaller(createApiContext({ actor: createDemoActor(roles) }));
  const request = {
    motionStyle: "water-light" as const,
    inspirationAssetIds: [],
    confirmed: true as const,
    idempotencyKey: "15000000-0000-4000-8000-000000000001",
  };

  it("shows the studio to staff who can read sessions, and says who may edit", async () => {
    const owner = await as("owner").operator.brand.studio();
    expect(owner.canEdit).toBe(true);
    expect(owner.cardBackground).toMatchObject({
      configured: false,
      allowance: { limit: 10 },
      limits: { promptMaxLength: 400, inspirationMax: 3 },
    });
    expect(owner.cardBackground.motionStyles).toHaveLength(4);
    expect(owner.logo.improveAvailable).toBe(false);
    const manager = await as("manager").operator.brand.studio();
    expect(manager.canEdit).toBe(false);
  });

  it("is configured only when both settings are present", async () => {
    vi.stubEnv("HIGGSFIELD_API_TOKEN", "set");
    vi.stubEnv("HIGGSFIELD_WORKSPACE_ID", "set");
    const studio = await as("owner").operator.brand.studio();
    expect(studio.cardBackground.configured).toBe(true);
    expect(studio.logo.improveAvailable).toBe(true);
  });

  it("keeps the seam behind sign-in and scopes", async () => {
    const anonymous = createCaller(createApiContext({ useDemoActor: false }));
    await expect(anonymous.operator.brand.studio()).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    await expect(as("player").operator.brand.studio()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(
      anonymous.player.brand.cardBackgrounds({ organizationIds: [] }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(
      as("player").player.brand.cardBackgrounds({ organizationIds: [] }),
    ).resolves.toEqual([]);
  });

  it("changes nothing on demo data and never reaches the video service", async () => {
    const fetched = vi.fn();
    vi.stubGlobal("fetch", fetched);
    await expect(
      as("owner").operator.brand.requestCardBackground(request),
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    expect(fetched).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("refuses more than three inspirations and a style Duna does not offer", async () => {
    const owner = as("owner");
    await expect(
      owner.operator.brand.requestCardBackground({
        ...request,
        inspirationAssetIds: Array.from(
          { length: 4 },
          (_, index) => `15000000-0000-4000-8000-00000000001${index}`,
        ),
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      owner.operator.brand.requestCardBackground({
        ...request,
        // @ts-expect-error not one of the four styles
        motionStyle: "strobe",
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});
