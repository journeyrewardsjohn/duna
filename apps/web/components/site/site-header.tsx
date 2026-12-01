"use client";

import { buttonClassName } from "@duna/ui/tideline";
import Link from "@/components/site/site-link";
import { usePathname } from "next/navigation";
import { type ComponentType, useEffect, useState } from "react";
import { AccountLink } from "./account-link";
import { type SiteAudience, useSiteAudience } from "./audience";
import { SiteBrand } from "./brand";
import { firstViewSettled } from "./first-view";
import { MenuGlyph } from "./menu-glyph";
import { siteLinks, siteNavigation } from "./links";
import type { SiteMenuProps } from "./site-menu";

interface SiteHeaderProps {
  /** Whether sign-in is configured on this deployment. */
  readonly authConfigured: boolean;
}

export function isCurrent(pathname: string, href: string) {
  const path = href.split("#")[0] ?? "";
  if (!path.startsWith("/") || path === "/") return false;
  // A section's pages count as it (the Pro Tour's team pages are the tour).
  return pathname === path || pathname.startsWith(`${path}/`);
}

/**
 * The menu button as the server renders it and until the sheet's script is
 * here: the same element `SheetTrigger` draws, closed. Pressing it opens the
 * sheet as soon as that script arrives.
 */
function MenuButton({ onPress }: { readonly onPress: () => void }) {
  return (
    <button
      aria-expanded={false}
      aria-haspopup="dialog"
      aria-label="Open menu"
      className={buttonClassName({ variant: "secondary" }, "site-header__menu")}
      data-closed=""
      data-slot="drawer-trigger"
      onClick={onPress}
      type="button"
    >
      <MenuGlyph />
    </button>
  );
}

type SiteMenuComponent = ComponentType<SiteMenuProps>;
const loadSiteMenu = () =>
  import("./site-menu").then((module) => module.SiteMenu as SiteMenuComponent);

/**
 * The menu sheet's component once its script has loaded: after the first
 * screen settles, or on the first press of the button. The button is swapped
 * for the sheet's own trigger only when the script is here, never in the
 * middle of a press.
 */
function useSiteMenu(): readonly [SiteMenuComponent | null, () => void] {
  const [menu, setMenu] = useState<SiteMenuComponent | null>(null);
  const load = () => {
    void loadSiteMenu().then((component) => setMenu(() => component));
  };
  useEffect(() => {
    let live = true;
    void firstViewSettled()
      .then(loadSiteMenu)
      .then((component) => {
        if (live) setMenu(() => component);
      });
    return () => {
      live = false;
    };
  }, []);
  return [menu, load] as const;
}

/** The scroll position past which the header draws its hairline. */
const HAIRLINE_AT = 8;

function useScrolledPast(offset: number) {
  const [past, setPast] = useState(false);
  useEffect(() => {
    const update = () => setPast(window.scrollY > offset);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, [offset]);
  return past;
}

/**
 * "I play" / "I run a club". It changes only the header's call to action,
 * never what the page shows. On the home page, choosing "I run a club" also
 * takes the visitor to the clubs and coaches door.
 */
export function AudienceSwitch({ className }: { readonly className?: string }) {
  const [audience, setAudience] = useSiteAudience();
  const pathname = usePathname();
  const choose = (next: SiteAudience) => {
    setAudience(next);
    if (next === "run" && pathname === "/") {
      const chapter = document.getElementById("clubs");
      if (chapter) {
        const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
        chapter.scrollIntoView({
          behavior: reduce ? "auto" : "smooth",
          block: "start",
        });
      }
    }
  };
  return (
    <div
      aria-label="I am here to"
      className={className ? `site-audience ${className}` : "site-audience"}
      role="group"
    >
      <button
        aria-pressed={audience === "play"}
        onClick={() => choose("play")}
        type="button"
      >
        I play
      </button>
      <button
        aria-pressed={audience === "run"}
        onClick={() => choose("run")}
        type="button"
      >
        I run a club
      </button>
    </div>
  );
}

/**
 * The header's call to action for each audience, a quiet tonal button: the
 * page keeps its one dark button. Both are in the markup; the
 * `<html data-audience>` attribute (set before paint) shows one, so the right
 * button is there on the first frame.
 */
export function AudienceCta({
  block = false,
  className,
}: {
  readonly block?: boolean;
  readonly className?: string;
}) {
  const pathname = usePathname();
  const findGame = pathname === "/" ? "#search" : siteLinks.findGame;
  return (
    <>
      <Link
        className={buttonClassName(
          { block, size: "sm", variant: "ghost" },
          `site-cta site-cta--play ${className ?? ""}`,
        )}
        href={findGame}
      >
        <span className="td-btn__label">Find a game</span>
      </Link>
      {/* Duna HQ's sign-up is another site: a plain link. */}
      <a
        className={buttonClassName(
          { block, size: "sm", variant: "ghost" },
          `site-cta site-cta--run ${className ?? ""}`,
        )}
        href={siteLinks.startClub}
      >
        <span className="td-btn__label">Start your club</span>
      </a>
    </>
  );
}

/**
 * The public header, white over a white page with a hairline once the page
 * scrolls: the mark, the page links, the audience switch, sign in (or the way
 * into the app) and the audience's call to action. Under 1080 px the links
 * move into a sheet (`SiteMenu`, loaded after the first screen) behind a
 * round menu button.
 */
export function SiteHeader({ authConfigured }: SiteHeaderProps) {
  const pathname = usePathname();
  const scrolled = useScrolledPast(HAIRLINE_AT);
  const [menuOpen, setMenuOpen] = useState(false);
  const [SiteMenu, loadMenu] = useSiteMenu();
  const openMenu = () => {
    setMenuOpen(true);
    loadMenu();
  };

  return (
    <header className="site-header" data-scrolled={scrolled || undefined}>
      <div className="site-wrap site-header__row">
        <SiteBrand />
        <nav aria-label="Main" className="site-header__nav">
          {siteNavigation.map((item) => (
            <Link
              aria-current={isCurrent(pathname, item.href) ? "page" : undefined}
              href={item.href}
              key={item.label}
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="site-header__end">
          <AudienceSwitch className="site-header__audience" />
          <span className="site-header__account">
            <AccountLink configured={authConfigured} />
          </span>
          <span className="site-header__cta">
            <AudienceCta />
          </span>
          {SiteMenu ? (
            <SiteMenu
              authConfigured={authConfigured}
              onOpenChange={setMenuOpen}
              open={menuOpen}
            />
          ) : (
            <MenuButton onPress={openMenu} />
          )}
        </div>
      </div>
    </header>
  );
}
