import { previewCodeOf, previewSource } from "@duna/api/website-workspace";
import { report } from "@duna/observability";
import {
  atTheEnd,
  noticePage,
  pageScript,
  redirectPath,
  requestHeaders,
  responseHeaders,
  SITE_PREVIEW_PATH_HEADER,
} from "@/lib/site-preview";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const hqOrigin = () =>
  new URL(process.env.NEXT_PUBLIC_HQ_URL || "https://hq.duna.coach").origin;

/**
 * One address per preview, `code.preview.duna.page`, showing the site's
 * unpublished version. proxy.ts sends every request on such an address here
 * and nothing else: on HQ's own address this answers 404, because a club's
 * page must never run where HQ is signed in.
 */
async function serve(request: Request): Promise<Response> {
  const code = previewCodeOf(request.headers.get("host"));
  if (!code) return new Response("Not Found", { status: 404 });
  const path = request.headers.get(SITE_PREVIEW_PATH_HEADER) ?? "/";
  const editor = hqOrigin();
  const notice = (
    status: number,
    title: string,
    text: string,
    options: { address?: string; href?: string } = {},
  ) =>
    new Response(
      noticePage(
        title,
        text,
        options.href
          ? { href: options.href, label: "Open it in a new tab" }
          : undefined,
      ) + pageScript(editor),
      {
        status,
        headers: responseHeaders(
          new Headers({ "content-type": "text/html; charset=utf-8" }),
          {
            path,
            // A notice holds nothing of the club's, so without an address
            // any site may show it; blocked, it would be a blank page.
            frames: [
              editor,
              options.address ? `https://${options.address}` : "https:",
            ],
          },
        ),
      },
    );
  try {
    const source = await previewSource(code);
    if (!source)
      return notice(
        404,
        "This preview has ended",
        "Ask the club for a new link.",
      );
    const { origin, address, cookie } = source;
    const upstream = new URL(path, origin);
    // A path like //elsewhere.com must not leave the site.
    if (upstream.origin !== origin)
      return notice(404, "That page isn't here", "Go back and try another.", {
        address,
      });
    const read = (url: URL) =>
      fetch(url, {
        method: request.method,
        headers: requestHeaders(request.headers, cookie),
        cache: "no-store",
        redirect: "manual",
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(50_000)]),
      });
    let answer = await read(upstream);
    // Next.js hides the `_rsc` it adds to a page's address from our proxy,
    // and the site answers its absence with a redirect to add it.
    const again = answer.headers.get("location");
    if (request.headers.get("rsc") && again) {
      const target = new URL(again, upstream);
      const added = target.searchParams.has("_rsc");
      target.searchParams.delete("_rsc");
      if (added && target.href === upstream.href) {
        await answer.body?.cancel();
        answer = await read(new URL(again, upstream));
      }
    }
    const headers = responseHeaders(answer.headers, {
      path,
      frames: [editor, `https://${address}`],
    });
    const location = answer.headers.get("location");
    if (location && answer.status >= 300 && answer.status < 400) {
      const target = redirectPath(location, path, [
        origin,
        `https://${address}`,
      ]);
      await answer.body?.cancel();
      // The hosting asks who this is: our pass didn't work, so it is our
      // failure to report, not a page to offer.
      if (!target && /^https:\/\/(?:[\w-]+\.)*vercel\.com\//.test(location))
        throw new Error("The hosting refused the preview's pass.");
      if (target) {
        headers.set("location", target);
        return new Response(null, { status: answer.status, headers });
      }
      return notice(
        200,
        "This opens on another website",
        "A preview shows only your own pages.",
        { address, href: new URL(location, upstream).toString() },
      );
    }
    const page =
      answer.body &&
      request.method === "GET" &&
      answer.headers.get("content-type")?.startsWith("text/html");
    return new Response(
      page
        ? answer.body!.pipeThrough(atTheEnd(pageScript(editor)))
        : answer.body,
      { status: answer.status, statusText: answer.statusText, headers },
    );
  } catch (error) {
    if (request.signal.aborted) return new Response(null, { status: 499 });
    report(error, { event: "hq.sitePreview.request.failed" });
    return notice(
      502,
      "The preview didn't open",
      "Reload to try again. Your live site is the same.",
    );
  }
}

const readOnly = () =>
  new Response("This is a preview, so nothing is sent or booked here.", {
    status: 405,
    headers: { allow: "GET, HEAD" },
  });

export {
  serve as GET,
  serve as HEAD,
  readOnly as POST,
  readOnly as PUT,
  readOnly as PATCH,
  readOnly as DELETE,
};
