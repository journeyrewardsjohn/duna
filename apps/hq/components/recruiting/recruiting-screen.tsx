import type { RecruitingAccount } from "@duna/api";
import { hqHref } from "@duna/core/hq-routes";
import {
  OfflineBanner,
  Skeleton,
  SkeletonListRow,
  type SubNavItem,
} from "@duna/ui/tideline";
import type { ReactNode } from "react";
import { peopleContext } from "../people/people-data";
import { PeopleBlockState } from "../people/people-screen";
import { PageHeader } from "../shell/page-header";
import { ShellPage } from "../shell/shell-context";
import { CollegeWaiting } from "./college-waiting";
import { loadRecruitingAccount } from "./recruiting-data";
import { RecruitingSubNav } from "./recruiting-subnav";

type Tab = "players" | "trips" | "rules" | "account";

const tabs = (account: RecruitingAccount): SubNavItem[] => [
  { id: "players", label: "Players", href: hqHref("recruiting") },
  ...(account.kind === "college"
    ? [{ id: "trips", label: "Trips", href: hqHref("recruitingTrips") }]
    : []),
  { id: "rules", label: "Contact dates", href: hqHref("recruitingRules") },
  ...(account.kind === "college"
    ? [
        {
          id: "account",
          label: "College account",
          href: hqHref("recruitingAccount"),
          count: account.joinRequests.length || undefined,
        },
      ]
    : []),
];

/**
 * A Recruiting screen. Clubs and colleges share the address; which one is
 * looking decides the tabs and the page. A college that a person at Duna has
 * not confirmed sees where that stands instead of any player.
 */
export async function RecruitingScreen({
  tab,
  title,
  description,
  actions,
  askStarters,
  back,
  waits = false,
  children,
}: {
  readonly tab: Tab;
  readonly title: (account: RecruitingAccount) => ReactNode;
  readonly description?: (account: RecruitingAccount) => ReactNode;
  readonly actions?: ReactNode;
  readonly askStarters: readonly string[];
  readonly back?: { readonly href: string; readonly label: string };
  /** Shows players, so a college has to be confirmed first. */
  readonly waits?: boolean;
  readonly children: (account: RecruitingAccount) => Promise<ReactNode>;
}) {
  const [context, loaded] = await Promise.all([
    peopleContext(),
    loadRecruitingAccount(),
  ]);
  if (context.session.access !== "operator") return null; // the shell says why
  const shell = (
    <ShellPage
      askLabel="Recruiting"
      askStarters={askStarters}
      crumb={back ? "Player" : undefined}
      parentHref={back?.href}
    />
  );
  if (loaded.state !== "ok") {
    return (
      <div className="recruit">
        {shell}
        <PageHeader title="Recruiting" />
        <PeopleBlockState
          loaded={loaded}
          organization={context.organization}
          what="recruiting"
        />
      </div>
    );
  }
  const account = loaded.data;
  const waiting =
    waits && account.kind === "college" && account.status !== "verified";
  return (
    <div className="recruit">
      {shell}
      <PageHeader
        actions={waiting ? undefined : actions}
        back={back}
        description={waiting ? account.college?.name : description?.(account)}
        subnav={
          back ? undefined : (
            <RecruitingSubNav current={tab} items={tabs(account)} />
          )
        }
        title={waiting ? "Recruiting" : title(account)}
      />
      <OfflineBanner writes="refused" />
      {waiting ? <CollegeWaiting account={account} /> : await children(account)}
    </div>
  );
}

/** The title and rows while a Recruiting screen loads. */
export function RecruitingLoading() {
  return (
    <div aria-busy="true" className="recruit">
      <div className="hqs-page-head">
        <Skeleton kind="lines" label="Loading Recruiting" lines={2} />
      </div>
      <div aria-hidden="true" className="recruit-stats">
        {[0, 1, 2, 3].map((tile) => (
          <Skeleton key={tile} kind="block" />
        ))}
      </div>
      <div className="hqs-section">
        {[0, 1, 2, 3, 4, 5].map((row) => (
          <SkeletonListRow key={row} lines={2} />
        ))}
      </div>
    </div>
  );
}
