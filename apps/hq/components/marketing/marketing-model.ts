/**
 * HQ Marketing's pure logic (H-MARKETING): which tabs a person may open,
 * audience rules in words, promo code state and its plain summary, and the
 * words for every channel, delivery state and "can't be reached" reason.
 * No React, no API calls: unit-tested in marketing-model.test.ts.
 */
import type {
  MarketingCampaignDelivery,
  MarketingUnreachableReason,
  PromoCodeWorkspace,
} from "@duna/api";

/* ------------------------------------------------------------------ Access */

export const MARKETING_SCOPES = {
  audiencesRead: "audiences:read",
  audiencesWrite: "audiences:write",
  messagesRead: "messages:read",
  messagesPropose: "messages:propose",
  messagesWrite: "messages:write",
  paymentsRead: "payments:read",
  paymentsWrite: "payments:write",
} as const;

export function holds(scopes: readonly string[], scope: string): boolean {
  return scopes.includes("*") || scopes.includes(scope);
}

export type MarketingTab = "campaigns" | "audiences" | "promo-codes";

export const marketingTabs: readonly {
  readonly id: MarketingTab;
  readonly label: string;
  readonly href: string;
  /** Any one of these opens the tab. */
  readonly scopes: readonly string[];
}[] = [
  {
    id: "campaigns",
    label: "Campaigns",
    href: "/marketing",
    scopes: [MARKETING_SCOPES.messagesRead],
  },
  {
    id: "audiences",
    label: "Audiences",
    href: "/marketing/audiences",
    scopes: [MARKETING_SCOPES.audiencesRead],
  },
  {
    id: "promo-codes",
    label: "Promo codes",
    href: "/marketing/promo-codes",
    // Promo codes carry sales and discounts: club money (PRIV-2).
    scopes: [MARKETING_SCOPES.paymentsRead, MARKETING_SCOPES.paymentsWrite],
  },
];

export function canOpenTab(tab: MarketingTab, scopes: readonly string[]) {
  const entry = marketingTabs.find((candidate) => candidate.id === tab)!;
  return entry.scopes.some((scope) => holds(scopes, scope));
}

/* --------------------------------------------------------------- Audiences */

export type FactKey =
  | "person-type"
  | "verified-dependent-count"
  | "registration"
  | "session-count"
  | "lifetime-value-minor"
  | "payment-state"
  | "membership-status"
  | "last-activity-at";

export type RuleOperator =
  | "is"
  | "is-not"
  | "greater-than"
  | "greater-than-or-equal"
  | "less-than"
  | "less-than-or-equal"
  | "before"
  | "after";

export interface RuleRow {
  readonly id: string;
  readonly fact: FactKey;
  readonly operator: RuleOperator;
  readonly value: unknown;
}

export interface RuleReference {
  readonly id: string;
  readonly title: string;
  /** An event (a session) or an offering (a catalog item). */
  readonly kind?: "event" | "product";
  /** "Sat 6 Dec" or "Clinic", shown after the title. */
  readonly detail?: string;
}

export const registrationStatusWords: Readonly<Record<string, string>> = {
  registered: "registered",
  confirmed: "confirmed",
  "checked-in": "checked in",
  cancelled: "cancelled",
  refunded: "refunded",
};

const numberOperators: readonly RuleOperator[] = [
  "greater-than-or-equal",
  "greater-than",
  "is",
  "less-than",
  "less-than-or-equal",
];

export const factOptions: readonly {
  readonly key: FactKey;
  readonly label: string;
  readonly operators: readonly RuleOperator[];
  /** Reads club money: offered only to people who may see it. */
  readonly payment?: boolean;
  /** Not connected to the projection yet: matches nobody until it is. */
  readonly pending?: boolean;
}[] = [
  { key: "person-type", label: "Kind of person", operators: ["is", "is-not"] },
  {
    key: "verified-dependent-count",
    label: "Juniors they look after",
    operators: numberOperators,
  },
  {
    key: "membership-status",
    label: "Membership",
    operators: ["is", "is-not"],
    pending: true,
  },
  {
    key: "session-count",
    label: "Sessions played",
    operators: numberOperators,
    pending: true,
  },
  {
    key: "last-activity-at",
    label: "Last played",
    operators: ["before", "after"],
    pending: true,
  },
  {
    key: "registration",
    label: "Registered for",
    operators: ["is", "is-not"],
  },
  {
    key: "payment-state",
    label: "A payment that",
    operators: ["is", "is-not"],
    payment: true,
    pending: true,
  },
  {
    key: "lifetime-value-minor",
    label: "Total spent",
    operators: numberOperators,
    payment: true,
    pending: true,
  },
];

