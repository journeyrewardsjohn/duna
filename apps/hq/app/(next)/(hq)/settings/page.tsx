import { hqHref } from "@duna/core/hq-routes";
import type { Metadata } from "next";
import { PageSection } from "@/components/shell/page-header";
import {
  loadBusiness,
  loadPlan,
  loadWaivers,
  settingsContext,
} from "@/components/settings/settings-data";
import {
  addressLine,
  pendingPlan,
  planSentence,
  subscriptionLabel,
  subscriptionNeedsAttention,
  timeZoneLabel,
} from "@/components/settings/settings-model";
import {
  type SettingsRow,
  SettingsRows,
} from "@/components/settings/settings-rows";
import { SettingsScreen } from "@/components/settings/settings-screen";
import { SettingsBlockState } from "@/components/settings/settings-states";
import { hasScope } from "@/components/shell/hq-session";
import { loadSharedSettings } from "@/components/shared-bookings/shared-data";
import { settingsSummary } from "@/components/shared-bookings/shared-model";

export const metadata: Metadata = { title: "Settings" };

const sportWords = { beach: "Beach", indoor: "Indoor" } as const;

/**
 * Settings › Overview (H-SETTINGS): every club setting in one scannable
 * list, each with what it is for, its value now, and where it changes. What
 * already has a home elsewhere (identity, places, team, getting paid, tax)
 * links there instead of being kept twice. The plan appears only for people
 * who may see money.
 */
export default async function SettingsPage() {
  const context = await settingsContext();
  const [business, shared, plan, waivers] = await Promise.all([
    loadBusiness(),
    loadSharedSettings(),
    context.canSeePlan ? loadPlan() : Promise.resolve(undefined),
    context.canSeeWaivers ? loadWaivers() : Promise.resolve(undefined),
  ]);

  const here: SettingsRow[] = [];
  if (plan?.state === "ok") {
    here.push({
      id: "plan",
      label: "Plan and billing",
      description: "Which Duna plan the club is on and how it is paid for",
      value: `${planSentence(plan.data, context.timeZone)} · ${subscriptionLabel(
        plan.data.planSubscriptionStatus,
      )}`,
      attention: subscriptionNeedsAttention(plan.data.planSubscriptionStatus)
        ? "Needs attention"
        : pendingPlan(plan.data)
          ? "Waiting for payment"
          : undefined,
      href: hqHref("settingsPlan"),
      action: context.canChangePlan ? "Change" : "Review",
    });
  }
  if (business.state === "ok") {
    const address = addressLine(business.data.legal);
    here.push(
      {
        id: "time-zone",
        label: "Time zone",
        description: "The clock every schedule, booking and message uses",
        value: timeZoneLabel(business.data.timeZone),
        href: `${hqHref("settingsBusiness")}#time-zone-title`,
        action: context.canChangeTimeZone ? "Change" : "Review",
      },
      {
        id: "legal",
        label: "Legal name and address",
        description: "Printed on receipts and used for sales tax",
        value: address
          ? [business.data.legal.legalName, address].filter(Boolean).join(" · ")
          : "Not added yet",
        attention: address ? undefined : "Needed",
        href: `${hqHref("settingsBusiness")}#legal-title`,
        action: context.canChangeLegal ? "Change" : "Review",
      },
    );
  }
  if (shared.state === "ok") {
    here.push({
      id: "shared-bookings",
      label: "Shared bookings and open matches",
      description:
        "Sharing a court's cost, and when an open match holds its court",
      value: settingsSummary(shared.data),
      href: `${hqHref("settingsBusiness")}#shared-bookings-title`,
      action: hasScope(context.session, "payments:write") ? "Change" : "Review",
    });
  }
  if (waivers) {
    here.push({
      id: "waivers",
      label: "Waivers and releases",
      description: "What people sign before they play",
      value:
        waivers.state === "ok"
          ? waivers.data.documents.length === 0
            ? "None yet"
            : `${waivers.data.documents.length} in the library`
          : waivers.state === "not-configured"
            ? "Not set up"
            : "Couldn't load",
      href: hqHref("settingsWaivers"),
      action: context.canChangeWaivers ? "Change" : "Review",
    });
  }

  if (context.canChangeSites) {
    here.push({
      id: "sites",
      label: "Website sign-in",
      description: "Members sign in with Duna on your own website",
      value: "Your websites and the member link",
      href: hqHref("settingsSites"),
      action: "Open",
    });
  }

  const elsewhere: SettingsRow[] = [
    {
      id: "identity",
      label: "Club name, sports and brand",
      description: "How the club appears on its page and in the app",
      value:
        business.state === "ok"
          ? `${business.data.name} · ${
              business.data.volleyballTypes
                .map((sport) => sportWords[sport])
                .join(" and ") || "No sport chosen"
            }`
          : "Club identity",
      href: hqHref("setupIdentity"),
      action: "Open",
      elsewhere: "Club setup",
    },
    {
      id: "places",
      label: "Places and courts",
      description: "Addresses, opening hours, courts and booking rules",
      value:
        business.state === "ok"
          ? `${business.data.venues} ${business.data.venues === 1 ? "place" : "places"}`
          : "Places",
      href: hqHref("places"),
      action: "Open",
      elsewhere: "Club setup",
    },
    {
      id: "team",
      label: "Team, roles and access",
      description: "Who works here and what each person can see and do",
      value:
        business.state === "ok"
          ? `${business.data.staff} ${business.data.staff === 1 ? "person" : "people"}`
          : "Team",
      href: hqHref("team"),
      action: "Open",
      elsewhere: "Team",
    },
  ];
  if (context.canSeePlan) {
    elsewhere.push(
      {
        id: "duna-pay",
        label: "Getting paid",
        description: "Taking payments and where payouts go",
        value: "Duna Pay setup",
        href: hqHref("moneyDunaPay"),
        action: "Open",
        elsewhere: "Money",
      },
      {
        id: "tax",
        label: "Sales tax",
        description: "Whether tax is collected at checkout",
        value: "Tax",
        href: hqHref("moneyTax"),
        action: "Open",
        elsewhere: "Money",
      },
    );
  }
  elsewhere.push({
    id: "account",
    label: "Your account",
    description:
      "Your profile, signing in, your data and deleting your account",
    value: context.session.person?.displayName ?? "Your account",
    href: hqHref("account"),
    action: "Open",
  });

  return (
    <SettingsScreen
      askLabel="Settings"
      askStarters={[
        "What's left to set up for the club?",
        "Which waiver do new members sign?",
        "When does our plan renew?",
      ]}
      description={`How ${context.organization} is set up, and where each thing changes`}
      section="overview"
      title="Settings"
    >
      <PageSection flush id="this-area" title="Club settings">
        {business.state === "ok" ? (
          <SettingsRows label="Club settings" rows={here} />
        ) : (
          <SettingsBlockState
            loaded={business}
            organization={context.organization}
            retryHref={hqHref("settings")}
            what="your club's settings"
          />
        )}
      </PageSection>
      <PageSection flush id="elsewhere" title="Set up elsewhere in HQ">
        <SettingsRows label="Set up elsewhere in HQ" rows={elsewhere} />
      </PageSection>
    </SettingsScreen>
  );
}
