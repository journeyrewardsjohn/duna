import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { lookupInstagramProfile, normalizeInstagramHandle } from "./instagram";

const fetchMock = vi.fn();
beforeEach(() => {
  vi.stubEnv("SERP_API_KEY", "server-only-test-key");
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Instagram lookup", () => {
  it("normalizes a handle and refuses URLs and impossible names", () => {
    expect(normalizeInstagramHandle(" @Sand.Player_1 ")).toBe("sand.player_1");
    for (const value of [
      "",
      "a..b",
      ".a",
      "a.",
      "a/b",
      "https://instagram.com/test",
      "a".repeat(31),
    ]) {
      expect(normalizeInstagramHandle(value)).toBeNull();
    }
  });

  it("uses the profile_id contract, returns public fields only and caches", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          profile_results: {
            username: "qa_contract",
            full_name: "Test Player",
            serpapi_profile_pic_url: "https://serpapi.com/images/example.jpg",
            posts: 112,
            followers: 25,
            following: 15,
            biography: "not returned",
          },
        }),
      ),
    );
    const result = await lookupInstagramProfile("@QA_Contract");
    const url = fetchMock.mock.calls[0]?.[0] as URL;
    expect(url.origin).toBe("https://serpapi.com");
    expect(url.searchParams.get("engine")).toBe("instagram_profile");
    expect(url.searchParams.get("profile_id")).toBe("qa_contract");
    expect(result).toEqual({
      status: "found",
      profile: {
        handle: "qa_contract",
        name: "Test Player",
        avatarUrl: "https://serpapi.com/images/example.jpg",
        posts: 112,
        followers: 25,
        following: 15,
      },
    });
    expect(JSON.stringify(result)).not.toContain("server-only");
    await lookupInstagramProfile("qa_contract");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("never shows another account or an unsafe image", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ profile_results: { username: "other" } })),
    );
    expect((await lookupInstagramProfile("qa_mismatch")).status).toBe(
      "not-found",
    );
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          profile_results: {
            username: "qa_unsafe",
            profile_pic_url: "http://127.0.0.1/private",
          },
        }),
      ),
    );
    const unsafe = await lookupInstagramProfile("qa_unsafe");
    expect(unsafe.status === "found" && unsafe.profile.avatarUrl).toBeNull();
  });

  it("degrades honestly without the key", async () => {
    vi.stubEnv("SERP_API_KEY", "");
    expect(await lookupInstagramProfile("qa_no_key")).toMatchObject({
      status: "not-configured",
      handle: "qa_no_key",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
