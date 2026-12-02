/**
 * HQ-SPEED: most HQ pages open the operator workspace, about fifty reads.
 * This pins how many of them wait for one another, so a new read added
 * "after" the others (one more round trip on every page) is noticed.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@duna/db", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getDatabase: () => state.db,
  getReadOnlyDatabase: () => state.db,
  getTransactionalDatabase: () => state.db,
}));

import {
  academy,
  applyAllMigrations,
  createCatalogTestDatabase,
  seedAcademy,
} from "./catalog-booking.test-support";
import { loadOperatorWorkspace } from "./operator-service";
import { countRoundTrips } from "./round-trips.test-support";

const { pg, db } = createCatalogTestDatabase();
state.db = db;
const measured = countRoundTrips(pg);

beforeAll(async () => {
  await applyAllMigrations(pg);
  await seedAcademy(pg);
}, 120_000);

afterAll(async () => {
  await pg.close();
});

describe("opening the operator workspace (HQ-SPEED)", () => {
  it("reads the club in four waves, not one read after another", async () => {
    const { value, waves, statements } = await measured(() =>
      loadOperatorWorkspace(academy.org, academy.owner),
    );
    expect(value.organization.id).toBe(academy.org);
    expect(value.staff.length).toBeGreaterThan(0);
    // It was ten waves: the organisation, the commerce workspace (three of
    // its own), the club's rows, then five follow-up reads one at a time.
    expect(waves).toBeLessThanOrEqual(4);
    expect(statements).toBeGreaterThan(40);
  });
});
