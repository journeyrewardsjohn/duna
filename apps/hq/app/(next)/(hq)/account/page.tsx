import { hqHref } from "@duna/core/hq-routes";
import { OfflineBanner } from "@duna/ui/tideline";
import type { Metadata } from "next";
import {
  AccountDeletion,
  DataExport,
  SignInSection,
} from "@/components/settings/account-view";
import {
  loadAccount,
  settingsContext,
  webSettingsUrl,
  webUrl,
} from "@/components/settings/settings-data";
import { openDeletionRequest } from "@/components/settings/settings-model";
import { SettingsBlockState } from "@/components/settings/settings-states";
import { PageHeader, PageSection } from "@/components/shell/page-header";
import { ShellPage } from "@/components/shell/shell-context";

export const metadata: Metadata = { title: "Your account" };

/**
 * Your account (H-SETTINGS): the signed-in person, not the club. Their
 * profile as it is now (edited in the Duna app, where it lives), signing in
 * (handed to Duna's sign-in screen; HQ never shows a password field), the
 * agreements, a copy of their data, and deleting the account as a reviewed
 * request.
 */
export default async function AccountPage() {
  const context = await settingsContext();
  if (context.session.access !== "operator") return null; // the shell says why
  const account = await loadAccount();
  const profile =
    account.state === "ok" ? account.data.settings.profile : undefined;
  return (
    <div className="st">
      <ShellPage
        askLabel="Your account"
        askStarters={[
          "How do I change my email?",
          "What happens if I delete my account?",
        ]}
      />
      <PageHeader
        description="You, across every club you work with on Duna"
        title="Your account"
      />
      <OfflineBanner writes="refused" />
      <div className="st-single">
        {account.state !== "ok" ? (
          <SettingsBlockState
            loaded={account}
            organization={context.organization}
            retryHref={hqHref("account")}
            what="your account"
          />
        ) : (
          <>
            <PageSection id="profile" title="Profile">
              <dl className="st-facts">
                <div>
                  <dt>Name</dt>
                  <dd>{profile?.person.displayName}</dd>
                </div>
                <div>
                  <dt>Handle</dt>
                  <dd>@{profile?.person.handle}</dd>
                </div>
                <div>
                  <dt>Email</dt>
                  <dd>{profile?.email ?? "Not shown"}</dd>
                </div>
              </dl>
              <p className="st-quiet">
                Your profile is the same in HQ and in the Duna app.{" "}
                <a className="st-link" href={webSettingsUrl("profile")}>
                  Edit your profile in the Duna app
                </a>
                .
              </p>
            </PageSection>
            <PageSection id="sign-in" title="Signing in">
              <SignInSection
                authConfigured={context.session.authConfigured}
                email={profile?.email}
              />
            </PageSection>
            <PageSection id="notifications" title="Notifications">
              <p className="st-quiet">
                What Duna sends you, and how, is set in the Duna app.{" "}
                <a className="st-link" href={webSettingsUrl("notifications")}>
                  Choose your notifications
                </a>
                .
              </p>
            </PageSection>
            <PageSection id="agreements" title="Agreements and privacy">
              <ul className="st-links">
                <li>
                  <a className="st-link" href={webUrl("/legal/hq-terms")}>
                    Duna HQ Organization Terms
                  </a>
                </li>
                <li>
                  <a className="st-link" href={webUrl("/legal/privacy")}>
                    Privacy Policy
                  </a>
                </li>
                <li>
                  <a className="st-link" href={webUrl("/legal/terms")}>
                    Consumer Terms
                  </a>
                </li>
              </ul>
            </PageSection>
            <PageSection id="data" title="Your data">
              <DataExport available={context.capabilities.dataExport} />
            </PageSection>
            <PageSection id="delete" title="Delete your account">
              <AccountDeletion
                available={context.capabilities.accountDeletion}
                openRequest={openDeletionRequest(
                  account.data.settings.privacyRequests,
                )}
                readiness={account.data.readiness}
                timeZone={context.timeZone}
              />
            </PageSection>
          </>
        )}
      </div>
    </div>
  );
}
