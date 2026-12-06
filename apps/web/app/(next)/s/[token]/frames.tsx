import "server-only";

import type { MomentsCard } from "@duna/api";
import { ShareCardArt } from "@duna/ui/tideline/share-card";
import { ImageResponse } from "next/og";
import sharp from "sharp";
import {
  momentCardLook,
  momentShareCard,
  momentTone,
} from "@/lib/moment-share";
import { momentClubLogo } from "./club-logo";
import { momentCardFonts } from "./fonts";

/**
 * The frames of the animated card, as raw RGBA: the link card with its
 * powder cloud stepped from 0 (nothing yet) to 1 (thinned to nothing, the
 * card at rest). The GIF and the video are both made from these.
 */
export async function momentFrames(
  snapshot: MomentsCard,
  size: {
    readonly width: number;
    readonly height: number;
    readonly frames: number;
  },
): Promise<Buffer[]> {
  const { width, height, frames } = size;
  const card = momentShareCard(snapshot);
  const tone = momentTone(snapshot);
  const look = momentCardLook(
    snapshot,
    await momentClubLogo(snapshot.club?.logoUrl),
  );
  const fonts = await momentCardFonts();
  const raw: Buffer[] = [];
  // One at a time: the frames share the renderer and the route stays light.
  for (let frame = 0; frame < frames; frame += 1) {
    const png = await new ImageResponse(
      <ShareCardArt
        card={card}
        format="link"
        look={look}
        powder={frame / (frames - 1)}
        scale={width / 1200}
        tone={tone}
      />,
      { width, height, fonts },
    ).arrayBuffer();
    raw.push(await sharp(Buffer.from(png)).ensureAlpha().raw().toBuffer());
  }
  return raw;
}
