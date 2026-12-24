import {
  activityAttendance,
  auditLog,
  calendarBusyBlocks,
  calendarChangeProposals,
  calendarConnections,
  catalogEntitlements,
  catalogFulfillments,
  catalogItems,
  catalogItemVersions,
  catalogMedia,
  catalogOptions,
  catalogPrices,
  catalogSessionOccurrences,
  catalogVariants,
  courtBookingParticipants,
  courtBookings,
  courts,
  eventTypes,
  getDatabase,
  getTransactionalDatabase,
  guardianships,
  inventoryLocations,
  inventoryMovements,
  inventoryReservations,
  inventoryStockItems,
  ledgerAccounts,
  ledgerEntries,
  ledgerJournals,
  ledgerReconciliations,
  membershipTiers,
  memberships,
  organizationCreditGrants,
  organizationCreditApplications,
  organizationBrandKnowledgeSources,
  organizationMemberships,
  organizationCommunicationSettings,
  organizationParticipants,
  organizationStaffProfiles,
  organizationProfiles,
  organizationThemes,
  organizationWallets,
  organizations,
  orderItems,
  orders,
  people,
  pickupParticipants,
  pickupSessions,
  programs,
  ratings,
  registrations,
  refundRecords,
  resourceReservations,
  scheduleBlocks,
  scheduleOverrides,
  schedules,
  sessionOperations,
  sessionAttendance,
  sessions,
  venues,
  waiverDocuments,
  messages,
} from "@duna/db";
import {
  assertBalancedJournal,
  assignVariantSkus,
  catalogVariantMatrix,
  membershipSubscriptionPolicy,
  normalizeCatalogOptions,
  readParticipationRuleV2,
  resolveVariantPrices,
  reverseLedgerPostings,
  sortVariantsByOptions,
  validateMembershipSubscriptionPolicy,
  type LedgerPosting,
  type MembershipSubscriptionPolicy,
  type OptionCoordinates,
  type VariantPriceInput,
} from "@duna/core";
import { demoOrganization, demoPeople } from "@duna/core/demo";
import {
  and,
  asc,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  lt,
  ne,
  or,
  sql,
} from "drizzle-orm";
import {
  DEMO_PAYMENT_SIMULATED_MESSAGE,
  isDemoOrganization,
  isSimulatedDemoOrder,
  publicTenantCondition,
} from "./demo-workspaces";
import {
  recordPendingRefund,
  requestRecordedRefund,
} from "./automatic-refunds";
import { stableHash } from "./canonical";
import {
  catalogItemParticipationRules,
  normalizeParticipationConfiguration,
  occurrenceParticipationState,
  participationOpenedAt,
  publicParticipationSummary,
} from "./catalog-participation-rules";
import type {
  OperatorMutationResult,
  OperatorWorkspace,
  PublicCoach,
  PublicCatalogRecommendations,
  PublicOrganizationStorefront,
} from "./contracts";
import type { ApiActor } from "./context";
import { enforceGuardianCopies } from "./messaging";
import {
  requireActiveMembershipOffer,
  requireMembershipOfferCanDeactivate,
} from "./organization-membership-policy";
import {
  automaticTaxEnabledInCurrentStripeMode,
  getStripeClient,
  isStripeConfigured,
} from "./payments";
import {
  generateBookableSessionOccurrences,
  parseSessionDeliveryConfiguration,
  validateSessionScheduleConfiguration,
  virtualDeliveryConfigurationSchema,
  type SessionCoachAvailability,
} from "./session-delivery";
import {
  legacyAvailabilityView,
  loadBookingAvailability,
} from "./services/team-availability";
import { lessonCoaches, loadCoachingStaff } from "./coaching-staff";
import {
  assertSessionsFitCoaches,
  CatalogSessionFitError,
  liveChangeRefused,
  sessionInputsOf,
  sessionRowsFor,
  sessionSeatsOf,
  syncSessionsToSchedule,
} from "./catalog-session-fit";
import { resolveCatalogTaxCode } from "./tax-policy";
import { notHiddenOffer } from "./services/hidden-offers";
import { ownRegistration } from "./services/club-entries/entered-by-club";

type CatalogItemType = OperatorWorkspace["catalog"][number]["type"];
type CatalogItemSubtype = string;
type CurrencyCode = OperatorWorkspace["organization"]["currency"];
type CatalogPaymentKind =
  OperatorWorkspace["catalog"][number]["variants"][number]["prices"][number]["paymentKind"];

const DEFAULT_THEME: OperatorWorkspace["theme"] = {
  palette: {
    primary: "#517986",
    accent: "#BDD2D9",
    sand: "#E5F1F5",
    ink: "#2D4D57",
    canvas: "#F6F5F1",
    success: "#2F6B3A",
    clubHue: 220.25,
    clubChroma: 0.0489,
  },
  typography: {
    heading: "Satoshi",
    body: "Satoshi",
  },
  fontLicenseConfirmed: false,
  safeFallbackFont: "Arial, Helvetica, sans-serif",
  cardStyle: "soft",
  profileLayout: "editorial",
};

function playerMembershipCurrency(value: string): CurrencyCode {
  const normalized = value.toUpperCase();
  const supported: readonly CurrencyCode[] = [
    "USD",
    "CAD",
    "AUD",
    "BRL",
    "EUR",
  ];
  return supported.includes(normalized as CurrencyCode)
    ? (normalized as CurrencyCode)
    : "USD";
}

const BRAND_KNOWLEDGE_SAFETY_RULES = [
  "Approved sources inform drafts, recommendations, and answers.",
  "Sources never override access, safety, pricing, legal, payment, or platform controls.",
  "When sources conflict, current structured organization, venue, product, and team data wins.",
] as const;

const EMPTY_BRAND_KNOWLEDGE: OperatorWorkspace["brandKnowledge"] = {
  sources: [],
  activeSourceCount: 0,
  contextRevision: stableHash([]),
  contextPreview: [],
  safetyRules: BRAND_KNOWLEDGE_SAFETY_RULES,
};

function calendarAttendanceStatus(
  value: string | null | undefined,
): "scheduled" | "attended" | "no-show" | "cancelled" | undefined {
  return value === "scheduled" ||
    value === "attended" ||
    value === "no-show" ||
    value === "cancelled"
    ? value
    : undefined;
}

function calendarParticipantStatus(
  value: string,
): OperatorWorkspace["calendar"]["entries"][number]["attendees"][number]["status"] {
  const supported = [
    "organizer",
    "invited",
    "accepted",
    "payment-pending",
    "paid",
    "pending",
    "confirmed",
    "waitlisted",
    "cancelled",
    "declined",
    "refunded",
    "checked-in",
  ] as const;
  return supported.includes(value as (typeof supported)[number])
    ? (value as (typeof supported)[number])
    : "invited";
}

function normalizeThemePalette(
  palette: (typeof organizationThemes.$inferSelect)["palette"],
): OperatorWorkspace["theme"]["palette"] {
  return {
    ...DEFAULT_THEME.palette,
    ...palette,
  };
}

function buildBrandKnowledge(
  rows: readonly (typeof organizationBrandKnowledgeSources.$inferSelect)[],
): OperatorWorkspace["brandKnowledge"] {
  const sources: OperatorWorkspace["brandKnowledge"]["sources"] = rows.map(
    (row) => ({
      id: row.id,
      scope:
        row.scope === "organization" ||
        row.scope === "venue" ||
        row.scope === "service" ||
        row.scope === "product"
          ? row.scope
          : "brand",
      kind: row.kind === "link" || row.kind === "document" ? row.kind : "note",
      title: row.title,
      sourceUrl: row.sourceUrl ?? undefined,
      storageUrl: row.storageUrl ?? undefined,
      mimeType: row.mimeType ?? undefined,
      originalFilename: row.originalFilename ?? undefined,
      contentText: row.contentText ?? undefined,
      status:
        row.status === "processing" ||
        row.status === "failed" ||
        row.status === "archived"
          ? row.status
          : "ready",
      approvedAt: row.approvedAt?.toISOString(),
      failureReason: row.failureReason ?? undefined,
      lastProcessedAt: row.lastProcessedAt?.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }),
  );
  const readyRows = rows.filter((row) => row.status === "ready");
  return {
    sources,
    activeSourceCount: readyRows.length,
    contextRevision: stableHash(
      readyRows.map((row) => ({
        id: row.id,
        scope: row.scope,
        contentHash: row.contentHash,
        updatedAt: row.updatedAt.toISOString(),
      })),
    ),
    contextPreview: readyRows.slice(0, 8).map((row) => {
      const detail =
        row.contentText?.replaceAll(/\s+/g, " ").trim() ||
        row.sourceUrl ||
        row.originalFilename ||
        "Approved source";
      return `${row.title}: ${detail.slice(0, 180)}`;
    }),
    safetyRules: BRAND_KNOWLEDGE_SAFETY_RULES,
  };
}

function requireDatabase(): void {
  if (!process.env.DATABASE_URL) {
    throw new Error("Catalog changes require the connected Duna database.");
  }
}

function requireOrganization(actor: ApiActor): string {
  if (!actor.organizationId) {
    throw new Error("An organization context is required.");
  }
  return actor.organizationId;
}

function organizationTimeZone(value: string): string {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format(new Date());
    return value;
  } catch {
    throw new Error("Choose a valid time zone.");
  }
}

function slugBase(value: string): string {
  return (
    value
      .normalize("NFKD")
      .replaceAll(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/g, "-")
      .replaceAll(/(^-|-$)/g, "")
      .slice(0, 84) || "item"
  );
}

async function uniqueCatalogSlug(
  organizationId: string,
  value: string,
): Promise<string> {
  const base = slugBase(value);
  const existing = await getDatabase().query.catalogItems.findFirst({
    where: and(
      eq(catalogItems.organizationId, organizationId),
      eq(catalogItems.slug, base),
    ),
  });
  return existing ? `${base}-${crypto.randomUUID().slice(0, 7)}` : base;
}

function defaultFulfillment(type: CatalogItemType, subtype: string): string {
  if (type === "event") return "registration";
  if (type === "service") return "appointment";
  if (type === "good") {
    if (subtype === "digital-content") return "digital-content";
    return subtype === "rental" ? "rental" : "pickup-or-shipping";
  }
  if (subtype === "credit-pack") return "credit-grant";
  if (subtype === "bundle") return "package";
  return "membership";
}

/** Each item's options as the club named and ordered them. */
function groupCatalogOptions(
  rows: readonly (typeof catalogOptions.$inferSelect)[],
) {
  const grouped = new Map<
    string,
    { code: string; name: string; values: readonly string[] }[]
  >();
  for (const { catalogItemId, code, name, values } of rows) {
    const list = grouped.get(catalogItemId) ?? [];
    list.push({ code, name, values });
    grouped.set(catalogItemId, list);
  }
  return grouped;
}

function skuPrefix(slug: string): string {
  return slug.toUpperCase().replaceAll("-", "_");
}

/** What each combination costs, and the cases one price table can't hold. */
function optionPrices(
  input: Pick<
    CreateCatalogItemInput,
    | "priceMinor"
    | "variantPrices"
    | "annualPriceMinor"
    | "memberPriceMinor"
    | "nonMemberPriceMinor"
    | "allowCard"
    | "allowCash"
  >,
  coordinates: readonly OptionCoordinates[],
): readonly (number | undefined)[] {
  if (input.variantPrices?.length) {
    if (
      input.memberPriceMinor !== undefined ||
      input.nonMemberPriceMinor !== undefined
    ) {
      throw new Error(
        "Options can have their own prices, or members can have theirs, not both.",
      );
    }
    if (input.annualPriceMinor !== undefined) {
      throw new Error(
        "Options can't have their own prices while a yearly price is offered. Turn one of them off.",
      );
    }
    if (!input.allowCard && !input.allowCash) {
      throw new Error(
        "Option prices need card or desk payments. Turn one on, or remove the option prices.",
      );
    }
  }
  return resolveVariantPrices(
    coordinates,
    input.priceMinor,
    input.variantPrices,
  );
}

function variantTitle(
  itemTitle: string,
  coordinates: Readonly<Record<string, string>>,
): string {
  const values = Object.values(coordinates);
  return values.length === 0
    ? "Default"
    : `${itemTitle} · ${values.join(" / ")}`;
}

function calculateBookValue(input: {
  readonly unitCostMinor?: number;
  readonly quantityOnHand: number;
  readonly placedInServiceAt?: string;
  readonly acquiredAt?: string;
  readonly depreciationMethod?: string;
  readonly usefulLifeMonths?: number;
  readonly salvageValueMinor?: number;
  readonly now: Date;
}): number | undefined {
  if (input.unitCostMinor === undefined) return undefined;
  const gross = input.unitCostMinor * input.quantityOnHand;
  if (input.depreciationMethod !== "straight-line" || !input.usefulLifeMonths) {
    return gross;
  }
  const start = new Date(
    `${input.placedInServiceAt ?? input.acquiredAt ?? input.now.toISOString().slice(0, 10)}T00:00:00.000Z`,
  );
  const months =
    (input.now.getUTCFullYear() - start.getUTCFullYear()) * 12 +
    input.now.getUTCMonth() -
    start.getUTCMonth();
  const salvage = (input.salvageValueMinor ?? 0) * input.quantityOnHand;
  const depreciable = Math.max(0, gross - salvage);
  const used = Math.min(input.usefulLifeMonths, Math.max(0, months));
  return Math.max(
    salvage,
    Math.round(gross - (depreciable * used) / input.usefulLifeMonths),
  );
}

export function loadDemoCommerceWorkspace(): Pick<
  OperatorWorkspace,
  | "catalog"
  | "productPerformance"
  | "productCustomers"
  | "inventory"
  | "inventoryLocations"
  | "people"
  | "calendar"
  | "theme"
  | "brandKnowledge"
  | "ledger"
  | "recommendations"
> {
  return {
    catalog: [],
    productPerformance: [],
    productCustomers: [],
    inventory: [],
    inventoryLocations: [],
    people: [],
    calendar: {
      entries: [],
      connections: [],
      resourceConflicts: 0,
    },
    theme: DEFAULT_THEME,
    brandKnowledge: EMPTY_BRAND_KNOWLEDGE,
    ledger: {
      postedJournalCount: 0,
      draftJournalCount: 0,
      reconciliationStatus: "not-started",
      creditLiability: 0,
    },
    recommendations: [
      {
        id: "start-catalog",
        title: "Start with one thing you already sell",
        detail:
          "Add a private lesson, clinic, membership, credit pack, or piece of gear. Keep it in draft until pricing and tax setup are ready.",
        action: "Create a product",
        href: "/offerings",
        tone: "setup",
      },
    ],
  };
}

export async function loadOperatorCommerceWorkspace(
  organizationId: string,
  now = new Date(),
): Promise<
  Pick<
    OperatorWorkspace,
    | "catalog"
    | "productPerformance"
    | "productCustomers"
    | "inventory"
    | "inventoryLocations"
    | "people"
    | "calendar"
    | "theme"
    | "brandKnowledge"
    | "ledger"
    | "recommendations"
  >
