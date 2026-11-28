import { hqHref } from "@duna/core/hq-routes";
import { Button } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { AccessDeniedState } from "@/lib/access-state";
import {
  loadWaivers,
  settingsContext,
} from "@/components/settings/settings-data";
import { draftFromWaiver } from "@/components/settings/settings-model";
import { SettingsScreen } from "@/components/settings/settings-screen";
import { SettingsBlockState } from "@/components/settings/settings-states";
import { WaiverEditor } from "@/components/settings/waiver-editor";

export const metadata: Metadata = { title: "New waiver" };

/**
 * Settings › Waivers › New (H-SETTINGS): add a waiver, or a new version of
 * one (`?revise=<id>` starts from its current text and rules).
 */
export default async function NewWaiverPage({
  searchParams,
}: {
  readonly searchParams: Promise<{ revise?: string }>;
}) {
  const [{ revise }, context] = await Promise.all([
    searchParams,
    settingsContext(),
  ]);
  const canChange = context.canChangeWaivers && context.capabilities.waivers;
  const waivers =
    context.session.access === "operator" && canChange && revise
      ? await loadWaivers()
      : undefined;
  const original =
    waivers?.state === "ok"
      ? waivers.data.documents.find((waiver) => waiver.id === revise)
      : undefined;
  const title = original ? `New version of ${original.title}` : "New waiver";
  return (
    <SettingsScreen
      askLabel={title}
      askStarters={[
        "What should a participation waiver cover?",
        "Which parts need their own acknowledgement?",
      ]}
      crumb={original ? "New version" : "New waiver"}
      description={
        original
          ? `Version ${original.version ?? 1} is in use now. People who sign after you save sign the new one.`
          : "Paste the text or read it from a document, then say who signs and where it is required"
      }
      section="waivers"
      title={original ? "New waiver version" : "New waiver"}
    >
      {!canChange ? (
        <div className="hqs-state">
          <AccessDeniedState
            action={
              <Button href={hqHref("settingsWaivers")} variant="secondary">
                Back to waivers
              </Button>
            }
            area="Adding waivers"
            grantedBy={`an owner or manager of ${context.organization}`}
          />
        </div>
      ) : waivers && waivers.state !== "ok" ? (
        <SettingsBlockState
          loaded={waivers}
          organization={context.organization}
          retryHref={`${hqHref("settingsWaiverNew")}?revise=${encodeURIComponent(revise ?? "")}`}
          what="the waiver"
        />
      ) : revise && !original ? (
        <div className="hqs-state">
          <p className="st-quiet">
            That waiver isn&apos;t in the library any more.{" "}
            <a className="st-link" href={hqHref("settingsWaiverNew")}>
              Start a new waiver
            </a>{" "}
            instead.
          </p>
        </div>
      ) : (
        <div className="hqs-section">
          <WaiverEditor
            initial={original ? draftFromWaiver(original) : undefined}
            organization={context.organization}
            reviseId={original?.id}
            reviseVersion={original?.version}
          />
        </div>
      )}
    </SettingsScreen>
  );
}
