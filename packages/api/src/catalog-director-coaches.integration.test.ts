/**
 * A club whose only staff are two directors (the owner, who also coaches, and
 * a second director) keeps its lessons on sale: the storefront and checkout
 * count them as coaches, and editing a live lesson does not unpublish it.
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
import { loadSessionCoaches } from "./catalog-checkout";
import {
  loadPublicOrganizationStorefront,
  replaceCatalogItem,
  setCatalogItemStatus,
  updateCatalogItem,
} from "./catalog-service";

const { pg, db } = createCatalogTestDatabase();
state.db = db;

// The real slug shape: a mixed-case suffix.
const slug = "beach-test-X3N0ZSW4";
const org = "10000000-0000-4000-8000-0000000000d1";
/** Director staff profile, owner, activated for coaching. */
const owner = "20000000-0000-4000-8000-0000000000d1";
/** Director staff profile, with only a manager membership. */
const director = "20000000-0000-4000-8000-0000000000d2";
const frontDesk = "20000000-0000-4000-8000-0000000000d3";
/** Every coach runs it. Live, takes cards, and the club has no card setup. */
const lesson = "40000000-0000-4000-8000-0000000000d1";
/** Names the second director. */
const clinic = "40000000-0000-4000-8000-0000000000d2";
/** Never published. */
const draft = "40000000-0000-4000-8000-0000000000d3";
const now = new Date("2026-12-01T12:00:00.000Z");
const dates = ["2026-12-10", "2026-12-17"] as const;

const everyDay = JSON.stringify(
  [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
    weekday,
    startsAt: "00:00",
    endsAt: "23:59",
  })),
);

function configuration(extra: Record<string, unknown>) {
  return {
    durationMinutes: 60,
    capacity: 1,
    deliveryMode: "online",
    coachAssignmentMode: "all",
    coachPersonIds: [owner],
    requiredCoachCount: 1,
    sessionSchedule: {
      mode: "one-off",
      timezone: "UTC",
      weekly: [],
      oneOff: dates.map((date) => ({ date, startsAt: "17:00" })),
      blackoutDates: [],
    },
    ...extra,
  };
}

async function seed() {
  const items = [
    [lesson, "private-lesson", "Private lesson", "active", configuration({})],
    [
      clinic,
      "director-clinic",
      "Director clinic",
      "active",
      configuration({
        coachAssignmentMode: "selected",
        coachPersonIds: [director],
      }),
    ],
    [draft, "new-lesson", "New lesson", "draft", configuration({})],
  ] as const;
  await pg.exec(`
    TRUNCATE organizations, people CASCADE;
    INSERT INTO organizations (id, slug, name, currency, timezone)
      VALUES ('${org}', '${slug}', 'Beach Test Academy', 'USD', 'UTC');
    INSERT INTO people (id, display_name, handle) VALUES
      ('${owner}', 'Owner Director', 'owner-director'),
      ('${director}', 'Second Director', 'second-director'),
      ('${frontDesk}', 'Front Desk', 'front-desk');
    INSERT INTO organization_memberships (organization_id, person_id, role) VALUES
      ('${org}', '${owner}', 'owner'), ('${org}', '${owner}', 'coach'),
      ('${org}', '${director}', 'manager'), ('${org}', '${frontDesk}', 'front-desk');
    INSERT INTO organization_staff_profiles (organization_id, person_id, staff_role, coaching_active, availability) VALUES
      ('${org}', '${owner}', 'director', true, '${everyDay}'::jsonb),
      ('${org}', '${director}', 'director', false, '${everyDay}'::jsonb),
      ('${org}', '${frontDesk}', 'front-desk', false, '${everyDay}'::jsonb);
    ${items
      .map(
        ([id, itemSlug, title, status, config], index) => `
    INSERT INTO catalog_items (id, organization_id, type, subtype, slug, title, status, published_at, taxable, allow_card, allow_credits, configuration)
      VALUES ('${id}', '${org}', 'service', 'private-lesson', '${itemSlug}', '${title}', '${status}', ${status === "active" ? "'2026-08-17T16:00:00.000Z'" : "NULL"}, false, true, true, '${JSON.stringify(config)}'::jsonb);
    INSERT INTO catalog_variants (id, organization_id, catalog_item_id, title)
      VALUES ('41000000-0000-4000-8000-00000000000${index}', '${org}', '${id}', 'Default');
    INSERT INTO catalog_prices (organization_id, catalog_item_id, catalog_variant_id, payment_kind, amount_minor, currency, credit_amount) VALUES
      ('${org}', '${id}', '41000000-0000-4000-8000-00000000000${index}', 'card', 9000, 'USD', NULL),
      ('${org}', '${id}', '41000000-0000-4000-8000-00000000000${index}', 'credit', NULL, NULL, 3);
    INSERT INTO catalog_session_occurrences (organization_id, catalog_item_id, starts_at, ends_at, timezone, local_date, local_time, coach_person_ids, capacity, created_at) VALUES
      ${dates
        .map(
          (date) =>
            `('${org}', '${id}', '${date}T17:00:00.000Z', '${date}T18:00:00.000Z', 'UTC', '${date}', '17:00', '{}'::uuid[], 1, '2026-11-01T00:00:00.000Z')`,
        )
        .join(", ")};`,
      )
      .join("")}
  `);
}