> {
  requireDatabase();
  const database = getDatabase();
  const organization = await database.query.organizations.findFirst({
    where: eq(organizations.id, organizationId),
  });
  if (!organization) throw new Error("Organization was not found.");

  const horizonStart = new Date(now.getTime() - 45 * 24 * 60 * 60_000);
  const horizonEnd = new Date(now.getTime() + 180 * 24 * 60 * 60_000);
  const [
    itemRows,
    variantRows,
    priceRows,
    mediaRows,
    stockRows,
    movementRows,
    locationRows,
    participantRows,
    staffRows,
    sessionRows,
    bookingRows,
    pickupRows,
    connectionRows,
    busyRows,
    themeRow,
    brandKnowledgeRows,
    journalRows,
    reconciliationRow,
    proposalRows,
    productOrderRows,
    productRefundRows,
    optionRows,
  ] = await Promise.all([
    database
      .select()
      .from(catalogItems)
      .where(
        and(eq(catalogItems.organizationId, organizationId), notHiddenOffer()),
      )
      .orderBy(asc(catalogItems.type), asc(catalogItems.title))
      .limit(1_000),
    database
      .select()
      .from(catalogVariants)
      .where(eq(catalogVariants.organizationId, organizationId))
      .orderBy(asc(catalogVariants.title))
      .limit(10_000),
    database
      .select()
      .from(catalogPrices)
      .where(eq(catalogPrices.organizationId, organizationId))
      .orderBy(asc(catalogPrices.createdAt))
      .limit(25_000),
    database
      .select()
      .from(catalogMedia)
      .where(eq(catalogMedia.organizationId, organizationId))
      .orderBy(asc(catalogMedia.sortOrder))
      .limit(10_000),
    database
      .select({
        stock: inventoryStockItems,
        itemTitle: catalogItems.title,
        catalogItemId: catalogItems.id,
        variantTitle: catalogVariants.title,
        locationName: inventoryLocations.name,
      })
      .from(inventoryStockItems)
      .innerJoin(
        catalogVariants,
        eq(inventoryStockItems.catalogVariantId, catalogVariants.id),
      )
      .innerJoin(
        catalogItems,
        eq(catalogVariants.catalogItemId, catalogItems.id),
      )
      .innerJoin(
        inventoryLocations,
        eq(inventoryStockItems.inventoryLocationId, inventoryLocations.id),
      )
      .where(eq(inventoryStockItems.organizationId, organizationId))
      .orderBy(asc(catalogItems.title), asc(catalogVariants.title))
      .limit(10_000),
    database
      .select()
      .from(inventoryMovements)
      .where(eq(inventoryMovements.organizationId, organizationId))
      .orderBy(asc(inventoryMovements.occurredAt))
      .limit(100_000),
    database
      .select()
      .from(inventoryLocations)
      .where(eq(inventoryLocations.organizationId, organizationId))
      .orderBy(asc(inventoryLocations.name)),
    database
      .select({
        participant: organizationParticipants,
        person: people,
      })
      .from(organizationParticipants)
      .innerJoin(people, eq(organizationParticipants.personId, people.id))
      .where(eq(organizationParticipants.organizationId, organizationId))
      .orderBy(asc(people.displayName)),
    database
      .select({
        membership: organizationMemberships,
        person: people,
      })
      .from(organizationMemberships)
      .innerJoin(people, eq(organizationMemberships.personId, people.id))
      .where(
        and(
          eq(organizationMemberships.organizationId, organizationId),
          eq(organizationMemberships.active, true),
        ),
      )
      .orderBy(asc(people.displayName)),
    database
      .select({
        id: sessions.id,
        title: sessions.title,
        startsAt: sessions.startsAt,
        endsAt: sessions.endsAt,
        timezone: sessions.timezone,
        status: sessions.status,
        capacity: sessions.capacity,
        venueId: sessions.venueId,
        courtId: sessions.courtId,
        coachPersonId: sessions.coachPersonId,
        programKind: programs.kind,
        eventKind: eventTypes.kind,
        coachName: people.displayName,
        courtName: courts.name,
        venueName: venues.name,
      })
      .from(sessions)
      .leftJoin(programs, eq(sessions.programId, programs.id))
      .leftJoin(eventTypes, eq(sessions.eventTypeId, eventTypes.id))
      .leftJoin(venues, eq(sessions.venueId, venues.id))
      .leftJoin(courts, eq(sessions.courtId, courts.id))
      .leftJoin(people, eq(sessions.coachPersonId, people.id))
      .where(
        and(
          or(
            eq(programs.organizationId, organizationId),
            eq(eventTypes.organizationId, organizationId),
            eq(venues.organizationId, organizationId),
          ),
          gt(sessions.endsAt, horizonStart),
          lt(sessions.startsAt, horizonEnd),
        ),
      )
      .orderBy(asc(sessions.startsAt))
      .limit(5_000),
    database
      .select({
        id: courtBookings.id,
        title: people.displayName,
        organizerPersonId: courtBookings.personId,
        startsAt: courtBookings.startsAt,
        endsAt: courtBookings.endsAt,
        status: courtBookings.status,
        venueId: courtBookings.venueId,
        courtId: courtBookings.courtId,
        courtName: courts.name,
        venueName: venues.name,
        timezone: venues.timezone,
        capacity: courts.capacity,
        participantCount: courtBookings.participantTarget,
      })
      .from(courtBookings)
      .innerJoin(venues, eq(courtBookings.venueId, venues.id))
      .innerJoin(courts, eq(courtBookings.courtId, courts.id))
      .innerJoin(people, eq(courtBookings.personId, people.id))
      .where(
        and(
          eq(courtBookings.organizationId, organizationId),
          gt(courtBookings.endsAt, horizonStart),
          lt(courtBookings.startsAt, horizonEnd),
        ),
      )
      .orderBy(asc(courtBookings.startsAt))
      .limit(5_000),
    database
      .select({
        id: pickupSessions.id,
        title: pickupSessions.title,
        startsAt: pickupSessions.startsAt,
        endsAt: pickupSessions.endsAt,
        status: pickupSessions.status,
        venueId: pickupSessions.venueId,
        venueName: pickupSessions.venueLabel,
        timezone: venues.timezone,
        capacity: pickupSessions.capacity,
        hostPersonId: pickupSessions.hostPersonId,
        hostName: people.displayName,
        courtBookingId: pickupSessions.courtBookingId,
      })
      .from(pickupSessions)
      .innerJoin(people, eq(pickupSessions.hostPersonId, people.id))
      .leftJoin(venues, eq(pickupSessions.venueId, venues.id))
      .where(
        and(
          eq(pickupSessions.organizationId, organizationId),
          gt(pickupSessions.endsAt, horizonStart),
          lt(pickupSessions.startsAt, horizonEnd),
        ),
      )
      .orderBy(asc(pickupSessions.startsAt))
      .limit(5_000),
    database
      .select({
        connection: calendarConnections,
        personName: people.displayName,
      })
      .from(calendarConnections)
      .innerJoin(people, eq(calendarConnections.personId, people.id))
      .where(eq(calendarConnections.organizationId, organizationId))
      .orderBy(asc(people.displayName)),
    database
      .select({
        block: calendarBusyBlocks,
        personId: calendarConnections.personId,
        personName: people.displayName,
      })
      .from(calendarBusyBlocks)
      .innerJoin(
        calendarConnections,
        eq(calendarBusyBlocks.calendarConnectionId, calendarConnections.id),
      )
      .innerJoin(people, eq(calendarConnections.personId, people.id))
      .where(
        and(
          eq(calendarBusyBlocks.organizationId, organizationId),
          eq(calendarBusyBlocks.transparency, "busy"),
          gt(calendarBusyBlocks.endsAt, horizonStart),
          lt(calendarBusyBlocks.startsAt, horizonEnd),
        ),
      )
      .orderBy(asc(calendarBusyBlocks.startsAt))
      .limit(10_000),
    database.query.organizationThemes.findFirst({
      where: eq(organizationThemes.organizationId, organizationId),
    }),
    database
      .select()
      .from(organizationBrandKnowledgeSources)
      .where(
        eq(organizationBrandKnowledgeSources.organizationId, organizationId),
      )
      .orderBy(desc(organizationBrandKnowledgeSources.updatedAt))
      .limit(200),
    database
      .select({ status: ledgerJournals.status })
      .from(ledgerJournals)
      .where(eq(ledgerJournals.organizationId, organizationId))
      .limit(100_000),
    database.query.ledgerReconciliations.findFirst({
      where: eq(ledgerReconciliations.organizationId, organizationId),
      orderBy: [desc(ledgerReconciliations.createdAt)],
    }),
    database
      .select({ conflictSummary: calendarChangeProposals.conflictSummary })
      .from(calendarChangeProposals)
      .where(
        and(
          eq(calendarChangeProposals.organizationId, organizationId),
          eq(calendarChangeProposals.status, "proposed"),
        ),
      )
      .limit(500),
    database
      .select({
        catalogItemId: catalogFulfillments.catalogItemId,
        orderId: orders.id,
        personId: catalogFulfillments.personId,
        displayName: people.displayName,
        orderStatus: orders.status,
        totalMinor: orders.totalMinor,
        subtotalMinor: orders.subtotalMinor,
        purchasedAt: orders.createdAt,
      })
      .from(catalogFulfillments)
      .innerJoin(orders, eq(catalogFulfillments.orderId, orders.id))
      .innerJoin(people, eq(catalogFulfillments.personId, people.id))
      .where(eq(catalogFulfillments.organizationId, organizationId))
      .orderBy(desc(orders.createdAt))
      .limit(100_000),
    database
      .select({
        orderId: refundRecords.orderId,
        amountMinor: refundRecords.amountMinor,
      })
      .from(refundRecords)
      .where(
        and(
          eq(refundRecords.organizationId, organizationId),
          eq(refundRecords.status, "succeeded"),
        ),
      )
      .limit(100_000),
    database
      .select()
      .from(catalogOptions)
      .where(eq(catalogOptions.organizationId, organizationId))
      .orderBy(asc(catalogOptions.sortOrder))
      .limit(10_000),
  ]);

  const variantsByItem = new Map<string, typeof variantRows>();
  const pricesByVariant = new Map<string, typeof priceRows>();
  const mediaByItem = new Map<string, typeof mediaRows>();
  const stockByItem = new Map<
    string,
    { readonly onHand: number; readonly reserved: number }
  >();
  const catalogItemByStockId = new Map<string, string>();
  const receiptByStockId = new Map<string, (typeof movementRows)[number]>();
  for (const variant of variantRows) {
    const rows = variantsByItem.get(variant.catalogItemId) ?? [];
    variantsByItem.set(variant.catalogItemId, [...rows, variant]);
  }
  for (const price of priceRows) {
    if (!price.catalogVariantId) continue;
    const rows = pricesByVariant.get(price.catalogVariantId) ?? [];
    pricesByVariant.set(price.catalogVariantId, [...rows, price]);
  }
  for (const media of mediaRows) {
    const rows = mediaByItem.get(media.catalogItemId) ?? [];
    mediaByItem.set(media.catalogItemId, [...rows, media]);
  }
  for (const row of stockRows) {
    catalogItemByStockId.set(row.stock.id, row.catalogItemId);
    const current = stockByItem.get(row.catalogItemId) ?? {
      onHand: 0,
      reserved: 0,
    };
    stockByItem.set(row.catalogItemId, {
      onHand: current.onHand + row.stock.quantityOnHand,
      reserved: current.reserved + row.stock.quantityReserved,
    });
  }
  for (const movement of movementRows) {
    if (
      movement.kind === "receive" &&
      !receiptByStockId.has(movement.inventoryStockItemId)
    ) {
      receiptByStockId.set(movement.inventoryStockItemId, movement);
    }
  }

  const optionsByItem = groupCatalogOptions(optionRows);
  const catalog: OperatorWorkspace["catalog"] = itemRows.map((item) => {
    const inventory = stockByItem.get(item.id) ?? { onHand: 0, reserved: 0 };
    const options = optionsByItem.get(item.id) ?? [];
    return {
      id: item.id,
      type: item.type,
      subtype: item.subtype,
      slug: item.slug,
      title: item.title,
      shortSummary: item.shortSummary ?? undefined,
      description: item.description ?? undefined,
      status: item.status,
      visibility:
        item.visibility === "members" || item.visibility === "private"
          ? item.visibility
          : "public",
      taxable: item.taxable,
      stripeTaxCode: item.stripeTaxCode ?? undefined,
      allowCard: item.allowCard,
      allowCash: item.allowCash,
      allowCredits: item.allowCredits,
      membershipRequired: item.membershipRequired,
      defaultFulfillment: item.defaultFulfillment,
      configuration: item.configuration,
      options,
      variants: sortVariantsByOptions(
        variantsByItem.get(item.id) ?? [],
        options,
      ).map((variant) => ({
        id: variant.id,
        title: variant.title,
        sku: variant.sku ?? undefined,
        optionCoordinates: variant.optionCoordinates,
        status: variant.status,
        prices: (pricesByVariant.get(variant.id) ?? []).map((price) => ({
          id: price.id,
          audience: price.audience,
          paymentKind: price.paymentKind,
          amountMinor: price.amountMinor ?? undefined,
          currency: price.currency
            ? (price.currency as OperatorWorkspace["organization"]["currency"])
            : undefined,
          creditAmount: price.creditAmount ?? undefined,
          recurringInterval:
            price.recurringInterval === "week" ||
            price.recurringInterval === "month" ||
            price.recurringInterval === "year"
              ? price.recurringInterval
              : undefined,
          recurringIntervalCount: price.recurringIntervalCount ?? undefined,
          active: price.active,
        })),
      })),
      media: (mediaByItem.get(item.id) ?? []).map((media) => ({
        id: media.id,
        catalogVariantId: media.catalogVariantId ?? undefined,
        kind: media.kind === "video" ? "video" : "image",
        url: media.url,
        posterUrl: media.posterUrl ?? undefined,
        alt: media.alt ?? undefined,
      })),
      inventoryOnHand: inventory.onHand,
      inventoryReserved: inventory.reserved,
      publishedAt: item.publishedAt?.toISOString(),
      updatedAt: item.updatedAt.toISOString(),
    };
  });
  const productPerformance: OperatorWorkspace["productPerformance"] =
    itemRows.map((item) => {
      const connectedOrders = productOrderRows.filter(
        (row) => row.catalogItemId === item.id,
      );
      const paidOrders = connectedOrders.filter((row) =>
        ["paid", "partially-refunded", "refunded"].includes(row.orderStatus),
      );
      const connectedOrderIds = new Set(paidOrders.map((row) => row.orderId));
      const grossSalesMinor = paidOrders.reduce(
        (total, row) => total + Math.max(0, row.subtotalMinor),
        0,
      );
      const refundedSalesMinor = productRefundRows
        .filter((refund) => connectedOrderIds.has(refund.orderId))
        .reduce((total, refund) => total + refund.amountMinor, 0);
      const netSalesMinor = Math.max(0, grossSalesMinor - refundedSalesMinor);
      const cogsMinor = movementRows
        .filter(
          (movement) =>
            movement.kind === "sale" &&
            catalogItemByStockId.get(movement.inventoryStockItemId) === item.id,
        )
        .reduce(
          (total, movement) =>
            total +
            Math.max(
              0,
              movement.totalCostMinor ??
                Math.abs(movement.quantityDelta) *
                  (movement.unitCostMinor ?? 0),
            ),
          0,
        );
      const grossProfitMinor = netSalesMinor - cogsMinor;
      return {
        catalogItemId: item.id,
        paidPurchases: new Set(paidOrders.map((row) => row.orderId)).size,
        grossBookedMinor: paidOrders.reduce(
          (total, row) => total + Math.max(0, row.totalMinor),
          0,
        ),
        netSalesMinor,
        cogsMinor,
        grossProfitMinor,
        grossMarginBps:
          netSalesMinor > 0
            ? Math.round((grossProfitMinor / netSalesMinor) * 10_000)
            : undefined,
        uniqueCustomers: new Set(paidOrders.map((row) => row.personId)).size,
        refundedOrders: new Set(
          paidOrders
            .filter((row) => row.orderStatus === "refunded")
            .map((row) => row.orderId),
        ).size,
        lastPurchaseAt: paidOrders[0]?.purchasedAt.toISOString(),
      };
    });
  const productCustomers: OperatorWorkspace["productCustomers"] = [
    ...productOrderRows
      .filter((row) =>
        ["paid", "partially-refunded", "refunded"].includes(row.orderStatus),
      )
      .reduce((customers, row) => {
        const key = `${row.catalogItemId}:${row.personId}`;
        const current = customers.get(key);
        const purchasedAt = row.purchasedAt.toISOString();
        customers.set(key, {
          catalogItemId: row.catalogItemId,
          personId: row.personId,
          displayName: row.displayName,
          purchaseCount: (current?.purchaseCount ?? 0) + 1,
          grossBookedMinor:
            (current?.grossBookedMinor ?? 0) + Math.max(0, row.subtotalMinor),
          lastPurchaseAt:
            current?.lastPurchaseAt && current.lastPurchaseAt > purchasedAt
              ? current.lastPurchaseAt
              : purchasedAt,
        });
        return customers;
      }, new Map<string, OperatorWorkspace["productCustomers"][number]>())
      .values(),
  ].toSorted((left, right) =>
    right.lastPurchaseAt.localeCompare(left.lastPurchaseAt),
  );

  const inventory: OperatorWorkspace["inventory"] = stockRows.map((row) => {
    const receipt = receiptByStockId.get(row.stock.id);
    return {
      id: row.stock.id,
      catalogItemId: row.catalogItemId,
      catalogVariantId: row.stock.catalogVariantId,
      itemTitle: row.itemTitle,
      variantTitle: row.variantTitle,
      locationName: row.locationName,
      purpose: row.stock.purpose,
      trackingMode:
        row.stock.trackingMode === "serialized" ? "serialized" : "quantity",
      quantityOnHand: row.stock.quantityOnHand,
      quantityReceived: Math.max(
        1,
        receipt?.quantityDelta ?? row.stock.quantityOnHand,
      ),
      quantityReserved: row.stock.quantityReserved,
      reorderPoint: row.stock.reorderPoint,
      serialNumber: row.stock.serialNumber ?? undefined,
      assetTag: row.stock.assetTag ?? undefined,
      condition: row.stock.condition,
      unitCostMinor: row.stock.unitCostMinor ?? undefined,
      totalCostMinor:
        receipt?.totalCostMinor ??
        (row.stock.unitCostMinor === null
          ? undefined
          : row.stock.unitCostMinor *
            Math.max(1, receipt?.quantityDelta ?? row.stock.quantityOnHand)),
      currency: row.stock.currency
        ? (row.stock.currency as OperatorWorkspace["organization"]["currency"])
        : undefined,
      acquiredAt: row.stock.acquiredAt ?? undefined,
      vendorName: row.stock.vendorName ?? undefined,
      vendorReference: row.stock.vendorReference ?? undefined,
      receiptUrl: row.stock.receiptUrl ?? undefined,
      receivedAt: (receipt?.occurredAt ?? row.stock.createdAt).toISOString(),
      depreciationMethod: row.stock.depreciationMethod ?? undefined,
      usefulLifeMonths: row.stock.usefulLifeMonths ?? undefined,
      bookValueMinor: calculateBookValue({
        unitCostMinor: row.stock.unitCostMinor ?? undefined,
        quantityOnHand: row.stock.quantityOnHand,
        placedInServiceAt: row.stock.placedInServiceAt ?? undefined,
        acquiredAt: row.stock.acquiredAt ?? undefined,
        depreciationMethod: row.stock.depreciationMethod ?? undefined,
        usefulLifeMonths: row.stock.usefulLifeMonths ?? undefined,
        salvageValueMinor: row.stock.salvageValueMinor ?? undefined,
        now,
      }),
    };
  });

  const basePeople = new Map<
    string,
    {
      person: (typeof participantRows)[number]["person"];
      roles: Set<OperatorWorkspace["people"][number]["roles"][number]>;
      status: "active" | "inactive" | "pending";
      joinedAt: Date;
    }
  >();
  for (const row of participantRows) {
    const role =
      row.participant.relationship === "guardian"
        ? "guardian"
        : ("player" as const);
    basePeople.set(row.person.id, {
      person: row.person,
      roles: new Set([role]),
      status:
        row.participant.status === "inactive" ||
        row.participant.status === "pending"
          ? row.participant.status
          : "active",
      joinedAt: row.participant.joinedAt,
    });
  }
  for (const row of staffRows) {
    const current = basePeople.get(row.person.id) ?? {
      person: row.person,
      roles: new Set<OperatorWorkspace["people"][number]["roles"][number]>(),
      status: "active" as const,
      joinedAt: row.membership.joinedAt,
    };
    current.roles.add(row.membership.role);
    basePeople.set(row.person.id, current);
  }
  const personIds = [...basePeople.keys()];
  const [
    membershipRows,
    walletRows,
    orderRows,
    registrationRows,
    activityRows,
    ratingRows,
  ] =
    personIds.length === 0
      ? [[], [], [], [], [], []]
      : await Promise.all([
          database
            .select({
              personId: memberships.personId,
              status: memberships.status,
              name: membershipTiers.name,
            })
            .from(memberships)
            .innerJoin(
              membershipTiers,
              eq(memberships.tierId, membershipTiers.id),
            )
            .where(
              and(
                inArray(memberships.personId, personIds),
                eq(membershipTiers.organizationId, organizationId),
              ),
            )
            .orderBy(desc(memberships.updatedAt)),
          database
            .select({
              personId: organizationWallets.personId,
              credits: organizationWallets.cachedAvailableCredits,
            })
            .from(organizationWallets)
            .where(
              and(
                eq(organizationWallets.organizationId, organizationId),
                inArray(organizationWallets.personId, personIds),
              ),
            ),
          database
            .select({
              orderId: orders.id,
              personId: orders.buyerPersonId,
              totalMinor: orders.totalMinor,
              currency: orders.currency,
              status: orders.status,
              purchasedAt: orders.createdAt,
              description: sql<string>`coalesce(min(${orderItems.description}), 'Organization purchase')`,
            })
            .from(orders)
            .leftJoin(orderItems, eq(orderItems.orderId, orders.id))
            .where(
              and(
                eq(orders.organizationId, organizationId),
                inArray(orders.buyerPersonId, personIds),
              ),
            )
            .groupBy(
              orders.id,
              orders.buyerPersonId,
              orders.totalMinor,
              orders.currency,
              orders.status,
              orders.createdAt,
            )
            .orderBy(desc(orders.createdAt))
            .limit(100_000),
          database
            .select({
              personId: registrations.personId,
              startsAt: sessions.startsAt,
              status: registrations.status,
            })
            .from(registrations)
            .innerJoin(sessions, eq(registrations.sessionId, sessions.id))
            .where(
              and(
                inArray(registrations.personId, personIds),
                ownRegistration(),
                gt(sessions.startsAt, now),
              ),
            )
            .limit(100_000),
          database
            .select({
              personId: registrations.personId,
              startsAt: sessions.startsAt,
              status: registrations.status,
            })
            .from(registrations)
            .innerJoin(sessions, eq(registrations.sessionId, sessions.id))
            .where(
              and(
                inArray(registrations.personId, personIds),
                ownRegistration(),
                lt(sessions.startsAt, now),
              ),
            )
            .orderBy(desc(sessions.startsAt))
            .limit(100_000),
          // The Duna Rating (beach doubles) for the Pro badge beside a name.
          database
            .select({ personId: ratings.personId, display: ratings.display })
            .from(ratings)
            .where(
              and(
                inArray(ratings.personId, personIds),
                eq(ratings.discipline, "beach-2s"),
              ),
            ),
        ]);
  const ratingByPerson = new Map(
    ratingRows.map((row) => [row.personId, row.display] as const),
  );
  const membershipByPerson = new Map<string, (typeof membershipRows)[number]>();
  for (const row of membershipRows) {
    if (!membershipByPerson.has(row.personId)) {
      membershipByPerson.set(row.personId, row);
    }
  }
  const creditsByPerson = new Map(
    walletRows.map((row) => [row.personId, row.credits] as const),
  );
  const purchasesByPerson = new Map<
    string,
    {
      total: number;
      count: number;
      recent: OperatorWorkspace["people"][number]["recentPurchases"];
    }
  >();
  for (const order of orderRows) {
    if (!["paid", "partially-refunded", "refunded"].includes(order.status)) {
      continue;
    }
    const current = purchasesByPerson.get(order.personId) ?? {
      total: 0,
      count: 0,
      recent: [],
    };
    purchasesByPerson.set(order.personId, {
      total:
        current.total +
        (order.status === "refunded" ? 0 : Math.max(0, order.totalMinor)),
      count: current.count + 1,
      recent:
        current.recent.length >= 5
          ? current.recent
          : [
              ...current.recent,
              {
                orderId: order.orderId,
                description: order.description,
                amountMinor: Math.max(0, order.totalMinor),
                currency:
                  order.currency as OperatorWorkspace["organization"]["currency"],
                status: order.status,
                purchasedAt: order.purchasedAt.toISOString(),
              },
            ],
    });
  }
  const upcomingByPerson = new Map<string, number>();
  for (const registration of registrationRows) {
    if (["cancelled", "refunded"].includes(registration.status)) continue;
    upcomingByPerson.set(
      registration.personId,
      (upcomingByPerson.get(registration.personId) ?? 0) + 1,
    );
  }
  const activityByPerson = new Map<
    string,
    { lastActivityAt?: Date; cancellations: number }
  >();
  for (const registration of activityRows) {
    const current = activityByPerson.get(registration.personId) ?? {
      cancellations: 0,
    };
    if (["cancelled", "refunded"].includes(registration.status)) {
      current.cancellations += 1;
    } else if (
      !current.lastActivityAt ||
      registration.startsAt > current.lastActivityAt
    ) {
      current.lastActivityAt = registration.startsAt;
    }
    activityByPerson.set(registration.personId, current);
  }
  const organizationPeople: OperatorWorkspace["people"] = [...basePeople].map(
    ([personId, value]) => {
      const membership = membershipByPerson.get(personId);
      const purchases = purchasesByPerson.get(personId) ?? {
        total: 0,
        count: 0,
        recent: [],
      };
      const activity = activityByPerson.get(personId);
      const lastPurchaseAt = purchases.recent[0]?.purchasedAt
        ? new Date(purchases.recent[0].purchasedAt)
        : undefined;
      const lastActivityAt =
        activity?.lastActivityAt &&
        (!lastPurchaseAt || activity.lastActivityAt > lastPurchaseAt)
          ? activity.lastActivityAt
          : lastPurchaseAt;
      const daysSinceActivity = lastActivityAt
        ? Math.max(
            0,
            Math.floor(
              (now.getTime() - lastActivityAt.getTime()) /
                (24 * 60 * 60 * 1_000),
            ),
          )
        : Math.max(
            0,
            Math.floor(
              (now.getTime() - value.joinedAt.getTime()) /
                (24 * 60 * 60 * 1_000),
            ),
          );
      const upcomingCount = upcomingByPerson.get(personId) ?? 0;
      const reasons: string[] = [];
      let churnScore = 12;
      if (upcomingCount > 0) {
        churnScore = 4;
        reasons.push(
          `${upcomingCount} upcoming booking${upcomingCount === 1 ? "" : "s"}`,
        );
      } else {
        if (daysSinceActivity >= 60) {
          churnScore += 65;
          reasons.push(`No connected activity for ${daysSinceActivity} days`);
        } else if (daysSinceActivity >= 30) {
          churnScore += 38;
          reasons.push(
            `Last connected activity was ${daysSinceActivity} days ago`,
          );
        } else if (daysSinceActivity >= 14) {
          churnScore += 16;
          reasons.push(`No upcoming booking after ${daysSinceActivity} days`);
        } else {
          reasons.push("Recent connected activity");
        }
        if (
          membership?.status === "active" ||
          membership?.status === "trialing"
        ) {
          churnScore += daysSinceActivity >= 30 ? 12 : -5;
          reasons.push(
            daysSinceActivity >= 30
              ? "Active membership without recent participation"
              : "Active membership",
          );
        }
        if ((activity?.cancellations ?? 0) >= 3) {
          churnScore += 8;
          reasons.push("Three or more recorded cancellations");
        }
      }
      churnScore = Math.max(0, Math.min(100, Math.round(churnScore)));
      return {
        personId,
        displayName: value.person.displayName,
        avatarUrl: value.person.avatarUrl ?? undefined,
        email: value.person.email ?? undefined,
        phoneE164: value.person.phoneE164 ?? undefined,
        isMinor: value.person.isMinor,
        roles: [...value.roles],
        status: value.status,
        membershipStatus: membership?.status,
        membershipName: membership?.name,
        creditBalance: creditsByPerson.get(personId) ?? 0,
        lifetimeSpendMinor: purchases.total,
        purchaseCount: purchases.count,
        recentPurchases: purchases.recent,
        upcomingCount,
        dunaRating: ratingByPerson.get(personId),
        churnRisk: {
          score: churnScore,
          level: churnScore >= 70 ? "high" : churnScore >= 40 ? "watch" : "low",
          reasons,
          lastActivityAt: lastActivityAt?.toISOString(),
          daysSinceActivity,
          model: "activity-v1" as const,
        },
        joinedAt: value.joinedAt.toISOString(),
      };
    },
  );

  const registrationCounts = new Map<string, number>();
  const attendeesBySession = new Map<
    string,
    OperatorWorkspace["calendar"]["entries"][number]["attendees"]
  >();
  const equipmentBySession = new Map<
    string,
    OperatorWorkspace["calendar"]["entries"][number]["equipment"]
  >();
  if (sessionRows.length > 0) {
    const sessionIds = sessionRows.map((session) => session.id);
    const [counts, attendeeRows, equipmentRows] = await Promise.all([
      database
        .select({
          sessionId: registrations.sessionId,
          count: sql<number>`count(*)::int`,
        })
        .from(registrations)
        .where(
          and(
            inArray(registrations.sessionId, sessionIds),
            inArray(registrations.status, ["confirmed", "checked-in"]),
          ),
        )
        .groupBy(registrations.sessionId),
      database
        .select({
          registrationId: registrations.id,
          sessionId: registrations.sessionId,
          personId: registrations.personId,
          displayName: people.displayName,
          avatarUrl: people.avatarUrl,
          isMinor: people.isMinor,
          status: registrations.status,
          attendanceStatus: sessionAttendance.status,
        })
        .from(registrations)
        .innerJoin(people, eq(registrations.personId, people.id))
        .leftJoin(
          sessionAttendance,
          and(
            eq(sessionAttendance.sessionId, registrations.sessionId),
            eq(sessionAttendance.personId, registrations.personId),
          ),
        )
        .where(
          and(
            inArray(registrations.sessionId, sessionIds),
            ownRegistration(),
            inArray(registrations.status, [
              "pending",
              "confirmed",
              "waitlisted",
              "checked-in",
            ]),
          ),
        )
        .orderBy(asc(people.displayName)),
      database
        .select({
          reservationId: inventoryReservations.id,
          sessionId: inventoryReservations.sourceId,
          inventoryStockItemId: inventoryReservations.inventoryStockItemId,
          quantity: inventoryReservations.quantity,
          itemTitle: catalogItems.title,
          variantTitle: catalogVariants.title,
        })
        .from(inventoryReservations)
        .innerJoin(
          inventoryStockItems,
          eq(
            inventoryReservations.inventoryStockItemId,
            inventoryStockItems.id,
          ),
        )
        .innerJoin(
          catalogVariants,
          eq(inventoryStockItems.catalogVariantId, catalogVariants.id),
        )
        .innerJoin(
          catalogItems,
          eq(catalogVariants.catalogItemId, catalogItems.id),
        )
        .where(
          and(
            eq(inventoryReservations.organizationId, organizationId),
            eq(inventoryReservations.sourceType, "session"),
            inArray(inventoryReservations.sourceId, sessionIds),
            inArray(inventoryReservations.status, ["held", "confirmed"]),
          ),
        )
        .orderBy(asc(catalogItems.title), asc(catalogVariants.title)),
    ]);
    for (const row of counts) registrationCounts.set(row.sessionId, row.count);
    for (const row of attendeeRows) {
      const attendees = attendeesBySession.get(row.sessionId) ?? [];
      attendeesBySession.set(row.sessionId, [
        ...attendees,
        {
          registrationId: row.registrationId,
          personId: row.personId,
          displayName: row.displayName,
          avatarUrl: row.avatarUrl ?? undefined,
          isMinor: row.isMinor,
          status: calendarParticipantStatus(row.status),
          attendanceStatus: calendarAttendanceStatus(row.attendanceStatus),
        },
      ]);
    }
    for (const row of equipmentRows) {
      const equipment = equipmentBySession.get(row.sessionId) ?? [];
      equipmentBySession.set(row.sessionId, [
        ...equipment,
        {
          reservationId: row.reservationId,
          inventoryStockItemId: row.inventoryStockItemId,
          label:
            row.variantTitle === "Default"
              ? row.itemTitle
              : `${row.itemTitle} · ${row.variantTitle}`,
          quantity: row.quantity,
        },
      ]);
    }
  }
  const attendeesByBooking = new Map<
    string,
    OperatorWorkspace["calendar"]["entries"][number]["attendees"]
  >();
  const attendeesByPickup = new Map<
    string,
    OperatorWorkspace["calendar"]["entries"][number]["attendees"]
  >();
  if (bookingRows.length > 0) {
    const rows = await database
      .select({
        participationId: courtBookingParticipants.id,
        bookingId: courtBookingParticipants.bookingId,
        personId: courtBookingParticipants.personId,
        invitedName: courtBookingParticipants.invitedName,
        displayName: people.displayName,
        avatarUrl: people.avatarUrl,
        isMinor: people.isMinor,
        role: courtBookingParticipants.role,
        status: courtBookingParticipants.status,
        attendanceStatus: activityAttendance.status,
      })
      .from(courtBookingParticipants)
      .leftJoin(people, eq(courtBookingParticipants.personId, people.id))
      .leftJoin(
        activityAttendance,
        and(
          eq(activityAttendance.activityType, "court-booking"),
          eq(activityAttendance.activityId, courtBookingParticipants.bookingId),
          eq(activityAttendance.personId, courtBookingParticipants.personId),
        ),
      )
      .where(
        inArray(
          courtBookingParticipants.bookingId,
          bookingRows.map((booking) => booking.id),
        ),
      )
      .orderBy(asc(courtBookingParticipants.createdAt));
    for (const row of rows) {
      const attendees = attendeesByBooking.get(row.bookingId) ?? [];
      attendeesByBooking.set(row.bookingId, [
        ...attendees,
        {
          participationId: row.participationId,
          personId: row.personId ?? undefined,
          displayName:
            row.displayName ?? row.invitedName ?? "Invited court player",
          avatarUrl: row.avatarUrl ?? undefined,
          isMinor: row.isMinor ?? false,
          role: row.role,
          status: calendarParticipantStatus(row.status),
          attendanceStatus: calendarAttendanceStatus(row.attendanceStatus),
        },
      ]);
    }
  }
  if (pickupRows.length > 0) {
    const rows = await database
      .select({
        participationId: pickupParticipants.id,
        pickupSessionId: pickupParticipants.pickupSessionId,
        personId: pickupParticipants.personId,
        displayName: people.displayName,
        avatarUrl: people.avatarUrl,
        isMinor: people.isMinor,
        status: pickupParticipants.status,
        attendanceStatus: activityAttendance.status,
      })
      .from(pickupParticipants)
      .innerJoin(people, eq(pickupParticipants.personId, people.id))
      .leftJoin(
        activityAttendance,
        and(
          eq(activityAttendance.activityType, "pickup"),
          eq(activityAttendance.activityId, pickupParticipants.pickupSessionId),
          eq(activityAttendance.personId, pickupParticipants.personId),
        ),
      )
      .where(
        inArray(
          pickupParticipants.pickupSessionId,
          pickupRows.map((pickup) => pickup.id),
        ),
      )
      .orderBy(asc(pickupParticipants.createdAt));
    const hostByPickup = new Map(
      pickupRows.map((pickup) => [pickup.id, pickup.hostPersonId]),
    );
    for (const row of rows) {
      const attendees = attendeesByPickup.get(row.pickupSessionId) ?? [];
      attendeesByPickup.set(row.pickupSessionId, [
        ...attendees,
        {
          participationId: row.participationId,
          personId: row.personId,
          displayName: row.displayName,
          avatarUrl: row.avatarUrl ?? undefined,
          isMinor: row.isMinor,
          role:
            hostByPickup.get(row.pickupSessionId) === row.personId
              ? "host"
              : "player",
          status: row.status,
          attendanceStatus:
            calendarAttendanceStatus(row.attendanceStatus) ??
            (row.status === "checked-in" ? "attended" : undefined),
        },
      ]);
    }
  }
  const operatorBlockRows = await database
    .select({
      id: scheduleOverrides.id,
      startsAt: scheduleOverrides.startsAt,
      endsAt: scheduleOverrides.endsAt,
      mode: scheduleOverrides.mode,
      reason: scheduleOverrides.reason,
      resourceType: schedules.resourceType,
      resourceId: schedules.resourceId,
      scheduleName: schedules.name,
    })
    .from(scheduleOverrides)
    .innerJoin(schedules, eq(scheduleOverrides.scheduleId, schedules.id))
    .where(
      and(
        eq(schedules.organizationId, organizationId),
        inArray(scheduleOverrides.mode, ["blocked", "maintenance"]),
        gt(scheduleOverrides.endsAt, horizonStart),
        lt(scheduleOverrides.startsAt, horizonEnd),
      ),
    )
    .orderBy(asc(scheduleOverrides.startsAt))
    .limit(10_000);
  const calendarEntries: OperatorWorkspace["calendar"]["entries"] = [
    ...sessionRows.map((session) => ({
      id: session.id,
      sourceType: "session" as const,
      title: session.title,
      startsAt: session.startsAt.toISOString(),
      endsAt: session.endsAt.toISOString(),
      timezone: session.timezone,
      status: session.status,
      kind: session.programKind ?? session.eventKind ?? undefined,
      venueId: session.venueId ?? undefined,
      venueName: session.venueName ?? undefined,
      courtId: session.courtId ?? undefined,
      courtName: session.courtName ?? undefined,
      coachPersonId: session.coachPersonId ?? undefined,
      coachName: session.coachName ?? undefined,
      participantCount: registrationCounts.get(session.id) ?? 0,
      capacity: session.capacity,
      color: session.status === "live" ? "#E8683A" : "#517986",
      draggable: !["live", "completed", "cancelled"].includes(session.status),
      attendees: attendeesBySession.get(session.id) ?? [],
      equipment: equipmentBySession.get(session.id) ?? [],
    })),
    ...bookingRows.map((booking) => ({
      id: booking.id,
      sourceType: "booking" as const,
      title: `${booking.title} · court booking`,
      startsAt: booking.startsAt.toISOString(),
      endsAt: booking.endsAt.toISOString(),
      timezone: booking.timezone,
      status: booking.status,
      venueId: booking.venueId,
      venueName: booking.venueName,
      courtId: booking.courtId,
      courtName: booking.courtName,
      participantCount: (attendeesByBooking.get(booking.id) ?? []).filter(
        (attendee) =>
          attendee.status === "organizer" ||
          attendee.status === "accepted" ||
          attendee.status === "paid",
      ).length,
      capacity: booking.capacity,
      color: "#B98435",
      draggable: false,
      attendees: attendeesByBooking.get(booking.id) ?? [],
      equipment: [],
    })),
    ...pickupRows.map((pickup) => ({
      id: pickup.id,
      sourceType: "pickup" as const,
      title: pickup.title,
      startsAt: pickup.startsAt.toISOString(),
      endsAt: pickup.endsAt.toISOString(),
      timezone: pickup.timezone ?? organization.timezone,
      status: pickup.status,
      kind: "pickup" as const,
      venueId: pickup.venueId ?? undefined,
      venueName: pickup.venueName,
      participantCount: (attendeesByPickup.get(pickup.id) ?? []).filter(
        (attendee) =>
          attendee.status === "confirmed" || attendee.status === "checked-in",
      ).length,
      capacity: pickup.capacity,
      color: "#247B6A",
      draggable: false,
      attendees: attendeesByPickup.get(pickup.id) ?? [],
      equipment: [],
    })),
    ...busyRows.map((row) => ({
      id: row.block.id,
      sourceType: "busy-block" as const,
      title: `${row.personName} unavailable`,
      startsAt: row.block.startsAt.toISOString(),
      endsAt: row.block.endsAt.toISOString(),
      timezone: organization.timezone,
      status: "busy",
      coachPersonId: row.personId,
      coachName: row.personName,
      participantCount: 0,
      capacity: 0,
      color: "#8A94A3",
      draggable: false,
      attendees: [],
      equipment: [],
    })),
    ...operatorBlockRows.map((row) => ({
      id: row.id,
      sourceType: "operator-block" as const,
      title: row.reason || row.scheduleName,
      startsAt: row.startsAt.toISOString(),
      endsAt: row.endsAt.toISOString(),
      timezone: organization.timezone,
      status: row.mode,
      courtId: row.resourceType === "court" ? row.resourceId : undefined,
      coachPersonId: row.resourceType === "coach" ? row.resourceId : undefined,
      participantCount: 0,
      capacity: 0,
      color: row.mode === "maintenance" ? "#B98435" : "#8A94A3",
      draggable: false,
      attendees: [],
      equipment: [],
    })),
  ].toSorted((left, right) => left.startsAt.localeCompare(right.startsAt));

  const postedJournalCount = journalRows.filter(
    (row) => row.status === "posted",
  ).length;
  const draftJournalCount = journalRows.length - postedJournalCount;
  const creditLiability = walletRows.reduce(
    (total, row) => total + row.credits,
    0,
  );
  const reconciliationStatus =
    reconciliationRow?.status === "matched" ||
    reconciliationRow?.status === "drift" ||
    reconciliationRow?.status === "investigating" ||
    reconciliationRow?.status === "resolved"
      ? reconciliationRow.status
      : "not-started";

  const theme: OperatorWorkspace["theme"] = themeRow
    ? {
        brandDisplayName: themeRow.brandDisplayName ?? undefined,
        membershipProgramName: themeRow.membershipProgramName ?? undefined,
        logoUrl: themeRow.logoUrl ?? undefined,
        markUrl: themeRow.markUrl ?? undefined,
        logoLightUrl: themeRow.logoLightUrl ?? undefined,
        logoDarkUrl: themeRow.logoDarkUrl ?? undefined,
        logos: themeRow.logoSet ?? undefined,
        heroMediaType:
          themeRow.heroMediaType === "image" ||
          themeRow.heroMediaType === "video"
            ? themeRow.heroMediaType
            : undefined,
        heroMediaUrl: themeRow.heroMediaUrl ?? undefined,
        heroPosterUrl: themeRow.heroPosterUrl ?? undefined,
        tagline: themeRow.tagline ?? undefined,
        profileSummary: themeRow.profileSummary ?? undefined,
        brandVoice: themeRow.brandVoice ?? undefined,
        palette: normalizeThemePalette(themeRow.palette),
        typography: themeRow.typography,
        fontLicenseConfirmed: themeRow.fontLicenseConfirmed,
        safeFallbackFont: themeRow.safeFallbackFont,
        cardStyle:
          themeRow.cardStyle === "crisp" || themeRow.cardStyle === "borderless"
            ? themeRow.cardStyle
            : "soft",
        profileLayout: themeRow.profileLayout,
        publishedAt: themeRow.publishedAt?.toISOString(),
      }
    : DEFAULT_THEME;
  const brandKnowledge = buildBrandKnowledge(brandKnowledgeRows);

  const recommendations: Array<OperatorWorkspace["recommendations"][number]> =
    [];
  if (catalog.length === 0) {
    recommendations.push({
      id: "start-catalog",
      title: "Start with one thing you already sell",
      detail:
        "Create a private lesson, clinic, membership, credit pack, or piece of gear. Duna will keep the setup in draft.",
      action: "Create a product",
      href: "/offerings",
      tone: "setup",
    });
  }
  if (
    !catalog.some(
      (item) => item.type === "plan" && item.subtype === "membership",
    )
  ) {
    recommendations.push({
      id: "membership",
      title: "Memberships make pricing simpler",
      detail:
        "Offer a modest member price on the sessions players already attend. You can require membership only where it adds real value.",
      action: "Add membership",
      href: "/offerings?create=membership",
      tone: "growth",
    });
  }
  if (
    !catalog.some(
      (item) => item.type === "plan" && item.subtype === "credit-pack",
    )
  ) {
    recommendations.push({
      id: "credits",
      title: "Turn occasional visits into a habit",
      detail:
        "A 5- or 10-credit pack can reward commitment without forcing a recurring membership.",
      action: "Add credit pack",
      href: "/offerings?create=credit-pack",
      tone: "growth",
    });
  }
  if (
    !organization.addressLine1 ||
    !organization.locality ||
    !organization.administrativeArea ||
    !organization.postalCode
  ) {
    recommendations.push({
      id: "tax-address",
      title: "Complete the legal business address",
      detail:
        "Duna needs the organization address and each venue address to choose the right taxable location for automatic tax.",
      action: "Complete address",
      href: "/settings/business#legal-title",
      tone: "attention",
    });
  }
  if (!themeRow?.publishedAt) {
    recommendations.push({
      id: "theme",
      title: "Make the club profile feel like yours",
      detail:
        "Add a hero image or video, logo, tagline, and colors. This is a profile theme—not a website builder.",
      action: "Open Theme Kit",
      href: "/setup/identity#brand-title",
      tone: "setup",
    });
  }
  if (brandKnowledge.activeSourceCount === 0) {
    recommendations.push({
      id: "brand-knowledge",
      title: "Teach Duna how your business works",
      detail:
        "Add approved brand voice, service, venue, product, and operating knowledge so Duna drafts from your real business context.",
      action: "Add Brand Knowledge",
      href: "/setup/identity#knowledge-title",
      tone: "setup",
    });
  }

  return {
    catalog,
    productPerformance,
    productCustomers,
    inventory,
    inventoryLocations: locationRows.map((location) => ({
      id: location.id,
      venueId: location.venueId ?? undefined,
      name: location.name,
      kind:
        location.kind === "warehouse" ||
        location.kind === "vehicle" ||
        location.kind === "coach-kit" ||
        location.kind === "virtual"
          ? location.kind
          : "venue",
      active: location.active,
    })),
    people: organizationPeople,
    calendar: {
      entries: calendarEntries,
      connections: connectionRows.map((row) => ({
        id: row.connection.id,
        personId: row.connection.personId,
        personName: row.personName,
        provider: row.connection.provider,
        syncDirection:
          row.connection.syncDirection === "busy-only" ||
          row.connection.syncDirection === "duna-to-external"
            ? row.connection.syncDirection
            : "two-way",
        status:
          row.connection.status === "active" ||
          row.connection.status === "reauthorization-required" ||
          row.connection.status === "paused" ||
          row.connection.status === "revoked"
            ? row.connection.status
            : "pending",
        lastSyncedAt: row.connection.lastSyncedAt?.toISOString(),
      })),
      resourceConflicts: proposalRows.reduce(
        (total, row) => total + row.conflictSummary.conflicts.length,
        0,
      ),
    },
    theme,
    brandKnowledge,
    ledger: {
      postedJournalCount,
      draftJournalCount,
      lastReconciledAt: reconciliationRow?.completedAt?.toISOString(),
      reconciliationStatus,
      creditLiability,
    },
    recommendations,
  };
}

