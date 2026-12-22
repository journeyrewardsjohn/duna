/**
 * The words and numbers of a club's page (M-TOUR): prices, labels, what a
 * product's configuration says, and what the checkout card may offer. Pure:
 * no React, no network. The price and checkout rules are the old page's,
 * moved here unchanged.
 */
import { annualPrepaySavingsPercent } from "@duna/core";
import type { DunaApiClient } from "../../../../mobile-api";

export type Storefront = Awaited<
  ReturnType<DunaApiClient["public"]["organizationStorefront"]["query"]>
>;
export type CatalogItem = Storefront["catalog"][number];
export type CatalogVariant = CatalogItem["variants"][number];
export type CatalogPrice = CatalogVariant["prices"][number];
export type CatalogOccurrence = CatalogItem["upcomingOccurrences"][number];
export type StorefrontVenue = Storefront["venues"][number];
export type Coach = Awaited<
  ReturnType<DunaApiClient["public"]["coaches"]["query"]>
>[number];
export type Eligibility = Awaited<
  ReturnType<DunaApiClient["player"]["catalogOfferEligibility"]["query"]>
>;
export type WaiverRequirement = Awaited<
  ReturnType<DunaApiClient["player"]["waiverRequirements"]["query"]>
>[number];
export type PaymentKind = "card" | "credit" | "cash";
export type PaymentOption = "upfront" | "installments";
export type WaiverSignerRole =
  "adult-player" | "parent-or-guardian" | "player-acknowledgement";

export interface CatalogTestimonial {
  readonly quote: string;
  readonly author?: string;
  readonly context?: string;
  readonly rating?: number;
}

export interface CatalogFaq {
  readonly question: string;
  readonly answer: string;
}

type PriceLike = Pick<
  CatalogPrice,
  | "paymentKind"
  | "creditAmount"
  | "amountMinor"
  | "currency"
  | "recurringInterval"
  | "recurringIntervalCount"
>;
type ConfiguredItem = Pick<CatalogItem, "configuration">;

export function money(amountMinor: number, currency: string): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: amountMinor % 100 === 0 ? 0 : 2,
  }).format(amountMinor / 100);
}

export function priceLabel(price?: PriceLike): string {
  if (!price) return "Ask for details";
  if (price.paymentKind === "credit" && price.creditAmount) {
    return `${price.creditAmount} credits`;
  }
  if (price.amountMinor !== undefined && price.currency) {
    const base = money(price.amountMinor, price.currency);
    if (!price.recurringInterval) return base;
    const count = price.recurringIntervalCount ?? 1;
    return `${base} / ${count > 1 ? `${count} ` : ""}${price.recurringInterval}`;
  }
  return "Included";
}

export function preferredPrice<
  Price extends { readonly paymentKind: string; readonly audience: string },
>(
  variant: { readonly prices: readonly Price[] } | undefined,
  paymentKind: PaymentKind,
  isMember: boolean,
): Price | undefined {
  const prices = variant?.prices.filter(
    (price) => price.paymentKind === paymentKind,
  );
  return (
    prices?.find(
      (price) => price.audience === (isMember ? "member" : "non-member"),
    ) ??
    prices?.find((price) => price.audience === "everyone") ??
    prices?.[0]
  );
}

/** The price a catalogue card shows: card first, then credits, then cash. */
export function catalogPrice(item: Pick<CatalogItem, "variants">): string {
  const shown = item.variants.flatMap((variant) => {
    const price =
      preferredPrice(variant, "card", false) ??
      preferredPrice(variant, "credit", false) ??
      preferredPrice(variant, "cash", false);
    return price ? [price] : [];
  });
  // Options can cost different amounts: the card shows the lowest, "From".
  const cards = shown.filter((price) => price.paymentKind === "card");
  const lowest = [...cards].sort(
    (left, right) => (left.amountMinor ?? 0) - (right.amountMinor ?? 0),
  )[0];
  const label = priceLabel(lowest ?? shown[0]);
  return new Set(cards.map((price) => price.amountMinor)).size > 1
    ? `From ${label}`
    : label;
}

function record(value: unknown): Readonly<Record<string, unknown>> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Readonly<Record<string, unknown>>)
    : undefined;
}

export function configurationString(
  item: ConfiguredItem,
  key: string,
): string | undefined {
  const value = item.configuration[key];
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function configurationList(item: ConfiguredItem, key: string): string[] {
  const value = item.configuration[key];
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

export function configurationTestimonials(
  item: ConfiguredItem,
): CatalogTestimonial[] {
  const value = item.configuration.testimonials;
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    const fields = record(entry);
    if (!fields) return [];
    const quote = typeof fields.quote === "string" ? fields.quote.trim() : "";
    if (!quote) return [];
    return [
      {
        quote,
        author:
          typeof fields.author === "string" && fields.author.trim()
            ? fields.author.trim()
            : undefined,
        context:
          typeof fields.context === "string" && fields.context.trim()
            ? fields.context.trim()
            : undefined,
        rating:
          typeof fields.rating === "number" && Number.isFinite(fields.rating)
            ? fields.rating
            : undefined,
      },
    ];
  });
}

