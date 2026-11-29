"use client";

import { SubNav, type SubNavItem } from "@duna/ui/tideline";
import { renderNextLink } from "../money/money-subnav";

/** Marketing's tabs (Campaigns, Audiences, Promo codes) as router links. */
export function MarketingNav({
  items,
  current,
}: {
  readonly items: readonly SubNavItem[];
  readonly current: string;
}) {
  return (
    <SubNav
      current={current}
      items={items}
      label="Marketing"
      renderLink={renderNextLink}
    />
  );
}
