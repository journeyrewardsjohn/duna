import { describe, expect, it } from "vitest";
import {
  STREAM_LINK_MAX_LENGTH,
  acceptedStreamServices,
  acceptedStreamServicesMessage,
  defaultStreamHostRules,
  isAllowedStreamHost,
  isFramableStreamEmbed,
  matchStreamHost,
  parseStreamEmbedTemplate,
  parseStreamHostPattern,
  parseStreamLink,
  streamFrameSources,
  type StreamHostRule,
} from "./stream-links";

const list: readonly StreamHostRule[] = defaultStreamHostRules;
const verdict = (url: unknown) => isAllowedStreamHost(url, list);
const reason = (url: unknown) => {
  const result = verdict(url);
  return result.allowed ? "allowed" : result.reason;
};

const cloudflareId = "0123456789abcdef0123456789abcdef";

describe("isAllowedStreamHost: the owner's five services", () => {
  it.each([
    [
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10s",
      "YouTube",
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    ],
    [
      "https://youtube.com/live/dQw4w9WgXcQ?feature=share",
      "YouTube",
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    ],
    [
      "https://m.youtube.com/watch?v=dQw4w9WgXcQ",
      "YouTube",
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    ],
    [
      "https://youtu.be/dQw4w9WgXcQ",
      "YouTube",
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    ],
    [
      "https://youtube-nocookie.com/embed/dQw4w9WgXcQ",
      "YouTube",
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    ],
    [
      `https://customer-abc123.cloudflarestream.com/${cloudflareId}/watch`,
      "Cloudflare Stream",
      `https://customer-abc123.cloudflarestream.com/${cloudflareId}/iframe`,
    ],
    [
      `https://watch.cloudflarestream.com/${cloudflareId}`,
      "Cloudflare Stream",
      `https://iframe.cloudflarestream.com/${cloudflareId}`,
    ],
    [
      `https://watch.videodelivery.net/${cloudflareId}`,
      "Cloudflare Stream",
      `https://iframe.videodelivery.net/${cloudflareId}`,
    ],
    [
      "https://vimeo.com/76979871",
      "Vimeo",
      "https://player.vimeo.com/video/76979871",
    ],
    [
      "https://player.vimeo.com/video/76979871?h=abc",
      "Vimeo",
      "https://player.vimeo.com/video/76979871",
    ],
  ])("%s embeds", (url, service, embedUrl) => {
    expect(verdict(url)).toMatchObject({
      allowed: true,
      service,
      mode: "embed",
      embedUrl,
    });
  });

  it.each([
    ["https://volleyballworld.com/beach/live", "Volleyball World"],
    ["https://www.volleyballworld.com/", "Volleyball World"],
    ["https://tv.volleyballworld.com/live/abc", "Volleyball World"],
    ["https://avp.com/watch", "AVP"],
    ["https://www.avp.com/event/huntington-beach/", "AVP"],
    // An allowed host with no stream id in the link opens outside.
    ["https://www.youtube.com/@avpbeach/streams", "YouTube"],
    ["https://vimeo.com/event/12345", "Vimeo"],
  ])("%s opens outside", (url, service) => {
    const result = verdict(url);
    expect(result).toMatchObject({
      allowed: true,
      service,
      mode: "open-outside",
    });
    expect(result).not.toHaveProperty("embedUrl");
  });

  it("normalises case and surrounding space before comparing", () => {
    expect(
      verdict("  HTTPS://WWW.YouTube.COM/watch?v=dQw4w9WgXcQ \n"),
    ).toMatchObject({
      allowed: true,
      host: "www.youtube.com",
      url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    });
  });

  it("drops the fragment from the address it opens", () => {
    expect(verdict("https://avp.com/watch#<script>")).toMatchObject({
      allowed: true,
      url: "https://avp.com/watch",
    });
  });
});

