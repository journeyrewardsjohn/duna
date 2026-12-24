"use client";

import { SubNav, type SubNavItem } from "@duna/ui/tideline";
import { renderNextLink } from "../money/money-subnav";

/** Recruiting's tabs as router links. */
export function RecruitingSubNav({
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
      label="Recruiting"
      renderLink={renderNextLink}
    />
  );
}
