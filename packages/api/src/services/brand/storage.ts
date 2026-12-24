/**
 * Where brand files are kept. The API package does not know the storage
 * product: the app passes an implementation (Duna Hosting's object storage
 * in HQ) and tests pass the in-memory one. Paths always begin with
 * `brand/<organization id>/`, so one club's files can never be written into
 * or read as another's.
 */
export interface StoredObject {
  readonly url: string;
  readonly pathname: string;
  readonly contentType: string;
  readonly size: number;
}

export interface BrandStorage {
  put(
    pathname: string,
    bytes: Uint8Array,
    contentType: string,
  ): Promise<StoredObject>;
  /** A file already in Duna's own storage, or undefined when it is not there. */
  head(url: string): Promise<StoredObject | undefined>;
  /** That file's bytes. Only ever asked for a file `head` answered for. */
  read(file: StoredObject): Promise<Uint8Array>;
}

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** `brand/<organization>/<parts…>`; every part is a plain file-name segment. */
export function brandPath(
  organizationId: string,
  ...parts: readonly string[]
): string {
  if (
    !UUID.test(organizationId) ||
    parts.length === 0 ||
    parts.some((part) => !/^[a-z0-9][a-z0-9._-]{0,80}$/i.test(part))
  )
    throw new Error("Duna could not create a safe brand media path.");
  return `brand/${organizationId}/${parts.join("/")}`;
}

export function isOwnBrandPath(pathname: string, organizationId: string) {
  return (
    UUID.test(organizationId) &&
    pathname.replace(/^\/+/, "").startsWith(`brand/${organizationId}/`) &&
    !pathname.includes("..")
  );
}

/** Keeps files in memory (tests). */
export function createMemoryBrandStorage(): BrandStorage & {
  readonly objects: Map<string, { bytes: Uint8Array; contentType: string }>;
} {
  const objects = new Map<string, { bytes: Uint8Array; contentType: string }>();
  const origin = "https://storage.duna.test/";
  return {
    objects,
    async put(pathname, bytes, contentType) {
      objects.set(pathname, { bytes, contentType });
      return {
        url: origin + pathname,
        pathname,
        contentType,
        size: bytes.length,
      };
    },
    async head(url) {
      if (!url.startsWith(origin)) return undefined;
      const pathname = url.slice(origin.length);
      const found = objects.get(pathname);
      return found
        ? {
            url,
            pathname,
            contentType: found.contentType,
            size: found.bytes.length,
          }
        : undefined;
    },
    async read(file) {
      const found = objects.get(file.pathname);
      if (!found) throw new Error("That file is not in storage.");
      return found.bytes;
    },
  };
}

/**
 * Answers `data:` addresses instead of storing (the demo, which has no
 * storage): the files Duna made are real, they just live in the page.
 */
export function createInlineBrandStorage(): BrandStorage {
  return {
    async put(pathname, bytes, contentType) {
      return {
        url: `data:${contentType};base64,${Buffer.from(bytes).toString("base64")}`,
        pathname,
        contentType,
        size: bytes.length,
      };
    },
    async head() {
      return undefined;
    },
    async read() {
      throw new Error("Nothing is stored in the demo.");
    },
  };
}
