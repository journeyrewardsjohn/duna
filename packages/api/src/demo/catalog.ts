/**
 * Memberships, packs and credits, created and published through the catalog
 * service and bought by demo people through the real checkout (a demo club's
 * card payments are simulated: ../demo-workspaces.ts).
 */
import { catalogPrices, catalogVariants, getDatabase } from "@duna/db";
import { asc, eq } from "drizzle-orm";
import { startCatalogCheckout } from "../catalog-checkout";
import {
  type CreateCatalogItemInput,
  createCatalogItem,
  issueOrganizationCredits,
  setCatalogItemStatus,
} from "../catalog-service";
import {
  count,
  type DemoSeedContext,
  demoUrls,
  personActor,
  personId,
  seedRequest,
} from "./context";
import type { DemoProductKey } from "./profile";

export interface DemoProducts {
  readonly adultMembership: DemoProduct;
  /** Only for a club with juniors. */
  readonly juniorMembership?: DemoProduct;
  readonly creditPack: DemoProduct;
  readonly lessonPack: DemoProduct;
  readonly membersPass: DemoProduct;
}

export interface DemoProduct {
  readonly itemId: string;
  readonly variantId: string;
  readonly priceId: string;
}

type ProductInput = Omit<
  CreateCatalogItemInput,
  "actor" | "requestId" | "now" | "options" | "media"
>;

async function product(
  context: DemoSeedContext,
  input: ProductInput,
): Promise<DemoProduct> {
  const now = context.clock.day(-90, 9).at;
  const created = await createCatalogItem({
    ...input,
    actor: context.owner,
    options: [],
    media: [],
    requestId: seedRequest("catalog"),
    now,
  });
  await setCatalogItemStatus({
    actor: context.owner,
    catalogItemId: created.id,
    status: "active",
    confirmed: true,
    requestId: seedRequest("catalog-publish"),
    now,
  });
  const [row] = await getDatabase()
    .select({ variantId: catalogVariants.id, priceId: catalogPrices.id })
    .from(catalogVariants)
    .innerJoin(
      catalogPrices,
      eq(catalogPrices.catalogVariantId, catalogVariants.id),
    )
    .where(eq(catalogVariants.catalogItemId, created.id))
    .orderBy(asc(catalogPrices.amountMinor))
    .limit(1);
  if (!row) throw new Error(`${input.title} has no price`);
  count(context, "products");
  return { itemId: created.id, ...row };
}

function productText(context: DemoSeedContext, key: DemoProductKey) {
  const product = context.profile.products[key];
  return {
    title: product.title,
    shortSummary: product.shortSummary,
    priceMinor: product.priceMinor,
  };
}

const base = {
  visibility: "public",
  taxable: false,
  allowCard: true,
  allowCash: false,
  allowCredits: false,
  membershipRequired: false,
} as const;

export async function seedCatalog(
  context: DemoSeedContext,
): Promise<DemoProducts> {
  const adultMembership = await product(context, {
    ...base,
    type: "plan",
    subtype: "membership",
    ...productText(context, "adultMembership"),
    recurringInterval: "month",
    recurringIntervalCount: 1,
    configuration: { membership: { includedCreditsPerCycle: 2 } },
  });
  const juniorMembership = !context.profile.juniors
    ? undefined
    : await product(context, {
        ...base,
        type: "plan",
        subtype: "membership",
        ...productText(context, "juniorMembership"),
        recurringInterval: "month",
        recurringIntervalCount: 1,
        configuration: { membership: { includedCreditsPerCycle: 1 } },
      });
  const creditPack = await product(context, {
    ...base,
    type: "plan",
    subtype: "credit-pack",
    ...productText(context, "creditPack"),
    configuration: { creditsGranted: 10, validityDays: 180 },
  });
  const lessonPack = await product(context, {
    ...base,
    type: "plan",
    subtype: "credit-pack",
    ...productText(context, "lessonPack"),
    configuration: { creditsGranted: 5, validityDays: 365 },
  });
  // Members only: a new member buys it with the membership, in one go.
  const membersPass = await product(context, {
    ...base,
    type: "plan",
    subtype: "credit-pack",
    ...productText(context, "membersPass"),
    membershipRequired: true,
    configuration: { creditsGranted: 4, validityDays: 60 },
  });
  return {
    adultMembership,
    ...(juniorMembership ? { juniorMembership } : {}),
    creditPack,
    lessonPack,
    membersPass,
  };
}

