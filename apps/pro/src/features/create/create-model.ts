/**
 * Create (a session, a service, a good or a plan) as pure logic: the draft a
 * person fills in, what is still missing, the live summary of what will be
 * created and who is told, and the exact inputs sent to Duna. No React and
 * no network: `CreateScreen` draws it and calls the client.
 */
export type CreateKind = "session" | "service" | "good" | "plan";
export type SessionType = "private-lesson" | "clinic" | "open-play";
export type ServiceType =
  "private-lesson" | "group-lesson" | "assessment" | "other";
export type ServiceDelivery = "at-club" | "mobile" | "online";
export type GoodType = "equipment" | "apparel" | "consumable" | "other";
export type PlanType = "membership" | "credit-pack" | "bundle";
export type PlanInterval = "month" | "year";

export interface DraftPhoto {
  readonly uri: string;
  readonly fileName?: string | null;
  readonly mimeType?: string | null;
}

export interface CreateDraft {
  readonly title: string;
  readonly description: string;
  readonly price: string;
  // Offer story (services, goods and plans).
  readonly bestFor: string;
  readonly highlights: string;
  readonly outcomeHeadline: string;
  readonly outcomeBody: string;
  readonly howItWorks: string;
  readonly redemptionNotes: string;
  readonly validityDays: string;
  readonly testimonials: string;
  readonly faqs: string;
  // Session.
  readonly sessionType: SessionType;
  readonly sessionDate: string;
  readonly sessionHour: string;
  readonly duration: string;
  readonly capacity: string;
  readonly venueId: string;
  readonly newVenueName: string;
  readonly newVenueCity: string;
  // Service.
  readonly serviceType: ServiceType;
  readonly serviceDelivery: ServiceDelivery;
  readonly serviceCredits: string;
  // Good.
  readonly goodType: GoodType;
  readonly photos: readonly DraftPhoto[];
  readonly forSale: boolean;
  readonly trackInventory: boolean;
  readonly quantity: string;
  readonly unitCost: string;
  readonly goodColors: string;
  readonly goodSizes: string;
  // Plan.
  readonly planType: PlanType;
  readonly planInterval: PlanInterval;
  readonly planCredits: string;
}

export const MAX_PHOTOS = 8;

export const KINDS: readonly {
  readonly kind: CreateKind;
  readonly title: string;
  readonly line: string;
}[] = [
  {
    kind: "session",
    title: "Session",
    line: "A lesson, clinic or open play on the calendar.",
  },
  {
    kind: "service",
    title: "Service",
    line: "Something players can book with you.",
  },
  {
    kind: "good",
    title: "Good",
    line: "Photograph, stock and optionally sell an item.",
  },
  {
    kind: "plan",
    title: "Plan",
    line: "A membership, credit pack or bundle.",
  },
];

export const SESSION_TYPES: readonly { value: SessionType; label: string }[] = [
  { value: "private-lesson", label: "Private lesson" },
  { value: "clinic", label: "Clinic" },
  { value: "open-play", label: "Open play" },
];
export const SERVICE_TYPES: readonly { value: ServiceType; label: string }[] = [
  { value: "private-lesson", label: "Private" },
  { value: "group-lesson", label: "Group" },
  { value: "assessment", label: "Assessment" },
  { value: "other", label: "Other" },
];
export const SERVICE_DELIVERY: readonly {
  value: ServiceDelivery;
  label: string;
}[] = [
  { value: "at-club", label: "At club" },
  { value: "mobile", label: "I travel" },
  { value: "online", label: "Online" },
];
export const GOOD_TYPES: readonly { value: GoodType; label: string }[] = [
  { value: "equipment", label: "Equipment" },
  { value: "apparel", label: "Apparel" },
  { value: "consumable", label: "Consumable" },
  { value: "other", label: "Other" },
];
export const PLAN_TYPES: readonly { value: PlanType; label: string }[] = [
  { value: "membership", label: "Membership" },
  { value: "credit-pack", label: "Credit pack" },
  { value: "bundle", label: "Bundle" },
];
export const PLAN_INTERVALS: readonly { value: PlanInterval; label: string }[] =
  [
    { value: "month", label: "Monthly" },
    { value: "year", label: "Yearly" },
  ];
export const SESSION_HOURS: readonly { value: string; label: string }[] = [
  { value: "9", label: "9 AM" },
  { value: "12", label: "Noon" },
  { value: "16", label: "4 PM" },
  { value: "18", label: "6 PM" },
];
export const SESSION_LENGTHS: readonly { value: string; label: string }[] = [
  { value: "45", label: "45 min" },
  { value: "60", label: "60 min" },
  { value: "90", label: "90 min" },
  { value: "120", label: "2 hours" },
];
export const SERVICE_LENGTHS: readonly { value: string; label: string }[] = [
  { value: "30", label: "30 min" },
  { value: "45", label: "45 min" },
  { value: "60", label: "60 min" },
  { value: "90", label: "90 min" },
];