export function configurationFaqs(item: ConfiguredItem): CatalogFaq[] {
  const value = item.configuration.faqs;
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    const fields = record(entry);
    if (!fields) return [];
    const question =
      typeof fields.question === "string" ? fields.question.trim() : "";
    const answer =
      typeof fields.answer === "string" ? fields.answer.trim() : "";
    return question && answer ? [{ question, answer }] : [];
  });
}

export function productHighlights(item: ConfiguredItem): string[] {
  const direct = configurationList(item, "highlights");
  if (direct.length) return direct;
  const benefits = record(item.configuration.membership)?.benefits;
  if (Array.isArray(benefits)) {
    return benefits.filter(
      (entry): entry is string => typeof entry === "string",
    );
  }
  const credits = creditsGranted(item);
  if (credits) {
    return [
      `${credits} organization credits`,
      "Use them on eligible bookings and services",
      "Your balance updates as soon as checkout completes",
    ];
  }
  return [];
}

/** The credits a credit pack grants; nothing when it does not say. */
export function creditsGranted(item: ConfiguredItem): number | undefined {
  const credits = Number(item.configuration.creditsGranted ?? 0);
  return Number.isSafeInteger(credits) && credits > 0 ? credits : undefined;
}

/** How long a purchase stays valid, as a sentence; nothing when unset. */
export function validityLine(item: ConfiguredItem): string | undefined {
  const days = Number(item.configuration.validityDays);
  if (!Number.isFinite(days) || days <= 0) return undefined;
  return `Valid for ${days} day${days === 1 ? "" : "s"} after purchase.`;
}

/** "credit-pack" reads "Credit pack". */
export function subtypeLabel(subtype: string): string {
  const words = subtype.replaceAll("-", " ").trim();
  return words ? `${words[0]!.toUpperCase()}${words.slice(1)}` : "";
}

export function variantLabel(title: string): string {
  return title === "Default" ? "Standard" : title;
}

export function paymentKindLabel(kind: PaymentKind): string {
  return kind === "card"
    ? "Card, Apple Pay or Link"
    : kind === "credit"
      ? "Club credits"
      : "Pay in person";
}

export function paymentNote(kind: PaymentKind): string {
  return kind === "card"
    ? "Pay without leaving Duna using Apple Pay, Link, or a saved card."
    : kind === "credit"
      ? "Your club balance updates immediately."
      : "The club confirms and collects payment in person.";
}

export function buyLabel(input: {
  readonly checkingMembership: boolean;
  readonly included: boolean;
  readonly requiresMembership: boolean;
  readonly paymentKind: PaymentKind;
}): string {
  if (input.checkingMembership) return "Checking membership";
  if (input.included) return "Use membership benefit";
  if (input.requiresMembership) return "Add membership and buy";
  return input.paymentKind === "cash" ? "Reserve now" : "Buy in Duna";
}

export function isMembership(
  item: Pick<CatalogItem, "type" | "subtype">,
): boolean {
  return item.type === "plan" && item.subtype === "membership";
}

/** A service sold as fixed coach-supported sessions (one-off or recurring). */
export function hasFixedSessions(
  item: Pick<CatalogItem, "type" | "configuration">,
): boolean {
  const mode = record(item.configuration.sessionSchedule)?.mode;
  return (
    item.type === "service" && (mode === "one-off" || mode === "recurring")
  );
}

export interface CheckoutFacts {
  readonly variant?: CatalogVariant;
  /** The price for the chosen way to pay and the player's membership. */
  readonly price?: CatalogPrice;
  /** The card prices this player may choose between (monthly, annual). */
  readonly cardPrices: readonly CatalogPrice[];
  /** The price the card shows and a card purchase charges. */
  readonly activePrice?: CatalogPrice;
  readonly installmentCount: number;
  readonly installmentAmountMinor: number;
  readonly installmentsAvailable: boolean;
  readonly annualSavings: number;
  readonly isMembershipOffer: boolean;
  readonly paymentKinds: readonly PaymentKind[];
  readonly requiresMembership: boolean;
  readonly checkingMembership: boolean;
  readonly fixedSession: boolean;
  readonly requiresRecordingConsent: boolean;
}

