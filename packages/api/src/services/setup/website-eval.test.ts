/**
 * An evaluation of the whole website read on real sites: the real readers,
 * the real model and a throwaway in-memory database. Nothing is applied,
 * stored or sent. It costs model calls, so it runs only when asked:
 *
 *   DUNA_EVAL_SITES="https://club.example https://other.example" \
 *     pnpm --filter @duna/api exec vitest run src/services/setup/website-eval.test.ts
 *
 * DUNA_EVAL_READER=own leaves the hosted reader out.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@duna/db", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getDatabase: () => state.db,
  getTransactionalDatabase: () => state.db,
}));

import {
  applyAllMigrations,
  createCatalogTestDatabase,
} from "../../catalog-booking.test-support";
import {
  advanceSetupRun,
  getSetupRun,
  listSetupProposals,
  startSetupRun,
  type SetupRunDependencies,
} from ".";

const sites = (process.env.DUNA_EVAL_SITES ?? "").split(/\s+/).filter(Boolean);
if (sites.length > 0 && process.env.DUNA_EVAL_READER === "own") {
  delete process.env.FIRECRAWL_API_KEY;
  delete process.env.FIRECRAWL_API;
}
const owner = "62000000-0000-4000-8000-000000000009";

describe.runIf(sites.length > 0)("reading real club websites", () => {
  const { pg, db } = createCatalogTestDatabase();
  state.db = db;
  beforeAll(async () => {
    await applyAllMigrations(pg);
    await pg.exec(
      `INSERT INTO people (id, display_name, handle) VALUES ('${owner}', 'Owner', 'owner-eval')`,
    );
  }, 180_000);
  afterAll(() => pg.close());

  it.each(sites.map((site, index) => [site, index] as const))(
    "%s",
    async (site, index) => {
      const organizationId = `61000000-0000-4000-8000-00000000010${index}`;
      await pg.exec(
        `INSERT INTO organizations (id, slug, name, currency, timezone, country_code)
         VALUES ('${organizationId}', 'eval-${index}', 'Eval ${index}', 'USD', 'America/New_York', 'US')`,
      );
      const deps: SetupRunDependencies = {
        schedule: () => undefined,
      };
      const began = Date.now();
      const started = await startSetupRun({
        organizationId,
        personId: owner,
        request: { sourceKind: "website", sourceUrl: site, allowReading: true },
        now: new Date(),
        deps,
      });
      let run = started;
      for (let step = 0; step < 12; step += 1) {
        await advanceSetupRun(started.id, deps);
        run = await getSetupRun({
          organizationId,
          runId: started.id,
          now: new Date(),
          deps,
        });
        if (run.status !== "queued" && run.status !== "reading") break;
      }
      const { proposals } = await listSetupProposals({
        organizationId,
        runId: started.id,
      });
      const say = (value: unknown) => console.log(`EVAL ${String(value)}`);
      say(
        `${site}: ${run.status}, ${run.outcome}, ${run.pagesRead} of ${run.pages.length} pages, ${proposals.length} facts, ${Math.round((Date.now() - began) / 1000)} s`,
      );
      for (const page of run.pages)
        say(`page ${page.status} ${new URL(page.url).pathname}`);
      for (const item of proposals)
        say(
          `${item.fieldKey} | ${item.label} | ${JSON.stringify(item.payload).slice(0, 420)}${item.needsCheck ? ` | check: ${item.checkNote ?? ""}` : ""} | from ${item.sourcePages.join(" ")}`,
        );
      expect(run.status).toBe("review");
      expect(proposals.length).toBeGreaterThan(3);
    },
    360_000,
  );
});
