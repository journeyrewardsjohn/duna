"use client";

import {
  type RenderObjectLink,
  SectionNav,
  type SectionNavItem,
} from "@duna/ui/tideline";
import Link from "next/link";

const renderNextLink: RenderObjectLink = ({ href, children, ...props }) => (
  <Link href={href} {...props}>
    {children}
  </Link>
);

/** Settings' sections, beside the page (a scrolling row on a phone). */
export function SettingsNav({
  items,
  current,
}: {
  readonly items: readonly SectionNavItem[];
  readonly current: string;
}) {
  return (
    <SectionNav
      current={current}
      groups={[{ items }]}
      label="Settings sections"
      renderLink={renderNextLink}
    />
  );
}