export async function loadPublicOrganizationStorefront(
  slug: string,
): Promise<PublicOrganizationStorefront | undefined> {
  requireDatabase();
  const database = getDatabase();
  const organization = await database.query.organizations.findFirst({
    where: eq(organizations.slug, slug),
  });
  if (!organization) return undefined;

  const [
    themeRow,
    profileRow,
    itemRows,
    venueRows,
    communicationRow,
    courtRows,
    staffRows,
    coachBusyRows,
  ] = await Promise.all([
    database.query.organizationThemes.findFirst({
      where: and(
        eq(organizationThemes.organizationId, organization.id),
        sql`${organizationThemes.publishedAt} IS NOT NULL`,
      ),
    }),
    database.query.organizationProfiles.findFirst({
      columns: { tagline: true, about: true },
      where: eq(organizationProfiles.organizationId, organization.id),
    }),
    database
      .select()
      .from(catalogItems)
      .where(
        and(
          eq(catalogItems.organizationId, organization.id),
          eq(catalogItems.status, "active"),
          inArray(catalogItems.visibility, ["public", "members"]),
          notHiddenOffer(),
        ),
      )
      .orderBy(asc(catalogItems.type), asc(catalogItems.title)),
    database
      .select()
      .from(venues)
      .where(
        and(
          eq(venues.organizationId, organization.id),
          eq(venues.status, "active"),
        ),
      )
      .orderBy(asc(venues.name)),
    database.query.organizationCommunicationSettings.findFirst({
      where: eq(
        organizationCommunicationSettings.organizationId,
        organization.id,
      ),
    }),
    database
      .select({ id: courts.id, venueId: courts.venueId })
      .from(courts)
      .where(eq(courts.status, "active")),
    loadCoachingStaff(organization.id),
    database
      .select({
        personId: calendarConnections.personId,
        startsAt: calendarBusyBlocks.startsAt,
        endsAt: calendarBusyBlocks.endsAt,
      })
      .from(calendarBusyBlocks)
      .innerJoin(
        calendarConnections,
        eq(calendarBusyBlocks.calendarConnectionId, calendarConnections.id),
      )
      .where(
        and(
          eq(calendarBusyBlocks.organizationId, organization.id),
          eq(calendarBusyBlocks.transparency, "busy"),
          eq(calendarConnections.status, "active"),
          gt(calendarBusyBlocks.endsAt, new Date()),
        ),
      )
      .limit(10_000),
  ]);
  // B3a: schedules, blackouts and approved time off from the new tables.
  const storefrontNow = new Date();
  const staffAvailability = await loadBookingAvailability({
    organizationId: organization.id,
    personIds: staffRows.map((coach) => coach.personId),
    range: {
      startsAt: storefrontNow,
      endsAt: new Date(storefrontNow.getTime() + 731 * 86_400_000),
    },
  });
  const itemIds = itemRows.map((item) => item.id);
  const variantRows =
    itemIds.length === 0
      ? []
      : await database
          .select()
          .from(catalogVariants)
          .where(
            and(
              eq(catalogVariants.organizationId, organization.id),
              eq(catalogVariants.status, "active"),
              inArray(catalogVariants.catalogItemId, itemIds),
            ),
          )
          .orderBy(asc(catalogVariants.title));
  const variantIds = variantRows.map((variant) => variant.id);
  const [
    priceRows,
    mediaRows,
    stockRows,
    occurrenceRows,
    occurrenceFulfillmentRows,
    optionRows,
  ] = await Promise.all([
    variantIds.length === 0
      ? Promise.resolve([])
      : database
          .select()
          .from(catalogPrices)
          .where(
            and(
              eq(catalogPrices.organizationId, organization.id),
              eq(catalogPrices.active, true),
              inArray(catalogPrices.catalogVariantId, variantIds),
            ),
          )
          .orderBy(asc(catalogPrices.createdAt)),
    itemIds.length === 0
      ? Promise.resolve([])
      : database
          .select()
          .from(catalogMedia)
          .where(
            and(
              eq(catalogMedia.organizationId, organization.id),
              inArray(catalogMedia.catalogItemId, itemIds),
            ),
          )
          .orderBy(asc(catalogMedia.sortOrder)),
    variantIds.length === 0
      ? Promise.resolve([])
      : database
          .select({
            catalogVariantId: inventoryStockItems.catalogVariantId,
            purpose: inventoryStockItems.purpose,
            quantityOnHand: inventoryStockItems.quantityOnHand,
            quantityReserved: inventoryStockItems.quantityReserved,
          })
          .from(inventoryStockItems)
          .where(
            and(
              eq(inventoryStockItems.organizationId, organization.id),
              inArray(inventoryStockItems.purpose, ["sale", "rental"]),
              inArray(inventoryStockItems.catalogVariantId, variantIds),
            ),
          ),
    itemIds.length === 0
      ? Promise.resolve([])
      : database
          .select()
          .from(catalogSessionOccurrences)
          .where(
            and(
              eq(catalogSessionOccurrences.organizationId, organization.id),
              eq(catalogSessionOccurrences.status, "scheduled"),
              gt(catalogSessionOccurrences.startsAt, new Date()),
              inArray(catalogSessionOccurrences.catalogItemId, itemIds),
            ),
          )
          .orderBy(asc(catalogSessionOccurrences.startsAt))
          .limit(2_000),
    itemIds.length === 0
      ? Promise.resolve([])
      : database
          .select({
            occurrenceId: catalogFulfillments.catalogSessionOccurrenceId,
            details: catalogFulfillments.details,
          })
          .from(catalogFulfillments)
          .where(
            and(
              eq(catalogFulfillments.organizationId, organization.id),
              inArray(catalogFulfillments.catalogItemId, itemIds),
              inArray(catalogFulfillments.status, [
                "held",
                "pending",
                "ready",
                "fulfilled",
              ]),
              sql`${catalogFulfillments.catalogSessionOccurrenceId} IS NOT NULL`,
            ),
          ),
    itemIds.length === 0
      ? Promise.resolve([])
      : database
          .select()
          .from(catalogOptions)
          .where(inArray(catalogOptions.catalogItemId, itemIds))
          .orderBy(asc(catalogOptions.sortOrder)),
  ]);

  const optionsByItem = groupCatalogOptions(optionRows);
  const pricesByVariant = new Map<string, typeof priceRows>();
  const variantsByItem = new Map<string, typeof variantRows>();
  const mediaByItem = new Map<string, typeof mediaRows>();
  const availableByVariant = new Map<string, number>();
  const bookedByOccurrence = new Map<string, number>();
  for (const price of priceRows) {
    if (!price.catalogVariantId) continue;
    pricesByVariant.set(price.catalogVariantId, [
      ...(pricesByVariant.get(price.catalogVariantId) ?? []),
      price,
    ]);
  }
  for (const variant of variantRows) {
    variantsByItem.set(variant.catalogItemId, [
      ...(variantsByItem.get(variant.catalogItemId) ?? []),
      variant,
    ]);
  }
  for (const media of mediaRows) {
    mediaByItem.set(media.catalogItemId, [
      ...(mediaByItem.get(media.catalogItemId) ?? []),
      media,
    ]);
  }
  for (const stock of stockRows) {
    const variant = variantRows.find(
      (candidate) => candidate.id === stock.catalogVariantId,
    );
    const item = itemRows.find(
      (candidate) => candidate.id === variant?.catalogItemId,
    );
    const desiredPurpose = item?.subtype === "rental" ? "rental" : "sale";
    if (stock.purpose !== desiredPurpose) continue;
    availableByVariant.set(
      stock.catalogVariantId,
      (availableByVariant.get(stock.catalogVariantId) ?? 0) +
        Math.max(0, stock.quantityOnHand - stock.quantityReserved),
    );
  }
  for (const fulfillment of occurrenceFulfillmentRows) {
    if (!fulfillment.occurrenceId) continue;
    const quantity = Number(fulfillment.details.quantity ?? 1);
    bookedByOccurrence.set(
      fulfillment.occurrenceId,
      (bookedByOccurrence.get(fulfillment.occurrenceId) ?? 0) +
        (Number.isSafeInteger(quantity) && quantity > 0 ? quantity : 1),
    );
  }

  const theme: OperatorWorkspace["theme"] = themeRow
    ? {
        brandDisplayName: themeRow.brandDisplayName ?? undefined,
        membershipProgramName: themeRow.membershipProgramName ?? undefined,
        logoUrl: themeRow.logoUrl ?? undefined,
        markUrl: themeRow.markUrl ?? undefined,
        logoLightUrl: themeRow.logoLightUrl ?? undefined,
        logoDarkUrl: themeRow.logoDarkUrl ?? undefined,
        logos: themeRow.logoSet ?? undefined,
        heroMediaType:
          themeRow.heroMediaType === "image" ||
          themeRow.heroMediaType === "video"
            ? themeRow.heroMediaType
            : undefined,
        heroMediaUrl: themeRow.heroMediaUrl ?? undefined,
        heroPosterUrl: themeRow.heroPosterUrl ?? undefined,
        // The club's identity in HQ holds its words; a theme saved before
        // that screen existed still speaks for a club that has none there.
        tagline: profileRow?.tagline || themeRow.tagline || undefined,
        profileSummary:
          profileRow?.about || themeRow.profileSummary || undefined,
        brandVoice: themeRow.brandVoice ?? undefined,
        palette: normalizeThemePalette(themeRow.palette),
        typography: themeRow.typography,
        fontLicenseConfirmed: themeRow.fontLicenseConfirmed,
        safeFallbackFont: themeRow.safeFallbackFont,
        cardStyle:
          themeRow.cardStyle === "crisp" || themeRow.cardStyle === "borderless"
            ? themeRow.cardStyle
            : "soft",
        profileLayout: themeRow.profileLayout,
        publishedAt: themeRow.publishedAt?.toISOString(),
      }
    : DEFAULT_THEME;

  return {
    organizationId: organization.id,
    slug: organization.slug,
    name: organization.name,
    currency: organization.currency as PublicOrganizationStorefront["currency"],
    timezone: organization.timezone,
    // A demo club's card checkouts complete as simulated payments.
    paymentsReady: clubTakesCards(organization),
    ...(organization.demoKind ? { demo: true } : {}),
    theme,
    catalog: itemRows.map((item) => {
      const deliveryConfiguration = parseSessionDeliveryConfiguration(
        item.configuration,
        { timezone: organization.timezone },
      );
      const coaches: SessionCoachAvailability[] = lessonCoaches(
        staffRows,
        deliveryConfiguration,
      ).map((coach) => ({
        personId: coach.personId,
        displayName: coach.displayName,
        email: coach.email ?? undefined,
        ...(coach.guest ? { guest: true } : {}),
        availability: coach.availability,
        staffAvailability: staffAvailability.get(coach.personId),
        busyRanges: coachBusyRows
          .filter((range) => range.personId === coach.personId)
          .map((range) => ({
            startsAt: range.startsAt.toISOString(),
            endsAt: range.endsAt.toISOString(),
          })),
      }));
      const generatedOccurrences = deliveryConfiguration
        ? generateBookableSessionOccurrences({
            configuration: deliveryConfiguration,
            coaches,
            now: new Date(),
            horizonDays: 730,
            limit: 2_000,
          })
        : [];
      const generatedByStart = new Map(
        generatedOccurrences.map((occurrence) => [
          occurrence.startsAt,
          occurrence,
        ]),
      );
      const itemCapacity = Number(item.configuration.capacity ?? 1);
      const itemParticipationRules =
        item.type === "service"
          ? catalogItemParticipationRules(
              item.configuration,
              Number.isSafeInteger(itemCapacity) && itemCapacity > 0
                ? itemCapacity
                : 1,
            )
          : undefined;
      const occurrenceHeadcount = (
        occurrence: (typeof occurrenceRows)[number],
      ) => {
        const booked = bookedByOccurrence.get(occurrence.id) ?? 0;
        const rules = catalogItemParticipationRules(
          item.configuration,
          occurrence.capacity,
        );
        return {
          capacity: occurrence.capacity,
          bookedCount: booked,
          spotsRemaining: Math.max(0, occurrence.capacity - booked),
          ...(rules
            ? {
                participation: occurrenceParticipationState({
                  rules,
                  occurrence,
                  bookedCount: booked,
                  openedAt: participationOpenedAt({
                    occurrenceCreatedAt: occurrence.createdAt,
                    itemPublishedAt: item.publishedAt,
                    configuration: item.configuration,
                  }),
                  // The offer's terms and times (no clock: no status here).
                  soloPrivate: {
                    offer: readParticipationRuleV2(
                      item.configuration.participation,
                    )?.soloPrivateOffer,
                  },
                }),
              }
            : {}),
        };
      };
      const upcomingOccurrences = occurrenceRows
        .filter(
          (occurrence) =>
            occurrence.catalogItemId === item.id &&
            (bookedByOccurrence.get(occurrence.id) ?? 0) < occurrence.capacity,
        )
        .flatMap((occurrence) => {
          const booked = bookedByOccurrence.get(occurrence.id) ?? 0;
          if (booked > 0 && deliveryConfiguration) {
            const assignedCoaches = staffRows
              .filter((coach) =>
                occurrence.coachPersonIds.includes(coach.personId),
              )
              .map((coach) => ({
                personId: coach.personId,
                displayName: coach.displayName,
              }));
            return assignedCoaches.length >=
              deliveryConfiguration.requiredCoachCount
              ? [
                  {
                    key: occurrence.id,
                    startsAt: occurrence.startsAt.toISOString(),
                    endsAt: occurrence.endsAt.toISOString(),
                    localDate: occurrence.localDate,
                    localTime: occurrence.localTime.slice(0, 5),
                    timezone: occurrence.timezone,
                    availableCoaches: assignedCoaches,
                    requiredCoachCount:
                      deliveryConfiguration.requiredCoachCount,
                    ...occurrenceHeadcount(occurrence),
                  },
                ]
              : [];
          }
          const generated = generatedByStart.get(
            occurrence.startsAt.toISOString(),
          );
          return generated
            ? [
                {
                  ...generated,
                  key: occurrence.id,
                  ...occurrenceHeadcount(occurrence),
                },
              ]
            : [];
        });
      return {
        id: item.id,
        type: item.type,
        subtype: item.subtype,
        slug: item.slug,
        title: item.title,
        shortSummary: item.shortSummary ?? undefined,
        description: item.description ?? undefined,
        visibility:
          item.visibility === "members"
            ? ("members" as const)
            : ("public" as const),
        taxable: item.taxable,
        allowCard: item.allowCard,
        allowCash: item.allowCash,
        allowCredits: item.allowCredits,
        membershipRequired: item.membershipRequired,
        defaultFulfillment: item.defaultFulfillment,
        configuration: item.configuration,
        options: optionsByItem.get(item.id) ?? [],
        ...(itemParticipationRules
          ? {
              participation: {
                ...publicParticipationSummary(
                  itemParticipationRules,
                  readParticipationRuleV2(item.configuration.participation)
                    ?.soloPrivateOffer,
                ),
                // B10: whether the rule keeps a waitlist once full.
                waitlist:
                  readParticipationRuleV2(item.configuration.participation)
                    ?.waitlist ?? false,
              },
            }
          : {}),
        upcomingOccurrences,
        variants: sortVariantsByOptions(
          variantsByItem.get(item.id) ?? [],
          optionsByItem.get(item.id) ?? [],
        ).map((variant) => ({
          id: variant.id,
          title: variant.title,
          sku: variant.sku ?? undefined,
          optionCoordinates: variant.optionCoordinates,
          prices: (pricesByVariant.get(variant.id) ?? []).map((price) => ({
            id: price.id,
            audience: price.audience,
            paymentKind: price.paymentKind,
            amountMinor: price.amountMinor ?? undefined,
            currency: price.currency
              ? (price.currency as PublicOrganizationStorefront["currency"])
              : undefined,
            creditAmount: price.creditAmount ?? undefined,
            recurringInterval:
              price.recurringInterval === "week" ||
              price.recurringInterval === "month" ||
              price.recurringInterval === "year"
                ? price.recurringInterval
                : undefined,
            recurringIntervalCount: price.recurringIntervalCount ?? undefined,
          })),
          availableQuantity:
            item.type === "good" &&
            item.configuration.inventoryTracked !== false
              ? (availableByVariant.get(variant.id) ?? 0)
              : undefined,
        })),
        media: (mediaByItem.get(item.id) ?? []).map((media) => ({
          id: media.id,
          catalogVariantId: media.catalogVariantId ?? undefined,
          kind:
            media.kind === "video" ? ("video" as const) : ("image" as const),
          url: media.url,
          posterUrl: media.posterUrl ?? undefined,
          alt: media.alt ?? undefined,
        })),
      };
    }),
    contact: {
      ...(communicationRow?.emailDomainStatus === "verified" &&
      communicationRow.senderEmail
        ? { email: communicationRow.senderEmail }
        : {}),
      ...(communicationRow?.messagingAddonStatus === "active" &&
      communicationRow.messagingPhoneNumber
        ? { phone: communicationRow.messagingPhoneNumber }
        : {}),
      ...(organization.addressLine1
        ? { addressLine1: organization.addressLine1 }
        : {}),
      ...(organization.addressLine2
        ? { addressLine2: organization.addressLine2 }
        : {}),
      ...(organization.locality ? { locality: organization.locality } : {}),
      ...(organization.administrativeArea
        ? { administrativeArea: organization.administrativeArea }
        : {}),
      ...(organization.postalCode
        ? { postalCode: organization.postalCode }
        : {}),
      countryCode: organization.countryCode,
      ...(organization.latitude !== null
        ? { latitude: organization.latitude }
        : {}),
      ...(organization.longitude !== null
        ? { longitude: organization.longitude }
        : {}),
    },
    venues: venueRows.map((venue) => ({
      id: venue.id,
      slug: venue.slug,
      name: venue.name,
      ...(venue.description ? { description: venue.description } : {}),
      ...(venue.heroImageUrl ? { imageUrl: venue.heroImageUrl } : {}),
      amenities: venue.amenities,
      ...(venue.addressLine1 ? { addressLine1: venue.addressLine1 } : {}),
      ...(venue.addressLine2 ? { addressLine2: venue.addressLine2 } : {}),
      ...(venue.locality ? { locality: venue.locality } : {}),
      ...(venue.administrativeArea
        ? { administrativeArea: venue.administrativeArea }
        : {}),
      ...(venue.postalCode ? { postalCode: venue.postalCode } : {}),
      countryCode: venue.countryCode,
      ...(venue.latitude !== null ? { latitude: venue.latitude } : {}),
      ...(venue.longitude !== null ? { longitude: venue.longitude } : {}),
      courtCount: courtRows.filter((court) => court.venueId === venue.id)
        .length,
    })),
  };
}

function recommendationTokens(value: string): ReadonlySet<string> {
  return new Set(
    value
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/g, " ")
      .split(" ")
      .filter((token) => token.length > 2),
  );
}

function sharedRecommendationTokens(
  left: ReadonlySet<string>,
  right: ReadonlySet<string>,
): number {
  let matches = 0;
  for (const token of left) if (right.has(token)) matches += 1;
  return matches;
}

function distanceMiles(
  from: { readonly latitude: number; readonly longitude: number },
  to: { readonly latitude: number; readonly longitude: number },
): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const latitudeDelta = radians(to.latitude - from.latitude);
  const longitudeDelta = radians(to.longitude - from.longitude);
  const fromLatitude = radians(from.latitude);
  const toLatitude = radians(to.latitude);
  const value =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(fromLatitude) *
      Math.cos(toLatitude) *
      Math.sin(longitudeDelta / 2) ** 2;
  return 3958.8 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

export async function loadPublicCatalogRecommendations(input: {
  readonly organizationSlug: string;
  readonly catalogItemId?: string;
  readonly title: string;
  readonly type: CatalogItemType;
  readonly subtype?: string;
  readonly latitude?: number;
  readonly longitude?: number;
}): Promise<PublicCatalogRecommendations> {
  requireDatabase();
  const database = getDatabase();
  const organization = await database.query.organizations.findFirst({
    where: eq(organizations.slug, input.organizationSlug),
  });
  if (!organization) return { sameOrganization: [], nearby: [] };

  const rows = await database
    .select({
      catalogItemId: catalogItems.id,
      organizationId: organizations.id,
      organizationSlug: organizations.slug,
      organizationName: organizations.name,
      type: catalogItems.type,
      subtype: catalogItems.subtype,
      slug: catalogItems.slug,
      title: catalogItems.title,
      shortSummary: catalogItems.shortSummary,
      description: catalogItems.description,
      configuration: catalogItems.configuration,
      visibility: catalogItems.visibility,
      currency: organizations.currency,
      locality: organizations.locality,
      administrativeArea: organizations.administrativeArea,
      latitude: organizations.latitude,
      longitude: organizations.longitude,
    })
    .from(catalogItems)
    .innerJoin(organizations, eq(organizations.id, catalogItems.organizationId))
    .where(
      and(
        eq(catalogItems.status, "active"),
        inArray(catalogItems.visibility, ["public", "members"]),
        isNull(organizations.systemKey),
        or(
          eq(organizations.id, organization.id),
          and(eq(catalogItems.type, input.type), publicTenantCondition()),
        ),
      ),
    );
  const candidates = rows.filter(
    (row) =>
      row.catalogItemId !== input.catalogItemId &&
      !(
        row.organizationId === organization.id &&
        row.title.trim().toLowerCase() === input.title.trim().toLowerCase()
      ),
  );
  if (candidates.length === 0) {
    return { sameOrganization: [], nearby: [] };
  }

  const itemIds = candidates.map((row) => row.catalogItemId);
  const organizationIds = [
    ...new Set(candidates.map((row) => row.organizationId)),
  ];
  const [mediaRows, priceRows, venueRows, currentItem] = await Promise.all([
    database
      .select()
      .from(catalogMedia)
      .where(inArray(catalogMedia.catalogItemId, itemIds))
      .orderBy(asc(catalogMedia.sortOrder)),
    database
      .select()
      .from(catalogPrices)
      .where(
        and(
          inArray(catalogPrices.catalogItemId, itemIds),
          eq(catalogPrices.active, true),
        ),
      ),
    database
      .select()
      .from(venues)
      .where(
        and(
          inArray(venues.organizationId, organizationIds),
          eq(venues.status, "active"),
        ),
      )
      .orderBy(asc(venues.name)),
    input.catalogItemId
      ? database.query.catalogItems.findFirst({
          where: and(
            eq(catalogItems.id, input.catalogItemId),
            eq(catalogItems.organizationId, organization.id),
          ),
        })
      : Promise.resolve(undefined),
  ]);

  const mediaByItem = new Map<string, (typeof mediaRows)[number]>();
  for (const media of mediaRows) {
    if (media.kind !== "image" || mediaByItem.has(media.catalogItemId))
      continue;
    mediaByItem.set(media.catalogItemId, media);
  }
  const priceByItem = new Map<string, number>();
  for (const price of priceRows) {
    if (price.amountMinor === null) continue;
    const current = priceByItem.get(price.catalogItemId);
    if (current === undefined || price.amountMinor < current) {
      priceByItem.set(price.catalogItemId, price.amountMinor);
    }
  }
  const venueByOrganization = new Map<string, (typeof venueRows)[number]>();
  for (const venue of venueRows) {
    if (!venueByOrganization.has(venue.organizationId)) {
      venueByOrganization.set(venue.organizationId, venue);
    }
  }

  const explicitIds = new Set(
    Array.isArray(currentItem?.configuration.recommendedCatalogItemIds)
      ? currentItem.configuration.recommendedCatalogItemIds.filter(
          (value): value is string => typeof value === "string",
        )
      : [],
  );
  const currentText = recommendationTokens(
    [
      input.title,
      input.type,
      input.subtype,
      typeof currentItem?.configuration.bestFor === "string"
        ? currentItem.configuration.bestFor
        : undefined,
      ...(Array.isArray(currentItem?.configuration.highlights)
        ? currentItem.configuration.highlights
        : []),
    ]
      .filter((value): value is string => typeof value === "string")
      .join(" "),
  );
  const originVenue = venueRows.find(
    (venue) => venue.organizationId === organization.id,
  );
  const origin =
    input.latitude !== undefined && input.longitude !== undefined
      ? { latitude: input.latitude, longitude: input.longitude }
      : organization.latitude !== null && organization.longitude !== null
        ? {
            latitude: organization.latitude,
            longitude: organization.longitude,
          }
        : originVenue &&
            originVenue.latitude !== null &&
            originVenue.longitude !== null
          ? {
              latitude: originVenue.latitude,
              longitude: originVenue.longitude,
            }
          : undefined;
  const originLocality =
    organization.locality ?? originVenue?.locality ?? undefined;
  const originAdministrativeArea =
    organization.administrativeArea ??
    originVenue?.administrativeArea ??
    undefined;

  const ranked = candidates.map((candidate) => {
    const candidateText = recommendationTokens(
      [
        candidate.title,
        candidate.shortSummary,
        candidate.description,
        candidate.type,
        candidate.subtype,
        typeof candidate.configuration.bestFor === "string"
          ? candidate.configuration.bestFor
          : undefined,
      ]
        .filter((value): value is string => typeof value === "string")
        .join(" "),
    );
    const venue = venueByOrganization.get(candidate.organizationId);
    const candidateLocation =
      candidate.latitude !== null && candidate.longitude !== null
        ? {
            latitude: candidate.latitude,
            longitude: candidate.longitude,
          }
        : venue && venue.latitude !== null && venue.longitude !== null
          ? { latitude: venue.latitude, longitude: venue.longitude }
          : undefined;
    const miles =
      origin && candidateLocation
        ? distanceMiles(origin, candidateLocation)
        : undefined;
    const candidateLocality = candidate.locality ?? venue?.locality;
    const candidateAdministrativeArea =
      candidate.administrativeArea ?? venue?.administrativeArea;
    const sameRegion = Boolean(
      (originLocality &&
        candidateLocality &&
        originLocality.toLowerCase() === candidateLocality.toLowerCase()) ||
      (originAdministrativeArea &&
        candidateAdministrativeArea &&
        originAdministrativeArea.toLowerCase() ===
          candidateAdministrativeArea.toLowerCase()),
    );
    const explicit = explicitIds.has(candidate.catalogItemId);
    const sameSubtype = Boolean(
      input.subtype && candidate.subtype === input.subtype,
    );
    const sameType = candidate.type === input.type;
    const shared = sharedRecommendationTokens(currentText, candidateText);
    const score =
      (explicit ? 1_000 : 0) +
      (sameSubtype ? 80 : 0) +
      (sameType ? 35 : 0) +
      (candidate.organizationId === organization.id && !sameType ? 24 : 0) +
      shared * 6 -
      (miles ?? 0) / 25;
    return {
      candidate,
      explicit,
      sameSubtype,
      sameType,
      sameRegion,
      miles,
      score,
    };
  });

  const toCard = (
    match: (typeof ranked)[number],
  ): PublicCatalogRecommendations["sameOrganization"][number] => {
    const { candidate } = match;
    const venue = venueByOrganization.get(candidate.organizationId);
    return {
      catalogItemId: candidate.catalogItemId,
      organizationId: candidate.organizationId,
      organizationSlug: candidate.organizationSlug,
      organizationName: candidate.organizationName,
      type: candidate.type,
      subtype: candidate.subtype,
      slug: candidate.slug,
      title: candidate.title,
      shortSummary: candidate.shortSummary ?? undefined,
      mediaUrl: mediaByItem.get(candidate.catalogItemId)?.url,
      priceMinor: priceByItem.get(candidate.catalogItemId),
      currency: playerMembershipCurrency(candidate.currency),
      locality: candidate.locality ?? venue?.locality ?? undefined,
      administrativeArea:
        candidate.administrativeArea ?? venue?.administrativeArea ?? undefined,
      distanceMiles:
        match.miles === undefined ? undefined : Math.round(match.miles),
      reason: match.explicit
        ? "Selected by the organization"
        : match.sameSubtype
          ? "A close match for this experience"
          : match.sameType
            ? "Similar offer, different path"
            : "Complements this part of the journey",
      href:
        candidate.type === "event"
          ? `/events/${candidate.slug}`
          : `/clubs/${candidate.organizationSlug}/products/${candidate.slug}`,
    };
  };

  const sameOrganization = ranked
    .filter((match) => match.candidate.organizationId === organization.id)
    .toSorted((left, right) => right.score - left.score)
    .slice(0, 4)
    .map(toCard);
  const nearby = ranked
    .filter(
      (match) =>
        match.candidate.organizationId !== organization.id &&
        match.candidate.visibility === "public" &&
        match.sameType &&
        (match.miles !== undefined ? match.miles <= 250 : match.sameRegion),
    )
    .toSorted((left, right) => {
      if (left.miles !== undefined && right.miles !== undefined) {
        const distanceDifference = left.miles - right.miles;
        if (Math.abs(distanceDifference) > 10) return distanceDifference;
      }
      return right.score - left.score;
    })
    .slice(0, 4)
    .map(toCard);
  return { sameOrganization, nearby };
}

function catalogItemSupportsCoach(
  item: PublicOrganizationStorefront["catalog"][number],
  personId: string,
): boolean {
  if (item.type !== "event" && item.type !== "service") return false;
  const mode = item.configuration.coachAssignmentMode;
  if (mode !== "selected") return true;
  const selected = Array.isArray(item.configuration.coachPersonIds)
    ? item.configuration.coachPersonIds.filter(
        (value): value is string => typeof value === "string",
      )
    : [];
  return selected.includes(personId);
}

export async function loadPublicCoaches(
  input: {
    readonly organizationSlug?: string;
    readonly handle?: string;
    readonly now?: Date;
  } = {},
): Promise<readonly PublicCoach[]> {
  if (!process.env.DATABASE_URL) {
    return demoPeople
      .filter(
        (person) =>
          person.roles.includes("coach") &&
          (!input.handle || person.handle === input.handle) &&
          (!input.organizationSlug ||
            input.organizationSlug === demoOrganization.slug),
      )
      .map(
        (person) =>
          ({
            personId: person.id,
            organizationId: demoOrganization.id,
            organizationSlug: demoOrganization.slug,
            organizationName: demoOrganization.name,
            displayName: person.displayName,
            handle: person.handle,
            avatarUrl: person.avatarUrl,
            homeMarket: person.homeMarket,
            bio: `${person.displayName} coaches technical development, game decisions, and confident beach-volleyball habits for every level.`,
            genderCategory: undefined,
            playingExperience: "professional",
            yearsPlaying: undefined,
            availability: [
              { weekday: 2, startsAt: "16:00", endsAt: "20:00" },
              { weekday: 4, startsAt: "16:00", endsAt: "20:00" },
              { weekday: 6, startsAt: "08:00", endsAt: "13:00" },
            ],
            services: [],
            upcomingSessions: [],
          }) satisfies PublicCoach,
      );
  }
  requireDatabase();
  const database = getDatabase();
  const now = input.now ?? new Date();
  const coachRows = await database
    .select({
      profile: organizationStaffProfiles,
      personId: people.id,
      displayName: people.displayName,
      handle: people.handle,
      avatarUrl: people.avatarUrl,
      homeMarket: people.homeMarket,
      bio: people.experienceSummary,
      genderCategory: people.genderCategory,
      playingExperience: people.playingExperience,
      yearsPlaying: people.yearsPlaying,
      isMinor: people.isMinor,
      profileVisibility: people.profileVisibility,
      profileClaimStatus: people.profileClaimStatus,
      demoOrganizationId: people.demoOrganizationId,
      organizationId: organizations.id,
      organizationSlug: organizations.slug,
      organizationName: organizations.name,
      organizationTimezone: organizations.timezone,
    })
    .from(organizationStaffProfiles)
    .innerJoin(people, eq(organizationStaffProfiles.personId, people.id))
    .innerJoin(
      organizationMemberships,
      and(
        eq(
          organizationMemberships.organizationId,
          organizationStaffProfiles.organizationId,
        ),
        eq(
          organizationMemberships.personId,
          organizationStaffProfiles.personId,
        ),
        eq(organizationMemberships.role, "coach"),
        eq(organizationMemberships.active, true),
      ),
    )
    .innerJoin(
      organizations,
      eq(organizations.id, organizationStaffProfiles.organizationId),
    )
    .where(
      and(
        eq(organizationStaffProfiles.active, true),
        // A club's own page lists its coaches; every other list is
        // discovery and leaves out system and demo clubs.
        input.organizationSlug
          ? eq(organizations.slug, input.organizationSlug)
          : publicTenantCondition(),
        input.handle ? eq(people.handle, input.handle) : undefined,
      ),
    )
    .orderBy(asc(people.displayName))
    .limit(100);

  const visibleRows = coachRows.filter(
    (row) =>
      !row.isMinor &&
      // A demo club's own coaches show on its own pages (asked by slug).
      ((input.organizationSlug !== undefined &&
        row.demoOrganizationId === row.organizationId) ||
        row.profileVisibility === "public" ||
        row.profileClaimStatus === "unclaimed" ||
        row.profileClaimStatus === "claim-pending"),
  );
  if (visibleRows.length === 0) return [];
  // B3a: weekly hours come from the named-schedule tables.
  const availabilityByProfile = new Map<string, Record<string, unknown>[]>();
  for (const timezone of new Set(
    visibleRows.map((row) => row.organizationTimezone),
  )) {
    const view = await legacyAvailabilityView(
      visibleRows
        .filter((row) => row.organizationTimezone === timezone)
        .map((row) => ({
          id: row.profile.id,
          organizationId: row.profile.organizationId,
          personId: row.profile.personId,
          displayName: row.displayName,
          staffRole: row.profile.staffRole,
          active: row.profile.active,
          createdAt: row.profile.createdAt,
          legacyAvailability: row.profile.availability,
        })),
      timezone,
    );
    for (const [id, entries] of view) availabilityByProfile.set(id, entries);
  }

  const storefrontByOrganization = new Map<
    string,
    PublicOrganizationStorefront
  >();
  await Promise.all(
    [...new Set(visibleRows.map((row) => row.organizationSlug))].map(
      async (slug) => {
        const storefront = await loadPublicOrganizationStorefront(slug);
        if (storefront) {
          storefrontByOrganization.set(storefront.organizationId, storefront);
        }
      },
    ),
  );

  const coachIds = [...new Set(visibleRows.map((row) => row.personId))];
  const upcomingRows = await database
    .select({
      id: sessions.id,
      slug: sessions.slug,
      title: sessions.title,
      kind: eventTypes.kind,
      startsAt: sessions.startsAt,
      endsAt: sessions.endsAt,
      timezone: sessions.timezone,
      coachPersonId: sessions.coachPersonId,
      organizationId: eventTypes.organizationId,
      venueName: venues.name,
    })
    .from(sessions)
    .innerJoin(eventTypes, eq(sessions.eventTypeId, eventTypes.id))
    .leftJoin(venues, eq(sessions.venueId, venues.id))
    .where(
      and(
        inArray(sessions.coachPersonId, coachIds),
        gt(sessions.startsAt, now),
        inArray(sessions.status, [
          "published",
          "registration-open",
          "weather-hold",
          "live",
        ]),
      ),
    )
    .orderBy(asc(sessions.startsAt))
    .limit(300);

  return visibleRows.map((row) => {
    const storefront = storefrontByOrganization.get(row.organizationId);
    return {
      personId: row.personId,
      organizationId: row.organizationId,
      organizationSlug: row.organizationSlug,
      organizationName: row.organizationName,
      displayName: row.displayName,
      handle: row.handle,
      avatarUrl: row.avatarUrl ?? undefined,
      homeMarket: row.homeMarket ?? undefined,
      bio: row.bio ?? undefined,
      genderCategory: row.genderCategory ?? undefined,
      playingExperience: [
        "not-set",
        "pickup",
        "local-tournaments",
        "collegiate",
        "professional",
      ].includes(row.playingExperience)
        ? (row.playingExperience as PublicCoach["playingExperience"])
        : undefined,
      yearsPlaying: row.yearsPlaying ?? undefined,
      availability:
        availabilityByProfile.get(row.profile.id) ?? row.profile.availability,
      services: (storefront?.catalog ?? []).filter(
        (item) =>
          item.visibility === "public" &&
          catalogItemSupportsCoach(item, row.personId),
      ),
      upcomingSessions: upcomingRows
        .filter(
          (session) =>
            session.coachPersonId === row.personId &&
            session.organizationId === row.organizationId,
        )
        .slice(0, 12)
        .map((session) => ({
          id: session.id,
          slug: session.slug,
          title: session.title,
          kind: session.kind,
          startsAt: session.startsAt.toISOString(),
          endsAt: session.endsAt.toISOString(),
          timezone: session.timezone,
          venueName: session.venueName ?? undefined,
        })),
    } satisfies PublicCoach;
  });
}

export async function loadPublicCoach(
  handle: string,
  organizationSlug?: string,
): Promise<PublicCoach | undefined> {
  return (
    await loadPublicCoaches({
      handle: handle.trim().toLowerCase(),
      organizationSlug,
    })
  )[0];
}

export async function loadPlayerOrganizationWallets(
  personId: string,
  now = new Date(),
): Promise<
  readonly {
    readonly organizationId: string;
    readonly organizationSlug: string;
    readonly organizationName: string;
    readonly credits: number;
    readonly status: "active" | "frozen" | "closed";
    readonly nextExpirationAt?: string;
    readonly nextExpiringCredits: number;
    readonly membershipName?: string;
    readonly membershipStatus?: string;
    readonly membershipId?: string;
    readonly membershipInterval?: "month" | "year";
    readonly membershipPriceMinor?: number;
    readonly membershipCurrency?: CurrencyCode;
    readonly membershipCurrentPeriodEndsAt?: string;
    readonly membershipCancelAtPeriodEnd?: boolean;
    readonly membershipTrialEndsAt?: string;
    readonly membershipInitialTermEndsAt?: string;
    readonly membershipCancellationEffectiveAt?: string;
    readonly membershipPolicy?: MembershipSubscriptionPolicy;
    readonly membershipManageable?: boolean;
  }[]
> {
  requireDatabase();
  const database = getDatabase();
  const [walletRows, membershipRows] = await Promise.all([
    database
      .select({
        wallet: organizationWallets,
        organizationSlug: organizations.slug,
        organizationName: organizations.name,
      })
      .from(organizationWallets)
      .innerJoin(
        organizations,
        eq(organizationWallets.organizationId, organizations.id),
      )
      .where(eq(organizationWallets.personId, personId))
      .orderBy(asc(organizations.name)),
    database
      .select({
        membership: memberships,
        tier: membershipTiers,
        organizationId: organizations.id,
        organizationSlug: organizations.slug,
        organizationName: organizations.name,
      })
      .from(memberships)
      .innerJoin(membershipTiers, eq(memberships.tierId, membershipTiers.id))
      .innerJoin(
        organizations,
        eq(membershipTiers.organizationId, organizations.id),
      )
      .where(eq(memberships.personId, personId))
      .orderBy(desc(memberships.updatedAt)),
  ]);
  if (walletRows.length === 0 && membershipRows.length === 0) return [];
  const grants =
    walletRows.length === 0
      ? []
      : await database
          .select()
          .from(organizationCreditGrants)
          .where(
            and(
              inArray(
                organizationCreditGrants.organizationWalletId,
                walletRows.map((row) => row.wallet.id),
              ),
              eq(organizationCreditGrants.status, "active"),
              gt(organizationCreditGrants.remainingCredits, 0),
            ),
          )
          .orderBy(
            asc(organizationCreditGrants.expiresAt),
            asc(organizationCreditGrants.createdAt),
          );
  const summaries = new Map<
    string,
    {
      organizationId: string;
      organizationSlug: string;
      organizationName: string;
      credits: number;
      status: "active" | "frozen" | "closed";
      nextExpirationAt?: string;
      nextExpiringCredits: number;
      membershipName?: string;
      membershipStatus?: string;
      membershipId?: string;
      membershipInterval?: "month" | "year";
      membershipPriceMinor?: number;
      membershipCurrency?: CurrencyCode;
      membershipCurrentPeriodEndsAt?: string;
      membershipCancelAtPeriodEnd?: boolean;
      membershipTrialEndsAt?: string;
      membershipInitialTermEndsAt?: string;
      membershipCancellationEffectiveAt?: string;
      membershipPolicy?: MembershipSubscriptionPolicy;
      membershipManageable?: boolean;
    }
  >();
  for (const row of walletRows) {
    const expiring = grants.filter(
      (grant) =>
        grant.organizationWalletId === row.wallet.id &&
        grant.expiresAt &&
        grant.expiresAt > now,
    );
    const nextExpiration = expiring[0]?.expiresAt;
    summaries.set(row.wallet.organizationId, {
      organizationId: row.wallet.organizationId,
      organizationSlug: row.organizationSlug,
      organizationName: row.organizationName,
      credits: row.wallet.cachedAvailableCredits,
      status:
        row.wallet.status === "frozen" || row.wallet.status === "closed"
          ? row.wallet.status
          : "active",
      nextExpirationAt: nextExpiration?.toISOString(),
      nextExpiringCredits: nextExpiration
        ? expiring
            .filter(
              (grant) =>
                grant.expiresAt?.getTime() === nextExpiration.getTime(),
            )
            .reduce((total, grant) => total + grant.remainingCredits, 0)
        : 0,
    });
  }
  for (const row of membershipRows) {
    const current = summaries.get(row.organizationId);
    if (current?.membershipStatus) continue;
    summaries.set(row.organizationId, {
      organizationId: row.organizationId,
      organizationSlug: row.organizationSlug,
      organizationName: row.organizationName,
      credits: current?.credits ?? 0,
      status: current?.status ?? "active",
      nextExpirationAt: current?.nextExpirationAt,
      nextExpiringCredits: current?.nextExpiringCredits ?? 0,
      membershipName: row.tier.name,
      membershipStatus: row.membership.status,
      membershipId: row.membership.id,
      membershipInterval: row.tier.interval === "year" ? "year" : "month",
      membershipPriceMinor: row.tier.priceMinor,
      membershipCurrency: playerMembershipCurrency(row.tier.currency),
      membershipCurrentPeriodEndsAt:
        row.membership.currentPeriodEndsAt?.toISOString(),
      membershipCancelAtPeriodEnd: row.membership.cancelAtPeriodEnd,
      membershipTrialEndsAt: row.membership.trialEndsAt?.toISOString(),
      membershipInitialTermEndsAt:
        row.membership.initialTermEndsAt?.toISOString(),
      membershipCancellationEffectiveAt:
        row.membership.cancellationEffectiveAt?.toISOString(),
      membershipPolicy:
        (row.membership.subscriptionPolicySnapshot as
          MembershipSubscriptionPolicy | undefined) ?? undefined,
      membershipManageable:
        Boolean(row.membership.stripeSubscriptionId) &&
        ["active", "trialing", "past_due", "unpaid", "incomplete"].includes(
          row.membership.status,
        ),
    });
  }
  return [...summaries.values()].toSorted((left, right) =>
    left.organizationName.localeCompare(right.organizationName),
  );
}

