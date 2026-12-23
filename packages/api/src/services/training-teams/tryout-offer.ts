/**
 * The hidden catalog offer a tryout's fee is paid through, so the fee is a
 * normal order (payment, ledger, refunds, tax). The offer carries
 * `configuration.tryoutId`: it stays out of the shop and only a tryout
 * registration can check it out (../hidden-offers.ts, catalog-checkout.ts).
 */
import {
  catalogItems,
  catalogPrices,
  catalogVariants,
  getDatabase,
  trainingTryouts,
} from "@duna/db";
import { and, eq } from "drizzle-orm";

type TryoutRow = typeof trainingTryouts.$inferSelect;

export interface TryoutOffer {
  readonly catalogItemId: string;
  readonly catalogVariantId: string;
}

/** Creates the offer once, and moves its price when the club changes the fee. */
export async function ensureTryoutOffer(
  tryout: TryoutRow,
  now: Date,
): Promise<TryoutOffer> {
  const database = getDatabase();
  if (tryout.catalogItemId && tryout.catalogVariantId) {
    const offer = {
      catalogItemId: tryout.catalogItemId,
      catalogVariantId: tryout.catalogVariantId,
    };
    const active = await database
      .select()
      .from(catalogPrices)
      .where(
        and(
          eq(catalogPrices.catalogItemId, offer.catalogItemId),
          eq(catalogPrices.active, true),
        ),
      );
    const current =
      active.length === 1 &&
      active[0]!.amountMinor === tryout.feeMinor &&
      active[0]!.currency === tryout.currency;
    if (!current) {
      // A price at the processor never changes: retire it and add the new one.
      await database.batch([
        database
          .update(catalogPrices)
          .set({ active: false, updatedAt: now })
          .where(eq(catalogPrices.catalogItemId, offer.catalogItemId)),
        database.insert(catalogPrices).values({
          organizationId: tryout.organizationId,
          ...offer,
          paymentKind: "card",
          amountMinor: tryout.feeMinor,
          currency: tryout.currency,
        }),
      ]);
    }
    return offer;
  }
  const offer = {
    catalogItemId: crypto.randomUUID(),
    catalogVariantId: crypto.randomUUID(),
  };
  await database.batch([
    database.insert(catalogItems).values({
      id: offer.catalogItemId,
      organizationId: tryout.organizationId,
      type: "event",
      // The nearest kind the catalog knows; the configuration says what it is.
      subtype: "clinic",
      slug: `tryout-${offer.catalogItemId}`,
      title: tryout.title,
      shortSummary: "Tryout registration",
      status: "active",
      visibility: "public",
      allowCard: true,
      configuration: { tryoutId: tryout.id },
      publishedAt: now,
      createdAt: now,
      updatedAt: now,
    }),
    database.insert(catalogVariants).values({
      id: offer.catalogVariantId,
      organizationId: tryout.organizationId,
      catalogItemId: offer.catalogItemId,
      title: "Tryout registration",
      createdAt: now,
      updatedAt: now,
    }),
    database.insert(catalogPrices).values({
      organizationId: tryout.organizationId,
      ...offer,
      paymentKind: "card",
      amountMinor: tryout.feeMinor,
      currency: tryout.currency,
    }),
    database
      .update(trainingTryouts)
      .set({ ...offer, updatedAt: now })
      .where(eq(trainingTryouts.id, tryout.id)),
  ]);
  return offer;
}
