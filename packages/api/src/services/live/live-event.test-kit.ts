/**
 * Shared by the LIVE-API-2 integration tests: actors by role, callers, and
 * small readers over the seeded tournament (./live.test-support.ts). The
 * test file itself mocks `@duna/db` and hands its database in.
 */
import type { PGlite } from "@electric-sql/pglite";
import type { PersonRole } from "@duna/core";
import { testActor } from "../../catalog-booking.test-support";
import type { ApiActor } from "../../context";
import { createApiContext } from "../../context";
import { directorExtraScopes, scopesForRoles } from "../../role-scopes";
import { createCaller } from "../../router";
import { live } from "./live.test-support";

export type StaffRole = PersonRole | "director";

export function staffActor(personId: string, role: StaffRole): ApiActor {
  const roles: PersonRole[] = [role === "director" ? "manager" : role];
  return {
    ...testActor(personId, live.org),
    displayName: "Staff person",
    roles,
    scopes:
      role === "director"
        ? [...scopesForRoles(["manager"]), ...directorExtraScopes]
        : [...scopesForRoles(roles)],
  };
}

export const personActor = (personId: string, minor = false): ApiActor => ({
  ...testActor(personId, undefined, minor ? "teen" : "adult"),
  roles: ["player"],
  scopes: [...scopesForRoles(["player"])],
});

export const callerFor = (actor: ApiActor | undefined, at: Date) =>
  createCaller(
    createApiContext({ actor, now: at, useDemoActor: actor !== undefined }),
  );

export const key = () => crypto.randomUUID();

export interface MatchRow {
  id: string;
  logical: string;
  status: string;
  team_a_id: string | null;
  team_b_id: string | null;
  winner_team_id: string | null;
  court_id: string | null;
  scheduled_at: Date | null;
}

export function kit(pg: PGlite) {
  async function rows<T>(sql: string, params: unknown[] = []) {
    return (await pg.query<T>(sql, params)).rows;
  }
  async function match(
    bracketId: string,
    logicalId: string,
  ): Promise<MatchRow> {
    const [row] = await rows<MatchRow>(
      `select id, format->>'logicalId' as logical, status, team_a_id, team_b_id,
              winner_team_id, court_id, scheduled_at
         from matches where bracket_id = $1 and format->>'logicalId' = $2
          and (format->>'voided') is null`,
      [bracketId, logicalId],
    );
    if (!row) throw new Error(`No match ${logicalId}`);
    return row;
  }
  async function poolMatch(a: number, b: number): Promise<MatchRow> {
    const teamA = live.team("open", a);
    const teamB = live.team("open", b);
    const [row] = await rows<MatchRow>(
      `select id, format->>'logicalId' as logical, status, team_a_id, team_b_id,
              winner_team_id, court_id, scheduled_at
         from matches where bracket_id = $1
          and ((team_a_id = $2 and team_b_id = $3) or (team_a_id = $3 and team_b_id = $2))
          and format->>'bracket' = 'pool'`,
      [live.openBracket, teamA, teamB],
    );
    if (!row) throw new Error(`No pool match ${a} v ${b}`);
    return row;
  }
  async function notices(trigger?: string) {
    return rows<{
      person_id: string;
      guardian_of_person_id: string | null;
      trigger: string;
      status: string;
      skip_reason: string | null;
      dedupe_key: string;
      match_id: string | null;
    }>(
      `select person_id, guardian_of_person_id, trigger, status, skip_reason,
              dedupe_key, match_id
         from live_notifications ${trigger ? "where trigger = $1" : ""}
        order by created_at, person_id`,
      trigger ? [trigger] : [],
    );
  }
  async function audits(action: string) {
    return rows<{
      action: string;
      entity_id: string;
      reason: string;
      actor_person_id: string | null;
    }>(
      `select action, entity_id, reason, actor_person_id from audit_log
        where action = $1 order by created_at`,
      [action],
    );
  }
  async function device(personId: string) {
    await pg.query(
      `insert into messaging_push_devices (person_id, app, platform, expo_push_token)
       values ($1, 'player', 'ios', $2)`,
      [personId, `ExponentPushToken[${personId}]`],
    );
    await pg.query(
      `update people set profile_claim_status = 'claimed', status = 'active' where id = $1`,
      [personId],
    );
    return `ExponentPushToken[${personId}]`;
  }
  /** The queries one call made, without the rate limiter's and the flags'. */
  async function queriesOf<T>(
    spyOn: (
      target: PGlite,
      method: "query",
    ) => { mock: { calls: unknown[][] }; mockRestore(): void },
    run: () => Promise<T>,
  ): Promise<{ result: T; queries: string[] }> {
    const spy = spyOn(pg, "query");
    const before = spy.mock.calls.length;
    const result = await run();
    const queries = spy.mock.calls
      .slice(before)
      .map((call) => String(call[0]))
      .filter((sql) => !/rate_limit|feature_flags/.test(sql));
    spy.mockRestore();
    return { result, queries };
  }
  return { rows, match, poolMatch, notices, audits, device, queriesOf };
}

/** The field names of a JSON value, however deep, that look like money. */
export function moneyKeys(value: unknown, found = new Set<string>()): string[] {
  if (Array.isArray(value)) for (const item of value) moneyKeys(item, found);
  else if (value && typeof value === "object") {
    for (const [name, inner] of Object.entries(value)) {
      if (
        /minor|amount|price|fee|paid|refund|balance|payout|currency|cost|pool|prize/i.test(
          name,
        )
      )
        found.add(name);
      moneyKeys(inner, found);
    }
  }
  return [...found];
}

export function stubPush(
  vi: {
    stubEnv(name: string, value: string): void;
    stubGlobal(name: string, value: unknown): void;
    fn<T extends (...args: never[]) => unknown>(implementation: T): T;
  },
  configured: boolean,
) {
  vi.stubEnv("EXPO_ACCESS_TOKEN", configured ? "test-token" : "");
  vi.stubEnv("EXPO_PLAYER_ACCESS_TOKEN", "");
  vi.stubEnv("EXPO_PRO_ACCESS_TOKEN", "");
  const sent: {
    to: string;
    title: string;
    body: string;
    data: Record<string, unknown>;
  }[] = [];
  const fetchMock = vi.fn(async (_url: unknown, init?: { body?: unknown }) => {
    const batch = JSON.parse(String(init?.body ?? "[]")) as typeof sent;
    sent.push(...batch);
    return new Response(
      JSON.stringify({
        data: batch.map((_, index) => ({
          status: "ok",
          id: `ticket-${sent.length}-${index}`,
        })),
      }),
      { status: 200 },
    );
  });
  vi.stubGlobal("fetch", fetchMock);
  return { sent };
}
