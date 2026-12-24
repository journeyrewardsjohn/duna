import { describe, expect, it, vi } from "vitest";
import { GET, POST } from "./route";

function request(body: unknown, headers?: HeadersInit) {
  return new Request("https://duna.coach/api/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

describe("Duna MCP transport", () => {
  it("negotiates the stable Streamable HTTP protocol", async () => {
    const response = await POST(
      request({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2025-11-25" },
      }),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("MCP-Protocol-Version")).toBe("2025-11-25");
    const payload = await response.json();
    expect(payload.result.protocolVersion).toBe("2025-11-25");
    expect(payload.result.capabilities.tools).toEqual({ listChanged: false });
    expect(payload.result.capabilities.resources).toEqual({
      subscribe: false,
      listChanged: false,
    });
  });

  it("lists discovery tools without exposing super-admin tools", async () => {
    const previous = process.env.NEXT_PUBLIC_DEMO_MODE;
    process.env.NEXT_PUBLIC_DEMO_MODE = "false";
    try {
      const response = await POST(
        request({ jsonrpc: "2.0", id: "tools", method: "tools/list" }),
      );
      const payload = await response.json();
      const names = payload.result.tools.map(
        (tool: { name: string }) => tool.name,
      );
      expect(names).toContain("search_events");
      expect(names).toContain("search_duna");
      expect(names).toContain("get_match");
      expect(names).toContain("get_team");
      expect(names).toContain("find_where_to_watch");
      expect(names).toContain("find_booking_options");
      expect(names).not.toContain("resolve_player_identity");
    } finally {
      if (previous === undefined) delete process.env.NEXT_PUBLIC_DEMO_MODE;
      else process.env.NEXT_PUBLIC_DEMO_MODE = previous;
    }
  });

  it("publishes Markdown resources, templates, and common-question prompts", async () => {
    const resources = await POST(
      request({ jsonrpc: "2.0", id: 2, method: "resources/list" }),
    ).then((response) => response.json());
    expect(resources.result.resources).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ uri: "duna://guide/agents" }),
        expect.objectContaining({ uri: "duna://discover" }),
      ]),
    );
    const guide = await POST(
      request({
        jsonrpc: "2.0",
        id: "guide",
        method: "resources/read",
        params: { uri: "duna://guide/agents" },
      }),
    ).then((response) => response.json());
    expect(guide.result.contents[0]).toMatchObject({
      uri: "duna://guide/agents",
      mimeType: "text/markdown",
    });
    expect(guide.result.contents[0].text).toContain("# Duna agent guide");

    const templates = await POST(
      request({
        jsonrpc: "2.0",
        id: 3,
        method: "resources/templates/list",
      }),
    ).then((response) => response.json());
    expect(templates.result.resourceTemplates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ uriTemplate: "duna://events/{slug}" }),
        expect.objectContaining({ uriTemplate: "duna://players/{identifier}" }),
        expect.objectContaining({ uriTemplate: "duna://venues/{venueId}" }),
      ]),
    );

    const prompts = await POST(
      request({ jsonrpc: "2.0", id: 4, method: "prompts/list" }),
    ).then((response) => response.json());
    expect(prompts.result.prompts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "answer_where_to_watch" }),
        expect.objectContaining({ name: "find_play_or_coaching" }),
      ]),
    );
  });

  it("keeps the previous stable protocol available during migration", async () => {
    const response = await POST(
      request({
        jsonrpc: "2.0",
        id: 5,
        method: "initialize",
        params: { protocolVersion: "2025-06-18" },
      }),
    );
    expect(response.headers.get("MCP-Protocol-Version")).toBe("2025-06-18");
    const payload = await response.json();
    expect(payload.result.protocolVersion).toBe("2025-06-18");
  });

  it("rejects unsupported protocol versions", async () => {
    const response = await POST(
      request(
        { jsonrpc: "2.0", id: 1, method: "ping" },
        { "mcp-protocol-version": "2024-11-05" },
      ),
    );
    expect(response.status).toBe(400);
  });

  it("rejects foreign browser origins and GET sessions", async () => {
    const response = await POST(
      request(
        { jsonrpc: "2.0", id: 1, method: "ping" },
        { origin: "https://attacker.example" },
      ),
    );
    expect(response.status).toBe(403);
    expect(GET().status).toBe(405);
  });

  it("gives a club's assistant the website tools, and no way to publish", async () => {
    vi.stubEnv("NEXT_PUBLIC_DEMO_MODE", "true");
    vi.stubEnv("NEXT_PUBLIC_HQ_URL", "https://hq.example.com");
    try {
      const call = async (name: string, args: unknown = {}) => {
        const response = await POST(
          request(
            {
              jsonrpc: "2.0",
              id: name,
              method: "tools/call",
              params: { name, arguments: args },
            },
            { cookie: "duna-demo-persona=club-owner" },
          ),
        );
        return (await response.json()).result;
      };
      const listed = await POST(
        request(
          { jsonrpc: "2.0", id: "tools", method: "tools/list" },
          { cookie: "duna-demo-persona=club-owner" },
        ),
      ).then((response) => response.json());
      const names: string[] = listed.result.tools.map(
        (tool: { name: string }) => tool.name,
      );
      expect(names).toEqual(
        expect.arrayContaining([
          "list_websites",
          "list_website_files",
          "propose_website_change",
          "ask_duna_for_website_change",
        ]),
      );
      expect(names.filter((name) => /publish|restore|undo/.test(name))).toEqual(
        [],
      );

      const { sites } = (await call("list_websites")).structuredContent;
      const { changes } = (
        await call("get_website", { siteId: sites[0].siteId })
      ).structuredContent;
      const change = await call("get_website_change", {
        changeId: changes[0].changeId,
      });
      expect(change.structuredContent.reviewUrl).toBe(
        `https://hq.example.com/website?change=${changes[0].changeId}`,
      );
      expect((await call("get_website", { siteId: "nope" })).isError).toBe(
        true,
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