async function buy(
  context: DemoSeedContext,
  buyerKey: string,
  item: DemoProduct,
  daysAgo: number,
  participantKey?: string,
) {
  const result = await startCatalogCheckout({
    actor: personActor(context, buyerKey),
    catalogItemId: item.itemId,
    catalogVariantId: item.variantId,
    catalogPriceId: item.priceId,
    paymentMethod: "card",
    paymentSurface: "hosted",
    quantity: 1,
    ...(participantKey
      ? { participantPersonId: personId(context, participantKey) }
      : {}),
    membershipPolicyAccepted: true,
    successUrl: demoUrls.success,
    cancelUrl: demoUrls.cancel,
    idempotencyKey: crypto.randomUUID(),
    requestId: seedRequest("purchase"),
    now: context.clock.day(-daysAgo, 12, 15).at,
  });
  if (result.orderStatus !== "paid") {
    throw new Error(`Demo purchase did not complete (${result.orderStatus}).`);
  }
  count(context, "purchases");
}

/** Who holds which membership, pack and credit balance. */
export async function seedPurchases(
  context: DemoSeedContext,
  products: DemoProducts,
): Promise<void> {
  // Memberships bought within the current monthly cycle stay active.
  let day = 3;
  for (const entry of context.roster) {
    if (!entry.membership) continue;
    day = (day % 26) + 2;
    if (entry.membership === "adult") {
      await buy(context, entry.key, products.adultMembership, day);
      count(context, "memberships");
    } else if (products.juniorMembership) {
      // A junior membership belongs to the junior (their guardian pays).
      await buy(context, entry.key, products.juniorMembership, day);
      count(context, "memberships");
    }
  }
  // The new member joins with the members' pass: the pass is held, the
  // membership is paid (simulated), then the pass completes.
  const joined = await startCatalogCheckout({
    actor: personActor(context, "lily"),
    catalogItemId: products.membersPass.itemId,
    catalogVariantId: products.membersPass.variantId,
    catalogPriceId: products.membersPass.priceId,
    paymentMethod: "card",
    paymentSurface: "native",
    quantity: 1,
    requiredMembership: {
      catalogItemId: products.adultMembership.itemId,
      catalogVariantId: products.adultMembership.variantId,
      catalogPriceId: products.adultMembership.priceId,
      membershipPolicyAccepted: true,
    },
    successUrl: demoUrls.success,
    cancelUrl: demoUrls.cancel,
    idempotencyKey: crypto.randomUUID(),
    requestId: seedRequest("purchase-bundle"),
    now: context.clock.day(-2, 11).at,
  });
  if (
    joined.orderStatus !== "paid" ||
    joined.requiredMembership?.orderStatus !== "paid"
  ) {
    throw new Error("The demo membership bundle did not complete.");
  }
  count(context, "purchases", 2);
  count(context, "memberships");
  for (const [key, item, daysAgo] of [
    ["lily", products.creditPack, 1],
    ["ivy", products.creditPack, 12],
    ["andre", products.creditPack, 30],
    ["rosa", products.creditPack, 8],
    ["noor", products.lessonPack, 21],
    ["jordan", products.lessonPack, 15],
    ["diego", products.creditPack, 5],
  ] as const) {
    await buy(context, key, item, daysAgo);
    count(context, "packs");
  }
  // Credits the club gave directly: a rain-out and a welcome credit.
  for (const [key, credits, reason] of [
    ["marcus", 2, "Rain-out on his Saturday court booking"],
    ["lily", 1, "Welcome credit for a first clinic"],
  ] as const) {
    await issueOrganizationCredits({
      actor: context.owner,
      personId: personId(context, key),
      credits,
      reason,
      requestId: seedRequest("credits"),
      now: context.clock.day(-2, 16).at,
    });
    count(context, "creditGrants");
  }
}
