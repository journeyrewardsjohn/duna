/**
 * Options on an offering ("Age group", "Size"): adding them to a saved
 * product, giving each its own price, taking one away and bringing an old
 * version back.
 */
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const state = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@duna/db", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getDatabase: () => state.db,
  getTransactionalDatabase: () => state.db,
}));

import {
  applyAllMigrations,
  createCatalogTestDatabase,
  testActor,
} from "./catalog-booking.test-support";
import {
  createCatalogItem,
  loadCatalogItemVersions,
  loadOperatorCommerceWorkspace,
  replaceCatalogItem,
  revertCatalogItemVersion,
  type CreateCatalogItemInput,
} from "./catalog-service";

const { pg, db } = createCatalogTestDatabase();
state.db = db;

const org = "10000000-0000-4000-8000-0000000000e1";
const owner = "20000000-0000-4000-8000-0000000000e1";
let clock = Date.parse("2026-12-01T12:00:00.000Z");

const ages = (...values: string[]) => [{ name: "Age group", values }];

function input(
  extra: Partial<CreateCatalogItemInput> = {},
): CreateCatalogItemInput {
  clock += 1_000;
  return {
    actor: testActor(owner, org),
    type: "good",
    subtype: "apparel",
    title: "Season dues",
    visibility: "private",
    taxable: false,
    allowCard: true,
    allowCash: true,
    allowCredits: false,
    membershipRequired: false,
    priceMinor: 295_000,
    options: [],
    media: [{ kind: "image", url: "https://example.test/dues.jpg" }],
    configuration: {},
    requestId: "options-test",
    now: new Date(clock),
    ...extra,
  };
}

async function variants(itemId: string) {
  const { rows } = await pg.query<{
    sku: string;
    status: string;
    age: string | null;
    amounts: number[] | null;
  }>(`
    SELECT v.sku, v.status, v.option_coordinates ->> 'age_group' AS age,
      (SELECT array_agg(p.amount_minor::int ORDER BY p.payment_kind)
        FROM catalog_prices p WHERE p.catalog_variant_id = v.id AND p.active) AS amounts
    FROM catalog_variants v WHERE v.catalog_item_id = '${itemId}' ORDER BY v.sku`);
  return rows;
}

const listed = async (itemId: string) =>
  (await loadOperatorCommerceWorkspace(org, new Date(clock))).catalog.find(
    (item) => item.id === itemId,
  )!;

beforeAll(async () => {
  vi.stubEnv("DATABASE_URL", "postgres://catalog-options.test/duna");
  await applyAllMigrations(pg);
}, 120_000);
beforeEach(async () => {
  await pg.exec(`
    TRUNCATE organizations, people CASCADE;
    INSERT INTO organizations (id, slug, name, currency, timezone)
      VALUES ('${org}', 'hive-test', 'Hive Test', 'USD', 'UTC');
    INSERT INTO people (id, display_name, handle)
      VALUES ('${owner}', 'Owner', 'options-owner');`);
});
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  vi.unstubAllEnvs();
  await pg.close();
});

describe("product options", () => {
  it("adds options to a product that was saved without any", async () => {
    const { id } = await createCatalogItem(input());
    expect(await variants(id)).toMatchObject([
      { sku: "SEASON_DUES-001", status: "active", age: null },
    ]);

    await replaceCatalogItem({
      ...input({ options: ages("U14", "U15") }),
      catalogItemId: id,
    });

    expect(await variants(id)).toMatchObject([
      { sku: "SEASON_DUES-001", status: "archived", amounts: null },
      { sku: "SEASON_DUES-002", status: "active", age: "U14" },
      { sku: "SEASON_DUES-003", status: "active", age: "U15" },
    ]);
  });

  it("gives each option its own price, for card and desk alike", async () => {
    const { id } = await createCatalogItem(
      input({
        options: ages("U14", "U18"),
        variantPrices: [
          { optionCoordinates: { age_group: "U18" }, priceMinor: 345_000 },
        ],
      }),
    );
    expect(await variants(id)).toMatchObject([
      { age: "U14", amounts: [295_000, 295_000] },
      { age: "U18", amounts: [345_000, 345_000] },
    ]);
  });

  it("keeps SKUs when options move, and brings a removed one back as itself", async () => {
    const { id } = await createCatalogItem(
      input({ options: ages("U14", "U15") }),
    );
    const save = (...values: string[]) =>
      replaceCatalogItem({
        ...input({ options: ages(...values) }),
        catalogItemId: id,
      });
    await save("U13", "U15");
    await save("U15", "U14", "U13");
    expect(
      Object.fromEntries(
        (await variants(id)).map((row) => [row.age, [row.sku, row.status]]),
      ),
    ).toEqual({
      U14: ["SEASON_DUES-001", "active"],
      U15: ["SEASON_DUES-002", "active"],
      U13: ["SEASON_DUES-003", "active"],
    });
  });

  it("lists options as the club named and ordered them", async () => {
    const { id } = await createCatalogItem(
      input({ options: [{ name: "T-shirt size", values: ["S", "M", "L"] }] }),
    );
    const item = await listed(id);
    expect(item.options).toEqual([
      { code: "t_shirt_size", name: "T-shirt size", values: ["S", "M", "L"] },
    ]);
    expect(
      item.variants.map((variant) => variant.optionCoordinates.t_shirt_size),
    ).toEqual(["S", "M", "L"]);
  });

  it("restores an old version with the prices each option had", async () => {
    const { id } = await createCatalogItem(
      input({
        options: ages("U14", "U18"),
        variantPrices: [
          { optionCoordinates: { age_group: "U18" }, priceMinor: 345_000 },
        ],
      }),
    );
    const actor = testActor(owner, org);
    const [first] = await loadCatalogItemVersions({ actor, catalogItemId: id });
    await replaceCatalogItem({
      ...input({ options: ages("U14", "U18"), priceMinor: 100 }),
      catalogItemId: id,
    });
    clock += 1_000;
    await revertCatalogItemVersion({
      actor,
      catalogItemId: id,
      versionId: first!.id,
      requestId: "options-test",
      now: new Date(clock),
    });
    expect(await variants(id)).toMatchObject([
      { age: "U14", amounts: [295_000, 295_000] },
      { age: "U18", amounts: [345_000, 345_000] },
    ]);
  });

  it("refuses prices it can't keep, and changes nothing", async () => {
    const { id } = await createCatalogItem(input({ options: ages("U14") }));
    const before = await variants(id);
    const save = (extra: Partial<CreateCatalogItemInput>) =>
      replaceCatalogItem({ ...input(extra), catalogItemId: id });
    const u18 = {
      optionCoordinates: { age_group: "U18" },
      priceMinor: 345_000,
    };
    await expect(
      save({ options: ages("U14"), variantPrices: [u18] }),
    ).rejects.toThrow(/U18/);
    await expect(
      save({
        options: [
          { name: "Age group", values: ["U14"] },
          { name: "age  group", values: ["U15"] },
        ],
      }),
    ).rejects.toThrow(/own name/);
    expect(await variants(id)).toEqual(before);
  });
});
