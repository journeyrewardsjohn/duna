import { SHARE_CARD_SIZE, ShareCardArt } from "@duna/ui/tideline/share-card";
import { ImageResponse } from "next/og";
import {
  momentCardFormat,
  momentCardLook,
  momentPowder,
  momentShareCard,
  momentTone,
} from "@/lib/moment-share";
import { createPublicCallerFromRequest } from "@/lib/public-api";
import { momentClubLogo } from "../club-logo";
import { momentCardFonts } from "../fonts";

export const runtime = "nodejs";

/**
 * A shared moment's card image, by its link's token: `?f=link` (1200 x 630,
 * the link preview), `square` (1080 x 1080) or `story` (1080 x 1920). The
 * card is drawn from the snapshot the server saved, never from the URL, so
 * nobody can mint a Duna card with words of their own. A revoked or unknown
 * link has no image.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const share = await createPublicCallerFromRequest(request)
    .public.moments.share({ token })
    .catch(() => null);
  if (!share || share.state !== "active") {
    return new Response("Not found", {
      status: share?.state === "revoked" ? 410 : 404,
      headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
    });
  }
  const format = momentCardFormat(new URL(request.url).searchParams.get("f"));
  return new ImageResponse(
    <ShareCardArt
      card={momentShareCard(share.card)}
      format={format}
      look={momentCardLook(
        share.card,
        await momentClubLogo(share.card.club?.logoUrl),
      )}
      powder={momentPowder(share.card)}
      tone={momentTone(share.card)}
    />,
    {
      ...SHARE_CARD_SIZE[format],
      fonts: await momentCardFonts(),
      headers: {
        // Short: the person can revoke the link at any time.
        "Cache-Control": "public, max-age=300, s-maxage=300",
        "X-Robots-Tag": "noindex",
      },
    },
  );
}