describe("isAllowedStreamHost: hostile links are refused", () => {
  it.each([
    [
      "https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ",
      "host-not-allowed",
    ],
    ["https://evil-youtube.com/watch?v=dQw4w9WgXcQ", "host-not-allowed"],
    ["https://notyoutube.com/", "host-not-allowed"],
    ["https://evil.example/youtube.com", "host-not-allowed"],
    ["https://evil.example/?u=https://youtube.com/", "host-not-allowed"],
    ["https://evil.example#youtube.com", "host-not-allowed"],
    ["https://sub.www.youtube.com/", "host-not-allowed"],
    ["https://youtube.com@evil.example/", "credentials"],
    ["https://user:pass@youtube.com/", "credentials"],
    ["https://@youtube.com/", "credentials"],
    ["https://youtube.com:443/", "port"],
    ["https://youtube.com:8443/watch", "port"],
    ["https://youtube.com:/", "port"],
    ["https://youtube.com./watch", "trailing-dot"],
    ["https://www.youtube.com../", "trailing-dot"],
    ["https://127.0.0.1/", "ip-address"],
    ["https://2130706433/", "ip-address"],
    ["https://0x7f.0.0.1/", "ip-address"],
    ["https://0177.0.0.1/", "ip-address"],
    ["https://[::1]/", "ip-address"],
    ["https://[::ffff:8.8.8.8]/", "ip-address"],
    ["https://169.254.169.254/latest/meta-data", "ip-address"],
    // Cyrillic "у" and "о" in place of the Latin letters.
    ["https://уоutube.com/", "lookalike-host"],
    ["https://xn--utube-6ve7a.com/", "lookalike-host"],
    ["https://www.xn--80ak6aa92e.com/", "lookalike-host"],
    // Fullwidth letters, which a URL parser would fold to "youtube.com".
    ["https://ｙｏｕｔｕｂｅ.com/", "lookalike-host"],
    ["https://youtube。com/", "lookalike-host"],
    ["https://you​tube.com/", "lookalike-host"],
    ["https://youtube%2ecom/", "invalid-host"],
    ["https://youtube.com%2f.evil.example/", "invalid-host"],
    ["https://localhost/", "invalid-host"],
    ["https://youtube/", "invalid-host"],
    ["https://-youtube.com/", "invalid-host"],
    ["https://you_tube.com/", "invalid-host"],
    ["https:///youtube.com/", "invalid-host"],
    ["http://youtube.com/watch?v=dQw4w9WgXcQ", "not-https"],
    ["javascript:alert(1)", "not-https"],
    ["JaVaScRiPt:alert(1)//https://youtube.com/", "not-https"],
    ["data:text/html,<script>alert(1)</script>", "not-https"],
    ["file:///etc/passwd", "not-https"],
    ["ftp://youtube.com/", "not-https"],
    ["blob:https://youtube.com/abc", "not-https"],
    ["https:youtube.com", "not-a-link"],
    ["https:/youtube.com/", "not-a-link"],
    ["//youtube.com/", "not-a-link"],
    ["youtube.com/watch?v=dQw4w9WgXcQ", "not-a-link"],
    ["https:\\\\youtube.com\\", "not-a-link"],
    ["https://youtube.com\\@evil.example/", "unsafe-characters"],
    ["https://evil.example\\.youtube.com/", "unsafe-characters"],
    ["https://you tube.com/", "unsafe-characters"],
    ["https://youtube.com/\nSet-Cookie: a=b", "unsafe-characters"],
    ["https://you\ttube.com/", "unsafe-characters"],
    ["https://youtube.com/watch?v=‮gnp.exe", "unsafe-characters"],
    ["https://youtube.com/\u0000", "unsafe-characters"],
    ["", "empty"],
    ["   ", "empty"],
    [undefined, "empty"],
    [null, "empty"],
    [42, "empty"],
    [{ toString: () => "https://youtube.com/" }, "empty"],
    [`https://youtube.com/${"a".repeat(STREAM_LINK_MAX_LENGTH)}`, "too-long"],
  ])("%s → %s", (url, expected) => {
    const result = verdict(url);
    expect(result.allowed).toBe(false);
    expect(reason(url)).toBe(expected);
    expect(result).not.toHaveProperty("embedUrl");
  });

  it("names the accepted services when the host is not on the list", () => {
    expect(verdict("https://twitch.tv/duna")).toEqual({
      allowed: false,
      reason: "host-not-allowed",
      message:
        "Links from that site aren't accepted. Links from YouTube, Cloudflare Stream, Vimeo, Volleyball World and AVP are accepted.",
    });
  });

  it("never passes the person's string into the embed address", () => {
    for (const url of [
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ"><script>alert(1)</script>',
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&autoplay=1&origin=https://evil.example",
      "https://www.youtube.com/embed/dQw4w9WgXcQ/../../redirect?q=https://evil.example",
      "https://youtu.be/dQw4w9WgXcQ?list=PL%0d%0aX",
      "https://player.vimeo.com/video/76979871?autoplay=1#t=javascript:alert(1)",
      `https://customer-a.cloudflarestream.com/${cloudflareId}/iframe?poster=https://evil.example/x.png`,
    ]) {
      const result = verdict(url);
      if (!result.allowed || !result.embedUrl) continue;
      expect(result.embedUrl).toMatch(
        /^https:\/\/(www\.youtube-nocookie\.com\/embed\/[\w-]{11}|player\.vimeo\.com\/video\/\d+|customer-a\.cloudflarestream\.com\/[0-9a-f]{32}\/iframe)$/,
      );
    }
    // A stream id outside the strict alphabet builds no embed address.
    expect(verdict("https://www.youtube.com/watch?v=../../evil")).toMatchObject(
      { allowed: true, mode: "open-outside" },
    );
    expect(
      verdict("https://customer-a.cloudflarestream.com/not-an-id/iframe"),
    ).toMatchObject({ allowed: true, mode: "open-outside" });
  });
});