export const operatorWords: Readonly<Record<RuleOperator, string>> = {
  is: "is",
  "is-not": "is not",
  "greater-than": "more than",
  "greater-than-or-equal": "at least",
  "less-than": "fewer than",
  "less-than-or-equal": "at most",
  before: "before",
  after: "after",
};

export const personTypeWords: Readonly<Record<string, string>> = {
  player: "a player",
  "adult-guardian": "a parent or guardian",
  minor: "a junior",
};

export const membershipWords: Readonly<Record<string, string>> = {
  active: "active",
  trialing: "on a trial",
  "past-due": "past due",
  paused: "paused",
  cancelled: "cancelled",
  inactive: "inactive",
};

export const paymentStateWords: Readonly<Record<string, string>> = {
  failed: "failed",
  pending: "is pending",
  overdue: "is overdue",
};

export function defaultValue(fact: FactKey): unknown {
  if (fact === "person-type") return "player";
  if (fact === "verified-dependent-count" || fact === "session-count") return 1;
  if (fact === "lifetime-value-minor") return 10_000;
  if (fact === "payment-state") return "failed";
  if (fact === "membership-status") return "active";
  if (fact === "last-activity-at") return "";
  return { kind: "event", referenceId: "", status: "registered" };
}

export function newRule(id: string, fact: FactKey = "person-type"): RuleRow {
  const option = factOptions.find((entry) => entry.key === fact)!;
  return {
    id,
    fact,
    operator: option.operators[0]!,
    value: defaultValue(fact),
  };
}

function money(minor: number, currency = "USD") {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: minor % 100 === 0 ? 0 : 2,
  }).format(minor / 100);
}

function day(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "a date"
    : new Intl.DateTimeFormat("en-US", {
        dateStyle: "medium",
        timeZone: "UTC",
      }).format(date);
}

function plural(count: number, one: string, many = `${one}s`) {
  return `${count} ${count === 1 ? one : many}`;
}

/** One condition as a phrase that follows "People who". */
export function conditionWords(
  rule: Pick<RuleRow, "fact" | "operator" | "value">,
  references: readonly RuleReference[] = [],
): string {
  const negate = rule.operator === "is-not";
  const amount = (count: number, noun: string, many?: string) =>
    `${operatorWords[rule.operator]} ${plural(count, noun, many)}`;
  switch (rule.fact) {
    case "person-type":
      return `${negate ? "are not" : "are"} ${personTypeWords[String(rule.value)] ?? "a person"}`;
    case "verified-dependent-count":
      return `look after ${amount(Number(rule.value), "junior")}`;
    case "session-count":
      return `played ${amount(Number(rule.value), "session")}`;
    case "lifetime-value-minor":
      return `spent ${operatorWords[rule.operator]} ${money(Number(rule.value))} in total`;
    case "payment-state":
      return `${negate ? "have no payment that" : "have a payment that"} ${paymentStateWords[String(rule.value)] ?? "needs attention"}`;
    case "membership-status":
      return `${negate ? "don't have" : "have"} a membership that is ${membershipWords[String(rule.value)] ?? String(rule.value)}`;
    case "last-activity-at":
      return `last played ${rule.operator} ${day(String(rule.value))}`;
    case "registration": {
      const value = (rule.value ?? {}) as {
        referenceId?: string;
        kind?: string;
        status?: string;
      };
      const title =
        references.find((reference) => reference.id === value.referenceId)
          ?.title ?? (value.kind === "product" ? "an offering" : "an event");
      const status = value.status ?? "registered";
      return `${negate ? "are not" : "are"} ${status.replaceAll("-", " ")} for ${title}`;
    }
  }
}

