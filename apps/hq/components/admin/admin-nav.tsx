"use client";

import {
  CommandPalette,
  SectionNav,
  type SectionNavGroup,
} from "@duna/ui/tideline";
import { usePathname } from "next/navigation";
import { useCallback, useState } from "react";
import { useSearchShortcut } from "../shell/search-shortcut";

/** Duna Admin's areas, in the order staff work through them. */
export const adminAreas = [
  { slug: "overview", label: "Network", group: "Network" },
  { slug: "organizations", label: "Organizations", group: "Network" },
  { slug: "people", label: "People", group: "Network" },
  { slug: "recruiting", label: "Recruiting", group: "Network" },
  { slug: "trust", label: "Trust and safety", group: "Integrity" },
  { slug: "support", label: "Duna Support", group: "Integrity" },
  { slug: "messaging-safety", label: "Message safety", group: "Integrity" },
  { slug: "ratings", label: "Ratings", group: "Integrity" },
  { slug: "sand-data", label: "Sand data", group: "Integrity" },
  { slug: "pro-tour", label: "Pro tour", group: "Integrity" },
  { slug: "player-intelligence", label: "Player profiles", group: "Integrity" },
  { slug: "player-mapping", label: "Player mapping", group: "Integrity" },
  { slug: "ratings-lab", label: "Ratings lab", group: "Integrity" },
  { slug: "match-results", label: "Match results", group: "Integrity" },
  { slug: "predictions", label: "Predictions", group: "Integrity" },
  { slug: "ask-duna", label: "Ask Duna", group: "Platform" },
  { slug: "payments", label: "Payments", group: "Platform" },
  { slug: "video", label: "Video and Premium", group: "Platform" },
  { slug: "stream-services", label: "Stream services", group: "Platform" },
  { slug: "video-service", label: "Video service", group: "Platform" },
  { slug: "vision", label: "Vision models", group: "Platform" },
  { slug: "audit", label: "Audit log", group: "Platform" },
  { slug: "flags", label: "Feature flags", group: "Platform" },
  { slug: "health", label: "System health", group: "Platform" },
] as const;

export type AdminArea = (typeof adminAreas)[number]["slug"];

/** `/admin` → overview, `/admin/organizations/…` → organizations. */
export function adminAreaForPath(pathname: string): AdminArea | undefined {
  const slug = pathname.split("/")[2];
  if (!slug) return "overview";
  return adminAreas.find((area) => area.slug === slug)?.slug;
}

export function adminAreaHref(area: AdminArea): string {
  return area === "overview" ? "/admin" : `/admin/${area}`;
}

function groups(): SectionNavGroup[] {
  const byGroup = new Map<string, SectionNavGroup["items"][number][]>();
  for (const area of adminAreas) {
    const items = byGroup.get(area.group) ?? [];
    items.push({
      id: area.slug,
      label: area.label,
      href: adminAreaHref(area.slug),
    });
    byGroup.set(area.group, items);
  }
  return [...byGroup].map(([label, items]) => ({ label, items }));
}

/** The areas, with the current one marked; a row that scrolls on a phone. */
export function AdminNav() {
  const pathname = usePathname() ?? "/admin";
  return (
    <SectionNav
      className="adm-nav"
      current={adminAreaForPath(pathname)}
      groups={groups()}
      label="Duna administration"
    />
  );
}

/** Search Duna Admin's areas (Cmd K or Ctrl K, or the button), and get back to club HQ. */
export function AdminSearch() {
  const [open, setOpen] = useState(false);
  const show = useCallback(() => setOpen(true), []);
  useSearchShortcut(show);
  return (
    <CommandPalette
      className="adm-search"
      commands={[
        ...adminAreas.map((area) => ({
          value: adminAreaHref(area.slug),
          label: area.label,
          group: area.group,
        })),
        { value: "/", label: "Club HQ: Today", group: "Leave Admin" },
      ]}
      emptyText="Nothing matches. Try an area name, like Audit log."
      onAction={(href) => {
        window.location.assign(href);
      }}
      onOpenChange={setOpen}
      open={open}
      placeholder="Go to an admin area"
      title="Search Duna HQ"
      triggerLabel="Search"
    />
  );
}
