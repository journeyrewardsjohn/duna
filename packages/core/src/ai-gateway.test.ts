import { describe, expect, it } from "vitest";
import {
  aiGatewayBody,
  aiGatewayFallbackModels,
  aiGatewayModelId,
  aiGatewayOptions,
  resolveAiGatewayCredential,
  resolveAiGatewayCredentialSource,
} from "./ai-gateway";

describe("AI gateway", () => {
  it("prefers a gateway key, then the request's token, then the deployment's", () => {
    expect(resolveAiGatewayCredential(undefined, {})).toBeUndefined();
    expect(
      resolveAiGatewayCredential("request", { VERCEL_OIDC_TOKEN: "deploy" }),
    ).toBe("request");
    expect(
      resolveAiGatewayCredential("request", {
        VERCEL_OIDC_TOKEN: "deploy",
        AI_GATEWAY_API_KEY: " key ",
      }),
    ).toBe("key");
    expect(
      resolveAiGatewayCredentialSource(undefined, {
        VERCEL_AI_GATEWAY_API_KEY: "key",
      }),
    ).toBe("api-key");
    expect(
      resolveAiGatewayCredentialSource(undefined, { VERCEL_OIDC_TOKEN: "t" }),
    ).toBe("oidc");
  });

  it("never reads a provider's own key", () => {
    expect(
      resolveAiGatewayCredential(undefined, { OPENAI_API_KEY: "sk" }),
    ).toBeUndefined();
  });

  it("qualifies bare model ids", () => {
    expect(aiGatewayModelId("gpt-5.6-luna")).toBe("openai/gpt-5.6-luna");
    expect(aiGatewayModelId("moonshotai/kimi-k3")).toBe("moonshotai/kimi-k3");
  });

  it("falls back to sibling models, never to the primary", () => {
    expect(aiGatewayFallbackModels("openai/gpt-5.6-sol", {})).toEqual([
      "openai/gpt-6.1-sol",
      "openai/gpt-6-sol",
    ]);
    expect(aiGatewayFallbackModels("openai/gpt-5.6-luna", {})).toEqual([]);
    expect(
      aiGatewayFallbackModels("openai/gpt-5.6-luna", {
        AI_GATEWAY_FALLBACK_MODELS: "gpt-6-luna, openai/gpt-5.6-luna",
      }),
    ).toEqual(["openai/gpt-6-luna"]);
    expect(
      aiGatewayFallbackModels("openai/gpt-5.6-sol", {
        AI_GATEWAY_FALLBACK_MODELS: "off",
      }),
    ).toEqual([]);
  });

  it("tags a request with its feature and keeps the body", () => {
    expect(
      aiGatewayBody("drill-builder", { model: "gpt-6-sol", store: false }, {}),
    ).toEqual({
      model: "openai/gpt-6-sol",
      store: false,
      providerOptions: {
        gateway: {
          models: ["openai/gpt-6.1-sol", "openai/gpt-5.6-sol"],
          tags: ["feature:drill-builder"],
        },
      },
    });
    expect(
      aiGatewayBody(
        "x",
        { model: "openai/gpt-5.6-luna" },
        {
          AI_GATEWAY_TAGS: "off",
        },
      ),
    ).toEqual({ model: "openai/gpt-5.6-luna" });
  });

  it("asks for zero data retention only when told to", () => {
    expect(aiGatewayOptions("safety", { zeroDataRetention: true }, {})).toEqual(
      { tags: ["feature:safety"], zeroDataRetention: true },
    );
    expect(aiGatewayOptions("safety", {}, {})).toEqual({
      tags: ["feature:safety"],
    });
  });
});