async function storefrontItem(itemId: string) {
  const storefront = await loadPublicOrganizationStorefront(slug);
  return storefront?.catalog.find((item) => item.id === itemId);
}

async function itemStatus(itemId: string) {
  const result = await pg.query<{ status: string }>(
    `select status from catalog_items where id = $1`,
    [itemId],
  );
  return result.rows[0]!.status;
}

function priceEdit(extra: Partial<Parameters<typeof replaceCatalogItem>[0]>) {
  return replaceCatalogItem({
    actor: testActor(owner, org),
    catalogItemId: lesson,
    type: "service",
    subtype: "private-lesson",
    title: "Private lesson",
    visibility: "public",
    taxable: false,
    allowCard: true,
    allowCash: false,
    allowCredits: true,
    membershipRequired: false,
    priceMinor: 9500,
    creditCost: 3,
    options: [],
    media: [],
    configuration: configuration({}),
    requestId: "test",
    now,
    ...extra,
  });
}

beforeAll(async () => {
  await applyAllMigrations(pg);
}, 120_000);
beforeEach(async () => {
  // The storefront reads the wall clock; PGlite needs real timers.
  vi.useFakeTimers({ toFake: ["Date"], now });
  await seed();
});
afterEach(() => vi.useRealTimers());
afterAll(() => pg.close());

describe("a club whose coaches are directors", () => {
  it("offers lesson times with the owner who coaches", async () => {
    const item = await storefrontItem(lesson);
    expect(item?.upcomingOccurrences.map((time) => time.localDate)).toEqual(
      dates,
    );
    expect(
      item?.upcomingOccurrences[0]?.availableCoaches.map(
        (coach) => coach.personId,
      ),
    ).toEqual([owner]);
    const loaded = await loadSessionCoaches({
      organizationId: org,
      itemConfiguration: configuration({}),
      now,
    });
    expect(loaded?.coaches.map((coach) => coach.personId)).toEqual([owner]);
  });

  it("offers a lesson's times with the director it names", async () => {
    const item = await storefrontItem(clinic);
    expect(item?.upcomingOccurrences).toHaveLength(dates.length);
    expect(
      item?.upcomingOccurrences[0]?.availableCoaches.map(
        (coach) => coach.personId,
      ),
    ).toEqual([director]);
  });

  it("lets an offer name a director, and not front-desk staff", async () => {
    const save = (coachPersonIds: readonly string[]) =>
      updateCatalogItem({
        actor: testActor(owner, org),
        catalogItemId: lesson,
        title: "Private lesson",
        visibility: "public",
        configuration: { coachAssignmentMode: "selected", coachPersonIds },
        requestId: "test",
        now,
      });
    await expect(save([frontDesk])).rejects.toThrow(
      "Every selected coach must be an active coach, director or manager",
    );
    await save([director]);
    expect(
      (await storefrontItem(lesson))?.upcomingOccurrences[0]?.availableCoaches,
    ).toEqual([{ personId: director, displayName: "Second Director" }]);
  });
});

describe("editing a live product", () => {
  it("keeps it on sale at the new price without card setup", async () => {
    const saved = await priceEdit({});
    expect(saved.status).toBe("active");
    const item = await storefrontItem(lesson);
    expect(
      item?.variants[0]?.prices.find((price) => price.paymentKind === "card")
        ?.amountMinor,
    ).toBe(9500);
    expect(item?.upcomingOccurrences).toHaveLength(dates.length);
  });

  it("refuses an edit that breaks a publishing rule and changes nothing", async () => {
    // Taxable needs the club's tax address, which this club has not entered.
    await expect(priceEdit({ taxable: true })).rejects.toThrow(
      "This product is on sale, so the change was not saved. Complete the organization tax address",
    );
    expect(await itemStatus(lesson)).toBe("active");
    const item = await storefrontItem(lesson);
    expect(
      item?.variants[0]?.prices.find((price) => price.paymentKind === "card")
        ?.amountMinor,
    ).toBe(9000);
  });

  it("still needs card setup to publish a card product for the first time", async () => {
    const publish = (catalogItemId: string) =>
      setCatalogItemStatus({
        actor: testActor(owner, org),
        catalogItemId,
        status: "active",
        confirmed: true,
        requestId: "test",
        now,
      });
    await expect(publish(draft)).rejects.toThrow(
      "Finish payment setup before publishing a product that accepts cards.",
    );
    // One that was on sale before, then taken offline, can come back.
    await pg.query(`update catalog_items set status = 'draft' where id = $1`, [
      lesson,
    ]);
    expect((await publish(lesson)).status).toBe("active");
  });
});