export function dateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function initialDraft(now: Date, firstVenueId?: string): CreateDraft {
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  return {
    title: "",
    description: "",
    price: "",
    bestFor: "",
    highlights: "",
    outcomeHeadline: "",
    outcomeBody: "",
    howItWorks: "",
    redemptionNotes: "",
    validityDays: "",
    testimonials: "",
    faqs: "",
    sessionType: "private-lesson",
    sessionDate: dateKey(tomorrow),
    sessionHour: "16",
    duration: "60",
    capacity: "1",
    venueId: firstVenueId ?? "",
    newVenueName: "",
    newVenueCity: "",
    serviceType: "private-lesson",
    serviceDelivery: "at-club",
    serviceCredits: "",
    goodType: "equipment",
    photos: [],
    forSale: true,
    trackInventory: true,
    quantity: "1",
    unitCost: "",
    goodColors: "",
    goodSizes: "",
    planType: "membership",
    planInterval: "month",
    planCredits: "10",
  };
}

/** Whether a person has typed or chosen anything worth keeping. */
export function hasWork(draft: CreateDraft): boolean {
  return Boolean(
    draft.title.trim() ||
    draft.description.trim() ||
    draft.price.trim() ||
    draft.photos.length ||
    draft.newVenueName.trim() ||
    draft.bestFor.trim() ||
    draft.highlights.trim(),
  );
}

export function moneyMinor(value: string): number {
  const parsed = Number(value.replace(/[^0-9.]/g, ""));
  return Number.isFinite(parsed) ? Math.max(0, Math.round(parsed * 100)) : 0;
}

export function positiveInteger(value: string, fallback: number): number {
  const parsed = Number.parseInt(value, 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function commaValues(value: string): string[] {
  return [
    ...new Set(
      value
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  ].slice(0, 24);
}

export function lineValues(value: string): string[] {
  return value
    .split("\n")
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 12);
}

export function testimonialValues(value: string) {
  return lineValues(value).flatMap((line) => {
    const [quote, author, context] = line.split("|").map((item) => item.trim());
    return quote
      ? [{ quote, author: author ?? "", context: context ?? "", rating: 5 }]
      : [];
  });
}

export function faqValues(value: string) {
  return lineValues(value).flatMap((line) => {
    const [question, answer] = line.split("|").map((item) => item.trim());
    return question && answer ? [{ question, answer }] : [];
  });
}

export function addLocalMinutes(local: string, minutes: number): string {
  const value = new Date(`${local}:00Z`);
  value.setUTCMinutes(value.getUTCMinutes() + minutes);
  return value.toISOString().slice(0, 16);
}

/** Adds picked photos: no repeats, eight at most. */
export function addPhotos(
  current: readonly DraftPhoto[],
  added: readonly DraftPhoto[],
): DraftPhoto[] {
  return [...current, ...added]
    .filter(
      (asset, index, all) =>
        all.findIndex((candidate) => candidate.uri === asset.uri) === index,
    )
    .slice(0, MAX_PHOTOS);
}

export type DraftField =
  "title" | "photos" | "venue" | "city" | "date" | "price";

export interface DraftIssue {
  readonly field: DraftField;
  readonly message: string;
}

const validDate = (value: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(new Date(`${value}T12:00:00Z`).getTime());

/** What still stops this from being saved, in the order of the form. */
export function draftIssues(
  kind: CreateKind,
  draft: CreateDraft,
  hasVenues: boolean,
): DraftIssue[] {
  const issues: DraftIssue[] = [];
  if (kind === "good" && draft.photos.length === 0)
    issues.push({ field: "photos", message: "Add at least one photo." });
  if (draft.title.trim().length < (kind === "session" ? 3 : 2))
    issues.push({ field: "title", message: "Give it a clear name." });
  if (kind === "session") {
    const needsVenue = !hasVenues || !draft.venueId;
    if (needsVenue && draft.newVenueName.trim().length < 2)
      issues.push({
        field: "venue",
        message: hasVenues
          ? "Choose a location."
          : "Name the location for this session.",
      });
    if (needsVenue && !hasVenues && draft.newVenueCity.trim().length < 2)
      issues.push({ field: "city", message: "Add the location's city." });
    if (!validDate(draft.sessionDate))
      issues.push({
        field: "date",
        message: "Write the date as year-month-day, like 2026-12-05.",
      });
  }
  if (kind === "good" && draft.forSale && !draft.price.trim())
    issues.push({
      field: "price",
      message: "Add a sale price or turn off For sale.",
    });
  return issues;
}

const label = <T extends string>(
  options: readonly { value: T; label: string }[],
  value: T,
) => options.find((option) => option.value === value)?.label ?? value;

function priceWords(draft: CreateDraft, currency: string): string {
  if (!draft.price.trim()) return "No price yet";
  const minor = moneyMinor(draft.price);
  if (minor === 0) return "Free";
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
    }).format(minor / 100);
  } catch {
    return `${(minor / 100).toFixed(2)} ${currency}`;
  }
}