type AnyRule =
  | {
      readonly kind: "condition";
      readonly fact: FactKey;
      readonly operator: RuleOperator;
      readonly value: unknown;
    }
  | {
      readonly kind: "group";
      readonly operator: "all" | "any";
      readonly rules: readonly AnyRule[];
    };

function groupWords(
  group: Extract<AnyRule, { kind: "group" }>,
  references: readonly RuleReference[],
  nested: boolean,
): string {
  const parts = group.rules.map((rule) =>
    rule.kind === "condition"
      ? conditionWords(rule, references)
      : groupWords(rule, references, true),
  );
  const joined = parts.join(group.operator === "all" ? " and " : " or ");
  return nested && parts.length > 1 ? `(${joined})` : joined;
}

/**
 * An audience's definition as a sentence a club owner can check:
 * "People who are a player and played at least 4 sessions".
 */
export function audienceInWords(input: {
  readonly mode: "static" | "dynamic" | "hybrid";
  readonly ruleAst?: unknown;
  readonly includeCount?: number;
  readonly excludeCount?: number;
  readonly references?: readonly RuleReference[];
}): string {
  const included = input.includeCount ?? 0;
  const excluded = input.excludeCount ?? 0;
  if (input.mode === "static")
    return included
      ? `${plural(included, "person", "people")} chosen by hand`
      : "People chosen by hand";
  const root = (input.ruleAst as { root?: AnyRule } | undefined)?.root;
  const rule =
    root && root.kind === "group" && root.rules.length
      ? `People who ${groupWords(root, input.references ?? [], false)}`
      : "People who match its rules";
  if (input.mode === "dynamic") return rule;
  const extras = [
    included
      ? `plus ${plural(included, "person", "people")} chosen by hand`
      : "",
    excluded ? `leaving out ${excluded}` : "",
  ].filter(Boolean);
  return extras.length ? `${rule}, ${extras.join(", ")}` : rule;
}

/** Turn a saved rule back into rows the editor can show, when it is flat. */
export function rowsFromRule(
  ruleAst: unknown,
  makeId: (index: number) => string,
):
  | {
      readonly kind: "rows";
      readonly match: "all" | "any";
      readonly rows: RuleRow[];
    }
  | { readonly kind: "advanced" } {
  const root = (ruleAst as { root?: AnyRule } | undefined)?.root;
  if (!root || root.kind !== "group" || !root.rules.length)
    return { kind: "rows", match: "all", rows: [] };
  const rows: RuleRow[] = [];
  for (const [index, rule] of root.rules.entries()) {
    if (rule.kind !== "condition") return { kind: "advanced" };
    const option = factOptions.find((entry) => entry.key === rule.fact);
    if (!option || !option.operators.includes(rule.operator))
      return { kind: "advanced" };
    rows.push({ id: makeId(index), ...rule });
  }
  return { kind: "rows", match: root.operator, rows };
}

export function ruleFromRows(match: "all" | "any", rows: readonly RuleRow[]) {
  return {
    version: 1 as const,
    root: {
      kind: "group" as const,
      operator: match,
      rules: rows.map((row) => ({
        kind: "condition" as const,
        fact: row.fact,
        operator: row.operator,
        value: row.value,
      })),
    },
  };
}

/** A static audience still stores a rule the server never evaluates. */
export const handPickedRule = ruleFromRows("all", [
  { id: "placeholder", fact: "person-type", operator: "is", value: "player" },
]);

export function ruleRowProblem(row: RuleRow): string | undefined {
  if (
    row.fact === "verified-dependent-count" ||
    row.fact === "session-count" ||
    row.fact === "lifetime-value-minor"
  )
    return typeof row.value === "number" &&
      Number.isFinite(row.value) &&
      row.value >= 0
      ? undefined
      : "Enter a number of 0 or more.";
  if (row.fact === "last-activity-at")
    return typeof row.value === "string" && !Number.isNaN(Date.parse(row.value))
      ? undefined
      : "Choose a date.";
  if (row.fact === "registration") {
    const value = row.value as { referenceId?: string };
    return value?.referenceId ? undefined : "Choose what they registered for.";
  }
  return typeof row.value === "string" && row.value ? undefined : "Choose one.";
}

