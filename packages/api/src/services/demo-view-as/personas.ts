import { getDatabase, people } from "@duna/db";
import { asc, eq } from "drizzle-orm";

/** One sample person of a demo club, as the persona picker lists them. */
export interface DemoPersona {
  /** The persona's key ("parent-of-two-juniors"…), or the person id. */
  readonly key: string;
  readonly label: string;
  readonly personId: string;
}

/**
 * The demo club's sample people, read straight from `people`. The seeder
 * (Demo club PR 2) will export `listDemoPersonas(organizationId)` from
 * `packages/api/src/demo/` with persona keys and labels; the one call site
 * (routers/demo-view-as.ts) swaps to it.
 */
export async function listDemoPeople(
  organizationId: string,
): Promise<readonly DemoPersona[]> {
  const rows = await getDatabase()
    .select({ id: people.id, displayName: people.displayName })
    .from(people)
    .where(eq(people.demoOrganizationId, organizationId))
    .orderBy(asc(people.displayName))
    .limit(50);
  return rows.map((row) => ({
    key: row.id,
    label: row.displayName,
    personId: row.id,
  }));
}
