import { Button, Chip, Notice } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { AudienceArchive } from "@/components/marketing/audience-archive";
import { AudienceEditor } from "@/components/marketing/audience-editor";
import { AudiencePreview } from "@/components/marketing/audience-list";
import {
  loadAudience,
  loadAudiencePeople,
  loadAudienceReferences,
  loadAudiences,
  marketingContext,
} from "@/components/marketing/marketing-data";
import {
  audienceInWords,
  audienceModeWords,
  pendingFactsWords,
  RESTRICTED_RULE_WORDS,
} from "@/components/marketing/marketing-model";
import { MarketingScreen } from "@/components/marketing/marketing-screen";
import { MarketingBlockState } from "@/components/marketing/marketing-states";
import { PageSection } from "@/components/shell/page-header";

export const metadata: Metadata = { title: "Audience" };

function dateOf(value: string) {
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

/**
 * Marketing › an audience (H-MARKETING): its rule in words, how many people
 * it holds today and who, its revisions, and (for people who may change it)
 * a new revision or archiving. A rule on payment facts and its people are
 * shown only to people who may see club money; the server decides.
 */
export default async function AudiencePage({
  params,
}: {
  readonly params: Promise<{ audienceId: string }>;
}) {
  const [{ audienceId }, context] = await Promise.all([
    params,
    marketingContext(),
  ]);
  const ready =
    context.session.access === "operator" && context.canReadAudiences;
  const loaded = ready ? await loadAudience(audienceId) : undefined;
  const audience = loaded?.state === "ok" ? loaded.data : undefined;
  const canChange =
    Boolean(audience) &&
    audience!.status === "active" &&
    !audience!.restricted &&
    context.canWriteAudiences &&
    context.capabilities.audiences;
  const [people, list, references] = await Promise.all([
    canChange ? loadAudiencePeople() : undefined,
    canChange ? loadAudiences() : undefined,
    audience && !audience.restricted ? loadAudienceReferences() : [],
  ]);
  return (
    <MarketingScreen
      actions={
        audience &&
        audience.status === "active" &&
        !audience.restricted &&
        context.canProposeCampaigns &&
        context.capabilities.campaigns ? (
          <Button
            href={`/marketing/create?audience=${audience.id}`}
            variant="primary"
          >
            Send a campaign
          </Button>
        ) : undefined
      }
      askLabel={audience ? `The ${audience.name} audience` : "Audience"}
      askStarters={["Who is in this audience?"]}
      back={{ href: "/marketing/audiences", label: "Audiences" }}
      crumb={audience?.name ?? "Audience"}
      description={
        audience
          ? `${audienceModeWords[audience.mode]} · revision ${audience.revision}`
          : undefined
      }
      showTabs={false}
      tab="audiences"
      title={audience?.name ?? "Audience"}
    >
      {!loaded ? null : loaded.state !== "ok" ? (
        <MarketingBlockState
          backHref="/marketing/audiences"
          loaded={loaded}
          organization={context.organization}
          retryHref={`/marketing/audiences/${audienceId}`}
          what="this audience"
        />
      ) : audience ? (
        <>
          <PageSection
            aside={
              <Chip
                kind="metric"
                value={audience.estimatedSize.toLocaleString("en-US")}
              >
                {audience.estimatedSize === 1 ? "Person" : "People"}
              </Chip>
            }
            id="who"
            title="Who is in it"
          >
            {audience.restricted ? (
              <Notice tone="info" title="Hidden for your role">
                {RESTRICTED_RULE_WORDS}
              </Notice>
            ) : (
              <p className="mk-words">
                {audienceInWords({
                  mode: audience.mode,
                  ruleAst: audience.ruleAst,
                  includeCount: audience.includePersonIds.length,
                  references,
                  excludeCount: audience.excludePersonIds.length,
                })}
              </p>
            )}
            <AudiencePreview audience={audience} />
            {audience.estimatedSize === 0 && !audience.restricted ? (
              <p className="mk-quiet">Nobody is in it today.</p>
            ) : null}
            {audience.projectionStatus === "partial" &&
            audience.unavailableFactKeys.length &&
            !audience.restricted ? (
              <Notice tone="warning" title="It may be missing people">
                Duna can&apos;t check{" "}
                {pendingFactsWords(audience.unavailableFactKeys)} yet, so nobody
                matches those rules for now.
              </Notice>
            ) : null}
            {audience.status === "archived" ? (
              <p className="mk-quiet">
                Archived: it can&apos;t be chosen for new campaigns.
              </p>
            ) : null}
          </PageSection>

          {canChange && people?.state === "ok" ? (
            <PageSection id="edit" title="Change who is in it">
              <AudienceEditor
                audience={audience}
                canSeePaymentRules={
                  list?.state === "ok" && list.data.canSeePaymentRules
                }
                canUseRules={list?.state === "ok" && list.data.canUseRules}
                people={people.data}
                references={references}
              />
            </PageSection>
          ) : null}

          <PageSection
            aside={
              canChange ? (
                <AudienceArchive
                  audienceId={audience.id}
                  name={audience.name}
                />
              ) : null
            }
            flush
            id="revisions"
            title="Revisions"
          >
            <ul aria-label="Revisions" className="mk-rows">
              {audience.history.map((version) => (
                <li className="mk-row" key={version.revision}>
                  <p className="mk-row__label">
                    <span className="td-num">Revision {version.revision}</span>
                    {version.current ? (
                      <Chip tone="positive">In use</Chip>
                    ) : null}
                  </p>
                  <p className="mk-row__meta">
                    Saved {dateOf(version.createdAt)}
                  </p>
                </li>
              ))}
            </ul>
          </PageSection>
        </>
      ) : null}
    </MarketingScreen>
  );
}
