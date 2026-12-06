import { report } from "@duna/observability";
import { after } from "next/server";
import { momentPowder } from "@/lib/moment-share";
import { createPublicCallerFromRequest } from "@/lib/public-api";
import { momentVideo } from "../video";
import { forgetMomentVideos } from "../video-store";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * The moment as a short silent video, for link previews that play one
 * (`og:video` on the share page: Messages and Discord document it). Made
 * once per share and kept; served from here with byte ranges, which Apple's
 * player asks for. A quiet moment has no cloud and so no video (404); a
 * link that was turned off has none (410) and its stored file is deleted.
 */
const quiet = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };

/** `bytes=0-1`, `bytes=500-`, `bytes=-500`; anything else is the whole file. */
function rangeOf(
  header: string | null,
  size: number,
): { start: number; end: number } | "invalid" | undefined {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? "");
  if (!match || (match[1] === "" && match[2] === "")) return undefined;
  const [, from, to] = match;
  if (from === "") {
    const length = Number(to);
    if (length === 0) return "invalid";
    return { start: Math.max(0, size - length), end: size - 1 };
  }
  const start = Number(from);
  const end = to === "" ? size - 1 : Math.min(Number(to), size - 1);
  return start >= size || start > end ? "invalid" : { start, end };
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const share = await createPublicCallerFromRequest(request)
    .public.moments.share({ token })
    .catch(() => null);
  if (!share || share.state !== "active") {
    if (share?.state === "revoked") after(() => forgetMomentVideos(token));
    return new Response("Not found", {
      status: share?.state === "revoked" ? 410 : 404,
      headers: quiet,
    });
  }
  if (momentPowder(share.card) === undefined) {
    return new Response("Not found", { status: 404, headers: quiet });
  }

  let video: Awaited<ReturnType<typeof momentVideo>>;
  try {
    video = await momentVideo(token, share.card);
  } catch (error) {
    report(error, { event: "web.moment_video.failed" });
    // The preview falls back to the still card (`og:image`).
    return new Response("Not available", { status: 503, headers: quiet });
  }
  const { bytes, key } = video;
  const headers = {
    "Content-Type": "video/mp4",
    "Accept-Ranges": "bytes",
    "Content-Disposition": 'inline; filename="duna-moment.mp4"',
    ETag: `"${key.tag}"`,
    // Short: the person can revoke the link at any time.
    "Cache-Control": "public, max-age=300, s-maxage=300",
    "X-Robots-Tag": "noindex",
  };
  const range = rangeOf(request.headers.get("range"), bytes.byteLength);
  if (range === "invalid") {
    return new Response(null, {
      status: 416,
      headers: { ...headers, "Content-Range": `bytes */${bytes.byteLength}` },
    });
  }
  if (range) {
    const part = bytes.subarray(range.start, range.end + 1);
    return new Response(new Uint8Array(part), {
      status: 206,
      headers: {
        ...headers,
        "Content-Length": String(part.byteLength),
        "Content-Range": `bytes ${range.start}-${range.end}/${bytes.byteLength}`,
      },
    });
  }
  return new Response(new Uint8Array(bytes), {
    headers: { ...headers, "Content-Length": String(bytes.byteLength) },
  });
}
