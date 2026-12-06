import { hqHref } from "@duna/core/hq-routes";
import type { Metadata } from "next";
import Link from "next/link";
import { PageSection } from "@/components/shell/page-header";
import {
  LegalAddressForm,
  TimeZoneForm,
} from "@/components/settings/business-forms";
import {
  loadBusiness,
  settingsContext,
} from "@/components/settings/settings-data";
import { SettingsScreen } from "@/components/settings/settings-screen";
import { SettingsBlockState } from "@/components/settings/settings-states";
import { hasScope } from "@/components/shell/hq-session";
import { loadSharedSettings } from "@/components/shared-bookings/shared-data";
import { SharedSettingsForm } from "@/components/shared-bookings/shared-settings-form";

export const metadata: Metadata = { title: "Business details" };

const sportWords = { beach: "beach", indoor: "indoor" } as const;

/**
 * Settings › Business details (H-SETTINGS): the club's time zone and its
 * legal name and address, each with its value now and one save; then how
 * shared court bookings and open matches work at this club. The club's
 * name and sports are edited in one place, Club identity, so this page
 * shows them and links there.
 */
export default async function BusinessPage() {
  const context = await settingsContext();
  const business =
    context.session.access === "operator" ? await loadBusiness() : undefined;
  const shared =
    context.session.access === "operator"
      ? await loadSharedSettings()
      : undefined;
  const publicOrigin = (
    process.env.NEXT_PUBLIC_WEB_URL ?? "https://duna.coach"
  ).replace(/\/$/, "");
  return (
    <SettingsScreen
      askLabel="Business details"
      askStarters={[
        "Which time zone should we use?",
        "What is our legal address used for?",
      ]}
      crumb="Business details"
      description="The facts behind schedules, receipts and tax"
      section="business"
      title="Business details"
    >
      {!business ? null : business.state !== "ok" ? (
        <SettingsBlockState
          loaded={business}
          organization={context.organization}
          retryHref={hqHref("settingsBusiness")}
          what="your business details"
        />
      ) : (
        <>
          <PageSection id="identity" title="Name and sports">
            <p className="st-value">
              <span className="st-value__label">Now</span>
              {business.data.name}, playing{" "}
              {business.data.volleyballTypes
                .map((sport) => sportWords[sport])
                .join(" and ") || "no sport yet"}{" "}
              volleyball
            </p>
            <p className="st-quiet">
              The club&apos;s name, sports and brand change in{" "}
              <Link className="st-link" href={hqHref("setupIdentity")}>
                Club identity
              </Link>
              , so they stay the same everywhere.
            </p>
          </PageSection>
          <PageSection id="time-zone" title="Time zone">
            <TimeZoneForm
              canChange={
                context.canChangeTimeZone && context.capabilities.timeZone
              }
              organization={context.organization}
              value={business.data.timeZone}
            />
          </PageSection>
          <PageSection id="legal" title="Legal name and address">
            <LegalAddressForm
              canChange={
                context.canChangeLegal && context.capabilities.legalAddress
              }
              organization={context.organization}
              value={business.data.legal}
            />
          </PageSection>
          {shared?.state === "ok" ? (
            <PageSection
              id="shared-bookings"
              title="Shared bookings and open matches"
            >
              <SharedSettingsForm
                canChange={hasScope(context.session, "payments:write")}
                organization={context.organization}
                publicOrigin={publicOrigin}
                value={shared.data}
              />
            </PageSection>
          ) : shared && shared.state === "error" ? (
            <PageSection
              id="shared-bookings"
              title="Shared bookings and open matches"
            >
              <SettingsBlockState
                loaded={shared}
                organization={context.organization}
                retryHref={hqHref("settingsBusiness")}
                what="the shared booking settings"
              />
            </PageSection>
          ) : null}
        </>
      )}
    </SettingsScreen>
  );
}