/** Hidden, for a role that may not see club money (decided by the server). */
export const RESTRICTED_RULE_WORDS =
  "Its rule uses payment information, so it and the people in it are shown only to people who can see club money.";

export const audienceModeWords: Readonly<
  Record<"static" | "dynamic" | "hybrid", string>
> = {
  static: "Chosen people",
  dynamic: "Live rules",
  hybrid: "Rules and people",
};

const pendingFactWords: Readonly<Record<string, string>> = {
  "person-type": "the kind of person",
  "verified-dependent-count": "linked juniors",
  registration: "registrations",
  "session-count": "sessions played",
  "lifetime-value-minor": "total spent",
  "payment-state": "payment status",
  "membership-status": "memberships",
  "last-activity-at": "when people last played",
};

/** Fact keys the projection can't evaluate yet, in words: "payment status". */
export function pendingFactsWords(keys: readonly string[]): string {
  const words = keys.map(
    (key) => pendingFactWords[key] ?? key.replaceAll("-", " "),
  );
  return words.length > 1
    ? `${words.slice(0, -1).join(", ")} or ${words.at(-1)}`
    : (words[0] ?? "");
}

/* -------------------------------------------------------------- Promo codes */

export type PromoRecord = PromoCodeWorkspace["promoCodes"][number];

export type PromoState = "active" | "scheduled" | "ended" | "used-up" | "off";

export function promoState(promo: PromoRecord): PromoState {
  if (promo.lifecycle === "inactive") return "off";
  if (promo.lifecycle === "scheduled") return "scheduled";
  if (promo.lifecycle === "expired") return "ended";
  if (
    promo.redemptionCap !== null &&
    promo.metrics.redemptions >= promo.redemptionCap
  )
    return "used-up";
  return "active";
}

export const promoStateWords: Readonly<
  Record<
    PromoState,
    {
      readonly label: string;
      readonly tone: "positive" | "info" | "neutral" | "warning";
    }
  >
> = {
  active: { label: "Active", tone: "positive" },
  scheduled: { label: "Scheduled", tone: "info" },
  ended: { label: "Ended", tone: "neutral" },
  "used-up": { label: "All used", tone: "warning" },
  off: { label: "Turned off", tone: "neutral" },
};

export function usageWords(promo: PromoRecord): string {
  const used = promo.metrics.redemptions;
  return promo.redemptionCap !== null
    ? `${used} of ${promo.redemptionCap} used`
    : `${used} used`;
}

/** The discount: "20% off" or "$15 off". */
export function discountWords(
  discountType: "percent" | "amount",
  discountValue: number,
  currency: string,
): string {
  return discountType === "percent"
    ? `${discountValue / 100}% off`
    : `${money(discountValue, currency)} off`;
}

/** A promo code being written or read back, in the form's own units. */
export interface PromoDraft {
  readonly name: string;
  readonly code: string;
  readonly discountType: "percent" | "amount";
  /** "20" for 20 % or "15.00" for $15. */
  readonly discountValue: string;
  readonly minimumPurchase: string;
  readonly maximumDiscount: string;
  readonly scope: "everything" | "categories" | "offerings";
  readonly plans: boolean;
  readonly services: boolean;
  readonly products: boolean;
  readonly catalogItemIds: readonly string[];
  readonly window: "now" | "dates";
  /** `YYYY-MM-DDTHH:mm` in the club's local time. */
  readonly startsAt: string;
  readonly endsAt: string;
  readonly redemptionCap: string;
  readonly perPersonLimit: string;
  readonly who: "anyone" | "chosen";
  readonly memberPersonIds: readonly string[];
}

export const emptyPromoDraft: PromoDraft = {
  name: "",
  code: "",
  discountType: "percent",
  discountValue: "",
  minimumPurchase: "",
  maximumDiscount: "",
  scope: "everything",
  plans: false,
  services: false,
  products: false,
  catalogItemIds: [],
  window: "now",
  startsAt: "",
  endsAt: "",
  redemptionCap: "",
  perPersonLimit: "",
  who: "anyone",
  memberPersonIds: [],
};

function localInput(value: string | undefined | null) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const minorInput = (minor: number | null) =>
  minor === null ? "" : (minor / 100).toFixed(2);

