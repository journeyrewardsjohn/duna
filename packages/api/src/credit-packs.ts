/**
 * "Add credits": a club's credit packs as they exist in its catalog, and the
 * buyer's own credit balance at that club. Nothing is invented here: no
 * stored value, no cash balance, only the credit products the club sells.
 * A pack is bought through the ordinary catalog checkout.
 */
import {
  catalogEntitlements,
  catalogItems,
  catalogPrices,
  catalogVariants,
  getDatabase,
  organizationWallets,
  organizations,
} from "@duna/db";
import { and, asc, eq } from "drizzle-orm";
import { getCatalogOfferEligibility } from "./catalog-checkout";
import type { ApiActor } from "./context";

export interface CreditPackOffer {
  readonly catalogItemId: string;
  readonly catalogVariantId: string;
  readonly title: string;
  readonly summary?: string;
  /** Credits the pack grants, from its catalog entitlement. */
  readonly credits: number;
  /** The price this buyer pays; a member price when they are a member. */
  readonly price: {
    readonly id: string;
    readonly amountMinor: number;
    readonly currency: string;
    readonly audience: "everyone" | "member" | "non-member";
  };
  /** The member price, shown to a non-member when the club set one. */
  readonly memberPrice?: {
    readonly amountMinor: number;
    readonly currency: string;
  };
  readonly membershipRequired: boolean;
}

export interface CreditPacks {
  readonly organizationId: string;
  readonly organizationSlug: string;
  readonly organizationName: string;
  /** The buyer's balance now, from the wallet. */
  readonly credits: number;
  readonly isMember: boolean;
  readonly packs: readonly CreditPackOffer[];
}

export async function loadCreditPacks(input: {
  readonly actor: ApiActor;
  readonly organizationSlug: string;
  readonly now: Date;
}): Promise<CreditPacks | undefined> {
  const database = getDatabase();
  const organization = await database.query.organizations.findFirst({
    where: eq(organizations.slug, input.organizationSlug),
  });
  if (!organization) return undefined;
  const [wallet, rows] = await Promise.all([
    database.query.organizationWallets.findFirst({
      where: and(
        eq(organizationWallets.organizationId, organization.id),
        eq(organizationWallets.personId, input.actor.personId),
        eq(organizationWallets.status, "active"),
      ),
    }),
    database
      .select({
        item: catalogItems,
        variant: catalogVariants,
        price: catalogPrices,
        credits: catalogEntitlements.quantity,
      })
      .from(catalogItems)
      .innerJoin(
        catalogVariants,
        eq(catalogVariants.catalogItemId, catalogItems.id),
      )
      .innerJoin(
        catalogPrices,
        eq(catalogPrices.catalogVariantId, catalogVariants.id),
      )
      .innerJoin(
        catalogEntitlements,
        and(
          eq(catalogEntitlements.planCatalogItemId, catalogItems.id),
          eq(catalogEntitlements.kind, "credit-grant"),
        ),
      )
      .where(
        and(
          eq(catalogItems.organizationId, organization.id),
          eq(catalogItems.type, "plan"),
          eq(catalogItems.subtype, "credit-pack"),
          eq(catalogItems.status, "active"),
          eq(catalogItems.allowCard, true),
          eq(catalogVariants.status, "active"),
          eq(catalogPrices.paymentKind, "card"),
          eq(catalogPrices.active, true),
        ),
      )
      .orderBy(asc(catalogPrices.amountMinor)),
  ]);
  const visible = rows.filter(
    (row) => row.item.visibility !== "private" && (row.credits ?? 0) > 0,
  );
  const firstItem = visible[0]?.item;
  const isMember = firstItem
    ? (
        await getCatalogOfferEligibility({
          actor: input.actor,
          catalogItemId: firstItem.id,
          now: input.now,
        })
      ).isMember
    : false;
  const byVariant = new Map<string, typeof visible>();
  for (const row of visible) {
    byVariant.set(row.variant.id, [
      ...(byVariant.get(row.variant.id) ?? []),
      row,
    ]);
  }
  const packs: CreditPackOffer[] = [];
  for (const group of byVariant.values()) {
    const audience = isMember ? "member" : "non-member";
    const own =
      group.find((row) => row.price.audience === audience) ??
      group.find((row) => row.price.audience === "everyone");
    const member = group.find((row) => row.price.audience === "member");
    if (!own || own.price.amountMinor === null || !own.price.currency) continue;
    packs.push({
      catalogItemId: own.item.id,
      catalogVariantId: own.variant.id,
      title:
        group.length > 0 && own.variant.title !== own.item.title
          ? `${own.item.title} · ${own.variant.title}`
          : own.item.title,
      summary: own.item.shortSummary ?? undefined,
      credits: own.credits ?? 0,
      price: {
        id: own.price.id,
        amountMinor: own.price.amountMinor,
        currency: own.price.currency,
        audience: own.price.audience,
      },
      ...(!isMember &&
      member &&
      member.price.amountMinor !== null &&
      member.price.currency &&
      member.price.amountMinor < own.price.amountMinor
        ? {
            memberPrice: {
              amountMinor: member.price.amountMinor,
              currency: member.price.currency,
            },
          }
        : {}),
      membershipRequired:
        own.item.membershipRequired || own.item.visibility === "members",
    });
  }
  packs.sort((left, right) => left.price.amountMinor - right.price.amountMinor);
  return {
    organizationId: organization.id,
    organizationSlug: organization.slug,
    organizationName: organization.name,
    credits: wallet?.cachedAvailableCredits ?? 0,
    isMember,
    packs,
  };
}
