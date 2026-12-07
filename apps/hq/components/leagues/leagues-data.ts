import type { LeagueSeasonDetail, LeagueSeasonSummary } from "@duna/api";
import { report } from "@duna/observability";
import { getServerCaller, getServerContext } from "@/lib/api";
import { isPermissionDenied } from "@/lib/permission-denied";

/**
 * League seasons' reads in HQ. Every read becomes an honest result: the
 * data, "you need access", not found, or a failure with its reference.
 */
export type LeagueLoad<T> =
  | { readonly state: "ok"; readonly data: T }
  | { readonly state: "denied" }
  | { readonly state: "not-found" }
  | { readonly state: "error"; readonly reference: string };

function codeOf(error: unknown): string | undefined {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : undefined;
}

async function load<T>(
  what: string,
  read: () => Promise<T>,
): Promise<LeagueLoad<T>> {
  try {
    return { state: "ok", data: await read() };
  } catch (error) {
    if (isPermissionDenied(error)) return { state: "denied" };
    if (codeOf(error) === "NOT_FOUND") return { state: "not-found" };
    const { requestId } = await getServerContext();
    report(error, { event: "hq.leagues.read_failed", tags: { what } });
    return { state: "error", reference: requestId };
  }
}

export function loadSeasons(): Promise<
  LeagueLoad<readonly LeagueSeasonSummary[]>
> {
  return load("list", async () => {
    const caller = await getServerCaller();
    return (await caller.operator.leagues.list()).seasons;
  });
}

export function loadSeason(
  seasonId: string,
): Promise<LeagueLoad<LeagueSeasonDetail>> {
  return load("season", async () => {
    const caller = await getServerCaller();
    return caller.operator.leagues.season({ seasonId });
  });
}