/** The next version's code: SPRING → SPRING-V2. */
export function nextVersionCode(promo: Pick<PromoRecord, "code" | "revision">) {
  const suffix = `-V${promo.revision + 1}`;
  return `${promo.code.replace(/-V\d+$/, "").slice(0, 48 - suffix.length)}${suffix}`;
}

export function draftFromPromo(promo: PromoRecord): PromoDraft {
  const everything =
    promo.appliesToAllPlans &&
    promo.appliesToAllServices &&
    promo.appliesToAllProducts;
  return {
    name: promo.name,
    code: nextVersionCode(promo),
    discountType: promo.discountType as "percent" | "amount",
    discountValue:
      promo.discountType === "percent"
        ? String(promo.discountValue / 100)
        : minorInput(promo.discountValue),
    minimumPurchase: minorInput(promo.minimumPurchaseMinor),
    maximumDiscount: minorInput(promo.maximumDiscountMinor),
    scope: everything
      ? "everything"
      : promo.catalogItems.length
        ? "offerings"
        : "categories",
    plans: promo.appliesToAllPlans,
    services: promo.appliesToAllServices,
    products: promo.appliesToAllProducts,
    catalogItemIds: promo.catalogItems.map((item) => item.id),
    window: promo.startsAt || promo.endsAt ? "dates" : "now",
    startsAt: localInput(promo.startsAt),
    endsAt: localInput(promo.endsAt),
    redemptionCap: promo.redemptionCap?.toString() ?? "",
    perPersonLimit: promo.perPersonLimit?.toString() ?? "",
    who: promo.members.length ? "chosen" : "anyone",
    memberPersonIds: promo.members.map((member) => member.id),
  };
}

export type PromoProblems = Partial<Record<keyof PromoDraft, string>>;

const positive = (value: string) => {
  const number = Number(value);
  return value.trim() !== "" && Number.isFinite(number) && number > 0;
};
const wholePositive = (value: string) =>
  positive(value) && Number.isSafeInteger(Number(value));

export function promoProblems(draft: PromoDraft): PromoProblems {
  const problems: Record<string, string> = {};
  if (!draft.name.trim())
    problems.name = "Give the code a name your staff will recognise.";
  if (!/^[A-Z0-9-]{3,48}$/.test(draft.code))
    problems.code = "Use 3 to 48 capital letters, numbers or dashes.";
  if (!positive(draft.discountValue))
    problems.discountValue = "Enter a discount above zero.";
  else if (
    draft.discountType === "percent" &&
    Number(draft.discountValue) > 100
  )
    problems.discountValue = "A percentage can't be more than 100.";
  if (draft.minimumPurchase.trim() && !positive(draft.minimumPurchase))
    problems.minimumPurchase = "Enter an amount above zero, or leave it empty.";
  if (draft.maximumDiscount.trim() && !positive(draft.maximumDiscount))
    problems.maximumDiscount = "Enter an amount above zero, or leave it empty.";
  if (
    draft.scope === "categories" &&
    !draft.plans &&
    !draft.services &&
    !draft.products
  )
    problems.scope = "Choose at least one kind of purchase.";
  if (draft.scope === "offerings" && draft.catalogItemIds.length === 0)
    problems.scope = "Choose at least one offering.";
  if (draft.window === "dates") {
    if (!draft.startsAt || Number.isNaN(Date.parse(draft.startsAt)))
      problems.startsAt = "Choose when it starts.";
    if (!draft.endsAt || Number.isNaN(Date.parse(draft.endsAt)))
      problems.endsAt = "Choose when it ends.";
    else if (
      draft.startsAt &&
      Date.parse(draft.endsAt) <= Date.parse(draft.startsAt)
    )
      problems.endsAt = "It has to end after it starts.";
  }
  if (draft.redemptionCap.trim() && !wholePositive(draft.redemptionCap))
    problems.redemptionCap = "Enter a whole number, or leave it empty.";
  if (draft.perPersonLimit.trim() && !wholePositive(draft.perPersonLimit))
    problems.perPersonLimit = "Enter a whole number, or leave it empty.";
  if (draft.who === "chosen" && draft.memberPersonIds.length === 0)
    problems.memberPersonIds =
      "Choose at least one person, or let anyone use it.";
  return problems as PromoProblems;
}

