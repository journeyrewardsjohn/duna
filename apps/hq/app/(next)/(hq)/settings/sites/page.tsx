import { hqHref } from "@duna/core/hq-routes";
import type { Metadata } from "next";
import { PageSection } from "@/components/shell/page-header";
import {
  loadBusiness,
  loadSiteOrigins,
  settingsContext,
} from "@/components/settings/settings-data";
import { SettingsScreen } from "@/components/settings/settings-screen";
import { SettingsBlockState } from "@/components/settings/settings-states";
import { SiteOrigins } from "@/components/settings/site-origins";

export const metadata: Metadata = { title: "Website sign-in" };

/**
 * Settings › Website sign-in (CONNECT, docs/product/connect.md): the club's
 * own website addresses allowed to receive "Sign in with Duna" for its
 * members, and the member link the club can put on any page.
 */
export default async function SiteSignInPage() {
  const context = await settingsContext();
  const canChange = context.canChangeSites;
  const origins =
    context.session.access === "operator" && canChange
      ? await loadSiteOrigins()
      : undefined;
  const business =
    context.session.access === "operator" ? await loadBusiness() : undefined;
  const slug = business?.state === "ok" ? business.data.slug : undefined;
  return (
    <SettingsScreen
      askLabel="Website sign-in"
      askStarters={[
        "How do members sign in on our website?",
        "What can our website see about a member?",
      ]}
      crumb="Website sign-in"
      description="Members sign in with Duna on your own website"
      section="sites"
      title="Website sign-in"
    >
      <PageSection id="websites" title="Your websites">
        <p className="st-lead">
          Websites listed here can send members to Duna to sign in and get them
          back signed in, so your site can show their credits, membership and
          bookings at {context.organization}. Removing a website signs everyone
          out of it.
        </p>
        {!origins ? null : origins.state !== "ok" ? (
          <SettingsBlockState
            loaded={origins}
            organization={context.organization}
            retryHref={hqHref("settingsSites")}
            what="your websites"
          />
        ) : (
          <SiteOrigins
            canChange={canChange}
            organization={context.organization}
            value={origins.data}
          />
        )}
      </PageSection>
      {slug ? (
        <PageSection id="member-link" title="Member link">
          <p className="st-lead">
            Any page can link members straight to their space at{" "}
            {context.organization} on Duna. It asks them to sign in first.
          </p>
          <p className="st-value">
            <span className="st-value__label">Link</span>
            <code>{`https://duna.coach/clubs/${slug}/member`}</code>
          </p>
          <p className="st-quiet">
            Add ?to=plans, ?to=messages, ?to=join or ?to=book to open a
            different page; without it the link opens their wallet.
          </p>
        </PageSection>
      ) : null}
    </SettingsScreen>
  );
}