export interface CreateCatalogItemInput {
  readonly actor: ApiActor;
  readonly type: CatalogItemType;
  readonly subtype: CatalogItemSubtype;
  readonly title: string;
  readonly shortSummary?: string;
  readonly description?: string;
  readonly visibility: "public" | "members" | "private";
  readonly taxable: boolean;
  readonly stripeTaxCode?: string;
  readonly allowCard: boolean;
  readonly allowCash: boolean;
  readonly allowCredits: boolean;
  readonly membershipRequired: boolean;
  readonly priceMinor?: number;
  readonly memberPriceMinor?: number;
  readonly nonMemberPriceMinor?: number;
  readonly annualPriceMinor?: number;
  readonly annualMemberPriceMinor?: number;
  readonly annualNonMemberPriceMinor?: number;
  readonly creditCost?: number;
  readonly recurringInterval?: "week" | "month" | "year";
  readonly recurringIntervalCount?: number;
  readonly options: readonly {
    readonly name: string;
    readonly values: readonly string[];
  }[];
  /** Combinations priced differently from `priceMinor` ("U18: $3,450"). */
  readonly variantPrices?: readonly VariantPriceInput[];
  readonly media: readonly {
    readonly kind: "image" | "video";
    readonly url: string;
    readonly posterUrl?: string;
    readonly alt?: string;
    readonly variantIndex?: number;
  }[];
  readonly initialInventory?: {
    readonly variantIndex: number;
    readonly inventoryLocationId?: string;
    readonly locationName?: string;
    readonly purpose: "sale" | "rental" | "coach-use" | "operations";
    readonly trackingMode: "quantity" | "serialized";
    readonly quantity: number;
    readonly unitCostMinor?: number;
    readonly totalCostMinor?: number;
    readonly acquiredAt?: string;
    readonly vendorName?: string;
    readonly receiptUrl?: string;
  };
  readonly configuration: Readonly<Record<string, unknown>>;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}

export async function createCatalogItem(
  input: CreateCatalogItemInput,
): Promise<OperatorMutationResult> {
  requireDatabase();
  const organizationId = requireOrganization(input.actor);
  const database = getDatabase();
  const organization = await database.query.organizations.findFirst({
    where: eq(organizations.id, organizationId),
  });
  if (!organization) throw new Error("Organization was not found.");
  if (
    (input.membershipRequired || input.visibility === "members") &&
    !(input.type === "plan" && input.subtype === "membership")
  ) {
    await requireActiveMembershipOffer(organizationId);
  }
  if (
    input.type === "good" &&
    !input.media.some((media) => media.kind === "image")
  ) {
    throw new Error("Add at least one image before saving a good.");
  }
  const isInventoryOnlyGood =
    input.type === "good" &&
    input.configuration.inventoryTracked === true &&
    input.configuration.saleEnabled === false;
  if (
    !isInventoryOnlyGood &&
    !input.allowCard &&
    !input.allowCash &&
    !input.allowCredits
  ) {
    throw new Error("Choose at least one way customers can pay.");
  }
  if (
    !isInventoryOnlyGood &&
    (input.allowCard || input.allowCash) &&
    input.priceMinor === undefined &&
    input.memberPriceMinor === undefined &&
    input.nonMemberPriceMinor === undefined
  ) {
    throw new Error("Add a cash price when card or cash payment is enabled.");
  }
  if (input.allowCredits && (!input.creditCost || input.creditCost <= 0)) {
    throw new Error("Add a positive credit cost when credits are enabled.");
  }
  if (
    input.type === "plan" &&
    input.subtype === "credit-pack" &&
    input.allowCredits
  ) {
    throw new Error("A credit pack cannot be purchased with credits.");
  }
  if (
    input.type === "plan" &&
    input.subtype === "membership" &&
    input.allowCard &&
    input.recurringInterval !== "month" &&
    input.recurringInterval !== "year"
  ) {
    throw new Error("Membership card billing must recur monthly or annually.");
  }
  const hasAnnualCheckoutOption =
    input.annualPriceMinor !== undefined ||
    input.annualMemberPriceMinor !== undefined ||
    input.annualNonMemberPriceMinor !== undefined;
  if (
    hasAnnualCheckoutOption &&
    (input.type !== "plan" ||
      input.subtype !== "membership" ||
      input.recurringInterval !== "month")
  ) {
    throw new Error(
      "An additional annual checkout option is only available on monthly memberships.",
    );
  }
  if (
    (input.annualMemberPriceMinor === undefined) !==
    (input.annualNonMemberPriceMinor === undefined)
  ) {
    throw new Error(
      "Add both the member and non-member annual price, or use one annual price for everyone.",
    );
  }
  if (
    hasAnnualCheckoutOption &&
    input.annualPriceMinor === undefined &&
    input.annualMemberPriceMinor === undefined
  ) {
    throw new Error("Add a valid annual membership price.");
  }
  if (
    (input.type === "event" || input.type === "service") &&
    input.configuration.deliveryMode === "venue"
  ) {
    const configuredVenueId =
      typeof input.configuration.venueId === "string"
        ? input.configuration.venueId
        : undefined;
    const venue = configuredVenueId
      ? await database.query.venues.findFirst({
          where: and(
            eq(venues.id, configuredVenueId),
            eq(venues.organizationId, organizationId),
          ),
        })
      : undefined;
    if (!venue) {
      throw new Error(
        "Choose an organization venue for this in-person offering.",
      );
    }
  }
  const creditsGranted =
    input.type === "plan" && input.subtype === "credit-pack"
      ? Number(input.configuration.creditsGranted)
      : undefined;
  if (
    input.type === "plan" &&
    input.subtype === "credit-pack" &&
    (!Number.isSafeInteger(creditsGranted) || (creditsGranted ?? 0) <= 0)
  ) {
    throw new Error("A credit pack must grant a positive number of credits.");
  }
  const membershipConfiguration =
    input.type === "plan" &&
    input.subtype === "membership" &&
    input.configuration.membership &&
    typeof input.configuration.membership === "object" &&
    !Array.isArray(input.configuration.membership)
      ? (input.configuration.membership as Readonly<Record<string, unknown>>)
      : undefined;
  const membershipCredits = Number(
    membershipConfiguration?.includedCreditsPerCycle ?? 0,
  );
  const membershipBookingLimit = Number(
    membershipConfiguration?.bookingLimitPerCycle ?? 0,
  );
  const subscriptionPolicy = membershipConfiguration
    ? membershipSubscriptionPolicy(input.configuration)
    : undefined;
  if (
    subscriptionPolicy &&
    (input.recurringInterval === "month" || input.recurringInterval === "year")
  ) {
    validateMembershipSubscriptionPolicy({
      policy: subscriptionPolicy,
      billingInterval: input.recurringInterval,
      billingIntervalCount: input.recurringIntervalCount,
    });
  }
  const configuredIncludedItemIds = Array.isArray(
    membershipConfiguration?.includedCatalogItemIds,
  )
    ? membershipConfiguration.includedCatalogItemIds.filter(
        (value): value is string => typeof value === "string",
      )
    : [];
  const configuredWaiverDocumentIds = Array.isArray(
    membershipConfiguration?.waiverDocumentIds,
  )
    ? [
        ...new Set(
          membershipConfiguration.waiverDocumentIds.filter(
            (value): value is string => typeof value === "string",
          ),
        ),
      ]
    : [];
  if (
    membershipConfiguration &&
    (!Number.isSafeInteger(membershipCredits) ||
      membershipCredits < 0 ||
      !Number.isSafeInteger(membershipBookingLimit) ||
      membershipBookingLimit < 0)
  ) {
    throw new Error(
      "Membership credits and booking limits must be whole non-negative numbers.",
    );
  }
  if (configuredIncludedItemIds.length > 100) {
    throw new Error("A membership can include up to 100 offers.");
  }
  if (configuredIncludedItemIds.length > 0) {
    const includedItems = await database
      .select({ id: catalogItems.id })
      .from(catalogItems)
      .where(
        and(
          eq(catalogItems.organizationId, organizationId),
          inArray(catalogItems.id, configuredIncludedItemIds),
          inArray(catalogItems.type, ["event", "service"]),
        ),
      );
    if (includedItems.length !== new Set(configuredIncludedItemIds).size) {
      throw new Error(
        "Every included membership offer must be an event or service from this organization.",
      );
    }
  }
  if (configuredWaiverDocumentIds.length > 20) {
    throw new Error("A membership can require up to 20 waiver documents.");
  }
  if (configuredWaiverDocumentIds.length > 0) {
    const waiverRows = await database
      .select({ id: waiverDocuments.id })
      .from(waiverDocuments)
      .where(
        and(
          eq(waiverDocuments.organizationId, organizationId),
          eq(waiverDocuments.status, "active"),
          inArray(waiverDocuments.id, configuredWaiverDocumentIds),
        ),
      );
    if (waiverRows.length !== configuredWaiverDocumentIds.length) {
      throw new Error(
        "Every required membership waiver must be an active waiver from this organization.",
      );
    }
  }
  const bundleConfiguration =
    input.type === "plan" &&
    input.subtype === "bundle" &&
    input.configuration.bundle &&
    typeof input.configuration.bundle === "object" &&
    !Array.isArray(input.configuration.bundle)
      ? (input.configuration.bundle as Readonly<Record<string, unknown>>)
      : undefined;
  const bundleIncludedItemIds = Array.isArray(
    bundleConfiguration?.includedCatalogItemIds,
  )
    ? [
        ...new Set(
          bundleConfiguration.includedCatalogItemIds.filter(
            (value): value is string => typeof value === "string",
          ),
        ),
      ]
    : [];
  if (
    input.type === "plan" &&
    input.subtype === "bundle" &&
    (bundleIncludedItemIds.length === 1 || bundleIncludedItemIds.length > 50)
  ) {
    throw new Error(
      "A bundle can begin as an empty draft; once configured it needs between 2 and 50 offers.",
    );
  }
  if (bundleIncludedItemIds.length > 0) {
    const includedItems = await database
      .select({ id: catalogItems.id })
      .from(catalogItems)
      .where(
        and(
          eq(catalogItems.organizationId, organizationId),
          inArray(catalogItems.id, bundleIncludedItemIds),
          inArray(catalogItems.type, ["event", "service", "good"]),
        ),
      );
    if (includedItems.length !== bundleIncludedItemIds.length) {
      throw new Error(
        "Every bundle item must be an existing event, service, or good from this organization.",
      );
    }
  }
  let normalizedConfiguration: Readonly<Record<string, unknown>> =
    input.configuration;
  if (input.type === "event" || input.type === "service") {
    // "Every coach" means the club's coaches; a chosen list may also name a
    // Director or Manager who runs this lesson.
    const coachingStaff = await loadCoachingStaff(organizationId);
    const eligibleCoachIds = coachingStaff
      .filter((member) => member.coaches)
      .map((member) => member.personId);
    const selectableCoachIds = coachingStaff.map((member) => member.personId);
    const requestedMode =
      input.configuration.coachAssignmentMode === "selected"
        ? "selected"
        : "all";
    const requestedCoachIds = Array.isArray(input.configuration.coachPersonIds)
      ? [
          ...new Set(
            input.configuration.coachPersonIds.filter(
              (value): value is string => typeof value === "string",
            ),
          ),
        ]
      : [];
    const coachPersonIds =
      requestedMode === "selected" ? requestedCoachIds : eligibleCoachIds;
    if (
      coachPersonIds.some((personId) => !selectableCoachIds.includes(personId))
    ) {
      throw new Error(
        "Every selected coach must be an active coach, director or manager in this organization.",
      );
    }
    if (requestedMode === "selected" && coachPersonIds.length === 0) {
      throw new Error("Select at least one coach for this offering.");
    }
    const requestedRequiredCoachCount = Number(
      input.configuration.requiredCoachCount ?? 1,
    );
    if (
      !Number.isSafeInteger(requestedRequiredCoachCount) ||
      requestedRequiredCoachCount < 1
    ) {
      throw new Error(
        "The required coach count must be a positive whole number.",
      );
    }
    if (
      coachPersonIds.length > 0 &&
      requestedRequiredCoachCount > coachPersonIds.length
    ) {
      throw new Error(
        "The required coach count cannot exceed the number of assigned coaches.",
      );
    }
    normalizedConfiguration = {
      ...input.configuration,
      coachAssignmentMode: requestedMode,
      coachPersonIds,
      requiredCoachCount: requestedRequiredCoachCount,
      customerCoachSelection:
        input.configuration.customerCoachSelection !== false,
    };
  }
  if (input.type === "service") {
    const schedule = validateSessionScheduleConfiguration(
      normalizedConfiguration.sessionSchedule,
    );
    if (normalizedConfiguration.deliveryMode === "online") {
      virtualDeliveryConfigurationSchema.parse(
        normalizedConfiguration.virtualDelivery,
      );
    }
    normalizedConfiguration = {
      ...normalizedConfiguration,
      sessionSchedule: schedule,
      virtualDelivery:
        normalizedConfiguration.deliveryMode === "online"
          ? normalizedConfiguration.virtualDelivery
          : undefined,
    };
  }
  if (membershipConfiguration) {
    normalizedConfiguration = {
      ...normalizedConfiguration,
      membership: {
        ...membershipConfiguration,
        subscriptionPolicy,
        includedCatalogItemIds: [...new Set(configuredIncludedItemIds)],
        waiverDocumentIds: configuredWaiverDocumentIds,
      },
    };
  }
  normalizedConfiguration = normalizeParticipationConfiguration({
    type: input.type,
    configuration: normalizedConfiguration,
    allowCredits: input.allowCredits,
    creditCost: input.creditCost,
    now: input.now,
  });
  const coordinates = catalogVariantMatrix(input.options);
  const variantAmounts = optionPrices(input, coordinates);
  const itemId = crypto.randomUUID();
  const slug = await uniqueCatalogSlug(organizationId, input.title);
  const skus = assignVariantSkus(
    skuPrefix(slug),
    coordinates.map(() => ({})),
    [],
  );
  const variantValues = coordinates.map((optionCoordinates, index) => ({
    id: crypto.randomUUID(),
    organizationId,
    catalogItemId: itemId,
    sku: input.type === "good" ? skus[index] : undefined,
    title: variantTitle(input.title.trim(), optionCoordinates),
    optionCoordinates,
    status: "active" as const,
  }));
  const mediaValues = input.media.map((media, sortOrder) => {
    const variant =
      media.variantIndex === undefined
        ? undefined
        : variantValues[media.variantIndex];
    if (media.variantIndex !== undefined && !variant) {
      throw new Error("Product media points to a variant that does not exist.");
    }
    return {
      id: crypto.randomUUID(),
      organizationId,
      catalogItemId: itemId,
      catalogVariantId: variant?.id,
      kind: media.kind,
      url: media.url.trim(),
      posterUrl: media.posterUrl?.trim() || undefined,
      alt: media.alt?.trim() || input.title.trim(),
      sortOrder,
    };
  });
  let initialInventoryLocationId: string | undefined;
  let initialInventoryLocationValues:
    | {
        readonly id: string;
        readonly organizationId: string;
        readonly name: string;
        readonly kind: "warehouse";
      }
    | undefined;
  if (input.initialInventory) {
    if (input.type !== "good") {
      throw new Error("Only goods can receive inventory during creation.");
    }
    if (!variantValues[input.initialInventory.variantIndex]) {
      throw new Error(
        "Choose a valid variant for the first inventory receipt.",
      );
    }
    if (input.initialInventory.trackingMode !== "quantity") {
      throw new Error(
        "Serialized assets must be received one at a time from inventory intake.",
      );
    }
    if (input.initialInventory.inventoryLocationId) {
      const location = await database.query.inventoryLocations.findFirst({
        where: and(
          eq(inventoryLocations.id, input.initialInventory.inventoryLocationId),
          eq(inventoryLocations.organizationId, organizationId),
        ),
      });
      if (!location) throw new Error("Inventory location was not found.");
      initialInventoryLocationId = location.id;
    } else {
      const locationName =
        input.initialInventory.locationName?.trim() || "Main inventory";
      const existing = await database.query.inventoryLocations.findFirst({
        where: and(
          eq(inventoryLocations.organizationId, organizationId),
          eq(inventoryLocations.name, locationName),
        ),
      });
      initialInventoryLocationId = existing?.id ?? crypto.randomUUID();
      if (!existing) {
        initialInventoryLocationValues = {
          id: initialInventoryLocationId,
          organizationId,
          name: locationName,
          kind: "warehouse",
        };
      }
    }
  }
  const initialInventoryStockId = input.initialInventory
    ? crypto.randomUUID()
    : undefined;
  const initialInventoryUnitCostMinor = input.initialInventory
    ? input.initialInventory.totalCostMinor !== undefined
      ? Math.round(
          input.initialInventory.totalCostMinor /
            input.initialInventory.quantity,
        )
      : input.initialInventory.unitCostMinor
    : undefined;
  const prices: {
    id: string;
    organizationId: string;
    catalogItemId: string;
    catalogVariantId: string;
    audience: "everyone" | "member" | "non-member";
    paymentKind: CatalogPaymentKind;
    amountMinor?: number;
    currency?: string;
    creditAmount?: number;
    recurringInterval?: "week" | "month" | "year";
    recurringIntervalCount?: number;
  }[] = [];
  const monetaryPaymentKinds = (
    [
      input.allowCard ? "card" : undefined,
      input.allowCash ? "cash" : undefined,
    ] as const
  ).filter((value): value is "card" | "cash" => Boolean(value));
  const addMonetaryPrices = (inputPrice: {
    readonly variantId: string;
    readonly priceMinor?: number;
    readonly memberPriceMinor?: number;
    readonly nonMemberPriceMinor?: number;
    readonly recurringInterval?: "week" | "month" | "year";
    readonly recurringIntervalCount?: number;
  }) => {
    for (const paymentKind of monetaryPaymentKinds) {
      if (
        inputPrice.memberPriceMinor !== undefined ||
        inputPrice.nonMemberPriceMinor !== undefined
      ) {
        prices.push({
          id: crypto.randomUUID(),
          organizationId,
          catalogItemId: itemId,
          catalogVariantId: inputPrice.variantId,
          audience: "member",
          paymentKind,
          amountMinor:
            inputPrice.memberPriceMinor ?? inputPrice.priceMinor ?? 0,
          currency: organization.currency,
          recurringInterval: inputPrice.recurringInterval,
          recurringIntervalCount: inputPrice.recurringIntervalCount,
        });
        prices.push({
          id: crypto.randomUUID(),
          organizationId,
          catalogItemId: itemId,
          catalogVariantId: inputPrice.variantId,
          audience: "non-member",
          paymentKind,
          amountMinor:
            inputPrice.nonMemberPriceMinor ?? inputPrice.priceMinor ?? 0,
          currency: organization.currency,
          recurringInterval: inputPrice.recurringInterval,
          recurringIntervalCount: inputPrice.recurringIntervalCount,
        });
      } else {
        prices.push({
          id: crypto.randomUUID(),
          organizationId,
          catalogItemId: itemId,
          catalogVariantId: inputPrice.variantId,
          audience: "everyone",
          paymentKind,
          amountMinor: inputPrice.priceMinor ?? 0,
          currency: organization.currency,
          recurringInterval: inputPrice.recurringInterval,
          recurringIntervalCount: inputPrice.recurringIntervalCount,
        });
      }
    }
  };
  for (const [index, variant] of variantValues.entries()) {
    addMonetaryPrices({
      variantId: variant.id,
      priceMinor: variantAmounts[index],
      memberPriceMinor: input.memberPriceMinor,
      nonMemberPriceMinor: input.nonMemberPriceMinor,
      recurringInterval: input.recurringInterval,
      recurringIntervalCount: input.recurringIntervalCount,
    });
    if (hasAnnualCheckoutOption) {
      addMonetaryPrices({
        variantId: variant.id,
        priceMinor: input.annualPriceMinor,
        memberPriceMinor: input.annualMemberPriceMinor,
        nonMemberPriceMinor: input.annualNonMemberPriceMinor,
        recurringInterval: "year",
        recurringIntervalCount: 1,
      });
    }
    if (input.allowCredits && input.creditCost) {
      prices.push({
        id: crypto.randomUUID(),
        organizationId,
        catalogItemId: itemId,
        catalogVariantId: variant.id,
        audience: "everyone",
        paymentKind: "credit",
        creditAmount: input.creditCost,
      });
    }
  }
  const optionValues = normalizeCatalogOptions(input.options).map(
    (option, sortOrder) => ({
      id: crypto.randomUUID(),
      organizationId,
      catalogItemId: itemId,
      code: option.code,
      name: option.name,
      values: option.values,
      sortOrder,
    }),
  );
  // A draft may save with no sessions: its dates are the template's until the
  // club sets them. Going on sale is what needs a session its coaches can run
  // (assertSessionsFitCoaches).
  const sessionOccurrenceValues =
    input.type === "service"
      ? await sessionRowsFor({
          organizationId,
          timezone: organization.timezone,
          catalogItemId: itemId,
          configuration: normalizedConfiguration,
          now: input.now,
        })
      : [];
  const membershipEntitlementValues =
    input.type === "plan" && input.subtype === "membership"
      ? [
          ...(membershipCredits > 0
            ? [
                {
                  id: crypto.randomUUID(),
                  organizationId,
                  planCatalogItemId: itemId,
                  kind: "credit-grant",
                  quantity: membershipCredits,
                  configuration: {
                    cadence: "membership-billing-cycle",
                    unitKind: "organization-credit",
                  },
                },
              ]
            : []),
          ...(membershipBookingLimit > 0
            ? [
                {
                  id: crypto.randomUUID(),
                  organizationId,
                  planCatalogItemId: itemId,
                  kind: "membership-access",
                  quantity: membershipBookingLimit,
                  configuration: {
                    cadence: "membership-billing-cycle",
                    scope: "included-items",
                  },
                },
              ]
            : []),
          ...configuredIncludedItemIds.map((targetCatalogItemId) => ({
            id: crypto.randomUUID(),
            organizationId,
            planCatalogItemId: itemId,
            kind: "included-item",
            targetCatalogItemId,
            configuration: {
              cadence: "membership-billing-cycle",
            },
          })),
        ]
      : [];
  const bundleEntitlementValues =
    input.type === "plan" && input.subtype === "bundle"
      ? bundleIncludedItemIds.map((targetCatalogItemId) => ({
          id: crypto.randomUUID(),
          organizationId,
          planCatalogItemId: itemId,
          kind: "included-item",
          targetCatalogItemId,
          quantity: 1,
          configuration: {
            cadence: "once",
            fulfillment: "staff-reviewed-early-access",
          },
        }))
      : [];
  const planEntitlementValues = [
    ...membershipEntitlementValues,
    ...bundleEntitlementValues,
  ];
  const values = {
    type: input.type,
    subtype: input.subtype,
    slug,
    title: input.title.trim(),
    shortSummary: input.shortSummary?.trim() || undefined,
    description: input.description?.trim() || undefined,
    visibility: input.visibility,
    taxable: input.taxable,
    stripeTaxCode: resolveCatalogTaxCode({
      type: input.type,
      subtype: input.subtype,
      taxable: input.taxable,
      explicitTaxCode: input.stripeTaxCode,
    }),
    allowCard: input.allowCard,
    allowCash: input.allowCash,
    allowCredits: input.allowCredits,
    membershipRequired: input.membershipRequired,
    defaultFulfillment: defaultFulfillment(input.type, input.subtype),
    configuration: normalizedConfiguration,
  };
  const versionId = crypto.randomUUID();
  const versionSnapshot = {
    item: values,
    options: optionValues.map(({ code, name, values: optionValues }) => ({
      code,
      name,
      values: optionValues,
    })),
    variants: variantValues.map(
      ({ id, sku, title, optionCoordinates, status }) => ({
        id,
        sku,
        title,
        optionCoordinates,
        status,
      }),
    ),
    prices: prices.map(
      ({
        catalogVariantId,
        audience,
        paymentKind,
        amountMinor,
        currency,
        creditAmount,
        recurringInterval,
        recurringIntervalCount,
      }) => ({
        catalogVariantId,
        audience,
        paymentKind,
        amountMinor,
        currency,
        creditAmount,
        recurringInterval,
        recurringIntervalCount,
      }),
    ),
    media: mediaValues.map(
      ({ kind, url, posterUrl, alt, sortOrder, catalogVariantId }) => ({
        kind,
        url,
        posterUrl,
        alt,
        sortOrder,
        catalogVariantId,
      }),
    ),
    entitlements: planEntitlementValues,
  };
  await database.batch([
    database.insert(catalogItems).values({
      id: itemId,
      organizationId,
      ...values,
      createdByPersonId: input.actor.personId,
      status: "draft",
      currentVersionId: versionId,
    }),
    optionValues.length > 0
      ? database.insert(catalogOptions).values(optionValues)
      : database
          .update(catalogItems)
          .set({ updatedAt: input.now })
          .where(sql`false`),
    database.insert(catalogVariants).values(variantValues),
    prices.length > 0
      ? database.insert(catalogPrices).values(prices)
      : database
          .update(catalogItems)
          .set({ updatedAt: input.now })
          .where(sql`false`),
    mediaValues.length > 0
      ? database.insert(catalogMedia).values(mediaValues)
      : database
          .update(catalogItems)
          .set({ updatedAt: input.now })
          .where(sql`false`),
    sessionOccurrenceValues.length > 0
      ? database
          .insert(catalogSessionOccurrences)
          .values(sessionOccurrenceValues)
      : database
          .update(catalogItems)
          .set({ updatedAt: input.now })
          .where(sql`false`),
    creditsGranted
      ? database.insert(catalogEntitlements).values({
          id: crypto.randomUUID(),
          organizationId,
          planCatalogItemId: itemId,
          kind: "credit-grant",
          quantity: creditsGranted,
          configuration: {
            unitKind: "organization-credit",
            organizationId,
          },
        })
      : database
          .update(catalogItems)
          .set({ updatedAt: input.now })
          .where(sql`false`),
    planEntitlementValues.length > 0
      ? database.insert(catalogEntitlements).values(planEntitlementValues)
      : database
          .update(catalogItems)
          .set({ updatedAt: input.now })
          .where(sql`false`),
    initialInventoryLocationValues
      ? database
          .insert(inventoryLocations)
          .values(initialInventoryLocationValues)
      : database
          .update(catalogItems)
          .set({ updatedAt: input.now })
          .where(sql`false`),
    input.initialInventory &&
    initialInventoryStockId &&
    initialInventoryLocationId
      ? database.insert(inventoryStockItems).values({
          id: initialInventoryStockId,
          organizationId,
          catalogVariantId:
            variantValues[input.initialInventory.variantIndex]!.id,
          inventoryLocationId: initialInventoryLocationId,
          purpose: input.initialInventory.purpose,
          trackingMode: input.initialInventory.trackingMode,
          quantityOnHand: input.initialInventory.quantity,
          quantityReserved: 0,
          reorderPoint: 0,
          condition: "new",
          unitCostMinor: initialInventoryUnitCostMinor,
          currency:
            initialInventoryUnitCostMinor === undefined
              ? undefined
              : organization.currency,
          acquiredAt: input.initialInventory.acquiredAt,
          vendorName: input.initialInventory.vendorName?.trim() || undefined,
          receiptUrl: input.initialInventory.receiptUrl?.trim() || undefined,
        })
      : database
          .update(catalogItems)
          .set({ updatedAt: input.now })
          .where(sql`false`),
    input.initialInventory && initialInventoryStockId
      ? database.insert(inventoryMovements).values({
          id: crypto.randomUUID(),
          organizationId,
          inventoryStockItemId: initialInventoryStockId,
          kind: "receive",
          quantityDelta: input.initialInventory.quantity,
          unitCostMinor: initialInventoryUnitCostMinor,
          totalCostMinor:
            input.initialInventory.totalCostMinor ??
            (initialInventoryUnitCostMinor === undefined
              ? undefined
              : initialInventoryUnitCostMinor *
                input.initialInventory.quantity),
          currency:
            initialInventoryUnitCostMinor === undefined
              ? undefined
              : organization.currency,
          sourceType: "product-creation",
          sourceId: itemId,
          idempotencyKey: `${input.requestId}:initial-receipt`,
          actorPersonId: input.actor.personId,
          reason: "Initial inventory receipt recorded during product creation.",
          occurredAt: input.now,
        })
      : database
          .update(catalogItems)
          .set({ updatedAt: input.now })
          .where(sql`false`),
    database.insert(catalogItemVersions).values({
      id: versionId,
      organizationId,
      catalogItemId: itemId,
      version: 1,
      snapshot: versionSnapshot,
      createdByPersonId: input.actor.personId,
      createdAt: input.now,
    }),
    database.insert(auditLog).values({
      organizationId,
      actorPersonId: input.actor.personId,
      actorType: "person",
      action: "catalog.item_created",
      entityType: "catalog-item",
      entityId: itemId,
      afterHash: stableHash({
        ...values,
        options: optionValues,
        variants: variantValues,
        prices,
        media: mediaValues,
        initialInventory: input.initialInventory,
      }),
      reason: "Operator created a private catalog draft.",
      traceId: input.requestId,
      ipAddress: input.ipAddress,
      createdAt: input.now,
    }),
  ]);
  return { id: itemId, entity: "catalog-item", status: "draft" };
}

/**
 * Replaces the sellable projection of an offer while preserving every prior
 * checkout reference. Existing variants are reused where their option
 * coordinates match so inventory remains connected; retired variants and
 * prices are archived instead of deleted.
 */
/**
 * Saves a new version of an offer. A draft stays a draft. A live offer stays
 * on sale when the edit meets the publishing rules, and is refused (nothing
 * changes) when it does not, so an edit never takes an offer off sale by
 * itself. `asDraft` is for restoring an old version, which is a draft by
 * design.
 */