const toMinor = (value: string) =>
  value.trim() ? Math.round(Number(value) * 100) : undefined;
const toWhole = (value: string) => (value.trim() ? Number(value) : undefined);

/** The draft in the API's shape (minor units, ISO dates). */
export function promotionInput(draft: PromoDraft, currency: string) {
  const scope = draft.scope;
  return {
    name: draft.name.trim(),
    code: draft.code.trim(),
    discountType: draft.discountType,
    // Percent is stored in hundredths of a percent, like an amount in cents.
    discountValue: Math.round(Number(draft.discountValue) * 100),
    currency,
    minimumPurchaseMinor: toMinor(draft.minimumPurchase),
    maximumDiscountMinor:
      draft.discountType === "percent"
        ? toMinor(draft.maximumDiscount)
        : undefined,
    redemptionCap: toWhole(draft.redemptionCap),
    perPersonLimit: toWhole(draft.perPersonLimit),
    startsAt:
      draft.window === "dates" && draft.startsAt
        ? new Date(draft.startsAt).toISOString()
        : undefined,
    endsAt:
      draft.window === "dates" && draft.endsAt
        ? new Date(draft.endsAt).toISOString()
        : undefined,
    appliesToAllPlans:
      scope === "everything" || (scope === "categories" && draft.plans),
    appliesToAllServices:
      scope === "everything" || (scope === "categories" && draft.services),
    appliesToAllProducts:
      scope === "everything" || (scope === "categories" && draft.products),
    catalogItemIds: scope === "offerings" ? [...draft.catalogItemIds] : [],
    memberPersonIds: draft.who === "chosen" ? [...draft.memberPersonIds] : [],
  };
}