describe("matchStreamHost", () => {
  const rules: StreamHostRule[] = [
    { hostPattern: "*.streams.example", service: "Wild", mode: "open-outside" },
    {
      hostPattern: "tv.streams.example",
      service: "Exact",
      mode: "open-outside",
    },
    {
      hostPattern: "off.example",
      service: "Off",
      mode: "open-outside",
      active: false,
    },
    { hostPattern: "example", service: "Broken", mode: "open-outside" },
    { hostPattern: "*.*.example.com", service: "Broken", mode: "open-outside" },
  ];
  it("prefers the exact host over a wildcard", () => {
    expect(matchStreamHost("tv.streams.example", rules)?.service).toBe("Exact");
    expect(matchStreamHost("a.streams.example", rules)?.service).toBe("Wild");
  });
  it("a wildcard covers exactly one label, and never the bare host", () => {
    expect(matchStreamHost("streams.example", rules)).toBeUndefined();
    expect(matchStreamHost("a.b.streams.example", rules)).toBeUndefined();
    expect(matchStreamHost("xstreams.example", rules)).toBeUndefined();
    expect(
      matchStreamHost("a.streams.example.evil.test", rules),
    ).toBeUndefined();
  });
  it("ignores inactive and malformed rules", () => {
    expect(matchStreamHost("off.example", rules)).toBeUndefined();
    expect(matchStreamHost("example", rules)).toBeUndefined();
    expect(matchStreamHost("a.b.example.com", rules)).toBeUndefined();
    expect(acceptedStreamServices(rules)).toEqual(["Wild", "Exact", "Broken"]);
  });
  it("a deactivated service's links stop being accepted", () => {
    const off = list.map((rule) =>
      rule.service === "Vimeo" ? { ...rule, active: false } : rule,
    );
    expect(
      isAllowedStreamHost("https://vimeo.com/76979871", off),
    ).toMatchObject({ allowed: false, reason: "host-not-allowed" });
    expect(acceptedStreamServices(off)).not.toContain("Vimeo");
  });
});

