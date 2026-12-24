import "server-only";

import type { BrandStorage } from "@duna/api/brand";
import { head, put } from "@vercel/blob";

/** Duna Hosting's file storage is set up in this runtime (a name is read, never a value). */
export function isBrandStorageConfigured(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN?.trim());
}

/**
 * Brand files in Duna Hosting's object storage, the same store every other
 * HQ upload uses. `head` only answers for a file in Duna's own store.
 */
export const hostedBrandStorage: BrandStorage = {
  async put(pathname, bytes, contentType) {
    const stored = await put(pathname, Buffer.from(bytes), {
      access: "public",
      addRandomSuffix: false,
      allowOverwrite: true,
      cacheControlMaxAge: 31_536_000,
      contentType,
    });
    return {
      url: stored.url,
      pathname: stored.pathname,
      contentType,
      size: bytes.length,
    };
  },
  async head(url) {
    try {
      const found = await head(url);
      return {
        url: found.url,
        pathname: found.pathname,
        contentType: found.contentType,
        size: found.size,
      };
    } catch {
      return undefined;
    }
  },
  async read(file) {
    const response = await fetch(file.url, { cache: "no-store" });
    if (!response.ok) throw new Error("A stored brand file did not open.");
    return new Uint8Array(await response.arrayBuffer());
  },
};