export interface CreateSummary {
  /** The name, or a placeholder until one is typed. */
  readonly title: string;
  /** What will be created, a fact per line. */
  readonly lines: readonly string[];
  /** Who is told when it is saved. */
  readonly told: string;
}

/** The live summary: exactly what the save will create, and who hears. */
export function createSummary(
  kind: CreateKind,
  draft: CreateDraft,
  context: {
    readonly currency: string;
    readonly venues: readonly { readonly id: string; readonly name: string }[];
  },
): CreateSummary {
  const lines: string[] = [];
  if (kind === "session") {
    const venue =
      context.venues.find((item) => item.id === draft.venueId)?.name ??
      (draft.newVenueName.trim()
        ? `${draft.newVenueName.trim()} (a new location${draft.newVenueCity.trim() ? ` in ${draft.newVenueCity.trim()}` : ""})`
        : undefined);
    const seats = positiveInteger(draft.capacity, 1);
    lines.push(
      label(SESSION_TYPES, draft.sessionType),
      `${draft.sessionDate} at ${label(SESSION_HOURS, draft.sessionHour)}, ${label(SESSION_LENGTHS, draft.duration)}`,
      venue ?? "No location yet",
      seats === 1 ? "1 place" : `${seats} places`,
      priceWords(draft, context.currency),
    );
  } else if (kind === "service") {
    lines.push(
      `${label(SERVICE_TYPES, draft.serviceType)} service`,
      `${label(SERVICE_LENGTHS, draft.duration)}, ${label(SERVICE_DELIVERY, draft.serviceDelivery).toLowerCase()}`,
      priceWords(draft, context.currency),
    );
    if (draft.serviceCredits.trim()) {
      const credits = positiveInteger(draft.serviceCredits, 1);
      lines.push(`Or ${credits} ${credits === 1 ? "credit" : "credits"}`);
    }
  } else if (kind === "good") {
    lines.push(
      label(GOOD_TYPES, draft.goodType),
      draft.photos.length === 1 ? "1 photo" : `${draft.photos.length} photos`,
      draft.trackInventory
        ? `${positiveInteger(draft.quantity, 1)} in stock at Main inventory`
        : "Stock not tracked",
      draft.forSale ? priceWords(draft, context.currency) : "Not for sale",
    );
    const options = [
      ...commaValues(draft.goodColors),
      ...commaValues(draft.goodSizes),
    ];
    if (options.length) lines.push(`Options: ${options.join(", ")}`);
  } else {
    lines.push(label(PLAN_TYPES, draft.planType));
    if (draft.planType === "membership")
      lines.push(
        `${priceWords(draft, context.currency)}, renews ${draft.planInterval === "month" ? "monthly" : "yearly"}`,
      );
    else {
      if (draft.planType === "credit-pack")
        lines.push(`${positiveInteger(draft.planCredits, 10)} credits`);
      lines.push(priceWords(draft, context.currency));
    }
  }
  return {
    title: draft.title.trim() || "No name yet",
    lines,
    told: "No one is told. It is saved as a private draft until you publish it.",
  };
}

/** The offer story sent with a service, good or plan. */
export function sharedStory(draft: CreateDraft) {
  return {
    bestFor: draft.bestFor.trim() || undefined,
    highlights: lineValues(draft.highlights),
    outcomeHeadline: draft.outcomeHeadline.trim() || undefined,
    outcomeBody: draft.outcomeBody.trim() || undefined,
    howItWorks: lineValues(draft.howItWorks),
    redemptionNotes: draft.redemptionNotes.trim() || undefined,
    validityDays: draft.validityDays.trim()
      ? positiveInteger(draft.validityDays, 30)
      : undefined,
    testimonials: testimonialValues(draft.testimonials),
    faqs: faqValues(draft.faqs),
  };
}

