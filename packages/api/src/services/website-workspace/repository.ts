/**
 * The repository that holds the clubs' bespoke sites. Duna reads a site's
 * files at one exact commit and saves a change as one commit on its own
 * branch, through the provider's API: no working copy, no shell.
 *
 * Messages here are for Duna's logs; what a person reads is written in
 * ./errors.ts. The token never appears in either.
 */
import { withProviderCall } from "../../observability";

export interface RepositoryFile {
  /** Path inside the site's folder. */
  readonly path: string;
  readonly blob: string;
  readonly bytes: number;
}
export type FileWrite =
  | { readonly path: string; readonly text: string }
  | { readonly path: string; readonly data: Uint8Array }
  /** A file already in the repository, by its blob. */
  | { readonly path: string; readonly blob: string }
  | { readonly path: string; readonly remove: true };

export interface SiteRepository {
  /** The commit a branch points to, or undefined when there is no branch. */
  head(branch: string): Promise<string | undefined>;
  files(commit: string): Promise<readonly RepositoryFile[]>;
  read(blob: string): Promise<Uint8Array>;
  /** Saves files on top of `parent` and answers the new commit. */
  commit(input: {
    readonly parent: string;
    readonly message: string;
    readonly files: readonly FileWrite[];
  }): Promise<string>;
  /**
   * Points a branch at a commit, creating it if needed. Without `force` it
   * only ever moves forward: someone else's newer work is never lost.
   */
  point(
    branch: string,
    commit: string,
    options?: { readonly force?: boolean },
  ): Promise<void>;
}

export class RepositoryError extends Error {
  constructor(
    readonly status: number,
    operation: string,
  ) {
    super(`Site repository ${operation} failed (${status}).`);
    this.name = "RepositoryError";
  }
}

export const siteRepositoryConfigured = () =>
  Boolean(process.env.DUNA_SITES_GITHUB_TOKEN?.trim());

const REPOSITORY = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;
export function assertRepositoryPlace(repository: string, directory: string) {
  if (
    !REPOSITORY.test(repository) ||
    !/^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/.test(directory)
  )
    throw new Error("The site's repository or folder isn't valid.");
}

export function githubSiteRepository(
  repository: string,
  directory: string,
): SiteRepository {
  assertRepositoryPlace(repository, directory);
  const prefix = `${directory}/`;

  async function call<T>(
    operation: string,
    path: string,
    init: { method?: string; body?: unknown } = {},
  ): Promise<T> {
    const token = process.env.DUNA_SITES_GITHUB_TOKEN?.trim();
    if (!token) throw new RepositoryError(401, operation);
    return withProviderCall("siteRepository", operation, async () => {
      const response = await fetch(
        `https://api.github.com/repos/${repository}/${path}`,
        {
          method: init.method ?? "GET",
          headers: {
            Accept: "application/vnd.github+json",
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
            "User-Agent": "duna-sites",
            "X-GitHub-Api-Version": "2022-11-28",
          },
          ...(init.body === undefined
            ? {}
            : { body: JSON.stringify(init.body) }),
          cache: "no-store",
          redirect: "error",
          signal: AbortSignal.timeout(60_000),
        },
      );
      if (!response.ok) throw new RepositoryError(response.status, operation);
      return (response.status === 204 ? undefined : await response.json()) as T;
    });
  }
  const reference = (branch: string) =>
    branch.split("/").map(encodeURIComponent).join("/");

  const self: SiteRepository = {
    async head(branch) {
      try {
        const found = await call<{ object: { sha: string } }>(
          "readBranch",
          `git/ref/heads/${reference(branch)}`,
        );
        return found.object.sha;
      } catch (error) {
        if (error instanceof RepositoryError && error.status === 404)
          return undefined;
        throw error;
      }
    },
    async files(commit) {
      const found = await call<{
        truncated: boolean;
        tree: { path: string; type: string; sha: string; size?: number }[];
      }>("listFiles", `git/trees/${commit}?recursive=1`);
      if (found.truncated) throw new RepositoryError(413, "listFiles");
      return found.tree
        .filter(
          (entry) => entry.type === "blob" && entry.path.startsWith(prefix),
        )
        .map((entry) => ({
          path: entry.path.slice(prefix.length),
          blob: entry.sha,
          bytes: entry.size ?? 0,
        }));
    },
    async read(blob) {
      const found = await call<{ content: string }>(
        "readFile",
        `git/blobs/${blob}`,
      );
      return Buffer.from(found.content, "base64");
    },
    async commit({ parent, message, files }) {
      const base = await call<{ tree: { sha: string } }>(
        "readCommit",
        `git/commits/${parent}`,
      );
      const tree: Record<string, unknown>[] = [];
      for (const file of files) {
        const entry = {
          path: prefix + file.path,
          mode: "100644",
          type: "blob",
        };
        if ("text" in file) tree.push({ ...entry, content: file.text });
        else if ("remove" in file) tree.push({ ...entry, sha: null });
        else if ("blob" in file) tree.push({ ...entry, sha: file.blob });
        else {
          const saved = await call<{ sha: string }>("saveFile", "git/blobs", {
            method: "POST",
            body: {
              content: Buffer.from(file.data).toString("base64"),
              encoding: "base64",
            },
          });
          tree.push({ ...entry, sha: saved.sha });
        }
      }
      const saved = await call<{ sha: string }>("saveTree", "git/trees", {
        method: "POST",
        body: { base_tree: base.tree.sha, tree },
      });
      const commit = await call<{ sha: string }>("saveCommit", "git/commits", {
        method: "POST",
        body: {
          message,
          tree: saved.sha,
          parents: [parent],
        },
      });
      return commit.sha;
    },
    async point(branch, commit, options) {
      if ((await self.head(branch)) === undefined) {
        await call("createBranch", "git/refs", {
          method: "POST",
          body: { ref: `refs/heads/${branch}`, sha: commit },
        });
        return;
      }
      await call("moveBranch", `git/refs/heads/${reference(branch)}`, {
        method: "PATCH",
        body: { sha: commit, force: options?.force ?? false },
      });
    },
  };
  return self;
}
