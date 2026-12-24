/**
 * Duna Hosting for bespoke sites: builds one exact commit as a preview or as
 * the live site, reads how the build went, makes a link people at the club
 * can open, and connects a domain. Copy never names the vendor.
 */
import { withProviderCall } from "../../observability";

export type BuildState = "building" | "ready" | "failed";
export interface SiteBuild {
  readonly id: string;
  readonly url: string;
  readonly state: BuildState;
}
export interface SiteDomain {
  readonly domain: string;
  readonly ready: boolean;
  readonly records: readonly {
    readonly type: string;
    readonly name: string;
    readonly value: string;
  }[];
}
export interface SiteHosting {
  /**
   * Builds a commit. `key` names this build: asking again with the same key
   * answers the build that already exists instead of starting a second one.
   */
  build(input: {
    readonly projectId: string;
    readonly repository: string;
    readonly branch: string;
    readonly commit: string;
    readonly live: boolean;
    readonly key: string;
  }): Promise<SiteBuild>;
  status(projectId: string, buildId: string): Promise<SiteBuild>;
  /** The end of a failed build's log, for the editor to fix. */
  buildError(buildId: string): Promise<string>;
  /**
   * A link that opens a protected preview without a hosting account. Hosting
   * gives one per build and refuses a second, so whoever makes it keeps it.
   */
  shareLink(build: Pick<SiteBuild, "id" | "url">): Promise<string | undefined>;
  /**
   * What Duna's own server sends to read a protected preview: a cookie for
   * that build alone, or undefined when hosting won't give one. `link` is the
   * share link made when the build finished.
   */
  previewCookie(
    build: Pick<SiteBuild, "id" | "url"> & { readonly link?: string },
  ): Promise<string | undefined>;
  connectDomain(projectId: string, domain: string): Promise<SiteDomain>;
}

export class HostingError extends Error {
  constructor(
    readonly status: number,
    operation: string,
  ) {
    super(`Site hosting ${operation} failed (${status}).`);
    this.name = "HostingError";
  }
}

export const siteHostingConfigured = () =>
  Boolean(
    process.env.DUNA_SITES_VERCEL_TOKEN?.trim() &&
    process.env.DUNA_SITES_VERCEL_TEAM_ID?.trim(),
  );

const PREVIEW_LINK_SECONDS = 30 * 24 * 60 * 60;

interface Deployment {
  readonly id?: string;
  readonly uid?: string;
  readonly url: string;
  readonly readyState?: string;
  readonly state?: string;
  readonly projectId?: string;
  readonly meta?: Readonly<Record<string, string>>;
}

async function call<T>(
  operation: string,
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  const token = process.env.DUNA_SITES_VERCEL_TOKEN?.trim();
  const team = process.env.DUNA_SITES_VERCEL_TEAM_ID?.trim();
  if (!token || !team) throw new HostingError(401, operation);
  const url = new URL(path, "https://api.vercel.com");
  url.searchParams.set("teamId", team);
  return withProviderCall("siteHosting", operation, async () => {
    const response = await fetch(url, {
      method: init.method ?? "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(25_000),
    });
    if (!response.ok) throw new HostingError(response.status, operation);
    return (await response.json()) as T;
  });
}

function buildFrom(deployment: Deployment): SiteBuild {
  const id = deployment.id ?? deployment.uid;
  if (!id) throw new HostingError(502, "readBuild");
  const state = deployment.readyState ?? deployment.state;
  return {
    id,
    url: `https://${deployment.url}`,
    state:
      state === "READY"
        ? "ready"
        : state === "ERROR" || state === "CANCELED"
          ? "failed"
          : "building",
  };
}

const path = encodeURIComponent;