function when(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "a date to choose"
    : new Intl.DateTimeFormat("en-US", {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(date);
}

/**
 * What the code does and to what, in sentences, before anyone turns it on:
 * "SPRING20 takes 20% off everything you sell, at most $30 off an order…"
 */
export function promoSummary(
  draft: PromoDraft,
  context: {
    readonly currency: string;
    readonly offeringTitles?: ReadonlyMap<string, string>;
    readonly memberNames?: ReadonlyMap<string, string>;
  },
): readonly string[] {
  const code = draft.code || "This code";
  const value = Number(draft.discountValue);
  const discount =
    Number.isFinite(value) && value > 0
      ? draft.discountType === "percent"
        ? `${value}% off`
        : `${money(Math.round(value * 100), context.currency)} off`
      : "an amount (not set yet) off";
  const categories = [
    draft.plans ? "memberships and plans" : "",
    draft.services ? "services and lessons" : "",
    draft.products ? "products and events" : "",
  ].filter(Boolean);
  const offerings = draft.catalogItemIds.map(
    (id) => context.offeringTitles?.get(id) ?? "an offering",
  );
  const what =
    draft.scope === "everything"
      ? "everything you sell"
      : draft.scope === "categories"
        ? categories.length
          ? categories.join(", ")
          : "nothing yet (choose what it applies to)"
        : offerings.length
          ? offerings.length > 3
            ? `${offerings.slice(0, 3).join(", ")} and ${offerings.length - 3} more`
            : offerings.join(", ")
          : "nothing yet (choose the offerings)";
  const lines = [`${code} takes ${discount} ${what}.`];
  const limits = [
    draft.discountType === "percent" && positive(draft.maximumDiscount)
      ? `at most ${money(Math.round(Number(draft.maximumDiscount) * 100), context.currency)} off an order`
      : "",
    positive(draft.minimumPurchase)
      ? `only on orders of ${money(Math.round(Number(draft.minimumPurchase) * 100), context.currency)} or more`
      : "",
  ].filter(Boolean);
  if (limits.length) lines.push(`It gives ${limits.join(", ")}.`);
  const people =
    draft.who === "anyone"
      ? "Anyone can use it at checkout"
      : draft.memberPersonIds.length === 1
        ? `Only ${context.memberNames?.get(draft.memberPersonIds[0]!) ?? "one chosen person"} can use it`
        : `Only ${draft.memberPersonIds.length} chosen people can use it`;
  const each = wholePositive(draft.perPersonLimit)
    ? Number(draft.perPersonLimit) === 1
      ? ", once each"
      : `, up to ${draft.perPersonLimit} times each`
    : "";
  const total = wholePositive(draft.redemptionCap)
    ? `, and it stops after ${draft.redemptionCap} uses in all`
    : "";
  lines.push(`${people}${each}${total}.`);
  lines.push(
    draft.window === "now"
      ? "It works from the moment you turn it on, with no end date."
      : `It works from ${when(draft.startsAt)} until ${when(draft.endsAt)}.`,
  );
  return lines;
}

/** What checkout knows about a code, without naming the payment provider. */
export const checkoutSyncWords: Readonly<Record<string, string>> = {
  synced: "Works at checkout",
  pending: "Checkout is picking it up",
  failed: "Checkout needs attention",
  "not-applicable": "Online checkout not set up",
};

/* ---------------------------------------------------------------- Campaigns */

export type MarketingChannel = "duna" | "email" | "imessage" | "whatsapp";

export const channelWords: Readonly<Record<MarketingChannel, string>> = {
  duna: "Duna app",
  email: "Email",
  imessage: "iMessage",
  whatsapp: "WhatsApp",
};

export const availabilityWords: Readonly<
  Record<"available" | "not-enabled" | "provider-not-configured", string>
> = {
  available: "Ready",
  "not-enabled": "Switched off",
  "provider-not-configured": "Not set up",
};

/** Why someone in the audience isn't reached, in plain words. */
export const reasonWords: Readonly<
  Record<MarketingUnreachableReason | "changed-since-review", string>
> = {
  "no-channel": "No Duna account to reach them on",
  blocked: "Blocked messages from the club",
  "no-consent": "Replied STOP on the channel they chose",
  "channel-not-enabled": "Their chosen channel is switched off for the club",
  "provider-not-configured": "Their chosen channel isn't set up yet",
  "quiet-hours":
    "Inside their quiet hours, so it isn't sent (or held for later)",
  "marketing-opt-out": "Hasn’t agreed to marketing on this channel",
  "changed-since-review":
    "Something changed after the review, so it wasn't sent",
};

export const deliveryWords: Readonly<
  Record<
    MarketingCampaignDelivery["status"],
    {
      readonly label: string;
      readonly tone: "positive" | "info" | "neutral" | "warning" | "danger";
    }
  >
> = {
  queued: { label: "Queued", tone: "info" },
  sent: { label: "Sent", tone: "info" },
  delivered: { label: "Delivered", tone: "positive" },
  read: { label: "Read", tone: "positive" },
  failed: { label: "Failed", tone: "danger" },
  "not-enabled": { label: "Switched off", tone: "warning" },
  "provider-not-configured": { label: "Not set up", tone: "warning" },
  skipped: { label: "Skipped", tone: "neutral" },
  "not-sent": { label: "Not sent", tone: "neutral" },
};

export const campaignStatusWords: Readonly<
  Record<
    "draft" | "ready" | "sending" | "sent" | "cancelled",
    {
      readonly label: string;
      readonly tone: "positive" | "info" | "neutral" | "warning";
    }
  >
> = {
  draft: { label: "Draft", tone: "neutral" },
  ready: { label: "Ready to send", tone: "info" },
  sending: { label: "Sending", tone: "info" },
  sent: { label: "Sent", tone: "positive" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

/** "12 in the Duna app, 2 by email" for the confirmation. */
export function channelBreakdown(
  recipients: readonly { readonly channel: MarketingChannel }[],
): string {
  const counts = new Map<MarketingChannel, number>();
  for (const recipient of recipients)
    counts.set(recipient.channel, (counts.get(recipient.channel) ?? 0) + 1);
  return [...counts.entries()]
    .sort((left, right) => right[1] - left[1])
    .map(([channel, count]) =>
      channel === "duna"
        ? `${count} in the Duna app`
        : `${count} by ${channelWords[channel]}`,
    )
    .join(", ");
}

export function peopleCount(count: number) {
  return plural(count, "person", "people");
}

export const MESSAGE_LIMIT = 4000;
