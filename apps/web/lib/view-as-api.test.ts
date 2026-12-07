import { describe, expect, it } from "vitest";
import { viewAsApiAllowed } from "./view-as-api";

describe("API routes while viewing as a demo member", () => {
  it("refuses routes that resolve their own actor", () => {
    for (const [path, method] of [
      ["/api/messaging/inbox", "GET"],
      ["/api/messaging/conversations/1/read", "POST"],
      ["/api/duna-ai", "POST"],
      ["/api/duna-ai/transcribe", "POST"],
      ["/api/player-media/native-upload", "POST"],
      ["/api/player-media/upload", "POST"],
      ["/api/mcp", "POST"],
      ["/api/mcp", "GET"],
      ["/api/operator/product-media", "POST"],
      ["/api/video/view", "POST"],
      ["/api/search", "POST"],
      ["/api/searchable", "GET"],
    ] as const) {
      expect(viewAsApiAllowed(path, method), `${method} ${path}`).toBe(false);
    }
  });

  it("keeps view-as, tRPC, error reports and public reads", () => {
    for (const [path, method] of [
      ["/api/demo/view-as/exit", "GET"],
      ["/api/trpc/player.dashboard", "POST"],
      ["/api/observability/client-errors", "POST"],
      ["/api/livekit/token", "POST"],
      ["/api/live/beach-open/snapshot", "GET"],
      ["/api/search", "GET"],
      ["/app", "POST"],
    ] as const) {
      expect(viewAsApiAllowed(path, method), `${method} ${path}`).toBe(true);
    }
  });
});
