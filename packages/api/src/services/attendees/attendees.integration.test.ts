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
  academy,
  applyAllMigrations,
  createCatalogTestDatabase,
  seedAcademy,
  testActor as actor,
} from "../../catalog-booking.test-support";
import {
  getCatalogOfferEligibility,
  startCatalogCheckout,
} from "../../catalog-checkout";
import { loadOperatorCatalogSessionOccurrences } from "../../catalog-participation";
import {
  cancelCatalogSessionBooking,
  loadPlayerCatalogSessionBookings,
} from "../../catalog-session-bookings";
import { startEventCheckout } from "../../checkout";
import { claimOccurrencePlace } from "../participation/engine";
import { personHoldsPlace } from "../participation/player";

const { pg, db } = createCatalogTestDatabase();
state.db = db;
const { org, owner, players, item, variant, now } = academy;
const clinic = academy.occurrence;
const parent = players[0]!;
const otherParent = players[1]!;
const stranger = players[2]!;
const mia = "31000000-0000-4000-8000-000000000001";
const leo = "31000000-0000-4000-8000-000000000002";
const pass = "41000000-0000-4000-8000-000000000001";
const passVariant = "41000000-0000-4000-8000-000000000002";

const row = async <T>(sql: string, parameters: unknown[] = []) =>
  (await pg.query<T>(sql, parameters)).rows;

type Checkout = Parameters<typeof startCatalogCheckout>[0];

function book(buyer: string, extra: Partial<Checkout> = {}) {
  return startCatalogCheckout({
    actor: actor(buyer),
    catalogItemId: item,
    catalogVariantId: variant,
    paymentMethod: "cash",
    quantity: 1,
    catalogSessionOccurrenceId: clinic,
    successUrl: "",
    cancelUrl: "",
    idempotencyKey: crypto.randomUUID(),
    requestId: crypto.randomUUID(),
    now,
    ...extra,
  });
}

const places = (orderId: string) =>
  row<{ position: number; name: string; person_id: string | null }>(
    `select a.position, a.name, a.person_id
       from catalog_booking_attendees a
       join catalog_fulfillments f on f.id = a.catalog_fulfillment_id
      where f.order_id = $1 order by a.position`,
    [orderId],
  );

const names = (setting: string, id: string = item) =>
  pg.query(
    `update catalog_items set configuration = configuration || jsonb_build_object('attendeeNames', $1::text) where id = $2`,
    [setting, id],
  );

beforeAll(() => applyAllMigrations(pg), 120_000);
afterAll(() => pg.close());
beforeEach(async () => {
  await seedAcademy(pg);
  await pg.exec(`
    UPDATE catalog_items SET allow_cash = true WHERE id = '${item}';
    INSERT INTO catalog_prices (organization_id, catalog_item_id, catalog_variant_id, payment_kind, amount_minor, currency)
      VALUES ('${org}', '${item}', '${variant}', 'cash', 12000, 'USD');
    INSERT INTO people (id, display_name, handle, is_minor)
      VALUES ('${mia}', 'Mia Junior', 'mia-junior', true),
             ('${leo}', 'Leo Junior', 'leo-junior', true);
    INSERT INTO guardianships (guardian_id, minor_id, relationship, verified, review_status, can_approve_spending)
      VALUES ('${parent}', '${mia}', 'parent', true, 'verified', true),
             ('${parent}', '${leo}', 'parent', true, 'verified', true),
             ('${otherParent}', '${mia}', 'parent', true, 'verified', true);
    INSERT INTO catalog_items (id, organization_id, type, subtype, slug, title, status, allow_card, allow_cash, configuration)
      VALUES ('${pass}', '${org}', 'good', 'consumable', 'day-pass', 'Day pass', 'active', false, true, '{"inventoryTracked": false}');
    INSERT INTO catalog_variants (id, organization_id, catalog_item_id, title)
      VALUES ('${passVariant}', '${org}', '${pass}', 'Day pass');
    INSERT INTO catalog_prices (organization_id, catalog_item_id, catalog_variant_id, payment_kind, amount_minor, currency)
      VALUES ('${org}', '${pass}', '${passVariant}', 'cash', 2000, 'USD');
  `);
});

