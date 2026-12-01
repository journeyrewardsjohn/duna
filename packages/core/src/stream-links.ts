/**
 * Pasted live-stream links (STREAM-ALLOW): which services a link may come
 * from, and how it plays. Pure: nothing here fetches, resolves or follows a
 * link, on any side.
 *
 * The rules, in the order they are applied:
 *
 * 1. A link is at most `STREAM_LINK_MAX_LENGTH` characters of printable
 *    ASCII, starts with `https://`, and has no user name, password or port.
 * 2. Its host is a plain DNS name: lower-cased, no trailing dot, no IP
 *    literal in any notation, no international or punycode (`xn--`) label.
 * 3. The host must EQUAL an allowed host, or be exactly one label under a
 *    declared wildcard (`*.example.com`). Never a substring, never a suffix.
 * 4. An embed address is built only from an id parsed out of the link and
 *    checked against a strict alphabet, placed into the service's template.
 *    The person's own string is never passed through into an embed address.
 */

export const STREAM_LINK_MAX_LENGTH = 2048;
export const STREAM_HOST_MAX_LENGTH = 253;
export const STREAM_EMBED_TEMPLATE_MAX_LENGTH = 300;

export const streamPlayModes = ["embed", "open-outside"] as const;
export type StreamPlayMode = (typeof streamPlayModes)[number];

/** One row of the allow-list, as the helper needs it. */
export interface StreamHostRule {
  /** `example.com` or `*.example.com` (exactly one label under it). */
  readonly hostPattern: string;
  /** The service's display name, shown in "accepted services". */
  readonly service: string;
  readonly mode: StreamPlayMode;
  /** `https://host/path/{id}`; `{host}` stands for the link's own host. */
  readonly embedTemplate?: string | null;
  /** A rule that is not active never matches. Defaults to active. */
  readonly active?: boolean;
}

export const streamLinkRefusals = [
  "empty",
  "too-long",
  "unsafe-characters",
  "not-a-link",
  "not-https",
  "credentials",
  "port",
  "ip-address",
  "lookalike-host",
  "trailing-dot",
  "invalid-host",
  "host-not-allowed",
] as const;
export type StreamLinkRefusal = (typeof streamLinkRefusals)[number];

const refusalMessages: Record<
  Exclude<StreamLinkRefusal, "host-not-allowed">,
  string
> = {
  empty: "Paste the link to the stream.",
  "too-long": "That link is too long to be a stream link.",
  "unsafe-characters":
    "That link has spaces or characters a link can't contain. Copy it again from the address bar.",
  "not-a-link": "That isn't a link. It should start with https://",
  "not-https": "Stream links must start with https://",
  credentials:
    "That link has a user name in front of its address, so it isn't accepted.",
  port: "That link names a port, so it isn't accepted.",
  "ip-address":
    "That link points at a number instead of a service's name, so it isn't accepted.",
  "lookalike-host":
    "That link's address uses letters that can imitate another site, so it isn't accepted.",
  "trailing-dot": "That link's address ends with a dot, so it isn't accepted.",
  "invalid-host": "That link's address isn't a site name.",
};

export type ParsedStreamLink =
  | {
      readonly ok: true;
      /** Lower-cased DNS host, exactly as compared with the allow-list. */
      readonly host: string;
      readonly pathname: string;
      /** `?a=b` or the empty string. */
      readonly search: string;
      /** `https://host/path?query`: what "Watch on …" opens. No fragment. */
      readonly url: string;
    }
  | {
      readonly ok: false;
      readonly reason: Exclude<StreamLinkRefusal, "host-not-allowed">;
      readonly message: string;
    };

export type StreamLinkVerdict =
  | {
      readonly allowed: true;
      readonly service: string;
      /** How THIS link plays: `embed` only when an embed address was built. */
      readonly mode: StreamPlayMode;
      readonly embedUrl?: string;
      readonly host: string;
      readonly url: string;
    }
  | {
      readonly allowed: false;
      readonly reason: StreamLinkRefusal;
      readonly message: string;
    };

type HostCheck =
  | { readonly ok: true; readonly host: string }
  | {
      readonly ok: false;
      readonly reason:
        "ip-address" | "lookalike-host" | "trailing-dot" | "invalid-host";
    };

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const TOP_LEVEL = /^[a-z]{2,63}$/;
const NUMERIC_HOST = /^(?:0x[0-9a-f]*|[0-9]+)(?:\.(?:0x[0-9a-f]*|[0-9]+))*$/;