describe("parseStreamHostPattern", () => {
  it.each([
    ["Example.COM ", "example.com", false],
    ["*.Example.com", "*.example.com", true],
    ["tv.example.co", "tv.example.co", false],
  ])("%s → %s", (input, pattern, wildcard) => {
    expect(parseStreamHostPattern(input)).toMatchObject({
      ok: true,
      pattern,
      wildcard,
    });
  });
  it.each([
    "",
    "https://example.com",
    "example.com/live",
    "example.com:443",
    "user@example.com",
    "example",
    "*.com",
    "*",
    "ex*mple.com",
    "*.*.example.com",
    "example.com.",
    "127.0.0.1",
    "xn--e1afmkfd.com",
    "ехаmple.com",
    "exa mple.com",
    "*.github.io",
    "*.co.uk",
    42,
  ])("refuses %s", (input) => {
    expect(parseStreamHostPattern(input).ok).toBe(false);
  });
});

describe("parseStreamEmbedTemplate", () => {
  it.each([
    "https://player.example.com/embed/{id}",
    "https://{host}/{id}/iframe",
    ...new Set(
      defaultStreamHostRules.flatMap((rule) =>
        rule.embedTemplate ? [rule.embedTemplate] : [],
      ),
    ),
  ])("accepts %s", (template) => {
    expect(parseStreamEmbedTemplate(template)).toEqual({ ok: true, template });
  });
  it.each([
    "",
    "http://player.example.com/embed/{id}",
    "https://player.example.com/embed/",
    "https://player.example.com/{id}/{id}",
    "https://player.example.com/{id}?autoplay=1",
    "https://player.example.com/{id}#x",
    "https://player.example.com/{url}/{id}",
    "https://{id}/embed",
    "https://{id}.example.com/{id}",
    "https://user@player.example.com/{id}",
    "https://player.example.com:8443/{id}",
    "https://PLAYER.example.com/{id}",
    "https://127.0.0.1/{id}",
    "https://player.example.com/../{id}",
    "javascript:alert('{id}')",
    `https://player.example.com/${"a".repeat(300)}/{id}`,
  ])("refuses %s", (template) => {
    expect(parseStreamEmbedTemplate(template).ok).toBe(false);
  });
});

describe("acceptedStreamServicesMessage", () => {
  it("reads as a sentence for none, one, two and many", () => {
    expect(acceptedStreamServicesMessage([])).toBe(
      "No stream services are accepted yet.",
    );
    expect(acceptedStreamServicesMessage(["YouTube"])).toBe(
      "Links from YouTube are accepted.",
    );
    expect(acceptedStreamServicesMessage(["YouTube", "Vimeo"])).toBe(
      "Links from YouTube and Vimeo are accepted.",
    );
  });
});

/** A small seeded generator, so a failure repeats (mulberry32). */
function seeded(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (max: number) => Math.floor(next() * max);
  const pick = <T>(items: readonly T[]): T => items[int(items.length)]!;
  const text = (alphabet: string, min: number, max: number) =>
    Array.from(
      { length: min + int(max - min + 1) },
      () => alphabet[int(alphabet.length)],
    ).join("");
  return { next, int, pick, text };
}

const exactHosts = defaultStreamHostRules
  .map((rule) => rule.hostPattern)
  .filter((pattern) => !pattern.startsWith("*."));
/** Written out by hand, on purpose: not derived from the code under test. */
const allowedHost =
  /^(?:(?:www\.|m\.)?youtube\.com|youtu\.be|(?:www\.)?youtube-nocookie\.com|[a-z0-9-]+\.cloudflarestream\.com|[a-z0-9-]+\.videodelivery\.net|(?:player\.)?vimeo\.com|(?:www\.|tv\.)?volleyballworld\.com|(?:www\.)?avp\.com)$/;
const embedAddressShape =
  /^https:\/\/(?:www\.youtube-nocookie\.com\/embed\/[A-Za-z0-9_-]{11}|player\.vimeo\.com\/video\/[0-9]{1,12}|[a-z0-9-]+\.cloudflarestream\.com\/[0-9a-f]{32}\/iframe|iframe\.cloudflarestream\.com\/[0-9a-f]{32}|iframe\.videodelivery\.net\/[0-9a-f]{32})$/;

