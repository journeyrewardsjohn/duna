import "server-only";

import {
  VIEW_AS_COOKIE,
  viewAsCookieHeader,
} from "@duna/api/demo-view-as-cookie";
import { DUNA_HQ_URL } from "@/lib/site-urls";

/**
 * View as a demo member, the HTTP half (app/api/demo/view-as/*): the
 * redirects that set and clear the cookie, and the two short pages shown
 * when a grant has ended or the browser kept the cookie from an iframe.
 */

export function redirectTo(
  request: Request,
  path: string,
  cookie?: string,
): Response {
  const headers = new Headers({
    location: new URL(path, request.url).toString(),
    "cache-control": "no-store",
    "referrer-policy": "no-referrer",
  });
  if (cookie) headers.append("set-cookie", cookie);
  return new Response(null, { status: 303, headers });
}

export function clearViewAsCookie(): string {
  return viewAsCookieHeader("", 0);
}

export function hasViewAsCookie(request: Request): boolean {
  return (request.headers.get("cookie") ?? "")
    .split(";")
    .some((part) => part.trim().startsWith(`${VIEW_AS_COOKIE}=`));
}

const escape = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[character]!,
  );

/** A plain page for the two dead ends; framed only by HQ. */
export function viewAsPage(input: {
  readonly status: number;
  readonly title: string;
  readonly body: string;
  readonly action?: { readonly label: string; readonly href: string };
  readonly cookie?: string;
}): Response {
  const action = input.action
    ? `<p><a href="${escape(input.action.href)}" target="_blank" rel="noopener">${escape(input.action.label)}</a></p>`
    : "";
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escape(input.title)} · Duna</title></head><body style="font-family:system-ui;margin:2rem;line-height:1.5"><h1 style="font-size:1.25rem">${escape(input.title)}</h1><p>${escape(input.body)}</p>${action}</body></html>`;
  const headers = new Headers({
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
    "referrer-policy": "no-referrer",
    "content-security-policy": `default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'self' ${new URL(DUNA_HQ_URL).origin}`,
  });
  if (input.cookie) headers.append("set-cookie", input.cookie);
  return new Response(html, { status: input.status, headers });
}