/** Colours and other terminal codes a build log carries. */
// eslint-disable-next-line no-control-regex
const TERMINAL_CODES = /\u001b\[[0-9;]*m/g;

export const dunaHosting: SiteHosting = {
  async build({ projectId, repository, branch, commit, live, key }) {
    const listed = await call<{ deployments: Deployment[] }>(
      "findBuild",
      `/v6/deployments?projectId=${path(projectId)}&limit=20&meta-dunaKey=${path(key)}`,
    );
    const existing = listed.deployments.find(
      (deployment) => deployment.meta?.dunaKey === key,
    );
    if (existing) return buildFrom(existing);
    const [org, repo] = repository.split("/");
    return buildFrom(
      await call<Deployment>("startBuild", "/v13/deployments", {
        method: "POST",
        body: {
          name: projectId,
          project: projectId,
          ...(live ? { target: "production" } : {}),
          gitSource: { type: "github", org, repo, ref: branch, sha: commit },
          meta: { dunaKey: key },
        },
      }),
    );
  },
  async status(projectId, buildId) {
    const deployment = await call<Deployment>(
      "readBuild",
      `/v13/deployments/${path(buildId)}`,
    );
    if (deployment.projectId !== projectId)
      throw new HostingError(403, "readBuild");
    return buildFrom(deployment);
  },
  async buildError(buildId) {
    const events = await call<{ text?: string; payload?: { text?: string } }[]>(
      "readBuildLog",
      `/v3/deployments/${path(buildId)}/events?builds=1&direction=backward&limit=80`,
    );
    return events
      .map((event) => event.text ?? event.payload?.text ?? "")
      .reverse()
      .join("\n")
      .replaceAll(TERMINAL_CODES, "")
      .slice(-6_000);
  },
  async shareLink(build) {
    try {
      const saved = await call<{
        protectionBypass?: Readonly<Record<string, { scope?: string }>>;
      }>("sharePreview", `/v1/aliases/${path(build.id)}/protection-bypass`, {
        method: "PATCH",
        body: { ttl: PREVIEW_LINK_SECONDS },
      });
      const secret = Object.entries(saved.protectionBypass ?? {}).find(
        ([, bypass]) => bypass.scope === "shareable-link",
      )?.[0];
      return secret ? `${build.url}/?_vercel_share=${path(secret)}` : undefined;
    } catch (error) {
      // The preview is built either way; the review says the link is missing.
      if (error instanceof HostingError) return undefined;
      throw error;
    }
  },
  async previewCookie(build) {
    const kept = build.link?.startsWith(`${build.url}/?_vercel_share=`)
      ? build.link
      : undefined;
    const link = kept ?? (await dunaHosting.shareLink(build));
    if (!link) return undefined;
    const response = await withProviderCall("siteHosting", "openPreview", () =>
      fetch(link, {
        cache: "no-store",
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
      }),
    );
    await response.body?.cancel();
    const cookies = response.headers
      .getSetCookie()
      .map((cookie) => cookie.split(";")[0]!.trim())
      .filter((cookie) => cookie.startsWith("_vercel_jwt="));
    return cookies[0];
  },
  async connectDomain(projectId, domain) {
    interface Domain {
      readonly verified: boolean;
      readonly verification?: readonly {
        type: string;
        domain: string;
        value: string;
      }[];
    }
    const at = `/v9/projects/${path(projectId)}/domains`;
    let found: Domain;
    try {
      found = await call("readDomain", `${at}/${path(domain)}`);
    } catch (error) {
      if (!(error instanceof HostingError) || error.status !== 404) throw error;
      found = await call(
        "addDomain",
        `/v10/projects/${path(projectId)}/domains`,
        { method: "POST", body: { name: domain } },
      );
    }
    if (!found.verified)
      try {
        found = await call("verifyDomain", `${at}/${path(domain)}/verify`, {
          method: "POST",
        });
      } catch (error) {
        if (
          !(error instanceof HostingError) ||
          ![400, 409].includes(error.status)
        )
          throw error;
      }
    const dns = await call<{
      misconfigured: boolean;
      recommendedIPv4?: { rank: number; value: string[] }[];
      recommendedCNAME?: { rank: number; value: string }[];
    }>(
      "readDomainSettings",
      `/v6/domains/${path(domain)}/config?projectIdOrName=${path(projectId)}`,
    );
    const first = <T extends { rank: number }>(entries: readonly T[] = []) =>
      entries.filter((entry) => Number(entry.rank) === 1);
    const addresses = first(dns.recommendedIPv4).flatMap((entry) =>
      entry.value.map((value) => ({ type: "A", name: domain, value })),
    );
    return {
      domain,
      ready: found.verified && !dns.misconfigured,
      records: [
        ...(addresses.length
          ? addresses
          : first(dns.recommendedCNAME).map((entry) => ({
              type: "CNAME",
              name: domain,
              value: entry.value,
            }))),
        ...(found.verification ?? []).map((record) => ({
          type: record.type,
          name: record.domain,
          value: record.value,
        })),
      ],
    };
  },
};

/** A domain the club owns, never one of Duna's or a hosting address. */
export function normaliseSiteDomain(input: string): string {
  const value = input.trim().toLowerCase().replace(/\.$/, "");
  if (
    value.length > 253 ||
    !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(value) ||
    /(?:^|\.)(?:vercel\.app|duna\.coach|duna\.page)$/.test(value)
  )
    throw new Error("domain");
  return value;
}