/** A plain, lower-case DNS name with a real top-level label, or why not. */
function checkHost(raw: string): HostCheck {
  const host = raw.toLowerCase();
  if (host.length === 0) return { ok: false, reason: "invalid-host" };
  // Anything outside ASCII is an international name: a look-alike risk.
  if (/[^\x21-\x7e]/.test(host)) return { ok: false, reason: "lookalike-host" };
  if (host.startsWith("[")) return { ok: false, reason: "ip-address" };
  if (host.endsWith(".")) return { ok: false, reason: "trailing-dot" };
  if (host.length > STREAM_HOST_MAX_LENGTH) {
    return { ok: false, reason: "invalid-host" };
  }
  if (NUMERIC_HOST.test(host)) return { ok: false, reason: "ip-address" };
  const labels = host.split(".");
  if (labels.some((label) => label.startsWith("xn--"))) {
    return { ok: false, reason: "lookalike-host" };
  }
  if (labels.length < 2 || !labels.every((label) => LABEL.test(label))) {
    return { ok: false, reason: "invalid-host" };
  }
  if (!TOP_LEVEL.test(labels[labels.length - 1]!)) {
    return { ok: false, reason: "invalid-host" };
  }
  return { ok: true, host };
}

/** A space, a control character, DEL or a backslash. */
function hasUnsafeAscii(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code <= 0x20 || code === 0x7f || code === 0x5c) return true;
  }
  return false;
}

function refuse(
  reason: Exclude<StreamLinkRefusal, "host-not-allowed">,
): ParsedStreamLink {
  return { ok: false, reason, message: refusalMessages[reason] };
}

/**
 * Reads a pasted link without trusting it. The link is checked as written
 * (so nothing a URL parser would quietly repair gets through) and then
 * parsed, and the two readings must agree.
 */
