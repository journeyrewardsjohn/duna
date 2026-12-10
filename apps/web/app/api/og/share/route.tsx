import {
  parseShareCard,
  SHARE_CARD_SIZE,
  ShareCardArt,
} from "@duna/ui/tideline/share-card";
import { ImageResponse } from "next/og";

export const runtime = "edge";

/**
 * The share card (docs/design/celebrations.md): one server-drawn image for
 * every outcome, used by the app's share sheet, the web share sheet and the
 * link preview, so they all match. `?f=link` draws the 1200 x 630 link
 * preview; otherwise the 1080 x 1920 story card. The drawing is
 * `ShareCardArt` from `@duna/ui`, and the query goes through the card rules
 * again here (`parseShareCard`): no money, no health words, no photo, and a
 * forged URL is held to the same rules. Juniors arrive already cut to first
 * name and initial by `toShareCard` on the screen that shares.
 */
export async function GET(request: Request) {
  const { card, format } = parseShareCard(new URL(request.url).searchParams);
  const [jost, geist, geistSemiBold] = await Promise.all([
    fetch(new URL("../site/Jost-Medium.ttf", import.meta.url)).then(
      (response) => response.arrayBuffer(),
    ),
    fetch(new URL("../site/Geist-Medium.ttf", import.meta.url)).then(
      (response) => response.arrayBuffer(),
    ),
    // Figures (scores, member numbers) are Geist 600.
    fetch(new URL("../site/Geist-SemiBold.ttf", import.meta.url)).then(
      (response) => response.arrayBuffer(),
    ),
  ]);
  const size = SHARE_CARD_SIZE[format];
  return new ImageResponse(<ShareCardArt card={card} format={format} />, {
    ...size,
    fonts: [
      { name: "Jost", data: jost, weight: 500, style: "normal" },
      { name: "Geist", data: geist, weight: 500, style: "normal" },
      { name: "Geist", data: geistSemiBold, weight: 600, style: "normal" },
    ],
    headers: { "Cache-Control": "public, max-age=86400, immutable" },
  });
}
