/**
 * Club tools (the old "More" menu), as data: what the menu lists, what each
 * item shows from the workspace the app already holds, and where its one
 * action goes. Pure, so the screen only draws it.
 *
 * Money stays as the server sent it: a margin shows only when the workspace
 * carries one for this role (PRIV-2), exactly as before.
 */
import type { GlyphName } from "@duna/ui/native/icons";
import type { useProRuntime } from "../../../runtime";

type OperatorWorkspace = NonNullable<
  ReturnType<typeof useProRuntime>["workspace"]
>;

export type ClubToolKey =
  | "calendar"
  | "products"
  | "events"
  | "video"
  | "messages"
  | "reports"
  | "money"
  | "memberships"
  | "retail"
  | "payroll"
  | "venues"
  | "team"
  | "policies"
  | "integrations"
  | "billing"
  | "privacy"
  | "delete-account";

/** Where an item's action goes (the screen maps these to the shell). */
export type ClubToolTarget =
  | "calendar"
  | "create"
  | "courts"
  | "film"
  | "messages"
  | "money"
  | "getPaid"
  | "people";

export interface ClubTool {
  readonly key: ClubToolKey;
  readonly title: string;
  readonly icon: GlyphName;
  /** Opens at once, with no detail sheet (Calendar, Messages). */
  readonly direct?: ClubToolTarget;
  /** The detail sheet's one action. */
  readonly action?: { readonly label: string; readonly target: ClubToolTarget };
}

const create = { label: "Create", target: "create" } as const;
const people = { label: "Open People", target: "people" } as const;

export const CLUB_TOOL_SECTIONS: readonly {
  readonly title: string;
  readonly tools: readonly ClubTool[];
}[] = [
  {
    title: "Operations",
    tools: [
      {
        key: "calendar",
        title: "Calendar",
        icon: "schedule",
        direct: "calendar",
      },
      {
        key: "products",
        title: "Products and services",
        icon: "lesson",
        action: create,
      },
      {
        key: "events",
        title: "Events and leagues",
        icon: "tournament",
        action: { label: "Open Courts", target: "courts" },
      },
      {
        key: "video",
        title: "Coach video",
        icon: "film",
        action: { label: "Open video", target: "film" },
      },
      {
        key: "messages",
        title: "Messages",
        icon: "message",
        direct: "messages",
      },
      { key: "reports", title: "Reports", icon: "improve" },
    ],
  },
  {
    title: "Business",
    tools: [
      {
        key: "money",
        title: "Money and tax",
        icon: "wallet",
        action: { label: "Open Money", target: "money" },
      },
      {
        key: "memberships",
        title: "Memberships and credits",
        icon: "member-card",
        action: create,
      },
      {
        key: "retail",
        title: "Retail and inventory",
        icon: "credit-pack",
        action: create,
      },
      {
        key: "payroll",
        title: "Coach payroll support",
        icon: "pay",
        action: { label: "Open Get paid", target: "getPaid" },
      },
    ],
  },
  {
    title: "Organisation",
    tools: [
      {
        key: "venues",
        title: "Venues and courts",
        icon: "venue",
        action: { label: "Open schedule", target: "calendar" },
      },
      { key: "team", title: "Team and roles", icon: "users", action: people },
      {
        key: "policies",
        title: "Policies and waivers",
        icon: "policy",
        action: people,
      },
      { key: "integrations", title: "Integrations", icon: "connect" },
      { key: "billing", title: "Billing and plan", icon: "member-card" },
      { key: "privacy", title: "Account and privacy", icon: "key" },
      { key: "delete-account", title: "Delete my account", icon: "delete" },
    ],
  },
];

export function clubTool(key: ClubToolKey): ClubTool {
  for (const section of CLUB_TOOL_SECTIONS) {
    const found = section.tools.find((tool) => tool.key === key);
    if (found) return found;
  }
  throw new Error(`Unknown club tool: ${key}`);
}

export interface ClubToolRow {
  readonly title: string;
  readonly meta: string;
}

const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

/** What an item's sheet lists, from the workspace the app already holds. */
export function clubToolRows(
  key: ClubToolKey,
  workspace: OperatorWorkspace | undefined,
): readonly ClubToolRow[] {
  switch (key) {
    case "products":
      return (
        workspace?.catalog.map((item) => ({
          title: item.title,
          meta: `${item.type} · ${item.status} · ${plural(item.variants.length, "option")}`,
        })) ?? []
      );
    case "events":
      return (
        workspace?.sessions
          .filter((session) =>
            ["tournament", "league", "pickup"].includes(session.kind),
          )
          .map((session) => ({
            title: session.title,
            meta: `${session.kind} · ${session.status}`,
          })) ?? []
      );
    case "reports":
      return (
        workspace?.productPerformance.map((item) => ({
          title:
            workspace.catalog.find(
              (product) => product.id === item.catalogItemId,
            )?.title ?? "Product performance",
          // Margins reach only roles with club money (PRIV-2).
          meta: `${item.paidPurchases} sales · ${item.uniqueCustomers} customers${item.grossMarginBps !== undefined ? ` · ${(item.grossMarginBps / 100).toFixed(1)}% margin` : item.netSalesMinor !== undefined ? " · margin pending" : ""}`,
        })) ?? []
      );
    case "memberships":
      return (
        workspace?.ratePlans.map((plan) => ({
          title: plan.name,
          meta: `${plan.currency} ${(plan.baseAmountMinor / 100).toFixed(2)} · ${plan.rateUnitMinutes} min`,
        })) ?? []
      );
    case "retail":
      return (
        workspace?.inventory.map((item) => ({
          title: `${item.itemTitle} · ${item.variantTitle}`,
          meta: `${item.quantityOnHand - item.quantityReserved} available · ${item.locationName}`,
        })) ?? []
      );
    case "payroll":
    case "team":
      return (
        workspace?.staff.map((person) => ({
          title: person.displayName,
          meta: `${person.role} · ${person.compensationModel.replaceAll("-", " ")} · ${person.active ? "active" : "inactive"}`,
        })) ?? []
      );
    case "venues":
      return (
        workspace?.venues.map((venue) => ({
          title: venue.name,
          meta: `${plural(venue.courts.length, "court")} · ${venue.status}`,
        })) ?? []
      );
    case "money":
      return [
        {
          title: `Reconciliation · ${workspace?.ledger.reconciliationStatus.replaceAll("-", " ") ?? "not started"}`,
          meta: `${workspace?.ledger.postedJournalCount ?? 0} posted journals · ${workspace?.ledger.draftJournalCount ?? 0} drafts`,
        },
        {
          title: `Sales tax · ${workspace?.organization.taxRegistrationStatus.replaceAll("-", " ") ?? "not configured"}`,
          meta: workspace?.organization.stripeChargesEnabled
            ? "Card payments are enabled."
            : "Card payments need organisation setup.",
        },
      ];
    case "delete-account":
      return [
        {
          title: "Delete my account",
          meta: "Account deletion is a protected, reviewable request. Duna will never trigger it from a menu tap.",
        },
      ];
    case "video":
    case "policies":
    case "integrations":
    case "billing":
    case "privacy":
      return [
        {
          title: clubTool(key).title,
          meta: "This organisation setting is available here without leaving Duna Pro. Changes that affect members require explicit confirmation.",
        },
      ];
    case "calendar":
    case "messages":
      return [];
  }
}
