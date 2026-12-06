import sharp from "sharp";
import { MOMENT_ANIMATION, momentPowder } from "@/lib/moment-share";
import { createPublicCallerFromRequest } from "@/lib/public-api";
import { momentFrames } from "../frames";

export const runtime = "nodejs";
export const maxDuration = 30;

/**
 * The moment, animated: the card with its powder cloud blooming and thinning
 * to nothing, once (about two seconds, then it rests on the card). A GIF
 * because a GIF sent as an attachment plays by itself in Messages and
 * WhatsApp, and Slack and Discord play one in a link preview. Small on
 * purpose (600 x 315) so it sends fast. A quiet moment has no cloud and so no
 * animation: this answers 404 and the share sheet does not offer it.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const share = await createPublicCallerFromRequest(request)
    .public.moments.share({ token })
    .catch(() => null);
  const none = (status: number) =>
    new Response("Not found", {
      status,
      headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
    });
  if (!share || share.state !== "active") {
    return none(share?.state === "revoked" ? 410 : 404);
  }
  if (momentPowder(share.card) === undefined) return none(404);

  const { width, height, frames, frameMs } = MOMENT_ANIMATION;
  const raw = await momentFrames(share.card, MOMENT_ANIMATION);
  const gif = await sharp(Buffer.concat(raw), {
    raw: { width, height: height * frames, channels: 4, pageHeight: height },
  })
    .gif({
      // Plays once and rests on the last frame: it never loops.
      loop: 1,
      delay: Array.from({ length: frames }, (_, frame) =>
        frame === frames - 1 ? 4000 : frameMs,
      ),
      effort: 4,
    })
    .toBuffer();
  return new Response(new Uint8Array(gif), {
    headers: {
      "Content-Type": "image/gif",
      "Content-Length": String(gif.byteLength),
      "Cache-Control": "public, max-age=300, s-maxage=300",
      "X-Robots-Tag": "noindex",
    },
  });
}
