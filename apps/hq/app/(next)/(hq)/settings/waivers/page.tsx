import { hqHref } from "@duna/core/hq-routes";
import { Button } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { PageSection } from "@/components/shell/page-header";
import {
  loadWaivers,
  settingsContext,
} from "@/components/settings/settings-data";
import { SettingsScreen } from "@/components/settings/settings-screen";
import { SettingsBlockState } from "@/components/settings/settings-states";
import { WaiverLibrary } from "@/components/settings/waiver-library";

export const metadata: Metadata = { title: "Waivers and releases" };

/**
 * Settings › Waivers and releases (H-SETTINGS): the club's waiver library.
 * Each waiver is versioned; a signature is tied to the exact version that
 * was signed. Offerings choose a waiver from here.
 */
export default async function WaiversPage() {
  const context = await settingsContext();
  const waivers =
    context.session.access === "operator" && context.canSeeWaivers
      ? await loadWaivers()
      : undefined;
  const canChange = context.canChangeWaivers && context.capabilities.waivers;
  const hasAny = waivers?.state === "ok" && waivers.data.documents.length > 0;
  return (
    <SettingsScreen
      actions={
        canChange && hasAny ? (
          <Button href={hqHref("settingsWaiverNew")} variant="primary">
            Add a waiver
          </Button>
        ) : undefined
      }
      askLabel="Waivers and releases"
      askStarters={[
        "Which waiver do new members sign?",
        "Who still needs to sign our waiver?",
        "What should a junior waiver cover?",
      ]}
      crumb="Waivers and releases"
      description="What people sign before they play"
      section="waivers"
      title="Waivers and releases"
    >
      <PageSection flush id="library" title="Library">
        {!waivers ? null : waivers.state !== "ok" ? (
          <SettingsBlockState
            loaded={waivers}
            organization={context.organization}
            retryHref={hqHref("settingsWaivers")}
            what="your waivers"
          />
        ) : (
          <WaiverLibrary canChange={canChange} waivers={waivers.data} />
        )}
      </PageSection>
    </SettingsScreen>
  );
}