const hostile = [
  "@",
  ":",
  ".",
  "..",
  "/",
  "//",
  "\\",
  "#",
  "?",
  "%2e",
  "%2f",
  "%00",
  "%40",
  " ",
  "\t",
  "\n",
  "\u0000",
  "​",
  "‮",
  "。",
  "．",
  "ｙ",
  "о",
  "xn--",
  "[::1]",
  "127.0.0.1",
  "0x7f000001",
  "javascript:",
  "data:",
  "https://",
  "http://",
  "<script>",
  '"',
  "'",
  "{id}",
  "{host}",
  "evil.example",
  "-",
  "_",
  "*",
];

describe("properties over hostile input", () => {
  it("a link is allowed only when it literally starts with https://<an allowed host> and then ends or continues with / ? #", () => {
    const random = seeded(20261130);
    let allowedCount = 0;
    for (let run = 0; run < 20_000; run += 1) {
      const parts = Array.from({ length: 1 + random.int(6) }, () =>
        random.next() < 0.45
          ? random.pick(hostile)
          : random.next() < 0.6
            ? random.pick(exactHosts)
            : random.next() < 0.5
              ? random.pick([
                  "customer-a.cloudflarestream.com",
                  "iframe.videodelivery.net",
                  "cloudflarestream.com",
                  "videodelivery.net",
                ])
              : random.text("abcxyz019-.", 1, 8),
      );
      const input = `${random.pick(["https://", "https://", "https://", "HTTPS://", "http://", "", "https:/", "https:"])}${parts.join("")}`;
      const result = isAllowedStreamHost(input, list);
      if (!result.allowed) {
        expect(result.message.length).toBeGreaterThan(0);
        continue;
      }
      allowedCount += 1;
      expect(result.host, input).toMatch(allowedHost);
      const lowered = input.trim().toLowerCase();
      const prefix = `https://${result.host}`;
      expect(lowered.startsWith(prefix), input).toBe(true);
      expect(["", "/", "?", "#"], input).toContain(
        lowered.charAt(prefix.length),
      );
      expect(result.url.startsWith(prefix), input).toBe(true);
      if (result.embedUrl) expect(result.embedUrl).toMatch(embedAddressShape);
    }
    // The generator does reach allowed links, so the property is not vacuous.
    expect(allowedCount).toBeGreaterThan(200);
  });

  it("a look-alike of an allowed host is never allowed", () => {
    const random = seeded(406);
    const exactOnly = exactHosts.filter(
      (host) =>
        !host.endsWith("cloudflarestream.com") &&
        !host.endsWith("videodelivery.net"),
    );
    for (let run = 0; run < 5_000; run += 1) {
      const host = random.pick(exactOnly);
      const label = random.text("abcdefghijklmnopqrstuvwxyz0123456789", 1, 10);
      const other = `${random.text("abcdefghijklmnopqrstuvwxyz", 3, 9)}.${random.pick(["example", "test", "invalid"])}`;
      const path = random.pick(["", "/", "/watch?v=dQw4w9WgXcQ", "/76979871"]);
      const lookalikes = [
        `https://${host}.${other}${path}`,
        `https://${label}${host}${path}`,
        `https://${label}-${host}${path}`,
        `https://${label}.${host}${path}`,
        `https://${host}${label}${path}`,
        `https://${host}-${label}.com${path}`,
        `https://${host}@${other}${path}`,
        `https://${host}:${1 + random.int(65535)}${path}`,
        `https://${host}.${path}`,
        `https://${other}/${host}${path}`,
        `https://${other}?${host}${path}`,
        `https://${other}#${host}${path}`,
        `https://${host}%2e${other}${path}`,
        `https://${host}\\.${other}${path}`,
        `http://${host}${path}`,
        `https://${host.replace("o", "о")}${path === "" ? "/x" : path}`,
        `https://${host.replace(".", "。")}${path}`,
      ];
      for (const link of lookalikes) {
        const result = isAllowedStreamHost(link, list);
        if (result.allowed) {
          // Only a real allowed host may pass (e.g. "m." + "youtube.com").
          expect(result.host, link).toMatch(allowedHost);
          expect(link.toLowerCase(), link).toContain(`https://${result.host}`);
          expect(
            ["", "/", "?", "#"].includes(
              link.charAt(`https://${result.host}`.length),
            ),
            link,
          ).toBe(true);
        }
      }
    }
  });

  it("whatever follows an allowed host, an embed address keeps its exact shape", () => {
    const random = seeded(7);
    const starts = [
      "https://www.youtube.com/watch?v=",
      "https://www.youtube.com/live/",
      "https://youtu.be/",
      "https://vimeo.com/",
      "https://player.vimeo.com/video/",
      "https://customer-a.cloudflarestream.com/",
      "https://watch.cloudflarestream.com/",
      "https://iframe.videodelivery.net/",
    ];
    let embedded = 0;
    for (let run = 0; run < 20_000; run += 1) {
      const id = random.pick([
        "dQw4w9WgXcQ",
        "76979871",
        cloudflareId,
        random.text("abcdef0123456789", 32, 32),
        random.text("abcXYZ019_-", 11, 11),
        random.text("0123456789", 1, 12),
      ]);
      const tail = Array.from({ length: random.int(5) }, () =>
        random.next() < 0.6
          ? random.pick(
              hostile.filter(
                (part) => /^[\x21-\x7e]+$/.test(part) && part !== "\\",
              ),
            )
          : random.text("abc019/&=?%.-_~", 1, 6),
      ).join("");
      const link = `${random.pick(starts)}${id}${tail}`;
      const result = parseStreamLink(link).ok
        ? isAllowedStreamHost(link, list)
        : undefined;
      if (!result?.allowed || !result.embedUrl) continue;
      embedded += 1;
      expect(result.embedUrl, link).toMatch(embedAddressShape);
      expect(new URL(result.embedUrl).href).toBe(result.embedUrl);
    }
    expect(embedded).toBeGreaterThan(500);
  });

  it("never throws, whatever it is given", () => {
    const random = seeded(99);
    for (let run = 0; run < 5_000; run += 1) {
      const input = Array.from({ length: random.int(40) }, () =>
        String.fromCodePoint(random.int(0x2fff)),
      ).join("");
      expect(() => isAllowedStreamHost(input, list)).not.toThrow();
      expect(() => parseStreamHostPattern(input)).not.toThrow();
      expect(() => parseStreamEmbedTemplate(input)).not.toThrow();
    }
  });
});