describe("a family on one clinic checkout", () => {
  it("registers the parent, a child and a named friend on one order", async () => {
    const result = await book(parent, {
      quantity: 3,
      attendees: [
        { personId: parent },
        { personId: mia, name: "ignored" },
        { name: "  Kai   Friend " },
      ],
    });
    expect(result).toMatchObject({ quantity: 3, amountMinor: 36_000 });
    expect(await places(result.orderId)).toEqual([
      { position: 1, name: "Player 1", person_id: parent },
      { position: 2, name: "Mia Junior", person_id: mia },
      { position: 3, name: "Kai Friend", person_id: null },
    ]);
    // A linked player joins the club's people; a typed name does not.
    expect(
      await row(
        `select person_id from organization_participants where person_id = $1`,
        [mia],
      ),
    ).toHaveLength(1);
    expect(
      await personHoldsPlace({ occurrenceId: clinic, personId: mia, now }),
    ).toBe(true);

    const [session] = await loadOperatorCatalogSessionOccurrences({
      actor: { ...actor(owner, org), scopes: ["*"] },
      occurrenceId: clinic,
      now,
    });
    expect(session!.bookings[0]!.attendees).toEqual([
      { name: "Player 1", personId: parent, isMinor: false },
      {
        name: "Mia Junior",
        personId: mia,
        isMinor: true,
        guardianDisplayName: "Player 1",
      },
      { name: "Kai Friend", isMinor: false },
    ]);
  });

  it("takes a card payment when only the children play", async () => {
    await pg.exec(`
      UPDATE organizations SET demo_kind = 'instance', demo_owner_person_id = '${owner}' WHERE id = '${org}';
      UPDATE catalog_items SET allow_card = true WHERE id = '${item}';
      INSERT INTO catalog_prices (organization_id, catalog_item_id, catalog_variant_id, payment_kind, amount_minor, currency)
        VALUES ('${org}', '${item}', '${variant}', 'card', 12000, 'USD');
    `);
    const result = await book(parent, {
      paymentMethod: "card",
      quantity: 2,
      attendees: [{ personId: mia }, { personId: leo }],
    });
    expect(result.orderStatus).toBe("paid");
    const [booking] = await row(
      `select f.person_id, o.buyer_person_id, f.details->>'bookedByPersonId' as booked_by
         from catalog_fulfillments f join orders o on o.id = f.order_id where o.id = $1`,
      [result.orderId],
    );
    expect(booking).toEqual({
      person_id: mia,
      buyer_person_id: parent,
      booked_by: parent,
    });
    // The parent can still play: they were not one of the players.
    await book(parent, { attendees: [{ personId: parent }] });
  });

  it("refuses a child the buyer may not book for, and writes nothing", async () => {
    await expect(
      book(stranger, {
        quantity: 2,
        attendees: [{ personId: stranger }, { personId: mia }],
      }),
    ).rejects.toThrow("not connected to your household");
    expect(await row("select 1 from orders")).toHaveLength(0);
  });
});

describe("the names setting", () => {
  it("needs a name for every place when required", async () => {
    await names("required");
    await expect(book(parent, { quantity: 2 })).rejects.toThrow(
      "Add the name of each player.",
    );
    await expect(
      book(parent, { quantity: 2, attendees: [{ name: "Kai" }, {}] }),
    ).rejects.toThrow("Add the name of each player.");
    expect(await row("select 1 from orders")).toHaveLength(0);
    // One place needs nothing more: it is the buyer.
    const alone = await book(parent);
    expect(await places(alone.orderId)).toEqual([
      { position: 1, name: "Player 1", person_id: parent },
    ]);
  });

  it("takes the names it is given when optional", async () => {
    const result = await book(parent, {
      quantity: 3,
      attendees: [{ name: "Kai" }],
    });
    expect(await places(result.orderId)).toHaveLength(1);
    await expect(
      book(otherParent, {
        attendees: [{ name: "Kai" }, { name: "Leo" }],
      }),
    ).rejects.toThrow("more names than places");
  });

  it("keeps no typed names when off, and still registers players", async () => {
    await names("off");
    const result = await book(parent, {
      quantity: 2,
      attendees: [{ name: "Kai" }, { personId: mia }],
    });
    expect(await places(result.orderId)).toEqual([
      { position: 1, name: "Mia Junior", person_id: mia },
    ]);
  });

  it("names each day pass, and leaves the pass with the buyer", async () => {
    await names("required", pass);
    const buy = (extra: Partial<Checkout>) =>
      book(parent, {
        catalogItemId: pass,
        catalogVariantId: passVariant,
        catalogSessionOccurrenceId: undefined,
        quantity: 2,
        ...extra,
      });
    await expect(buy({})).rejects.toThrow("Add the name of each person.");
    const result = await buy({
      attendees: [{ personId: mia }, { name: "Aunt Lani" }],
    });
    expect(await places(result.orderId)).toHaveLength(2);
    expect(
      await row(
        `select person_id from catalog_fulfillments where order_id = $1`,
        [result.orderId],
      ),
    ).toEqual([{ person_id: parent }]);
  });
});

