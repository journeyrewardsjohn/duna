import { isWorkOSAuthKitConfigured } from "@duna/api/workos-environment";
import type { ReactNode } from "react";
import { NavProgress } from "./nav-progress";
import { SiteFooter } from "./site-footer";
import { SiteHeader } from "./site-header";
import { SiteTransition } from "./site-transition";

/**
 * The public site's frame: skip link, the line that answers a link press
 * (`NavProgress`), header (banner), the page (which
 * renders its own `<main id="main">` and, on phones, its one floating
 * action: `SiteFab`) and the footer (contentinfo). Every page in
 * `app/(next)/(site)` gets it from the group layout.
 */
export function SiteShell({ children }: { readonly children: ReactNode }) {
  return (
    <>
      <a className="site-skip" href="#main">
        Skip to content
      </a>
      <NavProgress />
      <SiteHeader authConfigured={isWorkOSAuthKitConfigured()} />
      <SiteTransition>{children}</SiteTransition>
      <SiteFooter />
    </>
  );
}
