/**
 * The catalog offer a season's registrations are bought through. Every paid
 * league registration is a normal catalog order (orders, payment, ledger,
 * refunds, tax); the offer carries `configuration.leagueSeasonId`, which
 * keeps it out of the shop and discovery and lets only the league join flow
 * check it out (catalog-checkout.ts).
 */
import {
  catalogItems,
  catalogPrices,
  catalogVariants,
  getDatabase,
  leagueSeasons,
} from "@duna/db";
import { eq, sql, type SQL } from "drizzle-orm";
import type { SeasonRow } from "./store";

/** `catalog_items` rows that are not a league season's hidden offer. */
export function notLeagueOffer(): SQL {
  return sql`NOT (${catalogItems.configuration} ? 'leagueSeasonId')`;
}

export async function ensureSeasonOffer(
  season: SeasonRow,
  now: Date,
): Promise<{ catalogItemId: string; catalogVariantId: string } | undefined> {
  if (season.priceMinor <= 0) return undefined;
  if (season.catalogItemId && season.catalogVariantId) {
    return {
      catalogItemId: season.catalogItemId,
      catalogVariantId: season.catalogVariantId,
    };
  }
  const database = getDatabase();
  const catalogItemId = crypto.randomUUID();
  const catalogVariantId = crypto.randomUUID();
  const perTeam = season.priceBasis === "team";
  await database.batch([
    database.insert(catalogItems).values({
      id: catalogItemId,
      organizationId: season.organizationId,
      type: "event",
      subtype: "league",
      slug: `league-${season.slug}-${catalogItemId.slice(0, 6)}`.slice(0, 96),
      title: season.name,
      shortSummary: perTeam ? "Team registration" : "Player registration",
      status: "active",
      visibility: "public",
      allowCard: true,
      configuration: { leagueSeasonId: season.id },
      publishedAt: now,
      createdAt: now,
      updatedAt: now,
    }),
    database.insert(catalogVariants).values({
      id: catalogVariantId,
      organizationId: season.organizationId,
      catalogItemId,
      title: perTeam ? "Team registration" : "Player registration",
      createdAt: now,
      updatedAt: now,
    }),
    database.insert(catalogPrices).values({
      organizationId: season.organizationId,
      catalogItemId,
      catalogVariantId,
      paymentKind: "card",
      amountMinor: season.priceMinor,
      currency: season.currency,
    }),
    database
      .update(leagueSeasons)
      .set({ catalogItemId, catalogVariantId, updatedAt: now })
      .where(eq(leagueSeasons.id, season.id)),
  ]);
  return { catalogItemId, catalogVariantId };
}