describe("a membership that includes the session", () => {
  beforeEach(async () => {
    const plan = "51000000-0000-4000-8000-000000000001";
    const planVariant = "51000000-0000-4000-8000-000000000002";
    const tier = "51000000-0000-4000-8000-000000000003";
    await pg.exec(`
      INSERT INTO catalog_items (id, organization_id, type, subtype, slug, title, status, allow_card)
        VALUES ('${plan}', '${org}', 'plan', 'membership', 'member', 'Member', 'active', true);
      INSERT INTO catalog_variants (id, organization_id, catalog_item_id, title)
        VALUES ('${planVariant}', '${org}', '${plan}', 'Monthly');
      INSERT INTO catalog_prices (organization_id, catalog_item_id, catalog_variant_id, payment_kind, amount_minor, currency, recurring_interval, stripe_price_id)
        VALUES ('${org}', '${plan}', '${planVariant}', 'card', 5000, 'USD', 'month', 'price_member');
      INSERT INTO catalog_entitlements (organization_id, plan_catalog_item_id, kind, target_catalog_item_id)
        VALUES ('${org}', '${plan}', 'included-item', '${item}');
      INSERT INTO membership_tiers (id, organization_id, code, name, price_minor, currency, interval, stripe_price_id)
        VALUES ('${tier}', '${org}', 'member', 'Member', 5000, 'USD', 'month', 'price_member');
      INSERT INTO memberships (person_id, tier_id, status)
        VALUES ('${mia}', '${tier}', 'active');
    `);
  });

  afterEach(() => vi.unstubAllEnvs());

  it("follows the child who plays, and covers one place", async () => {
    const offer = (participantPersonId?: string) =>
      getCatalogOfferEligibility({
        actor: actor(parent),
        catalogItemId: item,
        participantPersonId,
        now,
      });
    vi.stubEnv("DATABASE_URL", "postgres://attendees.test");
    expect(await offer()).toMatchObject({ isMember: false, included: false });
    expect(await offer(mia)).toMatchObject({ isMember: true, included: true });
    await expect(
      getCatalogOfferEligibility({
        actor: actor(stranger),
        catalogItemId: item,
        participantPersonId: mia,
        now,
      }),
    ).rejects.toThrow("not connected to your household");

    // Two on one order are both paid for: an included booking is one place.
    const both = await book(parent, {
      quantity: 2,
      attendees: [{ personId: mia }, { personId: leo }],
    });
    expect(both.amountMinor).toBe(24_000);
  });

  it("is free when that child books alone", async () => {
    const alone = await book(parent, { attendees: [{ personId: mia }] });
    expect(alone.amountMinor).toBe(0);
  });
});

describe("nobody holds two places in one session", () => {
  it("refuses the second parent, whichever place the child has", async () => {
    await book(parent, {
      quantity: 2,
      attendees: [{ personId: parent }, { personId: mia }],
    });
    await expect(
      book(otherParent, {
        quantity: 2,
        attendees: [{ personId: otherParent }, { personId: mia }],
      }),
    ).rejects.toThrow("Mia Junior is already booked for this session.");
    expect(await row("select 1 from orders")).toHaveLength(1);
  });

  it("settles two parents who pay at the same moment under the lock", async () => {
    // Both passed the first check before either held a place.
    const first = await book(parent, {
      quantity: 2,
      attendees: [{ personId: parent }, { personId: mia }],
    });
    await pg.exec(
      `UPDATE catalog_fulfillments SET details = details || '{"placeClaimPending": true}'`,
    );
    await pg.query(
      `UPDATE catalog_booking_attendees SET person_id = NULL WHERE person_id = $1`,
      [mia],
    );
    const second = await book(otherParent, {
      quantity: 2,
      attendees: [{ personId: otherParent }, { personId: mia }],
    });
    await pg.query(
      `UPDATE catalog_booking_attendees SET person_id = $1 WHERE name = 'Mia Junior'`,
      [mia],
    );
    const [{ id }] = (await row<{ id: string }>(
      `select id from catalog_fulfillments where order_id = $1`,
      [first.orderId],
    )) as [{ id: string }];
    expect(second.orderStatus).toBe("pending");
    expect(
      await claimOccurrencePlace({
        occurrenceId: clinic,
        fulfillmentId: id,
        now,
      }),
    ).toEqual({ status: "already-booked", personId: mia });
  });

  it("frees the child again when the booking is cancelled", async () => {
    await book(parent, {
      quantity: 2,
      attendees: [{ personId: parent }, { personId: mia }],
    });
    const [booking] = await loadPlayerCatalogSessionBookings({
      actor: actor(parent),
      now,
    });
    await cancelCatalogSessionBooking({
      actor: actor(parent),
      bookingId: booking!.bookingId,
      requestId: crypto.randomUUID(),
      now,
    });
    await book(otherParent, { attendees: [{ personId: mia }] });
  });
});

