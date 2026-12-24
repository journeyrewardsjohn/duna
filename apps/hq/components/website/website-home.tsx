"use client";

import { hqHref } from "@duna/core/hq-routes";
import { Icon } from "@duna/ui/icons";
import {
  Button,
  buttonClassName,
  Chip,
  EmptyState,
  FilterChip,
  Notice,
  OfflineBanner,
} from "@duna/ui/tideline";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { askAction } from "@/app/(next)/(hq)/website/actions";
import { PageHeader, PageSection } from "@/components/shell/page-header";
import { AddressAndPlan } from "./address-plan";
import { ApprovedSites } from "./approved-sites";
import { HowItWorks } from "./how-it-works";
import { LookAgain } from "./look-again";
import { PlanOffer } from "./plan-start";
import { PromptBox } from "./prompt-box";
import { VersionsList } from "./versions-list";
import type { WebsiteView } from "./website-data";
import {
  isMoving,
  onSiteHref,
  pageAddress,
  STATUS,
  when,
} from "./website-words";

export const changeHref = (changeId: string) =>
  `${hqHref("website")}?change=${changeId}`;
const CLOSED = ["published", "discarded", "undone"];

/**
 * Website: the club's own bespoke site, changed by asking for it in words
 * with files, or by the club's own assistant. Every change gets its own
 * preview, and only an owner puts one live.
 */
export function WebsiteHome({
  view,
  planOutcome,
}: {
  readonly view: WebsiteView;
  readonly planOutcome?: string;
}) {
  const router = useRouter();
  const { site, sites, changes, pages, plan } = view;
  const [earlier, setEarlier] = useState(false);
  const [learning, setLearning] = useState(changes.length === 0);
  const film = { club: site.name, address: site.address ?? "yourclub.com" };
  const open = changes.filter((change) => !CLOSED.includes(change.status));
  const shown = earlier ? changes : open;
  const publishing = site.publishing;
  return (
    <div className="ws">
      <LookAgain moving={isMoving(site, changes)} />
      <PageHeader
        actions={
          site.address && !view.demo ? (
            <>
              <a
                className={buttonClassName({
                  variant: view.setup.onSite ? "ghost" : "secondary",
                })}
                href={`https://${site.address}`}
                rel="noopener noreferrer"
                target="_blank"
              >
                Open the site
              </a>
              {view.setup.onSite ? (
                <a
                  className={buttonClassName({ variant: "secondary" })}
                  href={onSiteHref({ site: site.siteId })}
                >
                  Edit on the site
                </a>
              ) : null}
            </>
          ) : undefined
        }
        description={site.address ?? site.name}
        meta={
          site.liveVersion ? (
            <>
              <Chip tone="positive">Live</Chip>{" "}
              <span>
                Version {site.liveVersion}
                {site.publishedAt
                  ? ` · ${when(site.publishedAt, view.timeZone)}`
                  : ""}
              </span>
            </>
          ) : undefined
        }
        subnav={
          sites.length > 1 ? (
            <nav aria-label="Websites" className="ws-sites">
              {sites.map((entry) => (
                <Link
                  aria-current={
                    entry.siteId === site.siteId ? "page" : undefined
                  }
                  className="ws-sites__link"
                  href={`${hqHref("website")}?site=${entry.siteId}`}
                  key={entry.siteId}
                >
                  {entry.name}
                </Link>
              ))}
            </nav>
          ) : undefined
        }
        title="Website"
      />
      <OfflineBanner writes="refused" />
      {view.demo ? (
        <Notice tone="info" title="This is the demo club">
          Look around: nothing you do here changes a real website.
        </Notice>
      ) : null}
      {publishing?.status === "failed" ? (
        <Notice tone="warning" title="The last version didn't go live">
          {publishing.error ?? "The live site is unchanged. Try again."}
        </Notice>
      ) : publishing ? (
        <Notice role="status" tone="info" title="Going live now">
          The new version is live in a minute or two. The site stays up
          meanwhile.
        </Notice>
      ) : null}

      {plan.active ? (
        <>
          <section aria-label="Ask for a change" className="ws-hero">
            <PromptBox
              frame={view}
              label="What should change on your website?"
              onSent={(changeId) => router.push(changeHref(changeId))}
              placeholder="Use the attached photo at the top of the home page, and add a page for our summer camps with dates and what to bring."
              send={(input, key) =>
                askAction({ siteId: site.siteId, ...input }, key)
              }
              sendLabel="Make a preview"
            >
              <p className="ws-quiet">
                You review a private preview first; nothing goes live until an
                owner publishes it. Booking, events, prices, sign-in and
                payments come from Duna, so they always work and change in HQ,
                not here.{" "}
                {plan.active
                  ? `A change uses ${plan.changeCredits} credits · ${plan.creditsAvailable.toLocaleString("en-US")} left.`
                  : null}
              </p>
            </PromptBox>
          </section>
          <section aria-label="How it works" className="ws-learn">
            <Button
              aria-expanded={learning}
              iconEnd={
                <Icon
                  className="ws-learn__mark"
                  name="chevron-right"
                  size="inline"
                />
              }
              onClick={() => setLearning(!learning)}
              variant="ghost"
            >
              How it works
            </Button>
            {learning ? <HowItWorks {...film} /> : null}
          </section>
        </>
      ) : (
        <HowItWorks {...film}>
          <PlanOffer frame={view} outcome={planOutcome} />
        </HowItWorks>
      )}

      <PageSection
        aside={
          changes.length > open.length ? (
            <FilterChip onPressedChange={setEarlier} pressed={earlier}>
              Show finished
            </FilterChip>
          ) : undefined
        }
        id="ws-changes"
        title="Changes"
      >
        {shown.length ? (
          <ol className="ws-rows">
            {shown.map((change) => (
              <li key={change.changeId}>
                <Link
                  className="ws-row ws-row--link"
                  href={changeHref(change.changeId)}
                >
                  <span className="ws-row__text">
                    <span className="ws-row__title">{change.title}</span>
                    <span className="ws-row__meta">
                      #{change.number}
                      {change.askedBy ? ` · ${change.askedBy.displayName}` : ""}
                      {" · "}
                      <time dateTime={change.updatedAt}>
                        {when(change.updatedAt, view.timeZone)}
                      </time>
                    </span>
                  </span>
                  <Chip tone={STATUS[change.status].tone}>
                    {STATUS[change.status].label}
                  </Chip>
                  <Icon name="chevron-right" size="inline" />
                </Link>
              </li>
            ))}
          </ol>
        ) : (
          <EmptyState
            description="Ask above and it appears here with its preview."
            title={changes.length ? "No open changes" : "No changes yet"}
          />
        )}
      </PageSection>

      <PageSection id="ws-approved" title="Websites Duna may read">
        <ApprovedSites view={view} />
      </PageSection>

      <PageSection id="ws-pages" title="Pages">
        <ul className="ws-rows">
          {pages.map((page) => (
            <li className="ws-row" key={page.pageId}>
              <span className="ws-row__text">
                <span className="ws-row__title">{page.title}</span>
                <span className="ws-row__meta">{pageAddress(page.path)}</span>
              </span>
              {page.managedBy === "duna" ? (
                <Chip kind="taxonomy">Run by Duna</Chip>
              ) : null}
            </li>
          ))}
        </ul>
      </PageSection>

      <PageSection id="ws-versions" title="Versions">
        <VersionsList view={view} />
      </PageSection>

      <PageSection id="ws-address" title="Address and plan">
        <AddressAndPlan planOutcome={planOutcome} view={view} />
      </PageSection>
    </div>
  );
}