export async function replaceCatalogItem(
  input: CreateCatalogItemInput & {
    readonly catalogItemId: string;
    readonly asDraft?: boolean;
  },
): Promise<OperatorMutationResult> {
  requireDatabase();
  const organizationId = requireOrganization(input.actor);
  const database = getDatabase();
  const [organization, item, existingVariants, versions] = await Promise.all([
    database.query.organizations.findFirst({
      where: eq(organizations.id, organizationId),
    }),
    database.query.catalogItems.findFirst({
      where: and(
        eq(catalogItems.id, input.catalogItemId),
        eq(catalogItems.organizationId, organizationId),
      ),
    }),
    database
      .select()
      .from(catalogVariants)
      .where(
        and(
          eq(catalogVariants.catalogItemId, input.catalogItemId),
          eq(catalogVariants.organizationId, organizationId),
        ),
      ),
    database
      .select({ version: catalogItemVersions.version })
      .from(catalogItemVersions)
      .where(eq(catalogItemVersions.catalogItemId, input.catalogItemId))
      .orderBy(desc(catalogItemVersions.version))
      .limit(1),
  ]);
  if (!organization || !item) {
    throw new Error("Product was not found in this organization.");
  }
  if (item.type !== input.type || item.subtype !== input.subtype) {
    throw new Error("Create a clone to change an offer's family or type.");
  }
  if (input.initialInventory) {
    throw new Error(
      "Receive additional stock from Inventory so its movement history stays append-only.",
    );
  }
  if (
    input.type === "good" &&
    !input.media.some((media) => media.kind === "image")
  ) {
    throw new Error("Add at least one image before saving a good.");
  }
  const inventoryOnlyGood =
    input.type === "good" &&
    input.configuration.inventoryTracked === true &&
    input.configuration.saleEnabled === false;
  if (
    !inventoryOnlyGood &&
    !input.allowCard &&
    !input.allowCash &&
    !input.allowCredits
  ) {
    throw new Error("Choose at least one way customers can pay.");
  }
  if (
    !inventoryOnlyGood &&
    (input.allowCard || input.allowCash) &&
    input.priceMinor === undefined
  ) {
    throw new Error("Add a cash price when card or cash payment is enabled.");
  }
  if (input.allowCredits && (!input.creditCost || input.creditCost <= 0)) {
    throw new Error("Add a positive credit cost when credits are enabled.");
  }

  const hasAnnualCheckoutOption =
    input.annualPriceMinor !== undefined ||
    input.annualMemberPriceMinor !== undefined ||
    input.annualNonMemberPriceMinor !== undefined;
  if (
    hasAnnualCheckoutOption &&
    (input.type !== "plan" ||
      input.subtype !== "membership" ||
      input.recurringInterval !== "month")
  ) {
    throw new Error(
      "An annual prepay option requires a monthly membership base price.",
    );
  }

  const coordinates = catalogVariantMatrix(input.options);
  const variantAmounts = optionPrices(input, coordinates);
  const existingByCoordinate = new Map(
    existingVariants.map((variant) => [
      stableHash(variant.optionCoordinates),
      variant,
    ]),
  );
  const keptVariants = coordinates.map((optionCoordinates) =>
    existingByCoordinate.get(stableHash(optionCoordinates)),
  );
  // A kept variant keeps its SKU; a new one never takes a retired one's.
  const skus = assignVariantSkus(
    skuPrefix(item.slug),
    keptVariants.map((variant) => ({ sku: variant?.sku })),
    existingVariants.map((variant) => variant.sku),
  );
  const nextVariants = coordinates.map((optionCoordinates, index) => {
    const existing = keptVariants[index];
    return {
      id: existing?.id ?? crypto.randomUUID(),
      existing: Boolean(existing),
      organizationId,
      catalogItemId: item.id,
      sku: input.type === "good" ? skus[index] : undefined,
      title: variantTitle(input.title.trim(), optionCoordinates),
      optionCoordinates,
      status: "active" as const,
    };
  });
  const variantById = new Map(
    nextVariants.map((variant) => [variant.id, variant]),
  );
  const priceRows = nextVariants.flatMap((variant, index) => {
    const money = (
      [
        input.allowCard ? "card" : undefined,
        input.allowCash ? "cash" : undefined,
      ] as const
    )
      .filter((kind): kind is "card" | "cash" => Boolean(kind))
      .map((paymentKind) => ({
        id: crypto.randomUUID(),
        organizationId,
        catalogItemId: item.id,
        catalogVariantId: variant.id,
        audience: "everyone" as const,
        paymentKind,
        amountMinor: variantAmounts[index] ?? 0,
        currency: organization.currency,
        recurringInterval: input.recurringInterval,
        recurringIntervalCount: input.recurringIntervalCount,
      }));
    const annualMoney = hasAnnualCheckoutOption
      ? (
          [
            input.allowCard ? "card" : undefined,
            input.allowCash ? "cash" : undefined,
          ] as const
        )
          .filter((kind): kind is "card" | "cash" => Boolean(kind))
          .map((paymentKind) => ({
            id: crypto.randomUUID(),
            organizationId,
            catalogItemId: item.id,
            catalogVariantId: variant.id,
            audience: "everyone" as const,
            paymentKind,
            amountMinor: input.annualPriceMinor ?? 0,
            currency: organization.currency,
            recurringInterval: "year" as const,
            recurringIntervalCount: 1,
          }))
      : [];
    return input.allowCredits && input.creditCost
      ? [
          ...money,
          ...annualMoney,
          {
            id: crypto.randomUUID(),
            organizationId,
            catalogItemId: item.id,
            catalogVariantId: variant.id,
            audience: "everyone" as const,
            paymentKind: "credit" as const,
            creditAmount: input.creditCost,
          },
        ]
      : [...money, ...annualMoney];
  });
  const optionRows = normalizeCatalogOptions(input.options).map(
    (option, sortOrder) => ({
      id: crypto.randomUUID(),
      organizationId,
      catalogItemId: item.id,
      code: option.code,
      name: option.name,
      values: option.values,
      required: true,
      sortOrder,
    }),
  );
  const staysLive = item.status === "active" && !input.asDraft;
  const mediaRows = input.media.map((media, sortOrder) => {
    const variant =
      media.variantIndex === undefined
        ? undefined
        : nextVariants[media.variantIndex];
    if (media.variantIndex !== undefined && !variant) {
      throw new Error("Product media points to a variant that does not exist.");
    }
    return {
      id: crypto.randomUUID(),
      organizationId,
      catalogItemId: item.id,
      catalogVariantId: variant?.id,
      kind: media.kind,
      url: media.url.trim(),
      posterUrl: media.posterUrl?.trim() || undefined,
      alt: media.alt?.trim() || input.title.trim(),
      sortOrder,
    };
  });
  const values = {
    title: input.title.trim(),
    shortSummary: input.shortSummary?.trim() || undefined,
    description: input.description?.trim() || undefined,
    visibility: input.visibility,
    taxable: input.taxable,
    stripeTaxCode: input.stripeTaxCode?.trim() || undefined,
    allowCard: input.allowCard,
    allowCash: input.allowCash,
    allowCredits: input.allowCredits,
    membershipRequired: input.membershipRequired,
    configuration: normalizeParticipationConfiguration({
      type: input.type,
      configuration: input.configuration,
      allowCredits: input.allowCredits,
      creditCost: input.creditCost,
      previousConfiguration: item.configuration,
      now: input.now,
    }),
    status: staysLive ? ("active" as const) : ("draft" as const),
    updatedAt: input.now,
  };
  if (staysLive) {
    try {
      await assertCatalogItemCanBeOnSale({
        organization,
        itemId: item.id,
        item: { ...values, type: item.type, subtype: item.subtype },
        activeVariantCount: nextVariants.length,
        prices: priceRows,
        cardSetupRequired: !item.allowCard,
      });
      if (
        item.type === "service" &&
        sessionInputsOf(values.configuration) !==
          sessionInputsOf(item.configuration)
      ) {
        await assertSessionsFitCoaches({
          organizationId,
          timezone: organization.timezone,
          configuration: values.configuration,
          now: input.now,
        });
      }
    } catch (error) {
      if (error instanceof CatalogSessionFitError) {
        throw liveChangeRefused(error);
      }
      throw new Error(
        `This product is on sale, so the change was not saved. ${
          error instanceof Error
            ? error.message
            : "It no longer meets the publishing rules."
        }`,
        { cause: error },
      );
    }
  }
  const versionId = crypto.randomUUID();
  const version = (versions[0]?.version ?? 0) + 1;
  const snapshot = {
    item: {
      type: item.type,
      subtype: item.subtype,
      slug: item.slug,
      ...values,
    },
    options: optionRows.map(({ code, name, values: optionValues }) => ({
      code,
      name,
      values: optionValues,
    })),
    variants: nextVariants.map(
      ({ id, sku, title, optionCoordinates, status }) => ({
        id,
        sku,
        title,
        optionCoordinates,
        status,
      }),
    ),
    prices: priceRows,
    media: mediaRows.map(
      ({ kind, url, posterUrl, alt, sortOrder, catalogVariantId }) => ({
        kind,
        url,
        posterUrl,
        alt,
        sortOrder,
        catalogVariantId,
      }),
    ),
  };
  const retiredVariantIds = existingVariants
    .filter((variant) => !variantById.has(variant.id))
    .map((variant) => variant.id);
  await database.batch([
    database
      .update(catalogItems)
      .set({ ...values, currentVersionId: versionId })
      .where(
        and(
          eq(catalogItems.id, item.id),
          eq(catalogItems.organizationId, organizationId),
        ),
      ),
    database
      .delete(catalogOptions)
      .where(eq(catalogOptions.catalogItemId, item.id)),
    database
      .delete(catalogMedia)
      .where(eq(catalogMedia.catalogItemId, item.id)),
    database
      .update(catalogPrices)
      .set({ active: false, updatedAt: input.now })
      .where(
        and(
          eq(catalogPrices.catalogItemId, item.id),
          eq(catalogPrices.organizationId, organizationId),
          eq(catalogPrices.active, true),
        ),
      ),
    ...(retiredVariantIds.length > 0
      ? [
          database
            .update(catalogVariants)
            .set({ status: "archived", updatedAt: input.now })
            .where(inArray(catalogVariants.id, retiredVariantIds)),
        ]
      : []),
    ...nextVariants
      .filter((variant) => variant.existing)
      .map((variant) =>
        database
          .update(catalogVariants)
          .set({
            title: variant.title,
            sku: variant.sku,
            status: "active",
            updatedAt: input.now,
          })
          .where(eq(catalogVariants.id, variant.id)),
      ),
    ...(nextVariants.some((variant) => !variant.existing)
      ? [
          database.insert(catalogVariants).values(
            nextVariants
              .filter((variant) => !variant.existing)
              .map((variant) => ({
                id: variant.id,
                organizationId: variant.organizationId,
                catalogItemId: variant.catalogItemId,
                sku: variant.sku,
                title: variant.title,
                optionCoordinates: variant.optionCoordinates,
                status: variant.status,
              })),
          ),
        ]
      : []),
    optionRows.length > 0
      ? database.insert(catalogOptions).values(optionRows)
      : database
          .update(catalogItems)
          .set({ updatedAt: input.now })
          .where(sql`false`),
    priceRows.length > 0
      ? database.insert(catalogPrices).values(priceRows)
      : database
          .update(catalogItems)
          .set({ updatedAt: input.now })
          .where(sql`false`),
    mediaRows.length > 0
      ? database.insert(catalogMedia).values(mediaRows)
      : database
          .update(catalogItems)
          .set({ updatedAt: input.now })
          .where(sql`false`),
    database.insert(catalogItemVersions).values({
      id: versionId,
      organizationId,
      catalogItemId: item.id,
      version,
      snapshot,
      createdByPersonId: input.actor.personId,
      createdAt: input.now,
    }),
    database.insert(auditLog).values({
      organizationId,
      actorPersonId: input.actor.personId,
      actorType: "person",
      action: "catalog.item_version_created",
      entityType: "catalog-item",
      entityId: item.id,
      beforeHash: stableHash(item),
      afterHash: stableHash(snapshot),
      reason: staysLive
        ? `Operator saved product version ${version}; the product stayed on sale.`
        : `Operator saved product version ${version} as a private draft.`,
      traceId: input.requestId,
      ipAddress: input.ipAddress,
      createdAt: input.now,
    }),
  ]);
  if (staysLive && input.allowCard && clubTakesCards(organization)) {
    // The edit replaced the card prices; give the new ones their payment
    // records so card checkout keeps working.
    const [liveItem, liveVariants, livePrices] = await Promise.all([
      database.query.catalogItems.findFirst({
        where: eq(catalogItems.id, item.id),
      }),
      database
        .select()
        .from(catalogVariants)
        .where(
          and(
            eq(catalogVariants.catalogItemId, item.id),
            eq(catalogVariants.status, "active"),
          ),
        ),
      database
        .select()
        .from(catalogPrices)
        .where(
          and(
            eq(catalogPrices.catalogItemId, item.id),
            eq(catalogPrices.active, true),
          ),
        ),
    ]);
    await ensureCatalogStripeResources({
      organizationId,
      item: liveItem!,
      variants: liveVariants,
      prices: livePrices,
      now: input.now,
    });
  }
  if (sessionsMoved(item, values.configuration)) {
    await syncSessionsToSchedule({
      organizationId,
      timezone: organization.timezone,
      catalogItemId: item.id,
      now: input.now,
    });
  }
  return { id: item.id, entity: "catalog-item", status: values.status };
}

export async function loadCatalogItemVersions(input: {
  readonly actor: ApiActor;
  readonly catalogItemId: string;
}) {
  requireDatabase();
  const organizationId = requireOrganization(input.actor);
  const database = getDatabase();
  const [item, rows] = await Promise.all([
    database.query.catalogItems.findFirst({
      where: and(
        eq(catalogItems.id, input.catalogItemId),
        eq(catalogItems.organizationId, organizationId),
      ),
    }),
    database
      .select()
      .from(catalogItemVersions)
      .where(
        and(
          eq(catalogItemVersions.catalogItemId, input.catalogItemId),
          eq(catalogItemVersions.organizationId, organizationId),
        ),
      )
      .orderBy(desc(catalogItemVersions.version)),
  ]);
  if (!item) throw new Error("Product was not found in this organization.");
  return rows.map((row) => {
    const snapshotItem = row.snapshot.item as
      Record<string, unknown> | undefined;
    return {
      id: row.id,
      version: row.version,
      title:
        typeof snapshotItem?.title === "string"
          ? snapshotItem.title
          : item.title,
      createdAt: row.createdAt.toISOString(),
      current: row.id === item.currentVersionId,
    };
  });
}

/**
 * The prices an old version gave single options. Versions saved before
 * options could have their own prices don't name their variants, and had one
 * price for all of them.
 */
function snapshotVariantPrices(
  snapshot: Record<string, unknown>,
  prices: readonly Record<string, unknown>[],
  basePriceMinor: number | undefined,
): readonly VariantPriceInput[] {
  if (!Array.isArray(snapshot.variants)) return [];
  return snapshot.variants.flatMap((entry) => {
    const variant = entry as {
      readonly id?: unknown;
      readonly status?: unknown;
      readonly optionCoordinates?: OptionCoordinates;
    };
    if (
      typeof variant.id !== "string" ||
      variant.status === "archived" ||
      !variant.optionCoordinates
    )
      return [];
    const price = prices.find(
      (candidate) =>
        candidate.catalogVariantId === variant.id &&
        (candidate.paymentKind === "card" ||
          candidate.paymentKind === "cash") &&
        typeof candidate.amountMinor === "number",
    );
    return price && price.amountMinor !== basePriceMinor
      ? [
          {
            optionCoordinates: variant.optionCoordinates,
            priceMinor: price.amountMinor as number,
          },
        ]
      : [];
  });
}

export async function revertCatalogItemVersion(input: {
  readonly actor: ApiActor;
  readonly catalogItemId: string;
  readonly versionId: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}): Promise<OperatorMutationResult> {
  requireDatabase();
  const organizationId = requireOrganization(input.actor);
  const database = getDatabase();
  const version = await database.query.catalogItemVersions.findFirst({
    where: and(
      eq(catalogItemVersions.id, input.versionId),
      eq(catalogItemVersions.catalogItemId, input.catalogItemId),
      eq(catalogItemVersions.organizationId, organizationId),
    ),
  });
  if (!version) throw new Error("That product version was not found.");
  const snapshot = version.snapshot as Record<string, unknown>;
  const item = snapshot.item as Record<string, unknown> | undefined;
  const options = Array.isArray(snapshot.options)
    ? snapshot.options.map((option) => option as Record<string, unknown>)
    : [];
  const media = Array.isArray(snapshot.media)
    ? snapshot.media.map((entry) => entry as Record<string, unknown>)
    : [];
  // Versions saved from the details editor also hold replaced prices.
  const prices = Array.isArray(snapshot.prices)
    ? snapshot.prices
        .map((entry) => entry as Record<string, unknown>)
        .filter((price) => price.active !== false)
    : [];
  if (
    !item ||
    typeof item.type !== "string" ||
    typeof item.subtype !== "string"
  ) {
    throw new Error("This historical version cannot be restored safely.");
  }
  const cardPrice = prices.find(
    (price) => price.paymentKind === "card" || price.paymentKind === "cash",
  );
  const creditPrice = prices.find((price) => price.paymentKind === "credit");
  const basePriceMinor =
    typeof cardPrice?.amountMinor === "number"
      ? cardPrice.amountMinor
      : undefined;
  return replaceCatalogItem({
    asDraft: true,
    actor: input.actor,
    catalogItemId: input.catalogItemId,
    type: item.type as CatalogItemType,
    subtype: item.subtype,
    title: String(item.title ?? "Untitled product"),
    shortSummary:
      typeof item.shortSummary === "string" ? item.shortSummary : undefined,
    description:
      typeof item.description === "string" ? item.description : undefined,
    visibility:
      item.visibility === "members" || item.visibility === "private"
        ? item.visibility
        : "public",
    taxable: item.taxable === true,
    stripeTaxCode:
      typeof item.stripeTaxCode === "string" ? item.stripeTaxCode : undefined,
    allowCard: item.allowCard === true,
    allowCash: item.allowCash === true,
    allowCredits: item.allowCredits === true,
    membershipRequired: item.membershipRequired === true,
    priceMinor: basePriceMinor,
    variantPrices: snapshotVariantPrices(snapshot, prices, basePriceMinor),
    creditCost:
      typeof creditPrice?.creditAmount === "number"
        ? creditPrice.creditAmount
        : undefined,
    recurringInterval:
      cardPrice?.recurringInterval === "week" ||
      cardPrice?.recurringInterval === "month" ||
      cardPrice?.recurringInterval === "year"
        ? cardPrice.recurringInterval
        : undefined,
    recurringIntervalCount:
      typeof cardPrice?.recurringIntervalCount === "number"
        ? cardPrice.recurringIntervalCount
        : undefined,
    options: options.flatMap((option) =>
      typeof option.name === "string" && Array.isArray(option.values)
        ? [
            {
              name: option.name,
              values: option.values.filter(
                (value): value is string => typeof value === "string",
              ),
            },
          ]
        : [],
    ),
    media: media.flatMap((entry) =>
      (entry.kind === "image" || entry.kind === "video") &&
      typeof entry.url === "string"
        ? [
            {
              kind: entry.kind,
              url: entry.url,
              posterUrl:
                typeof entry.posterUrl === "string"
                  ? entry.posterUrl
                  : undefined,
              alt: typeof entry.alt === "string" ? entry.alt : undefined,
            },
          ]
        : [],
    ),
    configuration:
      item.configuration && typeof item.configuration === "object"
        ? (item.configuration as Record<string, unknown>)
        : {},
    requestId: input.requestId,
    ipAddress: input.ipAddress,
    now: input.now,
  });
}

/** Whether a save changes which sessions a service has, or their places. */
function sessionsMoved(
  item: Pick<typeof catalogItems.$inferSelect, "type" | "configuration">,
  configuration: Readonly<Record<string, unknown>>,
): boolean {
  return (
    item.type === "service" &&
    (sessionInputsOf(configuration) !== sessionInputsOf(item.configuration) ||
      sessionSeatsOf(configuration) !== sessionSeatsOf(item.configuration))
  );
}

export async function updateCatalogItem(input: {
  readonly actor: ApiActor;
  readonly catalogItemId: string;
  readonly title: string;
  readonly shortSummary?: string;
  readonly description?: string;
  readonly visibility: "public" | "members" | "private";
  readonly membershipRequired?: boolean;
  readonly configuration: Readonly<Record<string, unknown>>;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}): Promise<OperatorMutationResult> {
  requireDatabase();
  const organizationId = requireOrganization(input.actor);
  const database = getDatabase();
  const item = await database.query.catalogItems.findFirst({
    where: and(
      eq(catalogItems.id, input.catalogItemId),
      eq(catalogItems.organizationId, organizationId),
    ),
  });
  if (!item) throw new Error("Product was not found in this organization.");
  const isMembership = item.type === "plan" && item.subtype === "membership";
  const membershipRequired = isMembership
    ? false
    : (input.membershipRequired ?? item.membershipRequired);
  if ((membershipRequired || input.visibility === "members") && !isMembership) {
    await requireActiveMembershipOffer(organizationId);
  }

  let normalizedConfiguration: Readonly<Record<string, unknown>> = {
    ...item.configuration,
    ...input.configuration,
  };
  if (item.type === "event" || item.type === "service") {
    // "Every coach" means the club's coaches; a chosen list may also name a
    // Director or Manager who runs this lesson.
    const coachingStaff = await loadCoachingStaff(organizationId);
    const eligibleCoachIds = coachingStaff
      .filter((member) => member.coaches)
      .map((member) => member.personId);
    const selectableCoachIds = coachingStaff.map((member) => member.personId);
    const requestedMode =
      normalizedConfiguration.coachAssignmentMode === "selected"
        ? "selected"
        : "all";
    const requestedCoachIds = Array.isArray(
      normalizedConfiguration.coachPersonIds,
    )
      ? [
          ...new Set(
            normalizedConfiguration.coachPersonIds.filter(
              (value): value is string => typeof value === "string",
            ),
          ),
        ]
      : [];
    const coachPersonIds =
      requestedMode === "selected" ? requestedCoachIds : eligibleCoachIds;
    if (
      coachPersonIds.some((personId) => !selectableCoachIds.includes(personId))
    ) {
      throw new Error(
        "Every selected coach must be an active coach, director or manager in this organization.",
      );
    }
    if (requestedMode === "selected" && coachPersonIds.length === 0) {
      throw new Error("Select at least one coach for this offering.");
    }
    const requiredCoachCount = Number(
      normalizedConfiguration.requiredCoachCount ?? 1,
    );
    if (!Number.isSafeInteger(requiredCoachCount) || requiredCoachCount < 1) {
      throw new Error(
        "The required coach count must be a positive whole number.",
      );
    }
    if (
      coachPersonIds.length > 0 &&
      requiredCoachCount > coachPersonIds.length
    ) {
      throw new Error(
        "The required coach count cannot exceed the number of assigned coaches.",
      );
    }
    normalizedConfiguration = {
      ...normalizedConfiguration,
      coachAssignmentMode: requestedMode,
      coachPersonIds,
      requiredCoachCount,
      customerCoachSelection:
        normalizedConfiguration.customerCoachSelection !== false,
    };
  }
  if (isMembership) {
    const subscriptionPolicy = membershipSubscriptionPolicy(
      normalizedConfiguration,
    );
    const recurringPrices = await database
      .select({
        interval: catalogPrices.recurringInterval,
        intervalCount: catalogPrices.recurringIntervalCount,
      })
      .from(catalogPrices)
      .where(
        and(
          eq(catalogPrices.catalogItemId, item.id),
          eq(catalogPrices.paymentKind, "card"),
          eq(catalogPrices.active, true),
        ),
      );
    for (const price of recurringPrices) {
      if (price.interval === "month" || price.interval === "year") {
        validateMembershipSubscriptionPolicy({
          policy: subscriptionPolicy,
          billingInterval: price.interval,
          billingIntervalCount: price.intervalCount ?? undefined,
        });
      }
    }
    const membership =
      normalizedConfiguration.membership &&
      typeof normalizedConfiguration.membership === "object" &&
      !Array.isArray(normalizedConfiguration.membership)
        ? (normalizedConfiguration.membership as Readonly<
            Record<string, unknown>
          >)
        : {};
    normalizedConfiguration = {
      ...normalizedConfiguration,
      membership: { ...membership, subscriptionPolicy },
    };
  }

  if (normalizedConfiguration.participation !== undefined) {
    const creditPrice = await database.query.catalogPrices.findFirst({
      where: and(
        eq(catalogPrices.catalogItemId, item.id),
        eq(catalogPrices.paymentKind, "credit"),
        eq(catalogPrices.active, true),
      ),
    });
    normalizedConfiguration = normalizeParticipationConfiguration({
      type: item.type,
      configuration: normalizedConfiguration,
      allowCredits: item.allowCredits,
      creditCost: creditPrice?.creditAmount ?? undefined,
      previousConfiguration: item.configuration,
      now: input.now,
    });
  }

  // A schedule, coach or places change moves the offering's sessions. A live
  // offering keeps a session its coaches can run: a change that leaves none is
  // refused with the reason. A draft saves freely.
  const moveSessions = sessionsMoved(item, normalizedConfiguration);
  const sessionOrganization = moveSessions
    ? await database.query.organizations.findFirst({
        where: eq(organizations.id, organizationId),
        columns: { timezone: true },
      })
    : undefined;
  if (moveSessions && !sessionOrganization) {
    throw new Error("Organization was not found.");
  }
  if (
    sessionOrganization &&
    item.status === "active" &&
    sessionInputsOf(normalizedConfiguration) !==
      sessionInputsOf(item.configuration)
  ) {
    await assertSessionsFitCoaches({
      organizationId,
      timezone: sessionOrganization.timezone,
      configuration: normalizedConfiguration,
      now: input.now,
    }).catch((error: unknown) => {
      throw error instanceof CatalogSessionFitError
        ? liveChangeRefused(error)
        : error;
    });
  }

  const changes = {
    title: input.title.trim(),
    shortSummary: input.shortSummary?.trim() || undefined,
    description: input.description?.trim() || undefined,
    visibility: input.visibility,
    membershipRequired,
    configuration: normalizedConfiguration,
    updatedAt: input.now,
  };
  const [latestVersion, options, variants, prices, media] = await Promise.all([
    database
      .select({ version: catalogItemVersions.version })
      .from(catalogItemVersions)
      .where(eq(catalogItemVersions.catalogItemId, item.id))
      .orderBy(desc(catalogItemVersions.version))
      .limit(1),
    database
      .select()
      .from(catalogOptions)
      .where(eq(catalogOptions.catalogItemId, item.id)),
    database
      .select()
      .from(catalogVariants)
      .where(eq(catalogVariants.catalogItemId, item.id)),
    database
      .select()
      .from(catalogPrices)
      .where(eq(catalogPrices.catalogItemId, item.id)),
    database
      .select()
      .from(catalogMedia)
      .where(eq(catalogMedia.catalogItemId, item.id)),
  ]);
  const versionId = crypto.randomUUID();
  const version = (latestVersion[0]?.version ?? 0) + 1;
  const snapshot = {
    item: { ...item, ...changes },
    options,
    variants,
    prices,
    media,
  };
  await database.batch([
    database
      .update(catalogItems)
      .set({ ...changes, currentVersionId: versionId })
      .where(
        and(
          eq(catalogItems.id, item.id),
          eq(catalogItems.organizationId, organizationId),
        ),
      ),
    database.insert(catalogItemVersions).values({
      id: versionId,
      organizationId,
      catalogItemId: item.id,
      version,
      snapshot,
      createdByPersonId: input.actor.personId,
      createdAt: input.now,
    }),
    database.insert(auditLog).values({
      organizationId,
      actorPersonId: input.actor.personId,
      actorType: "person",
      action: "catalog.item_version_created",
      entityType: "catalog-item",
      entityId: item.id,
      beforeHash: stableHash(item),
      afterHash: stableHash(snapshot),
      reason: `Operator saved product version ${version} from the catalog editor.`,
      traceId: input.requestId,
      ipAddress: input.ipAddress,
      createdAt: input.now,
    }),
  ]);
  if (sessionOrganization) {
    await syncSessionsToSchedule({
      organizationId,
      timezone: sessionOrganization.timezone,
      catalogItemId: item.id,
      now: input.now,
    });
  }
  return { id: item.id, entity: "catalog-item", status: item.status };
}

export async function enableInventoryGoodSales(input: {
  readonly actor: ApiActor;
  readonly catalogItemId: string;
  readonly priceMinor: number;
  readonly allowCard: boolean;
  readonly allowCash: boolean;
  readonly taxable: boolean;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}): Promise<OperatorMutationResult> {
  requireDatabase();
  const organizationId = requireOrganization(input.actor);
  const database = getDatabase();
  const [organization, item, variants] = await Promise.all([
    database.query.organizations.findFirst({
      where: eq(organizations.id, organizationId),
    }),
    database.query.catalogItems.findFirst({
      where: and(
        eq(catalogItems.id, input.catalogItemId),
        eq(catalogItems.organizationId, organizationId),
      ),
    }),
    database
      .select()
      .from(catalogVariants)
      .where(
        and(
          eq(catalogVariants.catalogItemId, input.catalogItemId),
          eq(catalogVariants.organizationId, organizationId),
          eq(catalogVariants.status, "active"),
        ),
      ),
  ]);
  if (!organization || !item || item.type !== "good") {
    throw new Error("Inventory good was not found in this organization.");
  }
  if (item.configuration.saleEnabled !== false) {
    throw new Error("This good is already configured for sale.");
  }
  if (!input.allowCard && !input.allowCash) {
    throw new Error("Choose card, cash, or both before turning on sales.");
  }
  if (!Number.isSafeInteger(input.priceMinor) || input.priceMinor <= 0) {
    throw new Error("Add a positive sale price.");
  }
  if (variants.length === 0) {
    throw new Error("Add an active variant before turning on sales.");
  }

  const nextConfiguration = {
    ...item.configuration,
    inventoryTracked: true,
    saleEnabled: true,
  };
  const paymentKinds = [
    ...(input.allowCard ? (["card"] as const) : []),
    ...(input.allowCash ? (["cash"] as const) : []),
  ];
  const prices = variants.flatMap((variant) =>
    paymentKinds.map((paymentKind) => ({
      id: crypto.randomUUID(),
      organizationId,
      catalogItemId: item.id,
      catalogVariantId: variant.id,
      audience: "everyone" as const,
      paymentKind,
      amountMinor: input.priceMinor,
      currency: organization.currency,
    })),
  );
  await database.batch([
    database
      .update(catalogPrices)
      .set({ active: false, updatedAt: input.now })
      .where(
        and(
          eq(catalogPrices.catalogItemId, item.id),
          eq(catalogPrices.organizationId, organizationId),
          eq(catalogPrices.active, true),
        ),
      ),
    database.insert(catalogPrices).values(prices),
    database
      .update(catalogItems)
      .set({
        allowCard: input.allowCard,
        allowCash: input.allowCash,
        allowCredits: false,
        taxable: input.taxable,
        configuration: nextConfiguration,
        status: "draft",
        updatedAt: input.now,
      })
      .where(
        and(
          eq(catalogItems.id, item.id),
          eq(catalogItems.organizationId, organizationId),
        ),
      ),
    database.insert(auditLog).values({
      organizationId,
      actorPersonId: input.actor.personId,
      actorType: "person",
      action: "catalog.good_sales_enabled",
      entityType: "catalog-item",
      entityId: item.id,
      beforeHash: stableHash({
        allowCard: item.allowCard,
        allowCash: item.allowCash,
        taxable: item.taxable,
        configuration: item.configuration,
      }),
      afterHash: stableHash({
        allowCard: input.allowCard,
        allowCash: input.allowCash,
        taxable: input.taxable,
        priceMinor: input.priceMinor,
        configuration: nextConfiguration,
      }),
      reason:
        "Operator converted an inventory-only good into a sellable draft.",
      traceId: input.requestId,
      ipAddress: input.ipAddress,
      createdAt: input.now,
    }),
  ]);
  return { id: item.id, entity: "catalog-item", status: "draft" };
}

async function ensureCatalogStripeResources(input: {
  readonly organizationId: string;
  readonly item: typeof catalogItems.$inferSelect;
  readonly variants: readonly (typeof catalogVariants.$inferSelect)[];
  readonly prices: readonly (typeof catalogPrices.$inferSelect)[];
  readonly now: Date;
}): Promise<void> {
  const cardPrices = input.prices.filter(
    (price) => price.paymentKind === "card" && price.active,
  );
  if (cardPrices.length === 0) return;
  // A demo club's card prices stay in Duna: checkout simulates the payment.
  if (await isDemoOrganization(input.organizationId)) return;
  if (!isStripeConfigured()) {
    throw new Error(
      "Card payments are not configured in this environment, so card pricing cannot be published.",
    );
  }
  const database = getDatabase();
  const stripe = getStripeClient();
  const stripeTaxCode = resolveCatalogTaxCode({
    type: input.item.type,
    subtype: input.item.subtype,
    taxable: input.item.taxable,
    explicitTaxCode: input.item.stripeTaxCode ?? undefined,
  });
  const membershipConfiguration =
    input.item.configuration.membership &&
    typeof input.item.configuration.membership === "object" &&
    !Array.isArray(input.item.configuration.membership)
      ? (input.item.configuration.membership as Readonly<
          Record<string, unknown>
        >)
      : undefined;
  const annualDiscountPercent =
    typeof membershipConfiguration?.annualDiscountPercent === "number"
      ? membershipConfiguration.annualDiscountPercent
      : 0;
  if (input.item.stripeTaxCode !== stripeTaxCode) {
    await database
      .update(catalogItems)
      .set({ stripeTaxCode, updatedAt: input.now })
      .where(eq(catalogItems.id, input.item.id));
  }
  for (const variant of input.variants) {
    const variantPrices = cardPrices.filter(
      (price) => price.catalogVariantId === variant.id,
    );
    if (variantPrices.length === 0) continue;
    let stripeProductId = variant.stripeProductId ?? undefined;
    if (!stripeProductId) {
      const product = await stripe.products.create(
        {
          name:
            variant.title === "Default"
              ? input.item.title
              : `${input.item.title} · ${variant.title}`,
          description:
            input.item.shortSummary ?? input.item.description ?? undefined,
          tax_code: stripeTaxCode,
          metadata: {
            dunaOrganizationId: input.organizationId,
            dunaCatalogItemId: input.item.id,
            dunaCatalogVariantId: variant.id,
            dunaAnnualPrepayEnabled:
              annualDiscountPercent > 0 ? "true" : "false",
            dunaAnnualPrepayDiscountPercent: String(annualDiscountPercent),
          },
        },
        {
          idempotencyKey: `catalog-product:${variant.id}`,
        },
      );
      stripeProductId = product.id;
      await database
        .update(catalogVariants)
        .set({ stripeProductId, updatedAt: input.now })
        .where(eq(catalogVariants.id, variant.id));
    } else {
      await stripe.products.update(stripeProductId, {
        tax_code: stripeTaxCode,
        metadata: {
          dunaOrganizationId: input.organizationId,
          dunaCatalogItemId: input.item.id,
          dunaCatalogVariantId: variant.id,
          dunaAnnualPrepayEnabled: annualDiscountPercent > 0 ? "true" : "false",
          dunaAnnualPrepayDiscountPercent: String(annualDiscountPercent),
        },
      });
    }
    for (const price of variantPrices) {
      if (price.stripePriceId) continue;
      if (price.amountMinor === null || !price.currency) {
        throw new Error("Card price is missing its amount or currency.");
      }
      const recurring:
        | {
            interval: "week" | "month" | "year";
            interval_count: number;
          }
        | undefined =
        price.recurringInterval === "week" ||
        price.recurringInterval === "month" ||
        price.recurringInterval === "year"
          ? {
              interval: price.recurringInterval,
              interval_count: price.recurringIntervalCount ?? 1,
            }
          : undefined;
      const stripePrice = await stripe.prices.create(
        {
          product: stripeProductId,
          currency: price.currency.toLowerCase(),
          unit_amount: price.amountMinor,
          tax_behavior:
            price.taxBehavior === "inclusive" ? "inclusive" : "exclusive",
          recurring,
          nickname:
            price.audience === "everyone"
              ? input.item.title
              : `${input.item.title} · ${price.audience}`,
          metadata: {
            dunaOrganizationId: input.organizationId,
            dunaCatalogItemId: input.item.id,
            dunaCatalogVariantId: variant.id,
            dunaCatalogPriceId: price.id,
            dunaAudience: price.audience,
            dunaBillingChoice:
              recurring?.interval === "year"
                ? "annual-prepay"
                : recurring?.interval === "month"
                  ? "monthly"
                  : "one-time",
            dunaAnnualPrepayDiscountPercent: String(annualDiscountPercent),
          },
        },
        {
          idempotencyKey: `catalog-price:${price.id}`,
        },
      );
      await database
        .update(catalogPrices)
        .set({ stripePriceId: stripePrice.id, updatedAt: input.now })
        .where(eq(catalogPrices.id, price.id));
      if (
        input.item.type === "plan" &&
        input.item.subtype === "membership" &&
        recurring
      ) {
        const tierCode =
          `${input.item.slug}-${price.audience}-${recurring.interval}`.slice(
            0,
            64,
          );
        const benefits = Array.isArray(input.item.configuration.benefits)
          ? input.item.configuration.benefits.filter(
              (benefit): benefit is string => typeof benefit === "string",
            )
          : [];
        const existingTier = await database.query.membershipTiers.findFirst({
          where: and(
            eq(membershipTiers.organizationId, input.organizationId),
            eq(membershipTiers.code, tierCode),
          ),
        });
        if (existingTier) {
          await database
            .update(membershipTiers)
            .set({
              name: input.item.title,
              priceMinor: price.amountMinor,
              currency: price.currency,
              interval: recurring.interval,
              stripePriceId: stripePrice.id,
              benefits,
              active: true,
              updatedAt: input.now,
            })
            .where(eq(membershipTiers.id, existingTier.id));
        } else {
          await database.insert(membershipTiers).values({
            organizationId: input.organizationId,
            code: tierCode,
            name: input.item.title,
            priceMinor: price.amountMinor,
            currency: price.currency,
            interval: recurring.interval,
            stripePriceId: stripePrice.id,
            benefits,
          });
        }
      }
    }
  }
}