/** Everything the checkout card derives from the product and the choices. */
export function checkoutFacts(input: {
  readonly item: CatalogItem;
  readonly variantId?: string;
  readonly priceId?: string;
  readonly paymentKind: PaymentKind;
  readonly eligibility?: Pick<Eligibility, "isMember">;
}): CheckoutFacts {
  const { item, paymentKind, eligibility } = input;
  const variant =
    item.variants.find((candidate) => candidate.id === input.variantId) ??
    item.variants[0];
  const price = preferredPrice(
    variant,
    paymentKind,
    eligibility?.isMember ?? false,
  );
  const cardPrices =
    variant?.prices.filter(
      (candidate) =>
        candidate.paymentKind === "card" &&
        (candidate.audience === "everyone" ||
          candidate.audience ===
            (eligibility?.isMember ? "member" : "non-member")),
    ) ?? [];
  const activePrice =
    paymentKind === "card"
      ? (cardPrices.find((candidate) => candidate.id === input.priceId) ??
        price)
      : price;
  const paymentPlan = record(item.configuration.paymentPlan);
  const installmentCount =
    typeof paymentPlan?.installmentCount === "number"
      ? Math.trunc(paymentPlan.installmentCount)
      : 0;
  const installmentIncreasePercent =
    typeof paymentPlan?.priceIncreasePercent === "number"
      ? Math.min(100, Math.max(0, paymentPlan.priceIncreasePercent))
      : 0;
  const installmentAmountMinor =
    activePrice?.amountMinor !== undefined && installmentCount >= 2
      ? Math.ceil(
          Math.round(
            activePrice.amountMinor * (1 + installmentIncreasePercent / 100),
          ) / installmentCount,
        )
      : 0;
  const installmentsAvailable = Boolean(
    paymentPlan?.enabled === true &&
    paymentKind === "card" &&
    installmentCount >= 2 &&
    !activePrice?.recurringInterval &&
    item.type !== "good",
  );
  const monthly = cardPrices.find(
    (candidate) => candidate.recurringInterval === "month",
  );
  const annual = cardPrices.find(
    (candidate) => candidate.recurringInterval === "year",
  );
  const annualSavings =
    monthly?.amountMinor !== undefined && annual?.amountMinor !== undefined
      ? annualPrepaySavingsPercent(monthly.amountMinor, annual.amountMinor)
      : 0;
  const membersOnly = Boolean(
    item.membershipRequired || item.visibility === "members",
  );
  const virtualDelivery = record(item.configuration.virtualDelivery);
  return {
    variant,
    price,
    cardPrices,
    activePrice,
    installmentCount,
    installmentAmountMinor,
    installmentsAvailable,
    annualSavings,
    isMembershipOffer: isMembership(item),
    paymentKinds: [
      item.allowCard ? "card" : undefined,
      item.allowCredits ? "credit" : undefined,
      item.allowCash ? "cash" : undefined,
    ].filter((kind): kind is PaymentKind => Boolean(kind)),
    requiresMembership: membersOnly && eligibility?.isMember === false,
    checkingMembership: membersOnly && eligibility === undefined,
    fixedSession: hasFixedSessions(item),
    requiresRecordingConsent: Boolean(
      item.configuration.deliveryMode === "online" &&
      (virtualDelivery?.autoRecord === true ||
        virtualDelivery?.autoTranscribe === true),
    ),
  };
}

/** "Sat, Dec 5, 9:00 AM" in the session's own time zone. */
export function occurrenceLabel(
  occurrence: Pick<CatalogOccurrence, "startsAt" | "timezone">,
): string {
  return new Date(occurrence.startsAt).toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: occurrence.timezone,
  });
}

/** "Sat, Dec 5": the day a club event starts. */
export function eventDayLabel(startsAt: string): string {
  return new Date(startsAt).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

export function venueCountLabel(count: number): string | undefined {
  return count > 0 ? `${count} venue${count === 1 ? "" : "s"}` : undefined;
}

/** "Hermosa Beach, CA · 6 courts". */
export function venueLine(
  venue: Pick<
    StorefrontVenue,
    "locality" | "administrativeArea" | "courtCount"
  >,
): string {
  const place = [venue.locality, venue.administrativeArea]
    .filter(Boolean)
    .join(", ");
  const courts = venue.courtCount ? `${venue.courtCount} courts` : "";
  return [place, courts].filter(Boolean).join(" · ");
}

export function joinParts(parts: readonly (string | undefined)[]): string {
  return parts.filter(Boolean).join(", ");
}

/** A rating clamped to one to five, in words: "Rated 5 out of 5". */
export function ratingLabel(rating: number | undefined): string | undefined {
  if (!rating) return undefined;
  return `Rated ${Math.max(1, Math.min(5, rating))} out of 5`;
}

export function signerRoleLabel(role: string): string {
  return role === "parent-or-guardian" ? "parent or guardian" : "player";
}

export function isSignerRole(role: string): role is WaiverSignerRole {
  return (
    role === "adult-player" ||
    role === "parent-or-guardian" ||
    role === "player-acknowledgement"
  );
}
