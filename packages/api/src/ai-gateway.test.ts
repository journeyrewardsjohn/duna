import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { Agent } from "@openai/agents";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createAiGatewayRunner } from "./ai-gateway";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("the gateway runner", () => {
  it("answers nothing when Duna's AI is not configured", () => {
    vi.stubEnv("AI_GATEWAY_API_KEY", "");
    vi.stubEnv("VERCEL_AI_GATEWAY_API_KEY", "");
    vi.stubEnv("VERCEL_OIDC_TOKEN", "");
    vi.stubEnv("OPENAI_API_KEY", "sk-not-used");
    expect(createAiGatewayRunner({ feature: "test" })).toBeUndefined();
  });

  it("sends an agent's request to the gateway with its key, tag and fallbacks", async () => {
    vi.stubEnv("AI_GATEWAY_API_KEY", "gateway-key");
    vi.stubEnv("OPENAI_API_KEY", "");
    const calls: { url: string; auth: string | null; body: unknown }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const request = new Request(input, init);
        calls.push({
          url: request.url,
          auth: request.headers.get("authorization"),
          body: JSON.parse(await request.text()),
        });
        return new Response(
          JSON.stringify({
            id: "resp_1",
            object: "response",
            created_at: 0,
            status: "completed",
            model: "openai/gpt-5.6-sol",
            output: [
              {
                id: "msg_1",
                type: "message",
                role: "assistant",
                status: "completed",
                content: [
                  {
                    type: "output_text",
                    text: JSON.stringify({ ok: true }),
                    annotations: [],
                  },
                ],
              },
            ],
            usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }),
    );
    const runner = createAiGatewayRunner({
      feature: "test",
      model: "openai/gpt-5.6-sol",
    })!;
    const agent = new Agent({
      name: "Test",
      model: "openai/gpt-5.6-sol",
      outputType: z.object({ ok: z.boolean() }),
      modelSettings: { reasoning: { effort: "low" } },
      instructions: "Answer.",
    });
    const result = await runner.run(agent, "hello", { maxTurns: 1 });
    expect(result.finalOutput).toEqual({ ok: true });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("https://ai-gateway.vercel.sh/v1/responses");
    expect(calls[0]!.auth).toBe("Bearer gateway-key");
    expect(calls[0]!.body).toMatchObject({
      model: "openai/gpt-5.6-sol",
      reasoning: { effort: "low" },
      providerOptions: {
        gateway: {
          models: ["openai/gpt-6.1-sol", "openai/gpt-6-sol"],
          tags: ["feature:test"],
        },
      },
    });
  });
});

/**
 * The production failure this guards: an agent run with `run()` ignores the
 * gateway provider and asks for an OpenAI key. Model calls go through
 * `ai-gateway.ts` (agents) or `@duna/core/ai-gateway` (plain requests) only.
 */
describe("no model call bypasses the gateway module", () => {
  const root = join(__dirname, "../../..");
  const roots = [
    "packages/api/src",
    "packages/api/scripts",
    "apps/hq",
    "apps/web",
  ];
  const skip = /node_modules|\.next|\.eve|\.turbo|dist|\.test\.tsx?$/;
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (skip.test(path)) continue;
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.tsx?$/.test(name)) files.push(path);
    }
  };
  for (const dir of roots) walk(join(root, dir));

  it("finds the source", () => {
    expect(files.length).toBeGreaterThan(500);
  });

  it.each([
    ["a hard-coded gateway address", /ai-gateway\.vercel\.sh/],
    [
      "a gateway or provider key read directly",
      /AI_GATEWAY_API_KEY|VERCEL_OIDC_TOKEN|OPENAI_API_KEY/,
    ],
    [
      "an agent run without the gateway Runner",
      /\b(?:run|Runner|OpenAIProvider)\b[^;]*from "@openai\/agents"/,
    ],
  ])("has no %s", (_name, pattern) => {
    const allowed = new Set(["packages/api/src/ai-gateway.ts"]);
    const found = files
      .map((file) => relative(root, file))
      .filter((file) => !allowed.has(file))
      .filter((file) => pattern.test(readFileSync(join(root, file), "utf8")));
    expect(found).toEqual([]);
  });
});