describe("who sees and manages a family booking", () => {
  it("shows the other parent only their own child, and not a cancel", async () => {
    await book(parent, {
      quantity: 3,
      attendees: [{ personId: mia }, { personId: leo }, { name: "Kai" }],
    });
    const seen = async (viewer: string) => {
      const [booking] = await loadPlayerCatalogSessionBookings({
        actor: actor(viewer),
        now,
      });
      return {
        names: booking?.attendees.map((attendee) => attendee.name),
        cancellable: booking?.cancellable,
        id: booking?.bookingId,
      };
    };
    expect(await seen(parent)).toMatchObject({
      names: ["Mia Junior", "Leo Junior", "Kai"],
      cancellable: true,
    });
    const other = await seen(otherParent);
    expect(other).toMatchObject({ names: ["Mia Junior"], cancellable: false });
    await expect(
      cancelCatalogSessionBooking({
        actor: actor(otherParent),
        bookingId: other.id!,
        requestId: crypto.randomUUID(),
        now,
      }),
    ).rejects.toThrow("manages it");
  });
});

describe("names on event tickets", () => {
  const event = "61000000-0000-4000-8000-000000000001";
  const ticket = "61000000-0000-4000-8000-000000000002";
  beforeEach(async () => {
    await pg.exec(`
      INSERT INTO programs (id, organization_id, slug, title, kind)
        VALUES ('61000000-0000-4000-8000-000000000003', '${org}', 'classic', 'Classic', 'clinic');
      INSERT INTO sessions (id, program_id, slug, title, starts_at, ends_at, timezone, capacity, status)
        VALUES ('${event}', '61000000-0000-4000-8000-000000000003', 'classic', 'Classic', '2099-01-02T19:00:00Z', '2099-01-02T23:00:00Z', 'UTC', 100, 'published');
      INSERT INTO ticket_types (id, session_id, name, price_minor, currency, attendee_names)
        VALUES ('${ticket}', '${event}', 'Entry', 0, 'USD', 'required');
    `);
  });
  const buy = (extra: Partial<Parameters<typeof startEventCheckout>[0]> = {}) =>
    startEventCheckout({
      actor: actor(parent),
      sessionId: event,
      ticketTypeId: ticket,
      ticketQuantity: 2,
      isDunaPlus: false,
      successUrl: "https://duna.test/ok",
      cancelUrl: "https://duna.test/no",
      idempotencyKey: crypto.randomUUID(),
      requestId: crypto.randomUUID(),
      now,
      ...extra,
    });

  it("asks for each holder and writes one name per ticket", async () => {
    await expect(buy()).rejects.toThrow("Add the name of each ticket holder.");
    expect(await row("select 1 from tickets")).toHaveLength(0);
    await buy({ ticketHolders: [{ personId: mia }, { name: "Aunt Lani" }] });
    expect(
      await row(
        `select holder_name, holder_person_id, owner_person_id, status from tickets order by holder_name`,
      ),
    ).toEqual([
      {
        holder_name: "Aunt Lani",
        holder_person_id: null,
        owner_person_id: parent,
        status: "issued",
      },
      {
        holder_name: "Mia Junior",
        holder_person_id: mia,
        owner_person_id: parent,
        status: "issued",
      },
    ]);
  });

  it("stores no names when the ticket does not ask", async () => {
    await pg.exec("UPDATE ticket_types SET attendee_names = 'off'");
    await buy({ ticketHolders: [{ name: "Kai" }] });
    expect(
      await row("select 1 from tickets where holder_name is not null"),
    ).toHaveLength(0);
  });
});
