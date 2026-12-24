import { describe, expect, it } from "vitest";
import {
  atTheEnd,
  noticePage,
  pageScript,
  redirectPath,
  requestHeaders,
  responseHeaders,
} from "./site-preview";

describe("a club site's preview", () => {
  it("never hands the visitor's cookies or sign-in to the site", () => {
    const sent = requestHeaders(
      new Headers({
        accept: "text/html",
        authorization: "Bearer secret",
        cookie: "wos-session=secret",
        rsc: "1",
      }),
      "_vercel_jwt=pass",
    );
    expect(Object.fromEntries(sent)).toEqual({
      accept: "text/html",
      cookie: "_vercel_jwt=pass",
      rsc: "1",
    });
  });

  it("sets no cookies, isn't kept or indexed, and only opens in its frame", () => {
    const answer = responseHeaders(
      new Headers({
        "content-type": "text/html",
        "content-security-policy": "img-src https:; frame-ancestors 'none'",
        "set-cookie": "session=1",
        "x-frame-options": "DENY",
        "x-vercel-id": "iad1",
      }),
      { path: "/", frames: ["https://hq.duna.coach", "https://club.example"] },
    );
    expect(Object.fromEntries(answer)).toEqual({
      "cache-control": "private, no-store",
      "content-security-policy":
        "img-src https:; frame-ancestors https://hq.duna.coach https://club.example",
      "content-type": "text/html",
      "referrer-policy": "same-origin",
      "x-robots-tag": "noindex, nofollow",
    });
  });

  it("follows redirects inside the site and nowhere else", () => {
    const own = ["https://build.example", "https://club.example"];
    expect(redirectPath("/b?x=1", "/a", own)).toBe("/b?x=1");
    expect(redirectPath("c", "/a/b", own)).toBe("/a/c");
    expect(redirectPath("https://club.example/b", "/a", own)).toBe("/b");
    expect(redirectPath("https://else.example/b", "/a", own)).toBeUndefined();
    expect(redirectPath("//else.example", "/a", own)).toBeUndefined();
  });

  it("adds its script after the page, and escapes what it shows", async () => {
    const page = new Response("<main>Hi</main>").body!.pipeThrough(
      atTheEnd(pageScript("https://hq.duna.coach")),
    );
    expect(await new Response(page).text()).toMatch(
      /^<main>Hi<\/main><script>/,
    );
    expect(noticePage("<b>", '"', { href: '">', label: "x" })).not.toMatch(
      /<b>|"">/,
    );
  });
});
