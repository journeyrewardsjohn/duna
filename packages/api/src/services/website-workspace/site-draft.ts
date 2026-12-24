/**
 * A site's files while a change is being made: the live version, with the
 * change on top, held in memory. Nothing here saves anything; `writes()`
 * is what one commit on top of the live version needs.
 */
import {
  ASSET_FILE,
  parseSiteManifest,
  SITE_MANIFEST_FILE,
  sitePathAccess,
  TEXT_FILE,
  type SiteManifest,
} from "./harness/manifest";
import {
  reviewSiteChange,
  type SiteChangeReview,
  type SiteFiles,
} from "./harness/policy";
import type { FileWrite, RepositoryFile, SiteRepository } from "./repository";

/** Larger text files are data, never pages; the rules don't need them. */
const READABLE_BYTES = 400_000;

export interface SiteCopy {
  readonly commit: string;
  readonly manifest: SiteManifest;
  readonly files: ReadonlyMap<string, RepositoryFile>;
  readonly text: SiteFiles;
}

async function inBatches<T, R>(
  items: readonly T[],
  size: number,
  work: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  for (let start = 0; start < items.length; start += size)
    results.push(
      ...(await Promise.all(items.slice(start, start + size).map(work))),
    );
  return results;
}
const asText = (data: Uint8Array) => Buffer.from(data).toString("utf8");
const filesByPath = async (repository: SiteRepository, commit: string) =>
  new Map(
    (await repository.files(commit)).map((file) => [file.path, file] as const),
  );

export async function loadSiteCopy(
  repository: SiteRepository,
  commit: string,
): Promise<SiteCopy> {
  const files = await filesByPath(repository, commit);
  const readable = [...files.values()].filter(
    (file) => TEXT_FILE.test(file.path) && file.bytes <= READABLE_BYTES,
  );
  const text = new Map(
    await inBatches(
      readable,
      12,
      async (file) =>
        [file.path, asText(await repository.read(file.blob))] as const,
    ),
  );
  const manifest = text.get(SITE_MANIFEST_FILE);
  if (manifest === undefined)
    throw new Error("The site has no Duna settings file.");
  return { commit, manifest: parseSiteManifest(manifest), files, text };
}

export class SiteDraft {
  readonly #text: Map<string, string>;
  /** Images and videos the change adds, replaces or (undefined) removes. */
  readonly #assets = new Map<string, FileWrite | undefined>();

  constructor(readonly live: SiteCopy) {
    this.#text = new Map(live.text);
  }
  get manifest() {
    return this.live.manifest;
  }
  read(path: string) {
    return this.#text.get(path);
  }
  /** Every file of the site as it would be, in order. */
  paths(): string[] {
    const paths = new Set(this.live.files.keys());
    for (const path of this.live.text.keys())
      if (!this.#text.has(path)) paths.delete(path);
    for (const path of this.#text.keys()) paths.add(path);
    for (const [path, write] of this.#assets)
      if (write) paths.add(path);
      else paths.delete(path);
    return [...paths].sort();
  }
  write(path: string, text: string) {
    this.#text.set(path, text);
  }
  place(path: string, data: Uint8Array) {
    this.#assets.set(path, { path, data });
  }
  remove(path: string) {
    if (this.#text.delete(path)) return;
    if (this.live.files.has(path)) this.#assets.set(path, undefined);
    else this.#assets.delete(path);
  }
  has(path: string) {
    return this.#text.has(path) || this.paths().includes(path);
  }

  /**
   * Brings in what an earlier round of the change did: `head` was saved on
   * top of `base`. A file that also changed on the live site since is left
   * as it is live and named in the answer, because one would undo the other.
   */
  async carry(
    repository: SiteRepository,
    base: string,
    head: string,
  ): Promise<string[]> {
    const [from, to] = await Promise.all([
      filesByPath(repository, base),
      filesByPath(repository, head),
    ]);
    const conflicts: string[] = [];
    const taken: RepositoryFile[] = [];
    for (const path of new Set([...from.keys(), ...to.keys()])) {
      const before = from.get(path)?.blob;
      const after = to.get(path);
      const now = this.live.files.get(path)?.blob;
      if (before === after?.blob || now === after?.blob) continue;
      if (now !== before) conflicts.push(path);
      else if (after) taken.push(after);
      else this.remove(path);
    }
    await inBatches(taken, 12, async (file) => {
      if (TEXT_FILE.test(file.path))
        this.write(file.path, asText(await repository.read(file.blob)));
      else this.#assets.set(file.path, { path: file.path, blob: file.blob });
    });
    return conflicts.sort();
  }

  review(): SiteChangeReview {
    return reviewSiteChange({
      manifest: this.manifest,
      before: this.live.text,
      after: this.#text,
      assetPaths: new Set(this.paths().filter((path) => !this.#text.has(path))),
      changedAssets: [...this.#assets.keys()],
    });
  }
  writes(): FileWrite[] {
    const writes: FileWrite[] = [];
    for (const [path, text] of this.#text)
      if (this.live.text.get(path) !== text) writes.push({ path, text });
    for (const path of this.live.text.keys())
      if (!this.#text.has(path)) writes.push({ path, remove: true });
    for (const [path, write] of this.#assets)
      writes.push(write ?? { path, remove: true });
    return writes;
  }
}

/**
 * An earlier version of the club's files with Duna's files as they are live:
 * undoing a design change never brings back an old checkout or sign-in.
 */
export async function restoreWrites(
  repository: SiteRepository,
  live: SiteCopy,
  commit: string,
): Promise<{ writes: FileWrite[]; review: SiteChangeReview }> {
  const then = await filesByPath(repository, commit);
  const writes: FileWrite[] = [];
  const after = new Map(live.text);
  const text: RepositoryFile[] = [];
  const assets = new Set(
    [...live.files.keys()].filter((path) => !live.text.has(path)),
  );
  const changedAssets: string[] = [];
  for (const path of new Set([...live.files.keys(), ...then.keys()])) {
    const access = sitePathAccess(live.manifest, path);
    if (access !== "editable" && access !== "asset") continue;
    const old = then.get(path);
    if (old?.blob === live.files.get(path)?.blob) continue;
    writes.push(old ? { path, blob: old.blob } : { path, remove: true });
    if (ASSET_FILE.test(path)) {
      changedAssets.push(path);
      if (old) assets.add(path);
      else assets.delete(path);
    } else if (old) text.push(old);
    else after.delete(path);
  }
  await inBatches(text, 12, async (file) => {
    after.set(file.path, asText(await repository.read(file.blob)));
  });
  return {
    writes,
    review: reviewSiteChange({
      manifest: live.manifest,
      before: live.text,
      after,
      assetPaths: assets,
      changedAssets,
    }),
  };
}
