/**
 * Catalog offers that exist only to carry a payment: a league season's
 * registration and a tryout's fee. Each is bought through its own flow
 * (catalog-checkout.ts refuses any other way), so the shop, discovery and
 * HQ's product list leave them out.
 */
import { catalogItems } from "@duna/db";
import { sql, type SQL } from "drizzle-orm";

/** `catalog_items` rows a person can browse and a club manages as products. */
export function notHiddenOffer(): SQL {
  return sql`NOT (${catalogItems.configuration} ?| array['leagueSeasonId', 'tryoutId'])`;
}
