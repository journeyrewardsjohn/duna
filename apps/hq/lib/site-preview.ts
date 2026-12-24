/**
 * Serving a club site's unpublished version on the preview's own address.
 * Reading only: nothing a preview shows can book, pay or sign anyone in.
 */
export const SITE_PREVIEW_PATH_HEADER = "x-duna-preview-path";

export const bearer = (request: Request) =>
  request.headers.get("authorization")?.match(/^Bearer (\S+)$/)?.[1];

/** What the browser says that the site's pages need to hear. */
const PASS_ON = [
  "accept",
  "accept-language",
  "if-modified-since",
  "if-none-match",
  "next-router-prefetch",
  "next-router-segment-prefetch",
  "next-router-state-tree",
  "next-url",
  "range",
  "rsc",
  "user-agent",
];
export function requestHeaders(from: Headers, cookie?: string): Headers {
  const headers = new Headers();
  for (const name of PASS_ON) {
    const value = from.get(name);
    if (value) headers.set(name, value);
  }
  if (cookie) headers.set("cookie", cookie);
  return headers;
}

/** Set by us, by the connection, or meant for another address. */
const DROP = [
  "cache-control",
  "connection",
  "content-encoding",
  "content-length",
  "content-security-policy-report-only",
  "link",
  "nel",
  "report-to",
  "server",
  "set-cookie",
  "strict-transport-security",
  "transfer-encoding",
  "x-frame-options",
];
export function responseHeaders(
  from: Headers,
  options: { readonly frames: readonly string[]; readonly path: string },
): Headers {
  const headers = new Headers(from);
  for (const name of DROP) headers.delete(name);
  for (const name of [...headers.keys()])
    if (/^(?:x-vercel-|x-powered-by|cdn-|vercel-)/.test(name))
      headers.delete(name);
  const kept = headers
    .get("content-security-policy")
    ?.split(";")
    .map((rule) => rule.trim())
    .filter((rule) => rule && !/^frame-ancestors\b/i.test(rule));
  headers.set(
    "content-security-policy",
    [...(kept ?? []), `frame-ancestors ${options.frames.join(" ")}`].join("; "),
  );
  headers.set(
    "cache-control",
    // Named by what is in them, so they never change.
    options.path.startsWith("/_next/static/")
      ? "private, max-age=86400, immutable"
      : "private, no-store",
  );
  headers.set("x-robots-tag", "noindex, nofollow");
  // The code is in this address; other websites aren't told it.
  headers.set("referrer-policy", "same-origin");
  return headers;
}

/**
 * Where a redirect goes: another page of the same preview, or `undefined`
 * for somewhere else, which the preview doesn't follow.
 */
export function redirectPath(
  location: string,
  path: string,
  own: readonly string[],
): string | undefined {
  const url = new URL(location, new URL(path, own[0]));
  return own.includes(url.origin)
    ? `${url.pathname}${url.search}${url.hash}`
    : undefined;
}

/**
 * Tells the editor which page is open, and opens other websites in a tab of
 * their own, because most refuse to be shown in a frame.
 */
export const pageScript = (editor: string) => `<script>(()=>{
if(parent===window)return;
const say=()=>parent.postMessage({duna:"page",path:location.pathname},${JSON.stringify(editor)});
for(const name of ["pushState","replaceState"]){const was=history[name];history[name]=function(){const out=was.apply(this,arguments);say();return out}}
addEventListener("popstate",say);say();
addEventListener("click",(event)=>{const link=event.target instanceof Element&&event.target.closest("a[href]");
if(link&&/^https?:$/.test(link.protocol)&&link.origin!==location.origin){link.target="_blank";link.rel="noopener"}},true);
})()</script>`;

/** Adds to the end of a page as it streams through. */
export const atTheEnd = (text: string) =>
  new TransformStream<Uint8Array, Uint8Array>({
    flush(controller) {
      controller.enqueue(new TextEncoder().encode(text));
    },
  });

const escape = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (character) => `&#${character.codePointAt(0)!.toString()};`,
  );
/** A plain page of Duna's own inside the frame. */
export const noticePage = (
  title: string,
  text: string,
  link?: { readonly href: string; readonly label: string },
) => `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark">
<title>${escape(title)}</title>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.5 Geist,sans-serif">
<main style="max-width:28rem;padding:2rem;text-align:center"><h1 style="font-size:1.375rem;font-weight:600;margin:0 0 .5rem">${escape(title)}</h1>
<p style="margin:0">${escape(text)}</p>${
  link
    ? `<p><a href="${escape(link.href)}" target="_blank" rel="noopener" style="color:inherit">${escape(link.label)}</a></p>`
    : ""
}</main></body></html>`;