/**
 * Makes a hidden offer (a league season's, a tryout's) payable by card: its
 * product and price at the payment processor, as publishing a product does.
 * Repeating it does nothing; a demo club's payments are simulated.
 */
export async function provisionHiddenOffer(input: {
  readonly organizationId: string;
  readonly catalogItemId: string;
  readonly now: Date;
}): Promise<boolean> {
  const database = getDatabase();
  const [[item], variants, prices] = await Promise.all([
    database
      .select()
      .from(catalogItems)
      .where(
        and(
          eq(catalogItems.id, input.catalogItemId),
          eq(catalogItems.organizationId, input.organizationId),
        ),
      ),
    database
      .select()
      .from(catalogVariants)
      .where(eq(catalogVariants.catalogItemId, input.catalogItemId)),
    database
      .select()
      .from(catalogPrices)
      .where(eq(catalogPrices.catalogItemId, input.catalogItemId)),
  ]);
  if (!item) throw new Error("The offer for this registration is missing.");
  const organization = await database.query.organizations.findFirst({
    where: eq(organizations.id, input.organizationId),
  });
  if (
    !organization ||
    !clubTakesCards(organization) ||
    (!organization.demoKind && !isStripeConfigured())
  ) {
    return false;
  }
  await ensureCatalogStripeResources({
    organizationId: input.organizationId,
    item,
    variants,
    prices,
    now: input.now,
  });
  return true;
}

/** Card payments can be taken (a demo club's card checkouts are simulated). */
function clubTakesCards(organization: typeof organizations.$inferSelect) {
  return Boolean(
    organization.demoKind ||
    (organization.stripeAccountId && organization.stripeChargesEnabled),
  );
}

/**
 * The rules an offer meets to be on sale. Publishing checks the saved offer;
 * an edit to a live offer checks the edit before it is written, so a change
 * that fails leaves the live version on sale.
 */
async function assertCatalogItemCanBeOnSale(input: {
  readonly organization: typeof organizations.$inferSelect;
  readonly itemId: string;
  readonly item: Pick<
    typeof catalogItems.$inferSelect,
    | "type"
    | "subtype"
    | "allowCard"
    | "taxable"
    | "visibility"
    | "membershipRequired"
    | "configuration"
  >;
  readonly activeVariantCount: number;
  readonly prices: readonly {
    readonly paymentKind: string;
    readonly recurringInterval?: string | null;
  }[];
  /**
   * Card payments must be set up first: on a first publish, and when a live
   * edit turns card payments on. Otherwise an offer that has been on sale
   * stays on sale (by credits or cash) and card checkout itself refuses until
   * the club finishes payment setup.
   */
  readonly cardSetupRequired: boolean;
}): Promise<void> {
  const { organization, item, prices } = input;
  const database = getDatabase();
  if (
    (item.membershipRequired || item.visibility === "members") &&
    !(item.type === "plan" && item.subtype === "membership")
  ) {
    await requireActiveMembershipOffer(organization.id);
  }
  const entitlements = await database
    .select()
    .from(catalogEntitlements)
    .where(eq(catalogEntitlements.planCatalogItemId, input.itemId));
  if (item.type === "good" && item.configuration.saleEnabled === false) {
    throw new Error(
      "Turn on sales and set a customer price before publishing this inventory item.",
    );
  }
  if (input.activeVariantCount === 0 || prices.length === 0) {
    throw new Error("Add an active variant and price before publishing.");
  }
  if (
    item.allowCard &&
    input.cardSetupRequired &&
    !clubTakesCards(organization)
  ) {
    throw new Error(
      "Finish payment setup before publishing a product that accepts cards.",
    );
  }
  const configuredVenueId =
    typeof item.configuration.venueId === "string"
      ? item.configuration.venueId
      : undefined;
  const taxVenue = configuredVenueId
    ? await database.query.venues.findFirst({
        where: and(
          eq(venues.id, configuredVenueId),
          eq(venues.organizationId, organization.id),
        ),
      })
    : undefined;
  if (item.configuration.deliveryMode === "venue" && !taxVenue) {
    throw new Error(
      "Choose an active organization venue before publishing this in-person product.",
    );
  }
  const taxableLocation = taxVenue ?? organization;
  if (
    item.taxable &&
    (!taxableLocation.addressLine1 ||
      !taxableLocation.locality ||
      !taxableLocation.administrativeArea ||
      !taxableLocation.postalCode)
  ) {
    throw new Error(
      taxVenue
        ? "Complete the venue address before publishing this taxable product."
        : "Complete the organization tax address before publishing a taxable product.",
    );
  }
  if (
    item.type === "plan" &&
    item.subtype === "membership" &&
    item.allowCard &&
    (!prices.some((price) => price.paymentKind === "card") ||
      prices
        .filter((price) => price.paymentKind === "card")
        .some(
          (price) =>
            price.recurringInterval !== "month" &&
            price.recurringInterval !== "year",
        ))
  ) {
    throw new Error(
      "Every card price on a membership must bill monthly or annually.",
    );
  }
  if (
    item.type === "plan" &&
    item.subtype === "credit-pack" &&
    !entitlements.some(
      (entitlement) =>
        entitlement.kind === "credit-grant" && (entitlement.quantity ?? 0) > 0,
    )
  ) {
    throw new Error("Set how many organization credits this pack grants.");
  }
  if (
    item.type === "plan" &&
    item.subtype === "bundle" &&
    entitlements.filter(
      (entitlement) =>
        entitlement.kind === "included-item" &&
        Boolean(entitlement.targetCatalogItemId),
    ).length < 2
  ) {
    throw new Error("Choose at least two included offers for this bundle.");
  }
}

export async function setCatalogItemStatus(input: {
  readonly actor: ApiActor;
  readonly catalogItemId: string;
  readonly status: "draft" | "active" | "archived";
  readonly confirmed: true;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}): Promise<OperatorMutationResult> {
  requireDatabase();
  const organizationId = requireOrganization(input.actor);
  const database = getDatabase();
  const [organization, item] = await Promise.all([
    database.query.organizations.findFirst({
      where: eq(organizations.id, organizationId),
    }),
    database.query.catalogItems.findFirst({
      where: and(
        eq(catalogItems.id, input.catalogItemId),
        eq(catalogItems.organizationId, organizationId),
      ),
    }),
  ]);
  if (!organization || !item) {
    throw new Error("Product was not found in this organization.");
  }

  if (input.status === "active") {
    const [variants, prices] = await Promise.all([
      database
        .select()
        .from(catalogVariants)
        .where(
          and(
            eq(catalogVariants.catalogItemId, item.id),
            eq(catalogVariants.status, "active"),
          ),
        ),
      database
        .select()
        .from(catalogPrices)
        .where(
          and(
            eq(catalogPrices.catalogItemId, item.id),
            eq(catalogPrices.active, true),
          ),
        ),
    ]);
    await assertCatalogItemCanBeOnSale({
      organization,
      itemId: item.id,
      item,
      activeVariantCount: variants.length,
      prices,
      cardSetupRequired: !item.publishedAt,
    });
    if (item.type === "service" && item.status !== "active") {
      await assertSessionsFitCoaches({
        organizationId,
        timezone: organization.timezone,
        configuration: item.configuration,
        now: input.now,
      });
      await syncSessionsToSchedule({
        organizationId,
        timezone: organization.timezone,
        catalogItemId: item.id,
        now: input.now,
      });
    }
    if (item.allowCard && clubTakesCards(organization)) {
      await ensureCatalogStripeResources({
        organizationId,
        item,
        variants,
        prices,
        now: input.now,
      });
    }
  }

  if (
    input.status !== "active" &&
    item.status === "active" &&
    item.type === "plan" &&
    item.subtype === "membership"
  ) {
    await requireMembershipOfferCanDeactivate(organizationId, item.id);
  }

  const before = {
    status: item.status,
    publishedAt: item.publishedAt?.toISOString(),
    archivedAt: item.archivedAt?.toISOString(),
  };
  const next = {
    status: input.status,
    publishedAt:
      input.status === "active"
        ? (item.publishedAt ?? input.now)
        : item.publishedAt,
    archivedAt: input.status === "archived" ? input.now : null,
    updatedAt: input.now,
  } as const;
  await database.batch([
    database
      .update(catalogItems)
      .set(next)
      .where(
        and(
          eq(catalogItems.id, item.id),
          eq(catalogItems.organizationId, organizationId),
        ),
      ),
    database.insert(auditLog).values({
      organizationId,
      actorPersonId: input.actor.personId,
      actorType: "person",
      action: `catalog.item_${input.status}`,
      entityType: "catalog-item",
      entityId: item.id,
      beforeHash: stableHash(before),
      afterHash: stableHash(next),
      reason:
        input.status === "active"
          ? "Operator confirmed publication after commerce readiness checks."
          : input.status === "archived"
            ? "Operator archived the product."
            : "Operator returned the product to draft.",
      traceId: input.requestId,
      ipAddress: input.ipAddress,
      createdAt: input.now,
    }),
  ]);
  return { id: item.id, entity: "catalog-item", status: input.status };
}

export async function createInventoryStock(input: {
  readonly actor: ApiActor;
  readonly catalogVariantId: string;
  readonly inventoryLocationId?: string;
  readonly locationName?: string;
  readonly venueId?: string;
  readonly purpose: "sale" | "rental" | "coach-use" | "operations";
  readonly trackingMode: "quantity" | "serialized";
  readonly quantity: number;
  readonly reorderPoint: number;
  readonly serialNumber?: string;
  readonly assetTag?: string;
  readonly condition: string;
  readonly unitCostMinor?: number;
  readonly totalCostMinor?: number;
  readonly acquiredAt?: string;
  readonly vendorName?: string;
  readonly vendorReference?: string;
  readonly receiptUrl?: string;
  readonly placedInServiceAt?: string;
  readonly depreciationMethod?:
    "straight-line" | "declining-balance" | "section-179" | "bonus" | "none";
  readonly usefulLifeMonths?: number;
  readonly salvageValueMinor?: number;
  readonly taxAssetClass?: string;
  readonly notes?: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}): Promise<OperatorMutationResult> {
  requireDatabase();
  const organizationId = requireOrganization(input.actor);
  const database = getDatabase();
  const [organization, variant] = await Promise.all([
    database.query.organizations.findFirst({
      where: eq(organizations.id, organizationId),
    }),
    database
      .select({
        variant: catalogVariants,
        item: catalogItems,
      })
      .from(catalogVariants)
      .innerJoin(
        catalogItems,
        eq(catalogVariants.catalogItemId, catalogItems.id),
      )
      .where(eq(catalogVariants.id, input.catalogVariantId))
      .limit(1)
      .then((rows) => rows[0]),
  ]);
  if (!organization) throw new Error("Organization was not found.");
  if (!variant || variant.item.organizationId !== organizationId) {
    throw new Error("Catalog variant was not found in this organization.");
  }
  if (variant.item.type !== "good") {
    throw new Error("Only goods can be added to inventory.");
  }
  if (input.trackingMode === "serialized" && input.quantity !== 1) {
    throw new Error("Serialized equipment must be added one asset at a time.");
  }
  let locationId = input.inventoryLocationId;
  if (locationId) {
    const location = await database.query.inventoryLocations.findFirst({
      where: eq(inventoryLocations.id, locationId),
    });
    if (!location || location.organizationId !== organizationId) {
      throw new Error("Inventory location was not found.");
    }
  } else {
    const locationName = input.locationName?.trim() || "Main inventory";
    const existing = await database.query.inventoryLocations.findFirst({
      where: and(
        eq(inventoryLocations.organizationId, organizationId),
        eq(inventoryLocations.name, locationName),
      ),
    });
    locationId = existing?.id ?? crypto.randomUUID();
    if (!existing) {
      await database.insert(inventoryLocations).values({
        id: locationId,
        organizationId,
        venueId: input.venueId,
        name: locationName,
        kind: input.venueId ? "venue" : "warehouse",
      });
    }
  }
  const id = crypto.randomUUID();
  const movementId = crypto.randomUUID();
  const receivedUnitCostMinor =
    input.totalCostMinor === undefined
      ? input.unitCostMinor
      : Math.round(input.totalCostMinor / input.quantity);
  const values = {
    catalogVariantId: input.catalogVariantId,
    inventoryLocationId: locationId,
    purpose: input.purpose,
    trackingMode: input.trackingMode,
    quantityOnHand: input.quantity,
    quantityReserved: 0,
    reorderPoint: input.reorderPoint,
    serialNumber: input.serialNumber?.trim() || undefined,
    assetTag: input.assetTag?.trim() || undefined,
    condition: input.condition.trim() || "good",
    unitCostMinor: receivedUnitCostMinor,
    currency:
      receivedUnitCostMinor === undefined ? undefined : organization.currency,
    acquiredAt: input.acquiredAt,
    vendorName: input.vendorName?.trim() || undefined,
    vendorReference: input.vendorReference?.trim() || undefined,
    receiptUrl: input.receiptUrl?.trim() || undefined,
    placedInServiceAt: input.placedInServiceAt,
    depreciationMethod: input.depreciationMethod,
    usefulLifeMonths: input.usefulLifeMonths,
    salvageValueMinor: input.salvageValueMinor,
    taxAssetClass: input.taxAssetClass?.trim() || undefined,
    notes: input.notes?.trim() || undefined,
  };
  await database.batch([
    database.insert(inventoryStockItems).values({
      id,
      organizationId,
      ...values,
    }),
    database.insert(inventoryMovements).values({
      id: movementId,
      organizationId,
      inventoryStockItemId: id,
      kind: "receive",
      quantityDelta: input.quantity,
      unitCostMinor: receivedUnitCostMinor,
      totalCostMinor:
        input.totalCostMinor ??
        (receivedUnitCostMinor === undefined
          ? undefined
          : receivedUnitCostMinor * input.quantity),
      currency:
        receivedUnitCostMinor === undefined ? undefined : organization.currency,
      sourceType: "operator-intake",
      sourceId: id,
      idempotencyKey: input.requestId,
      actorPersonId: input.actor.personId,
      reason: "Initial inventory receipt.",
      occurredAt: input.now,
    }),
    database.insert(auditLog).values({
      organizationId,
      actorPersonId: input.actor.personId,
      actorType: "person",
      action: "inventory.stock_received",
      entityType: "inventory-item",
      entityId: id,
      afterHash: stableHash(values),
      reason:
        "Operator recorded equipment or goods inventory with acquisition details.",
      traceId: input.requestId,
      ipAddress: input.ipAddress,
      createdAt: input.now,
    }),
  ]);
  return { id, entity: "inventory-item", status: "active" };
}

export async function updateOrganizationCommerceSettings(input: {
  readonly actor: ApiActor;
  readonly legalName?: string;
  readonly addressLine1: string;
  readonly addressLine2?: string;
  readonly locality: string;
  readonly administrativeArea: string;
  readonly postalCode: string;
  readonly countryCode: string;
  readonly googlePlaceId?: string;
  readonly latitude?: number;
  readonly longitude?: number;
  readonly stripeTaxEnabled: boolean;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}): Promise<OperatorMutationResult> {
  requireDatabase();
  const organizationId = requireOrganization(input.actor);
  const database = getDatabase();
  const organization = await database.query.organizations.findFirst({
    where: eq(organizations.id, organizationId),
  });
  if (!organization) throw new Error("Organization was not found.");
  if (input.stripeTaxEnabled && !organization.stripeChargesEnabled) {
    throw new Error(
      "Finish payment onboarding before turning on automatic tax.",
    );
  }
  const stripeLiveMode = automaticTaxEnabledInCurrentStripeMode(true);
  const stripeTaxEnabled =
    stripeLiveMode &&
    input.stripeTaxEnabled &&
    organization.stripeChargesEnabled &&
    organization.taxRegistrationStatus === "active";
  const values = {
    legalName: input.legalName?.trim() || undefined,
    addressLine1: input.addressLine1.trim(),
    addressLine2: input.addressLine2?.trim() || undefined,
    locality: input.locality.trim(),
    administrativeArea: input.administrativeArea.trim(),
    postalCode: input.postalCode.trim(),
    countryCode: input.countryCode.toUpperCase(),
    googlePlaceId: input.googlePlaceId?.trim() || undefined,
    latitude: input.latitude,
    longitude: input.longitude,
    stripeTaxEnabled,
    taxRegistrationStatus:
      stripeLiveMode && organization.stripeChargesEnabled
        ? organization.taxRegistrationStatus
        : ("not-configured" as const),
  };
  await database.batch([
    database
      .update(organizations)
      .set({ ...values, updatedAt: input.now })
      .where(eq(organizations.id, organizationId)),
    database.insert(auditLog).values({
      organizationId,
      actorPersonId: input.actor.personId,
      actorType: "person",
      action: "organization.commerce_settings_updated",
      entityType: "organization-settings",
      entityId: organizationId,
      beforeHash: stableHash({
        legalName: organization.legalName,
        addressLine1: organization.addressLine1,
        addressLine2: organization.addressLine2,
        locality: organization.locality,
        administrativeArea: organization.administrativeArea,
        postalCode: organization.postalCode,
        countryCode: organization.countryCode,
        stripeTaxEnabled: organization.stripeTaxEnabled,
        taxRegistrationStatus: organization.taxRegistrationStatus,
      }),
      afterHash: stableHash(values),
      reason:
        "Operator confirmed the seller address used by Duna marketplace tax.",
      traceId: input.requestId,
      ipAddress: input.ipAddress,
      createdAt: input.now,
    }),
  ]);
  return {
    id: organizationId,
    entity: "organization-settings",
    status: stripeTaxEnabled ? "pending" : "saved",
  };
}

export async function updateOrganizationProfileSettings(input: {
  readonly actor: ApiActor;
  readonly name: string;
  readonly timezone: string;
  readonly volleyballTypes: readonly ("beach" | "indoor")[];
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}): Promise<OperatorMutationResult> {
  requireDatabase();
  const organizationId = requireOrganization(input.actor);
  const database = getDatabase();
  const organization = await database.query.organizations.findFirst({
    where: eq(organizations.id, organizationId),
  });
  if (!organization) throw new Error("Organization was not found.");

  const values = {
    name: input.name.trim(),
    timezone: organizationTimeZone(input.timezone.trim()),
    volleyballTypes: [...new Set(input.volleyballTypes)],
  };
  await database.batch([
    database
      .update(organizations)
      .set({ ...values, updatedAt: input.now })
      .where(eq(organizations.id, organizationId)),
    database.insert(auditLog).values({
      organizationId,
      actorPersonId: input.actor.personId,
      actorType: "person",
      action: "organization.profile_settings_updated",
      entityType: "organization-settings",
      entityId: organizationId,
      beforeHash: stableHash({
        name: organization.name,
        timezone: organization.timezone,
        volleyballTypes: organization.volleyballTypes,
      }),
      afterHash: stableHash(values),
      reason:
        "Operator updated the organization profile, volleyball operation, or time zone.",
      traceId: input.requestId,
      ipAddress: input.ipAddress,
      createdAt: input.now,
    }),
  ]);
  return {
    id: organizationId,
    entity: "organization-settings",
    status: "saved",
  };
}

export async function updateOrganizationTheme(input: {
  readonly actor: ApiActor;
  readonly brandDisplayName?: string;
  readonly membershipProgramName?: string;
  readonly logoUrl?: string;
  readonly markUrl?: string;
  readonly logoLightUrl?: string;
  readonly logoDarkUrl?: string;
  readonly heroMediaType?: "image" | "video";
  readonly heroMediaUrl?: string;
  readonly heroPosterUrl?: string;
  readonly tagline?: string;
  readonly profileSummary?: string;
  readonly brandVoice?: string;
  readonly palette: OperatorWorkspace["theme"]["palette"];
  readonly typography: OperatorWorkspace["theme"]["typography"];
  readonly fontLicenseConfirmed: boolean;
  readonly safeFallbackFont: string;
  readonly cardStyle: "soft" | "crisp" | "borderless";
  readonly profileLayout: "editorial" | "immersive" | "compact";
  readonly publish: boolean;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}): Promise<OperatorMutationResult> {
  requireDatabase();
  const organizationId = requireOrganization(input.actor);
  const database = getDatabase();
  const current = await database.query.organizationThemes.findFirst({
    where: eq(organizationThemes.organizationId, organizationId),
  });
  const values = {
    brandDisplayName: input.brandDisplayName?.trim() || undefined,
    membershipProgramName: input.membershipProgramName?.trim() || undefined,
    logoUrl: input.logoUrl?.trim() || undefined,
    markUrl: input.markUrl?.trim() || undefined,
    logoLightUrl: input.logoLightUrl?.trim() || undefined,
    logoDarkUrl: input.logoDarkUrl?.trim() || undefined,
    heroMediaType: input.heroMediaType,
    heroMediaUrl: input.heroMediaUrl?.trim() || undefined,
    heroPosterUrl: input.heroPosterUrl?.trim() || undefined,
    tagline: input.tagline?.trim() || undefined,
    profileSummary: input.profileSummary?.trim() || undefined,
    brandVoice: input.brandVoice?.trim() || undefined,
    palette: input.palette,
    typography: input.typography,
    fontLicenseConfirmed: input.fontLicenseConfirmed,
    safeFallbackFont:
      input.safeFallbackFont.trim() || DEFAULT_THEME.safeFallbackFont,
    cardStyle: input.cardStyle,
    profileLayout: input.profileLayout,
    publishedAt: input.publish ? input.now : current?.publishedAt,
    updatedAt: input.now,
  };
  await database.batch([
    database
      .insert(organizationThemes)
      .values({ organizationId, ...values })
      .onConflictDoUpdate({
        target: organizationThemes.organizationId,
        set: values,
      }),
    database.insert(auditLog).values({
      organizationId,
      actorPersonId: input.actor.personId,
      actorType: "person",
      action: input.publish
        ? "organization.theme_published"
        : "organization.theme_saved",
      entityType: "organization-theme",
      entityId: organizationId,
      beforeHash: current ? stableHash(current) : undefined,
      afterHash: stableHash(values),
      reason: input.publish
        ? "Operator confirmed the player-facing Theme Kit."
        : "Operator saved a private Theme Kit draft.",
      traceId: input.requestId,
      ipAddress: input.ipAddress,
      createdAt: input.now,
    }),
  ]);
  return {
    id: organizationId,
    entity: "organization-theme",
    status: input.publish ? "published" : "draft",
  };
}

export async function addOrganizationBrandKnowledgeSource(input: {
  readonly actor: ApiActor;
  readonly scope: "brand" | "organization" | "venue" | "service" | "product";
  readonly kind: "note" | "link" | "document";
  readonly title: string;
  readonly sourceUrl?: string;
  readonly storageUrl?: string;
  readonly mimeType?: string;
  readonly originalFilename?: string;
  readonly contentText: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}): Promise<OperatorMutationResult> {
  requireDatabase();
  const organizationId = requireOrganization(input.actor);
  const database = getDatabase();
  const title = input.title.trim();
  const contentText = input.contentText.trim();
  const sourceUrl = input.sourceUrl?.trim() || undefined;
  const storageUrl = input.storageUrl?.trim() || undefined;
  if (!title) throw new Error("Give this source a clear title.");
  if (contentText.length < 20) {
    throw new Error(
      "Add a short approved summary of what Duna should learn from this source.",
    );
  }
  if (input.kind === "link" && !sourceUrl) {
    throw new Error("A linked source needs a public URL.");
  }
  if (input.kind === "document" && !storageUrl && !input.originalFilename) {
    throw new Error("A document source needs a file reference.");
  }
  const sourceId = crypto.randomUUID();
  const values = {
    id: sourceId,
    organizationId,
    scope: input.scope,
    kind: input.kind,
    title,
    sourceUrl,
    storageUrl,
    mimeType: input.mimeType?.trim() || undefined,
    originalFilename: input.originalFilename?.trim() || undefined,
    contentText,
    contentHash: stableHash({
      scope: input.scope,
      kind: input.kind,
      title,
      sourceUrl,
      storageUrl,
      contentText,
    }),
    status: "ready",
    approvedByPersonId: input.actor.personId,
    approvedAt: input.now,
    lastProcessedAt: input.now,
    createdAt: input.now,
    updatedAt: input.now,
  } as const;
  await database.batch([
    database.insert(organizationBrandKnowledgeSources).values(values),
    database.insert(auditLog).values({
      organizationId,
      actorPersonId: input.actor.personId,
      actorType: "person",
      action: "organization.brand_knowledge_source_approved",
      entityType: "brand-knowledge-source",
      entityId: sourceId,
      afterHash: stableHash(values),
      reason:
        "Operator approved a source for Duna AI drafts and recommendations.",
      traceId: input.requestId,
      ipAddress: input.ipAddress,
      createdAt: input.now,
    }),
  ]);
  return {
    id: sourceId,
    entity: "brand-knowledge-source",
    status: "ready",
  };
}

export async function archiveOrganizationBrandKnowledgeSource(input: {
  readonly actor: ApiActor;
  readonly sourceId: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}): Promise<OperatorMutationResult> {
  requireDatabase();
  const organizationId = requireOrganization(input.actor);
  const database = getDatabase();
  const current =
    await database.query.organizationBrandKnowledgeSources.findFirst({
      where: and(
        eq(organizationBrandKnowledgeSources.organizationId, organizationId),
        eq(organizationBrandKnowledgeSources.id, input.sourceId),
      ),
    });
  if (!current) throw new Error("Brand Knowledge source was not found.");
  await database.batch([
    database
      .update(organizationBrandKnowledgeSources)
      .set({ status: "archived", updatedAt: input.now })
      .where(
        and(
          eq(organizationBrandKnowledgeSources.organizationId, organizationId),
          eq(organizationBrandKnowledgeSources.id, input.sourceId),
        ),
      ),
    database.insert(auditLog).values({
      organizationId,
      actorPersonId: input.actor.personId,
      actorType: "person",
      action: "organization.brand_knowledge_source_archived",
      entityType: "brand-knowledge-source",
      entityId: input.sourceId,
      beforeHash: stableHash(current),
      afterHash: stableHash({ ...current, status: "archived" }),
      reason:
        "Operator removed a source from the active Duna AI brand context.",
      traceId: input.requestId,
      ipAddress: input.ipAddress,
      createdAt: input.now,
    }),
  ]);
  return {
    id: input.sourceId,
    entity: "brand-knowledge-source",
    status: "archived",
  };
}

export async function ensureLedgerAccount(input: {
  readonly organizationId: string;
  readonly ownerPersonId?: string;
  readonly code: string;
  readonly name: string;
  readonly accountType:
    "asset" | "liability" | "equity" | "revenue" | "expense" | "memo";
  readonly normalSide: "debit" | "credit";
  readonly unitKind: "money" | "organization-credit";
  readonly unit: string;
  readonly currency?: string;
}): Promise<string> {
  const database = getDatabase();
  const existing = await database.query.ledgerAccounts.findFirst({
    where: and(
      eq(ledgerAccounts.organizationId, input.organizationId),
      eq(ledgerAccounts.code, input.code),
      input.ownerPersonId
        ? eq(ledgerAccounts.ownerPersonId, input.ownerPersonId)
        : sql`${ledgerAccounts.ownerPersonId} IS NULL`,
    ),
  });
  if (existing) return existing.id;
  const id = crypto.randomUUID();
  await database
    .insert(ledgerAccounts)
    .values({ id, ...input })
    .onConflictDoNothing();
  const inserted = await database.query.ledgerAccounts.findFirst({
    where: and(
      eq(ledgerAccounts.organizationId, input.organizationId),
      eq(ledgerAccounts.code, input.code),
      input.ownerPersonId
        ? eq(ledgerAccounts.ownerPersonId, input.ownerPersonId)
        : sql`${ledgerAccounts.ownerPersonId} IS NULL`,
    ),
  });
  if (!inserted) throw new Error("Ledger account could not be created.");
  return inserted.id;
}

export async function issueOrganizationCredits(input: {
  readonly actor: ApiActor;
  readonly personId: string;
  readonly credits: number;
  readonly expiresAt?: Date;
  readonly valueMinor?: number;
  readonly currency?: string;
  readonly valueSource?:
    "paid-credit-pack" | "refund-credit" | "membership-benefit";
  readonly sourceOrderId?: string;
  readonly reason: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}): Promise<OperatorMutationResult> {
  requireDatabase();
  const organizationId = requireOrganization(input.actor);
  const database = getDatabase();
  const relationship = await database
    .select({ personId: people.id })
    .from(people)
    .leftJoin(
      organizationParticipants,
      and(
        eq(organizationParticipants.personId, people.id),
        eq(organizationParticipants.organizationId, organizationId),
      ),
    )
    .leftJoin(
      organizationMemberships,
      and(
        eq(organizationMemberships.personId, people.id),
        eq(organizationMemberships.organizationId, organizationId),
        eq(organizationMemberships.active, true),
      ),
    )
    .where(
      and(
        eq(people.id, input.personId),
        or(
          sql`${organizationParticipants.id} IS NOT NULL`,
          sql`${organizationMemberships.id} IS NOT NULL`,
        ),
      ),
    )
    .limit(1);
  if (!relationship[0]) {
    throw new Error("This person is not connected to the organization.");
  }
  const valueMinor = input.valueMinor ?? 0;
  if (!Number.isSafeInteger(valueMinor) || valueMinor < 0) {
    throw new Error("Credit carrying value must be a nonnegative amount.");
  }
  if (
    (valueMinor > 0 &&
      (!input.currency || !/^[A-Z]{3}$/.test(input.currency))) ||
    (valueMinor === 0 && input.currency)
  ) {
    throw new Error(
      "Valued credits require an uppercase currency; promotional credits do not carry cash value.",
    );
  }
  if (valueMinor > 0 && !input.valueSource) {
    throw new Error("Valued credits require an accounting source.");
  }
  const unit = `${organizationId}:CREDIT`;
  const [
    controlAccountId,
    walletAccountId,
    refundExpenseId,
    deferredRevenueId,
  ] = await Promise.all([
    ensureLedgerAccount({
      organizationId,
      code: "CREDIT_ISSUANCE_CONTROL",
      name: "Credit issuance control",
      accountType: "memo",
      normalSide: "debit",
      unitKind: "organization-credit",
      unit,
    }),
    ensureLedgerAccount({
      organizationId,
      ownerPersonId: input.personId,
      code: `MEMBER_CREDITS_${input.personId}`,
      name: "Member credit wallet",
      accountType: "liability",
      normalSide: "credit",
      unitKind: "organization-credit",
      unit,
    }),
    input.valueSource === "refund-credit" && input.currency
      ? ensureLedgerAccount({
          organizationId,
          code: "REFUNDS_AND_RETURNS",
          name: "Refunds and returns",
          accountType: "expense",
          normalSide: "debit",
          unitKind: "money",
          unit: input.currency,
          currency: input.currency,
        })
      : Promise.resolve(undefined),
    input.valueSource === "refund-credit" && input.currency
      ? ensureLedgerAccount({
          organizationId,
          code: "DEFERRED_CREDIT_REVENUE",
          name: "Deferred organization-credit revenue",
          accountType: "liability",
          normalSide: "credit",
          unitKind: "money",
          unit: input.currency,
          currency: input.currency,
        })
      : Promise.resolve(undefined),
  ]);
  let wallet = await database.query.organizationWallets.findFirst({
    where: and(
      eq(organizationWallets.organizationId, organizationId),
      eq(organizationWallets.personId, input.personId),
    ),
  });
  if (!wallet) {
    const walletId = crypto.randomUUID();
    await database
      .insert(organizationWallets)
      .values({
        id: walletId,
        organizationId,
        personId: input.personId,
        creditLedgerAccountId: walletAccountId,
        unit,
      })
      .onConflictDoNothing();
    wallet = await database.query.organizationWallets.findFirst({
      where: and(
        eq(organizationWallets.organizationId, organizationId),
        eq(organizationWallets.personId, input.personId),
      ),
    });
  }
  if (!wallet) throw new Error("Organization wallet could not be created.");
  const journalId = crypto.randomUUID();
  const postings: LedgerPosting[] = [
    {
      accountId: controlAccountId,
      side: "debit",
      amount: input.credits,
      unit,
      unitKind: "organization-credit",
    },
    {
      accountId: walletAccountId,
      side: "credit",
      amount: input.credits,
      unit,
      unitKind: "organization-credit",
    },
  ];
  if (
    input.valueSource === "refund-credit" &&
    valueMinor > 0 &&
    input.currency &&
    refundExpenseId &&
    deferredRevenueId
  ) {
    postings.push(
      {
        accountId: refundExpenseId,
        side: "debit",
        amount: valueMinor,
        unit: input.currency,
        unitKind: "money",
        currency: input.currency,
      },
      {
        accountId: deferredRevenueId,
        side: "credit",
        amount: valueMinor,
        unit: input.currency,
        unitKind: "money",
        currency: input.currency,
      },
    );
  }
  assertBalancedJournal(postings);
  const grantId = crypto.randomUUID();
  await database.batch([
    database.insert(ledgerJournals).values({
      id: journalId,
      organizationId,
      idempotencyKey: input.requestId,
      sourceType: "manual-credit-adjustment",
      sourceId: grantId,
      description: input.reason,
      status: "draft",
      actorPersonId: input.actor.personId,
      occurredAt: input.now,
      metadata: {
        personId: input.personId,
        credits: input.credits,
        valueMinor,
        currency: input.currency,
        valueSource: input.valueSource,
        sourceOrderId: input.sourceOrderId,
        expiresAt: input.expiresAt?.toISOString(),
      },
    }),
    database.insert(ledgerEntries).values(
      postings.map((posting, sequence) => ({
        id: crypto.randomUUID(),
        organizationId,
        journalId,
        sequence,
        ...posting,
      })),
    ),
    database
      .update(ledgerJournals)
      .set({ status: "posted", postedAt: input.now })
      .where(eq(ledgerJournals.id, journalId)),
    database.insert(organizationCreditGrants).values({
      id: grantId,
      organizationId,
      organizationWalletId: wallet.id,
      sourceJournalId: journalId,
      sourceOrderId: input.sourceOrderId,
      initialCredits: input.credits,
      remainingCredits: input.credits,
      initialValueMinor: valueMinor,
      remainingValueMinor: valueMinor,
      currency: valueMinor > 0 ? input.currency : undefined,
      expiresAt: input.expiresAt,
    }),
    database
      .update(organizationWallets)
      .set({
        cachedAvailableCredits: wallet.cachedAvailableCredits + input.credits,
        cachedAt: input.now,
        updatedAt: input.now,
      })
      .where(eq(organizationWallets.id, wallet.id)),
    database.insert(auditLog).values({
      organizationId,
      actorPersonId: input.actor.personId,
      actorType: "person",
      action: "wallet.organization_credits_issued",
      entityType: "credit-adjustment",
      entityId: grantId,
      afterHash: stableHash({
        personId: input.personId,
        credits: input.credits,
        valueMinor,
        currency: input.currency,
        valueSource: input.valueSource,
        sourceOrderId: input.sourceOrderId,
        expiresAt: input.expiresAt?.toISOString(),
        journalId,
      }),
      reason: input.reason,
      traceId: input.requestId,
      ipAddress: input.ipAddress,
      createdAt: input.now,
    }),
  ]);
  return { id: grantId, entity: "credit-adjustment", status: "posted" };
}

