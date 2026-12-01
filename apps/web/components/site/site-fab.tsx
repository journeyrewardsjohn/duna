"use client";

import { FloatingAction, Icon, type IconName } from "@duna/ui/tideline";

/**
 * A page's one floating action on phones (Tideline 5: the floating action is
 * the page's dark button). It is a link in the server's HTML, so it works
 * without script; its label folds away after the first scroll. From 760 px
 * the page's own button is in view and the stylesheet hides this one. A page
 * that renders it gets room under its last line, so nothing is covered.
 */
export function SiteFab({
  href,
  label,
  icon = "chevron-right",
}: {
  readonly href: string;
  readonly label: string;
  readonly icon?: IconName;
}) {
  return (
    <FloatingAction
      className="site-fab"
      href={href}
      icon={<Icon name={icon} />}
      label={label}
    />
  );
}