export function sessionInput(
  draft: CreateDraft,
  venueId: string,
  idempotencyKey: string,
) {
  const localStart = `${draft.sessionDate}T${draft.sessionHour.padStart(2, "0")}:00`;
  return {
    title: draft.title.trim(),
    description: draft.description.trim() || undefined,
    kind: draft.sessionType,
    venueId,
    localStartsAt: localStart,
    localEndsAt: addLocalMinutes(
      localStart,
      positiveInteger(draft.duration, 60),
    ),
    capacity: positiveInteger(draft.capacity, 1),
    minimumCapacity: 1,
    priceMinor: moneyMinor(draft.price),
    confirmedPrice: true as const,
    idempotencyKey,
  };
}

const summaryOf = (draft: CreateDraft) => ({
  title: draft.title.trim(),
  shortSummary: draft.description.trim().slice(0, 240) || undefined,
  description: draft.description.trim() || undefined,
  visibility: "public" as const,
});

export function serviceInput(draft: CreateDraft, idempotencyKey: string) {
  return {
    type: "service" as const,
    subtype: draft.serviceType,
    ...summaryOf(draft),
    taxable: false,
    allowCard: true,
    allowCash: true,
    allowCredits: Boolean(draft.serviceCredits.trim()),
    priceMinor: moneyMinor(draft.price),
    creditCost: draft.serviceCredits.trim()
      ? positiveInteger(draft.serviceCredits, 1)
      : undefined,
    configuration: {
      ...sharedStory(draft),
      durationMinutes: positiveInteger(draft.duration, 60),
      deliveryMode: draft.serviceDelivery,
      mobileCreated: true,
    },
    confirmed: true as const,
    idempotencyKey,
  };
}

export function goodInput(
  draft: CreateDraft,
  uploaded: readonly { readonly url: string }[],
  today: string,
  idempotencyKey: string,
) {
  const stockQuantity = positiveInteger(draft.quantity, 1);
  const unitCostMinor = draft.unitCost.trim()
    ? moneyMinor(draft.unitCost)
    : undefined;
  const colors = commaValues(draft.goodColors);
  const sizes = commaValues(draft.goodSizes);
  const title = draft.title.trim();
  return {
    type: "good" as const,
    subtype: draft.goodType,
    ...summaryOf(draft),
    taxable: draft.forSale,
    allowCard: draft.forSale,
    allowCash: draft.forSale,
    allowCredits: false,
    priceMinor: draft.forSale ? moneyMinor(draft.price) : undefined,
    options: [
      ...(colors.length ? [{ name: "Color", values: colors }] : []),
      ...(sizes.length ? [{ name: "Size", values: sizes }] : []),
    ],
    media: uploaded.map((asset, index) => ({
      kind: "image" as const,
      url: asset.url,
      alt: index === 0 ? title : `${title} gallery image ${index + 1}`,
    })),
    initialInventory: draft.trackInventory
      ? {
          variantIndex: 0,
          locationName: "Main inventory",
          purpose: draft.forSale ? ("sale" as const) : ("operations" as const),
          trackingMode: "quantity" as const,
          quantity: stockQuantity,
          unitCostMinor,
          totalCostMinor:
            unitCostMinor === undefined
              ? undefined
              : unitCostMinor * stockQuantity,
          acquiredAt: today,
        }
      : undefined,
    configuration: {
      ...sharedStory(draft),
      saleEnabled: draft.forSale,
      inventoryTracked: draft.trackInventory,
      costingMethod: "fifo",
      mobileCreated: true,
    },
    confirmed: true as const,
    idempotencyKey,
  };
}

export function planInput(draft: CreateDraft, idempotencyKey: string) {
  const membership = draft.planType === "membership";
  return {
    type: "plan" as const,
    subtype: draft.planType,
    ...summaryOf(draft),
    taxable: false,
    allowCard: true,
    allowCash: false,
    allowCredits: false,
    priceMinor: moneyMinor(draft.price),
    recurringInterval: membership ? draft.planInterval : undefined,
    recurringIntervalCount: membership ? 1 : undefined,
    configuration: {
      ...sharedStory(draft),
      creditsGranted:
        draft.planType === "credit-pack"
          ? positiveInteger(draft.planCredits, 10)
          : undefined,
      bundleKind: draft.planType === "bundle" ? "starter" : undefined,
      mobileCreated: true,
    },
    confirmed: true as const,
    idempotencyKey,
  };
}

export function photoType(mimeType: string | null | undefined): string {
  return mimeType === "image/png" ||
    mimeType === "image/webp" ||
    mimeType === "image/jpeg"
    ? mimeType
    : "image/jpeg";
}
