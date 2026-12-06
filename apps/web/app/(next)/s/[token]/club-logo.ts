import "server-only";

import sharp from "sharp";

/**
 * The club's logo for a card, ready for the image renderer: fetched once,
 * drawn down to a small PNG and handed over inline, so a slow, missing or
 * odd file can never break the card. Anything that goes wrong answers
 * undefined and the card draws the club's monogram instead.
 *
 * Only Duna Hosting's own file storage is read: the address comes from the
 * club's saved brand, and the server never fetches an address a club typed.
 */
const STORAGE_HOST = /\.blob\.vercel-storage\.com$/;
const MAX_BYTES = 2_000_000;
const KEPT = 24;

const drawn = new Map<string, Promise<string | undefined>>();

async function draw(url: string): Promise<string | undefined> {
  try {
    const address = new URL(url);
    if (address.protocol !== "https:" || !STORAGE_HOST.test(address.hostname)) {
      return undefined;
    }
    const response = await fetch(address, {
      signal: AbortSignal.timeout(2_500),
      redirect: "error",
    });
    if (!response.ok) return undefined;
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_BYTES) {
      return undefined;
    }
    const png = await sharp(bytes)
      .resize(256, 256, {
        fit: "contain",
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      })
      .png()
      .toBuffer();
    return `data:image/png;base64,${png.toString("base64")}`;
  } catch {
    return undefined;
  }
}

export function momentClubLogo(
  url: string | undefined,
): Promise<string | undefined> {
  if (!url) return Promise.resolve(undefined);
  const known = drawn.get(url);
  if (known) return known;
  const made = draw(url);
  drawn.set(url, made);
  if (drawn.size > KEPT) drawn.delete(drawn.keys().next().value!);
  // A failure is not remembered: the next card tries again.
  void made.then((logo) => logo ?? drawn.delete(url));
  return made;
}