async function loadOrganizationCalendarSession(input: {
  readonly organizationId: string;
  readonly sessionId: string;
}) {
  const session = await getDatabase()
    .select({
      session: sessions,
      organizationId: sql<
        string | null
      >`coalesce(${programs.organizationId}, ${eventTypes.organizationId}, ${venues.organizationId})`,
      venueName: venues.name,
      courtName: courts.name,
      coachName: people.displayName,
    })
    .from(sessions)
    .leftJoin(programs, eq(sessions.programId, programs.id))
    .leftJoin(eventTypes, eq(sessions.eventTypeId, eventTypes.id))
    .leftJoin(venues, eq(sessions.venueId, venues.id))
    .leftJoin(courts, eq(sessions.courtId, courts.id))
    .leftJoin(people, eq(sessions.coachPersonId, people.id))
    .where(eq(sessions.id, input.sessionId))
    .limit(1)
    .then((rows) => rows[0]);
  if (!session || session.organizationId !== input.organizationId) {
    throw new Error("Session was not found in this organization.");
  }
  return session;
}

function formatCalendarMoment(date: Date, timezone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: timezone,
    timeZoneName: "short",
  }).format(date);
}

async function queueCalendarNotifications(input: {
  readonly organizationId: string;
  readonly sessionId: string;
  readonly senderPersonId: string;
  readonly subject: string;
  readonly body: string;
  readonly kind: string;
  readonly now: Date;
  readonly personIds?: readonly string[];
}): Promise<number> {
  const database = getDatabase();
  const recipientRows =
    input.personIds && input.personIds.length > 0
      ? await database
          .select({
            personId: people.id,
            isMinor: people.isMinor,
          })
          .from(people)
          .where(inArray(people.id, [...new Set(input.personIds)]))
      : await database
          // A director who entered several teams is told once.
          .selectDistinct({
            personId: people.id,
            isMinor: people.isMinor,
          })
          .from(registrations)
          .innerJoin(people, eq(registrations.personId, people.id))
          .where(
            and(
              eq(registrations.sessionId, input.sessionId),
              inArray(registrations.status, [
                "pending",
                "confirmed",
                "waitlisted",
                "checked-in",
              ]),
            ),
          );
  if (recipientRows.length === 0) return 0;
  const minorIds = recipientRows
    .filter((recipient) => recipient.isMinor)
    .map((recipient) => recipient.personId);
  const guardianRows =
    minorIds.length === 0
      ? []
      : await database
          .select({
            minorId: guardianships.minorId,
            guardianId: guardianships.guardianId,
          })
          .from(guardianships)
          .where(
            and(
              inArray(guardianships.minorId, minorIds),
              eq(guardianships.verified, true),
              eq(guardianships.reviewStatus, "verified"),
            ),
          );
  const guardiansByMinor = new Map<string, string[]>();
  for (const row of guardianRows) {
    guardiansByMinor.set(row.minorId, [
      ...(guardiansByMinor.get(row.minorId) ?? []),
      row.guardianId,
    ]);
  }
  const notificationRows = recipientRows.flatMap((recipient) => {
    let guardianCopyPersonIds: readonly string[] = [];
    try {
      guardianCopyPersonIds = enforceGuardianCopies({
        recipientPersonId: recipient.personId,
        recipientIsMinor: recipient.isMinor,
        verifiedGuardianPersonIds:
          guardiansByMinor.get(recipient.personId) ?? [],
      }).guardianCopyPersonIds;
    } catch {
      // A minor without a verified guardian cannot receive direct operator
      // messaging yet. The audit trail still records the calendar change.
      return [];
    }
    return (["in-app", "push"] as const).map((channel) => ({
      id: crypto.randomUUID(),
      organizationId: input.organizationId,
      senderPersonId: input.senderPersonId,
      recipientPersonId: recipient.personId,
      guardianCopyPersonIds: [...guardianCopyPersonIds],
      channel,
      kind: input.kind,
      subject: input.subject,
      body: input.body,
      status: "queued",
      scheduledAt: input.now,
    }));
  });
  if (notificationRows.length > 0) {
    await database.insert(messages).values(notificationRows);
  }
  return new Set(notificationRows.map((row) => row.recipientPersonId)).size;
}

export async function addCalendarParticipant(input: {
  readonly actor: ApiActor;
  readonly sessionId: string;
  readonly personId: string;
  readonly reason: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}): Promise<OperatorMutationResult> {
  requireDatabase();
  const organizationId = requireOrganization(input.actor);
  const database = getDatabase();
  const calendarSession = await loadOrganizationCalendarSession({
    organizationId,
    sessionId: input.sessionId,
  });
  if (
    ["completed", "cancelled"].includes(calendarSession.session.status) ||
    calendarSession.session.endsAt <= input.now
  ) {
    throw new Error("Players cannot be added to a finished session.");
  }
  const connectedPerson = await database
    .select({
      personId: people.id,
      displayName: people.displayName,
    })
    .from(people)
    .leftJoin(
      organizationParticipants,
      and(
        eq(organizationParticipants.personId, people.id),
        eq(organizationParticipants.organizationId, organizationId),
        eq(organizationParticipants.status, "active"),
      ),
    )
    .leftJoin(
      organizationMemberships,
      and(
        eq(organizationMemberships.personId, people.id),
        eq(organizationMemberships.organizationId, organizationId),
        eq(organizationMemberships.active, true),
      ),
    )
    .where(
      and(
        eq(people.id, input.personId),
        or(
          sql`${organizationParticipants.id} IS NOT NULL`,
          sql`${organizationMemberships.id} IS NOT NULL`,
        ),
      ),
    )
    .limit(1)
    .then((rows) => rows[0]);
  if (!connectedPerson) {
    throw new Error("This person is not connected to the organization.");
  }
  const confirmedCount = await database
    .select({ count: sql<number>`count(*)::int` })
    .from(registrations)
    .where(
      and(
        eq(registrations.sessionId, input.sessionId),
        inArray(registrations.status, ["confirmed", "checked-in"]),
        sql`${registrations.personId} <> ${input.personId}`,
      ),
    )
    .then((rows) => rows[0]?.count ?? 0);
  if (confirmedCount >= calendarSession.session.capacity) {
    throw new Error("This session is full. Add the player to its waitlist.");
  }
  const registrationId = crypto.randomUUID();
  const eligibilityDecision = {
    source: "operator-calendar",
    status: "approved",
    recordedAt: input.now.toISOString(),
  };
  const [registration] = await database
    .insert(registrations)
    .values({
      id: registrationId,
      sessionId: input.sessionId,
      personId: input.personId,
      status: "confirmed",
      eligibilityDecision,
      overriddenByPersonId: input.actor.personId,
      overrideReason: input.reason,
    })
    .onConflictDoUpdate({
      target: [registrations.sessionId, registrations.personId],
      targetWhere: sql`NOT ${registrations.enteredByClub}`,
      set: {
        status: "confirmed",
        eligibilityDecision,
        overriddenByPersonId: input.actor.personId,
        overrideReason: input.reason,
        orderId: null,
        holdExpiresAt: null,
        updatedAt: input.now,
      },
    })
    .returning({ id: registrations.id });
  const resolvedRegistrationId = registration?.id ?? registrationId;
  await database.insert(auditLog).values({
    organizationId,
    actorPersonId: input.actor.personId,
    actorType: "person",
    action: "calendar.participant_added",
    entityType: "registration",
    entityId: resolvedRegistrationId,
    afterHash: stableHash({
      sessionId: input.sessionId,
      personId: input.personId,
      status: "confirmed",
    }),
    reason: input.reason,
    traceId: input.requestId,
    ipAddress: input.ipAddress,
    createdAt: input.now,
  });
  await queueCalendarNotifications({
    organizationId,
    sessionId: input.sessionId,
    senderPersonId: input.actor.personId,
    personIds: [input.personId],
    subject: `You're in: ${calendarSession.session.title}`,
    body: `${connectedPerson.displayName}, you were added to ${calendarSession.session.title} on ${formatCalendarMoment(calendarSession.session.startsAt, calendarSession.session.timezone)}.`,
    kind: "calendar-participant-added",
    now: input.now,
  });
  return {
    id: resolvedRegistrationId,
    entity: "registration",
    status: "confirmed",
  };
}

export async function removeCalendarParticipant(input: {
  readonly actor: ApiActor;
  readonly registrationId: string;
  readonly reason: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}): Promise<OperatorMutationResult> {
  requireDatabase();
  const organizationId = requireOrganization(input.actor);
  const database = getDatabase();
  const registration = await database
    .select({
      registration: registrations,
      sessionId: sessions.id,
      sessionTitle: sessions.title,
      sessionStartsAt: sessions.startsAt,
      sessionTimezone: sessions.timezone,
      personName: people.displayName,
      organizationId: sql<
        string | null
      >`coalesce(${programs.organizationId}, ${eventTypes.organizationId}, ${venues.organizationId})`,
    })
    .from(registrations)
    .innerJoin(sessions, eq(registrations.sessionId, sessions.id))
    .innerJoin(people, eq(registrations.personId, people.id))
    .leftJoin(programs, eq(sessions.programId, programs.id))
    .leftJoin(eventTypes, eq(sessions.eventTypeId, eventTypes.id))
    .leftJoin(venues, eq(sessions.venueId, venues.id))
    .where(eq(registrations.id, input.registrationId))
    .limit(1)
    .then((rows) => rows[0]);
  if (!registration || registration.organizationId !== organizationId) {
    throw new Error("Registration was not found in this organization.");
  }
  if (["cancelled", "refunded"].includes(registration.registration.status)) {
    throw new Error("This player has already left the session.");
  }
  await database.batch([
    database
      .update(registrations)
      .set({
        status: "cancelled",
        overriddenByPersonId: input.actor.personId,
        overrideReason: input.reason,
        updatedAt: input.now,
      })
      .where(eq(registrations.id, input.registrationId)),
    database.insert(auditLog).values({
      organizationId,
      actorPersonId: input.actor.personId,
      actorType: "person",
      action: "calendar.participant_removed",
      entityType: "registration",
      entityId: input.registrationId,
      beforeHash: stableHash({
        status: registration.registration.status,
        personId: registration.registration.personId,
      }),
      afterHash: stableHash({
        status: "cancelled",
        personId: registration.registration.personId,
      }),
      reason: input.reason,
      traceId: input.requestId,
      ipAddress: input.ipAddress,
      createdAt: input.now,
    }),
  ]);
  await queueCalendarNotifications({
    organizationId,
    sessionId: registration.sessionId,
    senderPersonId: input.actor.personId,
    personIds: [registration.registration.personId],
    subject: `Registration updated: ${registration.sessionTitle}`,
    body: `${registration.personName}, you were removed from ${registration.sessionTitle}, scheduled for ${formatCalendarMoment(registration.sessionStartsAt, registration.sessionTimezone)}. Contact the organizer if this was unexpected.`,
    kind: "calendar-participant-removed",
    now: input.now,
  });
  return {
    id: input.registrationId,
    entity: "registration",
    status: "cancelled",
  };
}

export async function cancelCalendarSession(input: {
  readonly actor: ApiActor;
  readonly sessionId: string;
  readonly reason: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}): Promise<OperatorMutationResult> {
  requireDatabase();
  const organizationId = requireOrganization(input.actor);
  const database = getDatabase();
  const calendarSession = await loadOrganizationCalendarSession({
    organizationId,
    sessionId: input.sessionId,
  });
  if (calendarSession.session.status === "cancelled") {
    throw new Error("This session is already cancelled.");
  }
  if (calendarSession.session.status === "completed") {
    throw new Error("A completed session cannot be cancelled.");
  }
  const recipientIds = await database
    .select({ personId: registrations.personId })
    .from(registrations)
    .where(
      and(
        eq(registrations.sessionId, input.sessionId),
        inArray(registrations.status, [
          "pending",
          "confirmed",
          "waitlisted",
          "checked-in",
        ]),
      ),
    )
    .then((rows) => rows.map((row) => row.personId));
  const cancellationKind =
    calendarSession.session.coachPersonId === input.actor.personId
      ? "coach"
      : /weather|rain|storm|wind|lightning|heat|cold/i.test(input.reason)
        ? "weather"
        : "operator";
  await database.batch([
    database
      .update(sessions)
      .set({ status: "cancelled", updatedAt: input.now })
      .where(eq(sessions.id, input.sessionId)),
    database
      .update(resourceReservations)
      .set({ status: "released", updatedAt: input.now })
      .where(
        and(
          eq(resourceReservations.organizationId, organizationId),
          eq(resourceReservations.sourceType, "session"),
          eq(resourceReservations.sourceId, input.sessionId),
          inArray(resourceReservations.status, ["held", "confirmed"]),
        ),
      ),
    database
      .update(inventoryReservations)
      .set({ status: "released", updatedAt: input.now })
      .where(
        and(
          eq(inventoryReservations.organizationId, organizationId),
          eq(inventoryReservations.sourceType, "session"),
          eq(inventoryReservations.sourceId, input.sessionId),
          inArray(inventoryReservations.status, ["held", "confirmed"]),
        ),
      ),
    database
      .insert(sessionOperations)
      .values({
        sessionId: input.sessionId,
        organizationId,
        cancellationKind,
        cancellationReason: input.reason,
        cancelledByPersonId: input.actor.personId,
        cancelledAt: input.now,
      })
      .onConflictDoUpdate({
        target: sessionOperations.sessionId,
        set: {
          cancellationKind,
          cancellationReason: input.reason,
          cancelledByPersonId: input.actor.personId,
          cancelledAt: input.now,
          updatedAt: input.now,
        },
      }),
    database.insert(auditLog).values({
      organizationId,
      actorPersonId: input.actor.personId,
      actorType: "person",
      action: "calendar.session_cancelled",
      entityType: "session",
      entityId: input.sessionId,
      beforeHash: stableHash({
        status: calendarSession.session.status,
      }),
      afterHash: stableHash({ status: "cancelled", cancellationKind }),
      reason: input.reason,
      traceId: input.requestId,
      ipAddress: input.ipAddress,
      createdAt: input.now,
    }),
  ]);
  await queueCalendarNotifications({
    organizationId,
    sessionId: input.sessionId,
    senderPersonId: input.actor.personId,
    personIds: recipientIds,
    subject: `Cancelled: ${calendarSession.session.title}`,
    body: `${calendarSession.session.title} on ${formatCalendarMoment(calendarSession.session.startsAt, calendarSession.session.timezone)} was cancelled. Reason: ${input.reason}`,
    kind: "calendar-session-cancelled",
    now: input.now,
  });
  return {
    id: input.sessionId,
    entity: "session",
    status: "cancelled",
  };
}

export async function createCalendarBlock(input: {
  readonly actor: ApiActor;
  readonly resourceType: "court" | "coach";
  readonly resourceId: string;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly mode: "blocked" | "maintenance";
  readonly reason: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}): Promise<OperatorMutationResult> {
  requireDatabase();
  const organizationId = requireOrganization(input.actor);
  const database = getDatabase();
  if (input.endsAt <= input.startsAt || input.endsAt <= input.now) {
    throw new Error("Blocked time must end in the future after it starts.");
  }
  const organization = await database.query.organizations.findFirst({
    where: eq(organizations.id, organizationId),
  });
  if (!organization) throw new Error("Organization was not found.");
  let resourceName: string;
  if (input.resourceType === "court") {
    const resource = await database
      .select({ name: courts.name })
      .from(courts)
      .innerJoin(venues, eq(courts.venueId, venues.id))
      .where(
        and(
          eq(courts.id, input.resourceId),
          eq(venues.organizationId, organizationId),
        ),
      )
      .limit(1)
      .then((rows) => rows[0]);
    if (!resource) throw new Error("Court was not found.");
    resourceName = resource.name;
  } else {
    const resource = await database
      .select({ name: people.displayName })
      .from(organizationMemberships)
      .innerJoin(people, eq(organizationMemberships.personId, people.id))
      .where(
        and(
          eq(organizationMemberships.organizationId, organizationId),
          eq(organizationMemberships.personId, input.resourceId),
          eq(organizationMemberships.active, true),
        ),
      )
      .limit(1)
      .then((rows) => rows[0]);
    if (!resource) throw new Error("Coach was not found.");
    resourceName = resource.name;
  }
  const conflict = await database
    .select({ id: resourceReservations.id })
    .from(resourceReservations)
    .where(
      and(
        eq(resourceReservations.organizationId, organizationId),
        eq(resourceReservations.resourceType, input.resourceType),
        eq(resourceReservations.resourceId, input.resourceId),
        inArray(resourceReservations.status, ["held", "confirmed"]),
        lt(resourceReservations.startsAt, input.endsAt),
        gt(resourceReservations.endsAt, input.startsAt),
      ),
    )
    .limit(1);
  if (conflict[0]) {
    throw new Error(
      `${resourceName} already has a reservation during this time.`,
    );
  }
  let schedule = await database.query.schedules.findFirst({
    where: and(
      eq(schedules.organizationId, organizationId),
      eq(schedules.resourceType, input.resourceType),
      eq(schedules.resourceId, input.resourceId),
    ),
  });
  if (!schedule) {
    const scheduleId = crypto.randomUUID();
    await database.insert(schedules).values({
      id: scheduleId,
      organizationId,
      name: `${resourceName} availability`,
      timezone: organization.timezone,
      resourceType: input.resourceType,
      resourceId: input.resourceId,
    });
    schedule = await database.query.schedules.findFirst({
      where: eq(schedules.id, scheduleId),
    });
  }
  if (!schedule) throw new Error("Resource schedule could not be created.");
  const blockId = crypto.randomUUID();
  await database.batch([
    database.insert(scheduleOverrides).values({
      id: blockId,
      scheduleId: schedule.id,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      mode: input.mode,
      reason: input.reason,
    }),
    database.insert(auditLog).values({
      organizationId,
      actorPersonId: input.actor.personId,
      actorType: "person",
      action: "calendar.time_blocked",
      entityType: "schedule-override",
      entityId: blockId,
      afterHash: stableHash({
        resourceType: input.resourceType,
        resourceId: input.resourceId,
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        mode: input.mode,
      }),
      reason: input.reason,
      traceId: input.requestId,
      ipAddress: input.ipAddress,
      createdAt: input.now,
    }),
  ]);
  return {
    id: blockId,
    entity: "schedule-override",
    status: input.mode,
  };
}

export async function createRecurringCalendarBlocks(input: {
  readonly actor: ApiActor;
  readonly resourceType: "court" | "coach";
  readonly resourceId: string;
  readonly blocks: readonly {
    readonly weekday: number;
    readonly startsAtMinute: number;
    readonly endsAtMinute: number;
  }[];
  readonly effectiveFrom?: string;
  readonly effectiveTo?: string;
  readonly mode: "blocked" | "maintenance";
  readonly reason: string;
  readonly confirmed: boolean;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}): Promise<OperatorMutationResult> {
  requireDatabase();
  if (!input.confirmed) {
    throw new Error("Review and confirm the proposed schedule before saving.");
  }
  if (input.blocks.length === 0 || input.blocks.length > 14) {
    throw new Error("Add between one and fourteen weekly schedule blocks.");
  }
  if (
    input.blocks.some(
      (block) =>
        block.weekday < 0 ||
        block.weekday > 6 ||
        block.startsAtMinute < 0 ||
        block.endsAtMinute > 1_440 ||
        block.endsAtMinute <= block.startsAtMinute,
    )
  ) {
    throw new Error("One or more weekly blocks has an invalid day or time.");
  }
  if (
    input.effectiveFrom &&
    input.effectiveTo &&
    input.effectiveTo < input.effectiveFrom
  ) {
    throw new Error("The schedule end date must be after its start date.");
  }
  const organizationId = requireOrganization(input.actor);
  const database = getDatabase();
  const organization = await database.query.organizations.findFirst({
    where: eq(organizations.id, organizationId),
  });
  if (!organization) throw new Error("Organization was not found.");
  let resourceName: string;
  if (input.resourceType === "court") {
    const resource = await database
      .select({ name: courts.name })
      .from(courts)
      .innerJoin(venues, eq(courts.venueId, venues.id))
      .where(
        and(
          eq(courts.id, input.resourceId),
          eq(venues.organizationId, organizationId),
        ),
      )
      .limit(1)
      .then((rows) => rows[0]);
    if (!resource) throw new Error("Court was not found.");
    resourceName = resource.name;
  } else {
    const resource = await database
      .select({ name: people.displayName })
      .from(organizationMemberships)
      .innerJoin(people, eq(organizationMemberships.personId, people.id))
      .where(
        and(
          eq(organizationMemberships.organizationId, organizationId),
          eq(organizationMemberships.personId, input.resourceId),
          eq(organizationMemberships.active, true),
        ),
      )
      .limit(1)
      .then((rows) => rows[0]);
    if (!resource) throw new Error("Coach was not found.");
    resourceName = resource.name;
  }
  let schedule = await database.query.schedules.findFirst({
    where: and(
      eq(schedules.organizationId, organizationId),
      eq(schedules.resourceType, input.resourceType),
      eq(schedules.resourceId, input.resourceId),
    ),
  });
  if (!schedule) {
    const scheduleId = crypto.randomUUID();
    await database.insert(schedules).values({
      id: scheduleId,
      organizationId,
      name: `${resourceName} availability`,
      timezone: organization.timezone,
      resourceType: input.resourceType,
      resourceId: input.resourceId,
    });
    schedule = await database.query.schedules.findFirst({
      where: eq(schedules.id, scheduleId),
    });
  }
  if (!schedule) throw new Error("Resource schedule could not be created.");
  const uniqueBlocks = [
    ...new Map(
      input.blocks.map((block) => [
        `${block.weekday}:${block.startsAtMinute}:${block.endsAtMinute}`,
        block,
      ]),
    ).values(),
  ];
  const blockRows = uniqueBlocks.map((block) => ({
    id: crypto.randomUUID(),
    scheduleId: schedule.id,
    weekday: block.weekday,
    startsAtMinute: block.startsAtMinute,
    endsAtMinute: block.endsAtMinute,
    mode: input.mode,
    effectiveFrom: input.effectiveFrom,
    effectiveTo: input.effectiveTo,
  }));
  const tx = getTransactionalDatabase();
  await tx.transaction(async (transaction) => {
    await transaction.insert(scheduleBlocks).values(blockRows);
    await transaction.insert(auditLog).values({
      organizationId,
      actorPersonId: input.actor.personId,
      actorType: "person",
      action: "calendar.recurring_blocks_created",
      entityType: "schedule",
      entityId: schedule.id,
      afterHash: stableHash({
        resourceType: input.resourceType,
        resourceId: input.resourceId,
        blocks: blockRows,
      }),
      reason: input.reason,
      traceId: input.requestId,
      ipAddress: input.ipAddress,
      createdAt: input.now,
    });
  });
  return {
    id: schedule.id,
    entity: "schedule",
    status: `${blockRows.length}-blocks-created`,
  };
}

export async function addCalendarEquipment(input: {
  readonly actor: ApiActor;
  readonly sessionId: string;
  readonly inventoryStockItemId: string;
  readonly quantity: number;
  readonly reason: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}): Promise<OperatorMutationResult> {
  requireDatabase();
  const organizationId = requireOrganization(input.actor);
  const database = getDatabase();
  const calendarSession = await loadOrganizationCalendarSession({
    organizationId,
    sessionId: input.sessionId,
  });
  if (!Number.isSafeInteger(input.quantity) || input.quantity <= 0) {
    throw new Error("Equipment quantity must be a positive whole number.");
  }
  const stock = await database
    .select({
      stock: inventoryStockItems,
      itemTitle: catalogItems.title,
      variantTitle: catalogVariants.title,
    })
    .from(inventoryStockItems)
    .innerJoin(
      catalogVariants,
      eq(inventoryStockItems.catalogVariantId, catalogVariants.id),
    )
    .innerJoin(catalogItems, eq(catalogVariants.catalogItemId, catalogItems.id))
    .where(
      and(
        eq(inventoryStockItems.id, input.inventoryStockItemId),
        eq(inventoryStockItems.organizationId, organizationId),
      ),
    )
    .limit(1)
    .then((rows) => rows[0]);
  if (!stock || stock.stock.purpose === "sale") {
    throw new Error("Choose equipment configured for operations or coaching.");
  }
  const reservedQuantity = await database
    .select({
      quantity: sql<number>`coalesce(sum(${inventoryReservations.quantity}), 0)::int`,
    })
    .from(inventoryReservations)
    .where(
      and(
        eq(
          inventoryReservations.inventoryStockItemId,
          input.inventoryStockItemId,
        ),
        inArray(inventoryReservations.status, ["held", "confirmed"]),
        lt(inventoryReservations.startsAt, calendarSession.session.endsAt),
        gt(inventoryReservations.endsAt, calendarSession.session.startsAt),
      ),
    )
    .then((rows) => rows[0]?.quantity ?? 0);
  if (reservedQuantity + input.quantity > stock.stock.quantityOnHand) {
    throw new Error(
      `Only ${Math.max(0, stock.stock.quantityOnHand - reservedQuantity)} available during this session.`,
    );
  }
  const reservationId = crypto.randomUUID();
  await database.batch([
    database.insert(inventoryReservations).values({
      id: reservationId,
      organizationId,
      inventoryStockItemId: input.inventoryStockItemId,
      quantity: input.quantity,
      startsAt: calendarSession.session.startsAt,
      endsAt: calendarSession.session.endsAt,
      sourceType: "session",
      sourceId: input.sessionId,
      status: "confirmed",
    }),
    database.insert(auditLog).values({
      organizationId,
      actorPersonId: input.actor.personId,
      actorType: "person",
      action: "calendar.equipment_added",
      entityType: "inventory-reservation",
      entityId: reservationId,
      afterHash: stableHash({
        sessionId: input.sessionId,
        inventoryStockItemId: input.inventoryStockItemId,
        quantity: input.quantity,
      }),
      reason: input.reason,
      traceId: input.requestId,
      ipAddress: input.ipAddress,
      createdAt: input.now,
    }),
  ]);
  const label =
    stock.variantTitle === "Default"
      ? stock.itemTitle
      : `${stock.itemTitle} · ${stock.variantTitle}`;
  await queueCalendarNotifications({
    organizationId,
    sessionId: input.sessionId,
    senderPersonId: input.actor.personId,
    subject: `Equipment updated: ${calendarSession.session.title}`,
    body: `${input.quantity} × ${label} was added to ${calendarSession.session.title}.`,
    kind: "calendar-equipment-added",
    now: input.now,
  });
  return {
    id: reservationId,
    entity: "inventory-reservation",
    status: "confirmed",
  };
}

export async function removeCalendarEquipment(input: {
  readonly actor: ApiActor;
  readonly reservationId: string;
  readonly reason: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}): Promise<OperatorMutationResult> {
  requireDatabase();
  const organizationId = requireOrganization(input.actor);
  const database = getDatabase();
  const reservation = await database
    .select({
      reservation: inventoryReservations,
      itemTitle: catalogItems.title,
      variantTitle: catalogVariants.title,
    })
    .from(inventoryReservations)
    .innerJoin(
      inventoryStockItems,
      eq(inventoryReservations.inventoryStockItemId, inventoryStockItems.id),
    )
    .innerJoin(
      catalogVariants,
      eq(inventoryStockItems.catalogVariantId, catalogVariants.id),
    )
    .innerJoin(catalogItems, eq(catalogVariants.catalogItemId, catalogItems.id))
    .where(
      and(
        eq(inventoryReservations.id, input.reservationId),
        eq(inventoryReservations.organizationId, organizationId),
        eq(inventoryReservations.sourceType, "session"),
      ),
    )
    .limit(1)
    .then((rows) => rows[0]);
  if (!reservation) {
    throw new Error("Equipment reservation was not found.");
  }
  if (!["held", "confirmed"].includes(reservation.reservation.status)) {
    throw new Error("This equipment is no longer reserved.");
  }
  const calendarSession = await loadOrganizationCalendarSession({
    organizationId,
    sessionId: reservation.reservation.sourceId,
  });
  await database.batch([
    database
      .update(inventoryReservations)
      .set({ status: "released", updatedAt: input.now })
      .where(eq(inventoryReservations.id, input.reservationId)),
    database.insert(auditLog).values({
      organizationId,
      actorPersonId: input.actor.personId,
      actorType: "person",
      action: "calendar.equipment_removed",
      entityType: "inventory-reservation",
      entityId: input.reservationId,
      beforeHash: stableHash({
        status: reservation.reservation.status,
        quantity: reservation.reservation.quantity,
      }),
      afterHash: stableHash({ status: "released" }),
      reason: input.reason,
      traceId: input.requestId,
      ipAddress: input.ipAddress,
      createdAt: input.now,
    }),
  ]);
  const label =
    reservation.variantTitle === "Default"
      ? reservation.itemTitle
      : `${reservation.itemTitle} · ${reservation.variantTitle}`;
  await queueCalendarNotifications({
    organizationId,
    sessionId: calendarSession.session.id,
    senderPersonId: input.actor.personId,
    subject: `Equipment updated: ${calendarSession.session.title}`,
    body: `${reservation.reservation.quantity} × ${label} was removed from ${calendarSession.session.title}.`,
    kind: "calendar-equipment-removed",
    now: input.now,
  });
  return {
    id: input.reservationId,
    entity: "inventory-reservation",
    status: "released",
  };
}

export async function proposeCalendarChange(input: {
  readonly actor: ApiActor;
  readonly sessionId: string;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly courtId?: string;
  readonly coachPersonId?: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}): Promise<OperatorMutationResult> {
  requireDatabase();
  const organizationId = requireOrganization(input.actor);
  const database = getDatabase();
  const session = await database
    .select({
      session: sessions,
      organizationId: sql<string>`coalesce(${programs.organizationId}, ${eventTypes.organizationId}, ${venues.organizationId})`,
    })
    .from(sessions)
    .leftJoin(programs, eq(sessions.programId, programs.id))
    .leftJoin(eventTypes, eq(sessions.eventTypeId, eventTypes.id))
    .leftJoin(venues, eq(sessions.venueId, venues.id))
    .where(eq(sessions.id, input.sessionId))
    .limit(1)
    .then((rows) => rows[0]);
  if (!session || session.organizationId !== organizationId) {
    throw new Error("Session was not found in this organization.");
  }
  if (input.endsAt <= input.startsAt || input.startsAt <= input.now) {
    throw new Error("The proposed time must be in the future and end later.");
  }
  const resourceCandidates = [
    input.courtId ? { type: "court" as const, id: input.courtId } : undefined,
    input.coachPersonId
      ? { type: "coach" as const, id: input.coachPersonId }
      : undefined,
  ].filter(
    (value): value is { type: "court" | "coach"; id: string } =>
      value !== undefined,
  );
  const conflicts: string[] = [];
  for (const resource of resourceCandidates) {
    const existing = await database
      .select({ id: resourceReservations.id })
      .from(resourceReservations)
      .where(
        and(
          eq(resourceReservations.organizationId, organizationId),
          eq(resourceReservations.resourceType, resource.type),
          eq(resourceReservations.resourceId, resource.id),
          inArray(resourceReservations.status, ["held", "confirmed"]),
          lt(resourceReservations.startsAt, input.endsAt),
          gt(resourceReservations.endsAt, input.startsAt),
          sql`${resourceReservations.sourceId} <> ${input.sessionId}`,
        ),
      )
      .limit(1);
    if (existing[0]) conflicts.push(`${resource.type} is already reserved`);
  }
  const notificationCount = await database
    .select({ count: sql<number>`count(*)::int` })
    .from(registrations)
    .where(
      and(
        eq(registrations.sessionId, input.sessionId),
        inArray(registrations.status, [
          "confirmed",
          "waitlisted",
          "checked-in",
        ]),
      ),
    )
    .then((rows) => rows[0]?.count ?? 0);
  const proposalId = crypto.randomUUID();
  const conflictSummary = {
    conflicts,
    notifications: notificationCount,
    reservations: resourceCandidates.length,
  };
  await database.batch([
    database.insert(calendarChangeProposals).values({
      id: proposalId,
      organizationId,
      sessionId: input.sessionId,
      originalStartsAt: session.session.startsAt,
      originalEndsAt: session.session.endsAt,
      proposedStartsAt: input.startsAt,
      proposedEndsAt: input.endsAt,
      proposedCourtId: input.courtId,
      proposedCoachPersonId: input.coachPersonId,
      conflictSummary,
      createdByPersonId: input.actor.personId,
      expiresAt: new Date(input.now.getTime() + 30 * 60_000),
    }),
    database.insert(auditLog).values({
      organizationId,
      actorPersonId: input.actor.personId,
      actorType: "person",
      action: "calendar.change_proposed",
      entityType: "calendar-change",
      entityId: proposalId,
      beforeHash: stableHash({
        startsAt: session.session.startsAt,
        endsAt: session.session.endsAt,
        courtId: session.session.courtId,
        coachPersonId: session.session.coachPersonId,
      }),
      afterHash: stableHash({
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        courtId: input.courtId,
        coachPersonId: input.coachPersonId,
        conflictSummary,
      }),
      reason:
        "Operator dragged or edited a calendar item; no schedule changed yet.",
      traceId: input.requestId,
      ipAddress: input.ipAddress,
      createdAt: input.now,
    }),
  ]);
  return {
    id: proposalId,
    entity: "calendar-change",
    status: conflicts.length === 0 ? "ready-to-confirm" : "conflict",
  };
}

