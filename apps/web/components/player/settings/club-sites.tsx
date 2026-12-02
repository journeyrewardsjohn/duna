"use client";

import { report } from "@duna/observability";
import { Button, useConfirm } from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { signOutOfClubSiteAction } from "@/app/(next)/(app)/app/settings/actions";
import { unwrap } from "../action-result";
import type { ClubSiteConnection } from "../api-types";
import { SettingsSection } from "./sections-a";

const dateWords = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
});

/**
 * Club websites (CONNECT): the club sites this person signed in to with
 * Duna, and "Sign out of this site" for each. Signing out ends every session
 * on that site and forgets the approval, so the next sign-in there asks.
 */
export function ClubSitesSection({
  sites,
}: {
  readonly sites: readonly ClubSiteConnection[];
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const signOut = (site: ClubSiteConnection) =>
    void confirm
      .run({
        tier: "confirm",
        destructive: true,
        title: `Sign out of ${site.host}?`,
        description: `${site.organizationName}'s website stops seeing your Duna account until you sign in there again. Your bookings and credits stay as they are.`,
        verb: "Sign out of this site",
        cancelLabel: "Stay signed in",
        agentConfirm: `Signs this person out of ${site.host}`,
        perform: async () =>
          unwrap(await signOutOfClubSiteAction(site.grantId)),
        success: `Signed out of ${site.host}`,
        report: (error) =>
          report(error, { event: "web.settings.connect_sign_out_failed" }),
      })
      .then((outcome) => {
        if (outcome.status === "done") router.refresh();
      });
  return (
    <SettingsSection
      id="club-sites"
      lead="Club websites you signed in to with your Duna account. They see your name, email, and your bookings, credits and membership at that club only."
      title="Club websites"
    >
      {sites.length === 0 ? (
        <p className="td-meta">
          You haven&apos;t signed in to a club&apos;s website with Duna.
        </p>
      ) : (
        <ul className="pp-list" aria-label="Club websites">
          {sites.map((site) => (
            <li className="pp-site" key={site.grantId}>
              <div>
                <p className="pp-site__host">{site.host}</p>
                <p className="td-meta">
                  {site.organizationName} · since{" "}
                  {dateWords.format(new Date(site.approvedAt))}
                  {site.lastUsedAt
                    ? ` · last used ${dateWords.format(new Date(site.lastUsedAt))}`
                    : ""}
                </p>
              </div>
              <Button onClick={() => signOut(site)} variant="secondary">
                Sign out of this site
              </Button>
            </li>
          ))}
        </ul>
      )}
      {confirm.dialog}
    </SettingsSection>
  );
}