describe("frame sources for pages that embed streams", () => {
  it("are derived from the list: each embed rule's player origin, no wildcard scheme", () => {
    expect(streamFrameSources(defaultStreamHostRules)).toEqual([
      "https://*.cloudflarestream.com",
      "https://iframe.cloudflarestream.com",
      "https://iframe.videodelivery.net",
      "https://player.vimeo.com",
      "https://www.youtube-nocookie.com",
    ]);
    // Services that only open outside, and rules turned off, add nothing.
    expect(
      streamFrameSources(
        defaultStreamHostRules.map((rule) => ({ ...rule, active: false })),
      ),
    ).toEqual([]);
    for (const source of streamFrameSources(defaultStreamHostRules)) {
      expect(source).toMatch(/^https:\/\/(\*\.)?[a-z0-9.-]+$/);
      expect(source).not.toBe("https://*");
    }
  });

  it("an embed address is framable only under one of them", () => {
    const sources = streamFrameSources(defaultStreamHostRules);
    const ok = (url: string) => isFramableStreamEmbed(url, sources);
    expect(ok("https://www.youtube-nocookie.com/embed/DunaDemo001")).toBe(true);
    expect(ok("https://customer-abc.cloudflarestream.com/x/iframe")).toBe(true);
    expect(ok("https://a.b.cloudflarestream.com/x/iframe")).toBe(false);
    expect(ok("https://cloudflarestream.com/x")).toBe(false);
    expect(ok("https://www.youtube.com/embed/DunaDemo001")).toBe(false);
    expect(ok("http://www.youtube-nocookie.com/embed/DunaDemo001")).toBe(false);
    expect(ok("https://www.youtube-nocookie.com.evil.example/embed/x")).toBe(
      false,
    );
    expect(ok("not a url")).toBe(false);
  });
});