export function parseStreamLink(input: unknown): ParsedStreamLink {
  if (typeof input !== "string") return refuse("empty");
  const text = input.trim();
  if (text.length === 0) return refuse("empty");
  if (text.length > STREAM_LINK_MAX_LENGTH) return refuse("too-long");

  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(text);
  if (!scheme) return refuse("not-a-link");
  if (scheme[1]!.toLowerCase() !== "https") return refuse("not-https");
  const afterScheme = text.slice(scheme[0].length);
  if (!afterScheme.startsWith("//")) return refuse("not-a-link");

  const rest = afterScheme.slice(2);
  const end = rest.search(/[/?#]/);
  const authority = end === -1 ? rest : rest.slice(0, end);
  const tail = end === -1 ? "" : rest.slice(end);

  // Backslashes, whitespace, control characters and anything outside ASCII
  // are never part of a pasted stream link; parsers disagree about them.
  if (/[^\x21-\x7e]|\\/.test(tail)) return refuse("unsafe-characters");
  if (hasUnsafeAscii(authority)) return refuse("unsafe-characters");
  if (authority.includes("@")) return refuse("credentials");
  if (authority.startsWith("[")) return refuse("ip-address");
  if (authority.includes(":")) return refuse("port");
  if (authority.includes("%")) return refuse("invalid-host");

  const checked = checkHost(authority);
  if (!checked.ok) return refuse(checked.reason);

  let parsed: URL;
  try {
    parsed = new URL(`https://${checked.host}${tail}`);
  } catch {
    return refuse("not-a-link");
  }
  if (
    parsed.protocol !== "https:" ||
    parsed.hostname !== checked.host ||
    parsed.port !== "" ||
    parsed.username !== "" ||
    parsed.password !== ""
  ) {
    return refuse("invalid-host");
  }
  return {
    ok: true,
    host: checked.host,
    pathname: parsed.pathname,
    search: parsed.search,
    url: `https://${checked.host}${parsed.pathname}${parsed.search}`,
  };
}

export type ParsedStreamHostPattern =
  | {
      readonly ok: true;
      /** Normalised: `example.com` or `*.example.com`. */
      readonly pattern: string;
      readonly wildcard: boolean;
      /** The host without `*.`. */
      readonly base: string;
    }
  | { readonly ok: false; readonly message: string };

/**
 * Suffixes under which anyone can register a name. A wildcard on one of
 * these would allow every site there, so it is refused outright.
 */
const sharedSuffixes = new Set([
  "co.uk",
  "org.uk",
  "com.au",
  "com.br",
  "co.jp",
  "co.nz",
  "co.za",
  "com.mx",
  "github.io",
  "gitlab.io",
  "vercel.app",
  "netlify.app",
  "pages.dev",
  "workers.dev",
  "web.app",
  "firebaseapp.com",
  "herokuapp.com",
  "blogspot.com",
  "wordpress.com",
  "cloudfront.net",
  "amazonaws.com",
  "azurewebsites.net",
  "appspot.com",
  "ngrok.io",
  "ngrok.app",
]);

/** Reads an allow-list entry: a host, or `*.host` for one label under it. */
export function parseStreamHostPattern(
  input: unknown,
): ParsedStreamHostPattern {
  if (typeof input !== "string" || input.trim().length === 0) {
    return { ok: false, message: "Enter the host, like example.com." };
  }
  const text = input.trim().toLowerCase();
  if (/[/:@?#\\\s]/.test(text)) {
    return {
      ok: false,
      message:
        "Enter the host only, like example.com: no https://, path or port.",
    };
  }
  const wildcard = text.startsWith("*.");
  const base = wildcard ? text.slice(2) : text;
  if (base.includes("*")) {
    return {
      ok: false,
      message: "A star is only allowed as the first label: *.example.com.",
    };
  }
  const checked = checkHost(base);
  if (!checked.ok) {
    return {
      ok: false,
      message:
        checked.reason === "lookalike-host"
          ? "Hosts with international or xn-- labels can imitate another site and aren't accepted."
          : checked.reason === "ip-address"
            ? "Enter a site's name, not a number."
            : checked.reason === "trailing-dot"
              ? "Remove the dot at the end."
              : "That isn't a host name. It looks like example.com.",
    };
  }
  if (wildcard && sharedSuffixes.has(checked.host)) {
    return {
      ok: false,
      message: `Anyone can register a site under ${checked.host}, so every subdomain of it can't be allowed.`,
    };
  }
  return {
    ok: true,
    pattern: wildcard ? `*.${checked.host}` : checked.host,
    wildcard,
    base: checked.host,
  };
}

const ID = "{id}";
const HOST = "{host}";

/**
 * Reads an embed template: `https://` then a host (or `{host}`, the link's
 * own allowed host), then a path of plain characters holding `{id}` once.
 */
export function parseStreamEmbedTemplate(
  input: unknown,
):
  | { readonly ok: true; readonly template: string }
  | { readonly ok: false; readonly message: string } {
  const example = "It looks like https://player.example.com/embed/{id}.";
  if (typeof input !== "string" || input.trim().length === 0) {
    return { ok: false, message: `Enter the embed address. ${example}` };
  }
  const text = input.trim();
  if (text.length > STREAM_EMBED_TEMPLATE_MAX_LENGTH) {
    return { ok: false, message: "That embed address is too long." };
  }
  const match = /^https:\/\/([^/?#]+)(\/[A-Za-z0-9._~/{}-]*)$/.exec(text);
  if (!match) {
    return {
      ok: false,
      message: `An embed address starts with https:// and has no query. ${example}`,
    };
  }
  const [, host, path] = match as unknown as [string, string, string];
  if (host !== HOST) {
    const checked = checkHost(host);
    if (!checked.ok || checked.host !== host) {
      return {
        ok: false,
        message: `The embed address needs a plain lower-case host. ${example}`,
      };
    }
  }
  const withoutId = path.split(ID);
  if (withoutId.length !== 2 || /[{}]/.test(withoutId.join(""))) {
    return {
      ok: false,
      message: `The embed address needs {id} exactly once, where the stream's id goes. ${example}`,
    };
  }
  if (path.split("/").some((segment) => segment === ".." || segment === ".")) {
    return {
      ok: false,
      message: `The embed address can't hold dots as a folder. ${example}`,
    };
  }
  return { ok: true, template: text };
}

function isHostOrUnder(host: string, base: string): boolean {
  return host === base || host.endsWith(`.${base}`);
}

/**
 * The stream's id, parsed from an ALLOWED link and checked against a strict
 * alphabet. The host only chooses which shape of link to read.
 */
function streamId(link: Extract<ParsedStreamLink, { ok: true }>) {
  const segments = link.pathname.split("/").filter(Boolean);
  const { host } = link;
  if (
    host === "youtu.be" ||
    isHostOrUnder(host, "youtube.com") ||
    isHostOrUnder(host, "youtube-nocookie.com")
  ) {
    let id: string | null | undefined;
    if (host === "youtu.be") id = segments[0];
    else if (segments[0] === "watch") {
      id = new URLSearchParams(link.search).get("v");
    } else if (["live", "embed", "shorts", "v"].includes(segments[0] ?? "")) {
      id = segments[1];
    }
    return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : undefined;
  }
  if (isHostOrUnder(host, "vimeo.com")) {
    if (segments[0] === "event") return undefined;
    return segments.find((segment) => /^[0-9]{1,12}$/.test(segment));
  }
  if (
    isHostOrUnder(host, "cloudflarestream.com") ||
    isHostOrUnder(host, "videodelivery.net")
  ) {
    return segments[0] && /^[0-9a-f]{32}$/.test(segments[0])
      ? segments[0]
      : undefined;
  }
  const last = segments[segments.length - 1];
  return last && /^[A-Za-z0-9_-]{1,128}$/.test(last) ? last : undefined;
}

function embedAddress(
  rule: StreamHostRule,
  link: Extract<ParsedStreamLink, { ok: true }>,
): string | undefined {
  if (rule.mode !== "embed") return undefined;
  const template = parseStreamEmbedTemplate(rule.embedTemplate);
  if (!template.ok) return undefined;
  const id = streamId(link);
  if (!id) return undefined;
  const address = template.template.replace(HOST, link.host).replace(ID, id);
  try {
    const parsed = new URL(address);
    return parsed.protocol === "https:" && parsed.href === address
      ? address
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The rule a host falls under: an exact host first, then a wildcard the
 * host sits exactly one label below. Inactive and malformed rules never match.
 */
export function matchStreamHost(
  host: string,
  allowList: readonly StreamHostRule[],
): StreamHostRule | undefined {
  let wildcard: StreamHostRule | undefined;
  for (const rule of allowList) {
    if (rule.active === false) continue;
    const pattern = parseStreamHostPattern(rule.hostPattern);
    if (!pattern.ok) continue;
    if (!pattern.wildcard) {
      if (host === pattern.base) return rule;
      continue;
    }
    if (wildcard) continue;
    const suffix = `.${pattern.base}`;
    if (
      host.length > suffix.length &&
      host.endsWith(suffix) &&
      !host.slice(0, -suffix.length).includes(".")
    ) {
      wildcard = rule;
    }
  }
  return wildcard;
}

/** The active services' display names, each once, in list order. */
export function acceptedStreamServices(
  allowList: readonly StreamHostRule[],
): string[] {
  const names: string[] = [];
  for (const rule of allowList) {
    if (rule.active === false) continue;
    if (!names.includes(rule.service)) names.push(rule.service);
  }
  return names;
}

/** "Links from A, B and C are accepted." */
export function acceptedStreamServicesMessage(
  services: readonly string[],
): string {
  if (services.length === 0) return "No stream services are accepted yet.";
  const list =
    services.length === 1
      ? services[0]!
      : `${services.slice(0, -1).join(", ")} and ${services[services.length - 1]!}`;
  return `Links from ${list} are accepted.`;
}

/**
 * Whether a pasted link may be attached as a stream, which service it is
 * from and how it plays; or a refusal with its reason and a plain message.
 */
export function isAllowedStreamHost(
  url: unknown,
  allowList: readonly StreamHostRule[],
): StreamLinkVerdict {
  const link = parseStreamLink(url);
  if (!link.ok) {
    return { allowed: false, reason: link.reason, message: link.message };
  }
  const rule = matchStreamHost(link.host, allowList);
  if (!rule) {
    return {
      allowed: false,
      reason: "host-not-allowed",
      message: `Links from that site aren't accepted. ${acceptedStreamServicesMessage(
        acceptedStreamServices(allowList),
      )}`,
    };
  }
  const embedUrl = embedAddress(rule, link);
  return {
    allowed: true,
    service: rule.service,
    mode: embedUrl ? "embed" : "open-outside",
    ...(embedUrl ? { embedUrl } : {}),
    host: link.host,
    url: link.url,
  };
}

const youtubeEmbed = "https://www.youtube-nocookie.com/embed/{id}";
const vimeoEmbed = "https://player.vimeo.com/video/{id}";

/**
 * The owner's list (30 November 2026), with each service's real video
 * hosts. The migration seeds exactly these rows; demo mode starts from them.
 */
export const defaultStreamHostRules = [
  ...[
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "youtu.be",
    "youtube-nocookie.com",
    "www.youtube-nocookie.com",
  ].map((hostPattern) => ({
    hostPattern,
    service: "YouTube",
    mode: "embed" as const,
    embedTemplate: youtubeEmbed,
  })),
  {
    hostPattern: "*.cloudflarestream.com",
    service: "Cloudflare Stream",
    mode: "embed" as const,
    embedTemplate: "https://{host}/{id}/iframe",
  },
  ...["watch.cloudflarestream.com", "iframe.cloudflarestream.com"].map(
    (hostPattern) => ({
      hostPattern,
      service: "Cloudflare Stream",
      mode: "embed" as const,
      embedTemplate: "https://iframe.cloudflarestream.com/{id}",
    }),
  ),
  {
    hostPattern: "*.videodelivery.net",
    service: "Cloudflare Stream",
    mode: "embed" as const,
    embedTemplate: "https://iframe.videodelivery.net/{id}",
  },
  ...["vimeo.com", "player.vimeo.com"].map((hostPattern) => ({
    hostPattern,
    service: "Vimeo",
    mode: "embed" as const,
    embedTemplate: vimeoEmbed,
  })),
  ...[
    "volleyballworld.com",
    "www.volleyballworld.com",
    "tv.volleyballworld.com",
  ].map((hostPattern) => ({
    hostPattern,
    service: "Volleyball World",
    mode: "open-outside" as const,
    embedTemplate: null,
  })),
  ...["avp.com", "www.avp.com"].map((hostPattern) => ({
    hostPattern,
    service: "AVP",
    mode: "open-outside" as const,
    embedTemplate: null,
  })),
] as const satisfies readonly StreamHostRule[];

/**
 * The frame sources a page that embeds streams may allow, derived from the
 * allow-list: the origin of each active embed rule's player. A rule whose
 * player lives on the link's own host (`https://{host}/…`) contributes its
 * host pattern, so `*.example.com` becomes `https://*.example.com`: one
 * label under a listed name, the same reach as the rule itself. Never `*`,
 * never a scheme alone. Sorted, each once.
 */
export function streamFrameSources(
  allowList: readonly StreamHostRule[],
): string[] {
  const sources = new Set<string>();
  for (const rule of allowList) {
    if (rule.active === false || rule.mode !== "embed") continue;
    const template = parseStreamEmbedTemplate(rule.embedTemplate);
    const pattern = parseStreamHostPattern(rule.hostPattern);
    if (!template.ok || !pattern.ok) continue;
    if (template.template.startsWith(`https://${HOST}/`)) {
      sources.add(
        `https://${pattern.wildcard ? `*.${pattern.base}` : pattern.base}`,
      );
      continue;
    }
    try {
      const origin = new URL(
        template.template.replace(HOST, "host.invalid").replace(ID, "id"),
      );
      if (origin.protocol === "https:" && origin.hostname !== "host.invalid")
        sources.add(`https://${origin.hostname}`);
    } catch {
      // A template that is not an address contributes nothing.
    }
  }
  return [...sources].sort();
}

/** Whether an embed address falls under one of those frame sources. */
export function isFramableStreamEmbed(
  embedUrl: string,
  frameSources: readonly string[],
): boolean {
  let host: string;
  try {
    const parsed = new URL(embedUrl);
    if (parsed.protocol !== "https:" || parsed.port) return false;
    host = parsed.hostname;
  } catch {
    return false;
  }
  return frameSources.some((source) => {
    const pattern = source.replace(/^https:\/\//, "");
    if (!pattern.startsWith("*.")) return host === pattern;
    const suffix = pattern.slice(1);
    return (
      host.length > suffix.length &&
      host.endsWith(suffix) &&
      !host.slice(0, -suffix.length).includes(".")
    );
  });
}
