import "server-only";

import { createHash, createHmac } from "node:crypto";
import type { MomentsCard } from "@duna/api";
import { del, head, list, put } from "@vercel/blob";

/**
 * Where a shared moment's video is kept, so it is made once per share and
 * not once per viewer (docs/product/moments.md, "The share link on the web").
 *
 * With Duna Hosting's file storage set up, the file lives there under a name
 * nobody can work out from the link: it is keyed with the storage's own
 * secret, and the storage address never leaves the server (the video route
 * serves the bytes itself and answers 410 once the link is turned off). A
 * changed snapshot (the owner changed what the card shows) gets a new file
 * and the old one is deleted; a revoked link's files are deleted the next
 * time anything asks for it.
 *
 * Without storage (local work, the demo) the video is kept in memory for
 * this process only, and made again after a restart.
 */
const RENDER = "v1";
const KEPT = 12;

const memory = new Map<string, Uint8Array>();

function remember(pathname: string, bytes: Uint8Array) {
  memory.delete(pathname);
  memory.set(pathname, bytes);
  if (memory.size > KEPT) memory.delete(memory.keys().next().value!);
}

const secret = () => process.env.BLOB_READ_WRITE_TOKEN?.trim();

export function isMomentVideoStorageConfigured(): boolean {
  return Boolean(secret());
}

export interface MomentVideoKey {
  /** Every file of this link. */
  readonly prefix: string;
  /** This snapshot's file. */
  readonly pathname: string;
  /** A short name for this exact video, for `ETag`. */
  readonly tag: string;
}

export function momentVideoKey(
  token: string,
  card: MomentsCard,
): MomentVideoKey {
  const keyed = (value: string) =>
    createHmac("sha256", secret() ?? "duna-moment-video-local")
      .update(value)
      .digest("hex");
  const snapshot = createHash("sha256")
    .update(`${RENDER}\n${JSON.stringify(card)}`)
    .digest("hex");
  const prefix = `moments/video/${keyed(`link\n${token}`).slice(0, 40)}/`;
  const name = keyed(`file\n${token}\n${snapshot}`).slice(0, 40);
  return { prefix, pathname: `${prefix}${name}.mp4`, tag: name.slice(0, 16) };
}

export async function readMomentVideo(
  key: MomentVideoKey,
): Promise<Uint8Array | undefined> {
  const kept = memory.get(key.pathname);
  if (kept) return kept;
  if (!isMomentVideoStorageConfigured()) return undefined;
  try {
    const found = await head(key.pathname);
    const response = await fetch(found.url, {
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) return undefined;
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength === 0) return undefined;
    remember(key.pathname, bytes);
    return bytes;
  } catch {
    // Not stored yet, or storage did not answer: the caller makes it.
    return undefined;
  }
}

async function removeStored(prefix: string, keep?: string) {
  const found = await list({ prefix, limit: 100 });
  const gone = found.blobs
    .filter((blob) => blob.pathname !== keep)
    .map((blob) => blob.url);
  if (gone.length > 0) await del(gone);
}

export async function writeMomentVideo(
  key: MomentVideoKey,
  bytes: Uint8Array,
): Promise<void> {
  remember(key.pathname, bytes);
  if (!isMomentVideoStorageConfigured()) return;
  try {
    await put(key.pathname, Buffer.from(bytes), {
      access: "public",
      addRandomSuffix: false,
      allowOverwrite: true,
      cacheControlMaxAge: 300,
      contentType: "video/mp4",
    });
    // An earlier snapshot of this link is no longer what the card shows.
    await removeStored(key.prefix, key.pathname);
  } catch {
    // Kept in memory for now; the next cold request stores it.
  }
}

/** A link that was turned off keeps no video. */
export async function forgetMomentVideos(token: string): Promise<void> {
  const { prefix } = momentVideoKey(token, {} as MomentsCard);
  for (const pathname of [...memory.keys()]) {
    if (pathname.startsWith(prefix)) memory.delete(pathname);
  }
  if (!isMomentVideoStorageConfigured()) return;
  try {
    await removeStored(prefix);
  } catch {
    // The route already answers 410 and the address was never public.
  }
}