export async function confirmCalendarChange(input: {
  readonly actor: ApiActor;
  readonly proposalId: string;
  readonly confirmed: boolean;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}): Promise<OperatorMutationResult> {
  requireDatabase();
  const organizationId = requireOrganization(input.actor);
  const database = getDatabase();
  const proposal = await database.query.calendarChangeProposals.findFirst({
    where: eq(calendarChangeProposals.id, input.proposalId),
  });
  if (!proposal || proposal.organizationId !== organizationId) {
    throw new Error("Calendar proposal was not found.");
  }
  if (!input.confirmed) throw new Error("Confirm the calendar change.");
  if (proposal.status !== "proposed" || proposal.expiresAt <= input.now) {
    throw new Error("This calendar proposal is no longer active.");
  }
  if (proposal.conflictSummary.conflicts.length > 0) {
    throw new Error(
      "Resolve the resource conflicts before moving this session.",
    );
  }
  const calendarSession = await loadOrganizationCalendarSession({
    organizationId,
    sessionId: proposal.sessionId,
  });
  const reservations = [
    proposal.proposedCourtId
      ? {
          type: "court" as const,
          id: proposal.proposedCourtId,
        }
      : undefined,
    proposal.proposedCoachPersonId
      ? {
          type: "coach" as const,
          id: proposal.proposedCoachPersonId,
        }
      : undefined,
  ].filter(
    (value): value is { type: "court" | "coach"; id: string } =>
      value !== undefined,
  );
  await database.batch([
    database
      .update(resourceReservations)
      .set({ status: "released", updatedAt: input.now })
      .where(
        and(
          eq(resourceReservations.organizationId, organizationId),
          eq(resourceReservations.sourceType, "session"),
          eq(resourceReservations.sourceId, proposal.sessionId),
          inArray(resourceReservations.status, ["held", "confirmed"]),
        ),
      ),
    reservations.length > 0
      ? database.insert(resourceReservations).values(
          reservations.map((reservation) => ({
            id: crypto.randomUUID(),
            organizationId,
            resourceType: reservation.type,
            resourceId: reservation.id,
            startsAt: proposal.proposedStartsAt,
            endsAt: proposal.proposedEndsAt,
            sourceType: "session",
            sourceId: proposal.sessionId,
            status: "confirmed" as const,
            idempotencyKey: `${input.requestId}:${reservation.type}`,
          })),
        )
      : database
          .update(sessions)
          .set({ updatedAt: input.now })
          .where(sql`false`),
    database
      .update(sessions)
      .set({
        startsAt: proposal.proposedStartsAt,
        endsAt: proposal.proposedEndsAt,
        courtId: proposal.proposedCourtId,
        coachPersonId: proposal.proposedCoachPersonId,
        updatedAt: input.now,
      })
      .where(eq(sessions.id, proposal.sessionId)),
    database
      .update(calendarChangeProposals)
      .set({
        status: "confirmed",
        confirmedAt: input.now,
        updatedAt: input.now,
      })
      .where(eq(calendarChangeProposals.id, proposal.id)),
    database.insert(auditLog).values({
      organizationId,
      actorPersonId: input.actor.personId,
      actorType: "person",
      action: "calendar.change_confirmed",
      entityType: "calendar-change",
      entityId: proposal.id,
      afterHash: stableHash({
        sessionId: proposal.sessionId,
        startsAt: proposal.proposedStartsAt,
        endsAt: proposal.proposedEndsAt,
        courtId: proposal.proposedCourtId,
        coachPersonId: proposal.proposedCoachPersonId,
        notificationCount: proposal.conflictSummary.notifications,
      }),
      reason:
        "Operator confirmed the time, resource reservations, and notification impact.",
      traceId: input.requestId,
      ipAddress: input.ipAddress,
      createdAt: input.now,
    }),
  ]);
  await queueCalendarNotifications({
    organizationId,
    sessionId: proposal.sessionId,
    senderPersonId: input.actor.personId,
    subject: `Schedule updated: ${calendarSession.session.title}`,
    body: `${calendarSession.session.title} is now scheduled for ${formatCalendarMoment(proposal.proposedStartsAt, calendarSession.session.timezone)}.`,
    kind: "calendar-session-rescheduled",
    now: input.now,
  });
  return {
    id: proposal.id,
    entity: "calendar-change",
    status: "confirmed",
  };
}

async function postFullCatalogOrderReversal(input: {
  readonly organizationId: string;
  readonly orderId: string;
  readonly refundId: string;
  readonly actorPersonId: string;
  readonly requestId: string;
  readonly reason: string;
  readonly now: Date;
}): Promise<string | undefined> {
  const database = getDatabase();
  const sourceJournal = await database.query.ledgerJournals.findFirst({
    where: and(
      eq(ledgerJournals.organizationId, input.organizationId),
      eq(ledgerJournals.sourceType, "catalog-order"),
      eq(ledgerJournals.sourceId, input.orderId),
      eq(ledgerJournals.status, "posted"),
    ),
  });
  if (!sourceJournal) return undefined;
  const sourceEntries = await database
    .select()
    .from(ledgerEntries)
    .where(eq(ledgerEntries.journalId, sourceJournal.id))
    .orderBy(asc(ledgerEntries.sequence));
  const reversed = reverseLedgerPostings(
    sourceEntries.map((entry): LedgerPosting => ({
      accountId: entry.accountId,
      side: entry.side,
      amount: entry.amount,
      unit: entry.unit,
      unitKind: entry.unitKind,
      currency: entry.currency ?? undefined,
    })),
  );
  const journalId = crypto.randomUUID();
  await database.batch([
    database.insert(ledgerJournals).values({
      id: journalId,
      organizationId: input.organizationId,
      idempotencyKey: input.requestId,
      sourceType: "refund",
      sourceId: input.refundId,
      description: `Full catalog-order reversal · ${input.reason}`,
      status: "draft",
      reversalOfJournalId: sourceJournal.id,
      actorPersonId: input.actorPersonId,
      occurredAt: input.now,
      metadata: {
        orderId: input.orderId,
        originalJournalId: sourceJournal.id,
      },
    }),
    database.insert(ledgerEntries).values(
      reversed.map((posting, sequence) => ({
        id: crypto.randomUUID(),
        organizationId: input.organizationId,
        journalId,
        sequence,
        ...posting,
      })),
    ),
    database
      .update(ledgerJournals)
      .set({ status: "posted", postedAt: input.now })
      .where(eq(ledgerJournals.id, journalId)),
  ]);
  return journalId;
}

async function assertUnusedCreditPackIsRefundable(input: {
  readonly organizationId: string;
  readonly orderId: string;
}): Promise<typeof organizationCreditGrants.$inferSelect> {
  const grant = await getDatabase().query.organizationCreditGrants.findFirst({
    where: and(
      eq(organizationCreditGrants.organizationId, input.organizationId),
      eq(organizationCreditGrants.sourceOrderId, input.orderId),
    ),
  });
  if (
    !grant ||
    grant.status !== "active" ||
    grant.remainingCredits !== grant.initialCredits ||
    grant.remainingValueMinor !== grant.initialValueMinor
  ) {
    throw new Error(
      "Credit packs can only be returned to the original payment before any credits are used.",
    );
  }
  return grant;
}

async function reverseUnusedCreditPackGrant(input: {
  readonly organizationId: string;
  readonly orderId: string;
  readonly refundId: string;
  readonly actorPersonId: string;
  readonly requestId: string;
  readonly reason: string;
  readonly now: Date;
}): Promise<string> {
  const database = getDatabase();
  const grant = await assertUnusedCreditPackIsRefundable(input);
  const wallet = await database.query.organizationWallets.findFirst({
    where: and(
      eq(organizationWallets.id, grant.organizationWalletId),
      eq(organizationWallets.organizationId, input.organizationId),
    ),
  });
  if (!wallet) throw new Error("The organization credit wallet was not found.");
  const sourceEntries = await database
    .select()
    .from(ledgerEntries)
    .where(eq(ledgerEntries.journalId, grant.sourceJournalId))
    .orderBy(asc(ledgerEntries.sequence));
  const reversed = reverseLedgerPostings(
    sourceEntries.map((entry): LedgerPosting => ({
      accountId: entry.accountId,
      side: entry.side,
      amount: entry.amount,
      unit: entry.unit,
      unitKind: entry.unitKind,
      currency: entry.currency ?? undefined,
    })),
  );
  const journalId = crypto.randomUUID();
  await database.batch([
    database.insert(ledgerJournals).values({
      id: journalId,
      organizationId: input.organizationId,
      idempotencyKey: input.requestId,
      sourceType: "refund",
      sourceId: input.refundId,
      description: `Credit-pack grant reversal · ${input.reason}`,
      status: "draft",
      reversalOfJournalId: grant.sourceJournalId,
      actorPersonId: input.actorPersonId,
      occurredAt: input.now,
      metadata: {
        orderId: input.orderId,
        creditGrantId: grant.id,
        originalJournalId: grant.sourceJournalId,
      },
    }),
    database.insert(ledgerEntries).values(
      reversed.map((posting, sequence) => ({
        id: crypto.randomUUID(),
        organizationId: input.organizationId,
        journalId,
        sequence,
        ...posting,
      })),
    ),
    database
      .update(ledgerJournals)
      .set({ status: "posted", postedAt: input.now })
      .where(eq(ledgerJournals.id, journalId)),
    database
      .update(organizationCreditGrants)
      .set({
        status: "reversed",
        remainingCredits: 0,
        remainingValueMinor: 0,
        updatedAt: input.now,
      })
      .where(eq(organizationCreditGrants.id, grant.id)),
    database
      .update(organizationWallets)
      .set({
        cachedAvailableCredits: Math.max(
          0,
          wallet.cachedAvailableCredits - grant.initialCredits,
        ),
        cachedAt: input.now,
        updatedAt: input.now,
      })
      .where(eq(organizationWallets.id, wallet.id)),
  ]);
  return journalId;
}

async function postMoneyRefundJournal(input: {
  readonly organizationId: string;
  readonly actorPersonId: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly refundId: string;
  readonly requestId: string;
  readonly reason: string;
  readonly now: Date;
}): Promise<string> {
  const [refundExpenseId, stripeClearingId] = await Promise.all([
    ensureLedgerAccount({
      organizationId: input.organizationId,
      code: "REFUNDS_AND_RETURNS",
      name: "Refunds and returns",
      accountType: "expense",
      normalSide: "debit",
      unitKind: "money",
      unit: input.currency,
      currency: input.currency,
    }),
    ensureLedgerAccount({
      organizationId: input.organizationId,
      code: "STRIPE_CLEARING",
      name: "Payment processor clearing",
      accountType: "asset",
      normalSide: "debit",
      unitKind: "money",
      unit: input.currency,
      currency: input.currency,
    }),
  ]);
  const journalId = crypto.randomUUID();
  const postings: readonly LedgerPosting[] = [
    {
      accountId: refundExpenseId,
      side: "debit",
      amount: input.amountMinor,
      unit: input.currency,
      unitKind: "money",
      currency: input.currency,
    },
    {
      accountId: stripeClearingId,
      side: "credit",
      amount: input.amountMinor,
      unit: input.currency,
      unitKind: "money",
      currency: input.currency,
    },
  ];
  assertBalancedJournal(postings);
  const database = getDatabase();
  await database.batch([
    database.insert(ledgerJournals).values({
      id: journalId,
      organizationId: input.organizationId,
      idempotencyKey: input.requestId,
      sourceType: "refund",
      sourceId: input.refundId,
      description: input.reason,
      status: "draft",
      actorPersonId: input.actorPersonId,
      occurredAt: input.now,
    }),
    database.insert(ledgerEntries).values(
      postings.map((posting, sequence) => ({
        id: crypto.randomUUID(),
        organizationId: input.organizationId,
        journalId,
        sequence,
        ...posting,
      })),
    ),
    database
      .update(ledgerJournals)
      .set({ status: "posted", postedAt: input.now })
      .where(eq(ledgerJournals.id, journalId)),
  ]);
  return journalId;
}

interface RestoredOrganizationCredits {
  readonly credits: number;
  readonly valueMinor: number;
  readonly creditJournalId: string;
  readonly moneyJournalIds: readonly string[];
}

async function restoreRedeemedOrganizationCredits(input: {
  readonly organizationId: string;
  readonly orderId: string;
  readonly refundId: string;
  readonly currency: string;
  readonly fulfillmentId?: string;
  readonly actorPersonId: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly reason: string;
  readonly now: Date;
}): Promise<RestoredOrganizationCredits> {
  const database = getTransactionalDatabase();
  return database.transaction(async (transaction) => {
    await transaction.execute(sql`
      SELECT id
      FROM organization_credit_applications
      WHERE organization_id = ${input.organizationId}::uuid
        AND order_id = ${input.orderId}::uuid
        AND restored_at IS NULL
      FOR UPDATE
    `);
    const applications = await transaction
      .select()
      .from(organizationCreditApplications)
      .where(
        and(
          eq(
            organizationCreditApplications.organizationId,
            input.organizationId,
          ),
          eq(organizationCreditApplications.orderId, input.orderId),
          isNull(organizationCreditApplications.restoredAt),
        ),
      );
    if (applications.length === 0) {
      throw new Error("The organization credits have already been restored.");
    }
    for (const grantId of [
      ...new Set(
        applications.map(
          (application) => application.organizationCreditGrantId,
        ),
      ),
    ]) {
      await transaction.execute(sql`
        SELECT id
        FROM organization_credit_grants
        WHERE id = ${grantId}::uuid
          AND organization_id = ${input.organizationId}::uuid
        FOR UPDATE
      `);
    }
    for (const walletId of [
      ...new Set(
        applications.map((application) => application.organizationWalletId),
      ),
    ]) {
      await transaction.execute(sql`
        SELECT id
        FROM organization_wallets
        WHERE id = ${walletId}::uuid
          AND organization_id = ${input.organizationId}::uuid
        FOR UPDATE
      `);
    }
    const creditJournalIds = [
      ...new Set(applications.map((application) => application.journalId)),
    ];
    if (creditJournalIds.length !== 1) {
      throw new Error(
        "This order has an ambiguous credit redemption. No wallet changes were made.",
      );
    }
    const originalCreditJournalId = creditJournalIds[0]!;
    const originalCreditEntries = await transaction
      .select()
      .from(ledgerEntries)
      .where(eq(ledgerEntries.journalId, originalCreditJournalId))
      .orderBy(asc(ledgerEntries.sequence));
    if (originalCreditEntries.length === 0) {
      throw new Error("The original credit redemption journal is missing.");
    }
    // A headcount settlement may already have handed part of this redemption
    // back. Only what is still redeemed is restored here.
    const credits = applications.reduce(
      (total, application) =>
        total + application.credits - application.returnedCredits,
      0,
    );
    const valueMinor = applications.reduce(
      (total, application) =>
        total + application.valueMinor - application.returnedValueMinor,
      0,
    );
    const redeemedCredits = applications.reduce(
      (total, application) => total + application.credits,
      0,
    );
    if (credits <= 0) {
      throw new Error("The organization credits have already been restored.");
    }
    if (
      credits !== redeemedCredits &&
      originalCreditEntries.some((entry) => entry.amount !== redeemedCredits)
    ) {
      throw new Error(
        "This partially settled redemption cannot be restored automatically. No wallet changes were made.",
      );
    }
    const creditPostings = reverseLedgerPostings(
      originalCreditEntries.map((entry): LedgerPosting => ({
        accountId: entry.accountId,
        side: entry.side,
        amount: credits === redeemedCredits ? entry.amount : credits,
        unit: entry.unit,
        unitKind: entry.unitKind,
        currency: entry.currency ?? undefined,
      })),
    );
    assertBalancedJournal(creditPostings);
    const creditJournalId = crypto.randomUUID();
    // The ledger guard only accepts entries on a draft journal, so the journal
    // is posted after its entries exist.
    await transaction.insert(ledgerJournals).values({
      id: creditJournalId,
      organizationId: input.organizationId,
      idempotencyKey: `${input.requestId}:credit-restore`,
      sourceType: "catalog-credit-restoration",
      sourceId: input.orderId,
      description: `Restore redeemed organization credits · ${input.reason}`,
      status: "draft",
      reversalOfJournalId: originalCreditJournalId,
      actorPersonId: input.actorPersonId,
      occurredAt: input.now,
      metadata: { orderId: input.orderId },
    });
    await transaction.insert(ledgerEntries).values(
      creditPostings.map((posting, sequence) => ({
        id: crypto.randomUUID(),
        organizationId: input.organizationId,
        journalId: creditJournalId,
        sequence,
        ...posting,
      })),
    );
    await transaction
      .update(ledgerJournals)
      .set({ status: "posted", postedAt: input.now })
      .where(eq(ledgerJournals.id, creditJournalId));

    const moneySourceJournals = await transaction
      .select()
      .from(ledgerJournals)
      .where(
        and(
          eq(ledgerJournals.organizationId, input.organizationId),
          eq(ledgerJournals.sourceType, "catalog-credit-revenue"),
          eq(ledgerJournals.sourceId, input.orderId),
          eq(ledgerJournals.status, "posted"),
        ),
      );
    const moneyJournalIds: string[] = [];
    for (const sourceJournal of moneySourceJournals) {
      const sourceEntries = await transaction
        .select()
        .from(ledgerEntries)
        .where(eq(ledgerEntries.journalId, sourceJournal.id))
        .orderBy(asc(ledgerEntries.sequence));
      if (sourceEntries.length === 0) continue;
      const partiallySettled = credits !== redeemedCredits;
      // Value already reversed by a headcount settlement stays reversed.
      if (partiallySettled && valueMinor <= 0) continue;
      if (partiallySettled && moneySourceJournals.length !== 1) {
        throw new Error(
          "This partially settled redemption has an ambiguous value journal. No wallet changes were made.",
        );
      }
      const postings = reverseLedgerPostings(
        sourceEntries.map((entry): LedgerPosting => ({
          accountId: entry.accountId,
          side: entry.side,
          amount: partiallySettled ? valueMinor : entry.amount,
          unit: entry.unit,
          unitKind: entry.unitKind,
          currency: entry.currency ?? undefined,
        })),
      );
      assertBalancedJournal(postings);
      const journalId = crypto.randomUUID();
      moneyJournalIds.push(journalId);
      await transaction.insert(ledgerJournals).values({
        id: journalId,
        organizationId: input.organizationId,
        idempotencyKey: `${input.requestId}:value-restore:${moneyJournalIds.length}`,
        sourceType: "catalog-credit-value-restoration",
        sourceId: input.orderId,
        description: `Reverse recognized credit value · ${input.reason}`,
        status: "draft",
        reversalOfJournalId: sourceJournal.id,
        actorPersonId: input.actorPersonId,
        occurredAt: input.now,
        metadata: { orderId: input.orderId },
      });
      await transaction.insert(ledgerEntries).values(
        postings.map((posting, sequence) => ({
          id: crypto.randomUUID(),
          organizationId: input.organizationId,
          journalId,
          sequence,
          ...posting,
        })),
      );
      await transaction
        .update(ledgerJournals)
        .set({ status: "posted", postedAt: input.now })
        .where(eq(ledgerJournals.id, journalId));
    }

    for (const application of applications) {
      const grant = await transaction.query.organizationCreditGrants.findFirst({
        where: and(
          eq(
            organizationCreditGrants.id,
            application.organizationCreditGrantId,
          ),
          eq(organizationCreditGrants.organizationId, input.organizationId),
        ),
      });
      if (!grant) throw new Error("The original credit grant is missing.");
      const restoredCredits =
        grant.remainingCredits +
        application.credits -
        application.returnedCredits;
      const restoredValue =
        grant.remainingValueMinor +
        application.valueMinor -
        application.returnedValueMinor;
      if (
        restoredCredits > grant.initialCredits ||
        restoredValue > grant.initialValueMinor
      ) {
        throw new Error(
          "Restoring this redemption would overstate the original credit grant.",
        );
      }
      await transaction
        .update(organizationCreditGrants)
        .set({
          remainingCredits: restoredCredits,
          remainingValueMinor: restoredValue,
          status: "active",
          updatedAt: input.now,
        })
        .where(eq(organizationCreditGrants.id, grant.id));
    }
    const walletCredits = new Map<string, number>();
    for (const application of applications) {
      walletCredits.set(
        application.organizationWalletId,
        (walletCredits.get(application.organizationWalletId) ?? 0) +
          application.credits -
          application.returnedCredits,
      );
    }
    for (const [walletId, restoredCredits] of walletCredits) {
      await transaction
        .update(organizationWallets)
        .set({
          cachedAvailableCredits: sql`${organizationWallets.cachedAvailableCredits} + ${restoredCredits}`,
          cachedAt: input.now,
          updatedAt: input.now,
        })
        .where(
          and(
            eq(organizationWallets.id, walletId),
            eq(organizationWallets.organizationId, input.organizationId),
          ),
        );
    }
    await transaction
      .update(organizationCreditApplications)
      .set({ restorationJournalId: creditJournalId, restoredAt: input.now })
      .where(
        inArray(
          organizationCreditApplications.id,
          applications.map((application) => application.id),
        ),
      );
    await transaction.insert(refundRecords).values({
      id: input.refundId,
      organizationId: input.organizationId,
      orderId: input.orderId,
      disposition: "organization-credit-restoration",
      amountMinor: 0,
      currency: input.currency,
      creditsRestored: credits,
      ledgerJournalId: creditJournalId,
      reason: input.reason,
      status: "succeeded",
      initiatedByPersonId: input.actorPersonId,
    });
    await transaction
      .update(orders)
      .set({ status: "refunded", updatedAt: input.now })
      .where(eq(orders.id, input.orderId));
    if (input.fulfillmentId) {
      await transaction
        .update(catalogFulfillments)
        .set({ status: "refunded", updatedAt: input.now })
        .where(eq(catalogFulfillments.id, input.fulfillmentId));
    }
    await transaction.insert(auditLog).values({
      organizationId: input.organizationId,
      actorPersonId: input.actorPersonId,
      actorType: "person",
      action: "order.redeemed_credits_restored",
      entityType: "refund",
      entityId: input.refundId,
      afterHash: stableHash({
        orderId: input.orderId,
        creditsRestored: credits,
        valueMinor,
        creditJournalId,
        moneyJournalIds,
      }),
      reason: input.reason,
      traceId: input.requestId,
      ipAddress: input.ipAddress,
      createdAt: input.now,
    });
    return { credits, valueMinor, creditJournalId, moneyJournalIds };
  });
}

export async function refundOrganizationOrder(input: {
  readonly actor: ApiActor;
  readonly orderId: string;
  readonly amountMinor: number;
  readonly disposition: "original-payment" | "organization-credit";
  readonly credits?: number;
  readonly reason: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}): Promise<OperatorMutationResult> {
  requireDatabase();
  const organizationId = requireOrganization(input.actor);
  const database = getDatabase();
  const order = await database.query.orders.findFirst({
    where: eq(orders.id, input.orderId),
  });
  if (!order || order.organizationId !== organizationId) {
    throw new Error("Order was not found in this organization.");
  }
  const redeemingApplications = await database
    .select()
    .from(organizationCreditApplications)
    .where(
      and(
        eq(organizationCreditApplications.organizationId, organizationId),
        eq(organizationCreditApplications.orderId, order.id),
        isNull(organizationCreditApplications.restoredAt),
      ),
    );
  const fulfillment = await database.query.catalogFulfillments.findFirst({
    where: and(
      eq(catalogFulfillments.organizationId, organizationId),
      eq(catalogFulfillments.orderId, order.id),
    ),
  });
  const catalogItem = fulfillment
    ? await database.query.catalogItems.findFirst({
        where: and(
          eq(catalogItems.organizationId, organizationId),
          eq(catalogItems.id, fulfillment.catalogItemId),
        ),
      })
    : undefined;
  const restoresCredits =
    redeemingApplications.length > 0 && !order.stripePaymentIntentId;
  if (
    input.amountMinor < 0 ||
    (!restoresCredits && input.amountMinor === 0) ||
    input.amountMinor > order.totalMinor
  ) {
    throw new Error(
      "Refund amount must be no more than the order and positive for cash refunds.",
    );
  }
  let refundId: string = crypto.randomUUID();
  // The processor refund's record is written before the processor is asked,
  // keyed by the request (FINDINGS G2). A retried request resumes it.
  const refundIdempotencyKey = `order-refund:${organizationId}:${input.requestId}`;
  const resumed = await database.query.refundRecords.findFirst({
    where: eq(refundRecords.idempotencyKey, refundIdempotencyKey),
  });
  const refunded = await database
    .select({
      amount: sql<number>`coalesce(sum(${refundRecords.amountMinor}), 0)::bigint`,
    })
    .from(refundRecords)
    .where(
      and(
        eq(refundRecords.organizationId, organizationId),
        eq(refundRecords.orderId, order.id),
        inArray(refundRecords.status, ["pending", "succeeded"]),
        resumed ? ne(refundRecords.id, resumed.id) : undefined,
      ),
    )
    .then((rows) => Number(rows[0]?.amount ?? 0));
  if (refunded + input.amountMinor > order.totalMinor) {
    throw new Error("This refund would exceed the order's remaining balance.");
  }
  const isCreditPack =
    catalogItem?.type === "plan" && catalogItem.subtype === "credit-pack";
  if (isCreditPack) {
    if (
      input.disposition !== "original-payment" ||
      refunded !== 0 ||
      input.amountMinor !== order.totalMinor
    ) {
      throw new Error(
        "Credit packs must be fully returned to the original payment method.",
      );
    }
    await assertUnusedCreditPackIsRefundable({
      organizationId,
      orderId: order.id,
    });
  }
  if (restoresCredits) {
    if (input.amountMinor !== order.totalMinor) {
      throw new Error(
        "Organization-credit purchases must restore the full original credit allocation.",
      );
    }
    await restoreRedeemedOrganizationCredits({
      organizationId,
      orderId: order.id,
      refundId,
      currency: order.currency,
      fulfillmentId: fulfillment?.id,
      actorPersonId: input.actor.personId,
      requestId: input.requestId,
      ipAddress: input.ipAddress,
      reason: input.reason,
      now: input.now,
    });
    return { id: refundId, entity: "refund", status: "succeeded" };
  }
  const nextOrderStatus =
    refunded + input.amountMinor >= order.totalMinor
      ? ("refunded" as const)
      : ("partially-refunded" as const);
  if (input.disposition === "organization-credit") {
    if (!input.credits || input.credits <= 0) {
      throw new Error("Choose how many organization credits to issue.");
    }
    const creditResult = await issueOrganizationCredits({
      actor: input.actor,
      personId: order.buyerPersonId,
      credits: input.credits,
      valueMinor: input.amountMinor,
      currency: order.currency,
      valueSource: "refund-credit",
      sourceOrderId: order.id,
      reason: input.reason,
      requestId: `${input.requestId}:credit`,
      ipAddress: input.ipAddress,
      now: input.now,
    });
    const grant = await database.query.organizationCreditGrants.findFirst({
      where: eq(organizationCreditGrants.id, creditResult.id),
    });
    if (!grant) throw new Error("Credit refund journal could not be found.");
    await database.batch([
      database.insert(refundRecords).values({
        id: refundId,
        organizationId,
        orderId: order.id,
        disposition: "organization-credit",
        amountMinor: input.amountMinor,
        currency: order.currency,
        creditsIssued: input.credits,
        ledgerJournalId: grant.sourceJournalId,
        reason: input.reason,
        status: "succeeded",
        initiatedByPersonId: input.actor.personId,
      }),
      database
        .update(orders)
        .set({ status: nextOrderStatus, updatedAt: input.now })
        .where(eq(orders.id, order.id)),
      nextOrderStatus === "refunded" && fulfillment
        ? database
            .update(catalogFulfillments)
            .set({ status: "refunded", updatedAt: input.now })
            .where(eq(catalogFulfillments.id, fulfillment.id))
        : database
            .update(catalogFulfillments)
            .set({ updatedAt: input.now })
            .where(sql`false`),
      database.insert(auditLog).values({
        organizationId,
        actorPersonId: input.actor.personId,
        actorType: "person",
        action: "order.refunded_to_organization_credit",
        entityType: "refund",
        entityId: refundId,
        afterHash: stableHash({
          orderId: order.id,
          amountMinor: input.amountMinor,
          creditsIssued: input.credits,
          journalId: grant.sourceJournalId,
        }),
        reason: input.reason,
        traceId: input.requestId,
        ipAddress: input.ipAddress,
        createdAt: input.now,
      }),
    ]);
    return { id: refundId, entity: "refund", status: "succeeded" };
  }
  if (await isSimulatedDemoOrder(order.id)) {
    // A demo club's refund is simulated too: recorded, never sent to Stripe.
    await database.batch([
      database.insert(refundRecords).values({
        id: refundId,
        organizationId,
        orderId: order.id,
        disposition: "original-payment",
        amountMinor: input.amountMinor,
        currency: order.currency,
        reason: input.reason,
        status: "succeeded",
        initiatedByPersonId: input.actor.personId,
      }),
      database
        .update(orders)
        .set({ status: nextOrderStatus, updatedAt: input.now })
        .where(eq(orders.id, order.id)),
      nextOrderStatus === "refunded" && fulfillment
        ? database
            .update(catalogFulfillments)
            .set({ status: "refunded", updatedAt: input.now })
            .where(eq(catalogFulfillments.id, fulfillment.id))
        : database
            .update(catalogFulfillments)
            .set({ updatedAt: input.now })
            .where(sql`false`),
      database.insert(auditLog).values({
        organizationId,
        actorPersonId: input.actor.personId,
        actorType: "person",
        action: "order.refund_simulated",
        entityType: "refund",
        entityId: refundId,
        afterHash: stableHash({
          orderId: order.id,
          amountMinor: input.amountMinor,
        }),
        reason: `${DEMO_PAYMENT_SIMULATED_MESSAGE}. ${input.reason}`,
        traceId: input.requestId,
        ipAddress: input.ipAddress,
        createdAt: input.now,
      }),
    ]);
    return { id: refundId, entity: "refund", status: "succeeded" };
  }
  if (!order.stripePaymentIntentId) {
    throw new Error("This order has no original payment to refund.");
  }
  const organization = await database.query.organizations.findFirst({
    where: eq(organizations.id, organizationId),
  });
  const destinationCharge = Boolean(organization?.stripeAccountId);
  if (resumed?.ledgerJournalId || resumed?.status === "failed") {
    // This request already finished; a retry changes nothing.
    return {
      id: resumed.id,
      entity: "refund",
      status: resumed.status === "failed" ? "failed" : "succeeded",
    };
  }
  const pendingRecord = await recordPendingRefund({
    idempotencyKey: refundIdempotencyKey,
    organizationId,
    orderId: order.id,
    amountMinor: input.amountMinor,
    currency: order.currency,
    reason: input.reason,
    initiatedByPersonId: input.actor.personId,
  });
  refundId = pendingRecord.id;
  const stripeRefund = await requestRecordedRefund({
    record: pendingRecord,
    paymentIntentId: order.stripePaymentIntentId,
    destinationCharge,
    now: input.now,
  });
  const refundStatus = stripeRefund.status;
  if (refundStatus === "failed") {
    await database.batch([
      database.insert(auditLog).values({
        organizationId,
        actorPersonId: input.actor.personId,
        actorType: "person",
        action: "order.refund_failed",
        entityType: "refund",
        entityId: refundId,
        afterHash: stableHash({
          orderId: order.id,
          amountMinor: input.amountMinor,
          stripeRefundId: stripeRefund.stripeRefundId,
        }),
        reason: input.reason,
        traceId: input.requestId,
        ipAddress: input.ipAddress,
        createdAt: input.now,
      }),
    ]);
    return { id: refundId, entity: "refund", status: "failed" };
  }
  if (isCreditPack) {
    await reverseUnusedCreditPackGrant({
      organizationId,
      orderId: order.id,
      refundId,
      actorPersonId: input.actor.personId,
      requestId: `${input.requestId}:credit-grant-reversal`,
      reason: input.reason,
      now: input.now,
    });
  }
  const isUnambiguousFullReversal =
    refunded === 0 && input.amountMinor === order.totalMinor;
  const journalId =
    (isUnambiguousFullReversal
      ? await postFullCatalogOrderReversal({
          organizationId,
          orderId: order.id,
          refundId,
          actorPersonId: input.actor.personId,
          requestId: `${input.requestId}:ledger`,
          reason: input.reason,
          now: input.now,
        })
      : undefined) ??
    (await postMoneyRefundJournal({
      organizationId,
      actorPersonId: input.actor.personId,
      amountMinor: input.amountMinor,
      currency: order.currency,
      refundId,
      requestId: `${input.requestId}:ledger`,
      reason: input.reason,
      now: input.now,
    }));
  await database.batch([
    database
      .update(refundRecords)
      .set({ ledgerJournalId: journalId, updatedAt: input.now })
      .where(eq(refundRecords.id, refundId)),
    database
      .update(orders)
      .set({
        status: nextOrderStatus,
        updatedAt: input.now,
      })
      .where(eq(orders.id, order.id)),
    nextOrderStatus === "refunded" && fulfillment
      ? database
          .update(catalogFulfillments)
          .set({ status: "refunded", updatedAt: input.now })
          .where(eq(catalogFulfillments.id, fulfillment.id))
      : database
          .update(catalogFulfillments)
          .set({ updatedAt: input.now })
          .where(sql`false`),
    database.insert(auditLog).values({
      organizationId,
      actorPersonId: input.actor.personId,
      actorType: "person",
      action: "order.refunded_to_original_payment",
      entityType: "refund",
      entityId: refundId,
      afterHash: stableHash({
        orderId: order.id,
        amountMinor: input.amountMinor,
        stripeRefundId: stripeRefund.stripeRefundId,
        journalId,
      }),
      reason: input.reason,
      traceId: input.requestId,
      ipAddress: input.ipAddress,
      createdAt: input.now,
    }),
  ]);
  return { id: refundId, entity: "refund", status: refundStatus };
}
