import Link from "@/components/site/site-link";
import { SiteBrand } from "./brand";
import { siteLinks } from "./links";

const columns = [
  {
    heading: "Play",
    links: [
      { label: "Find a game", href: siteLinks.findGame },
      { label: "Events", href: siteLinks.events },
      { label: "Add a score", href: siteLinks.addScore },
      { label: "Duna Rating", href: siteLinks.dunaRating },
      { label: "Rankings", href: siteLinks.rankings },
      { label: "Recruiting", href: siteLinks.recruiting },
      { label: "Pro Tour", href: siteLinks.proTour },
    ],
  },
  {
    heading: "Run",
    links: [
      { label: "For clubs", href: siteLinks.forClubs },
      { label: "For coaches", href: siteLinks.forCoaches },
      { label: "Pricing", href: siteLinks.pricing },
    ],
  },
  {
    heading: "Duna",
    links: [
      { label: "Get the app", href: siteLinks.apps },
      { label: "Duna for Apple Watch", href: siteLinks.appleWatch },
      { label: "About", href: siteLinks.about },
      { label: "Safety", href: siteLinks.safety },
      { label: "Shared bookings: the rules", href: "/help/shared-bookings" },
      { label: "Sign in", href: siteLinks.signIn },
    ],
  },
  {
    heading: "Legal",
    links: [
      { label: "Legal center", href: "/legal" },
      { label: "Terms of Service", href: "/terms" },
      { label: "Duna HQ Terms", href: "/hq-terms" },
      { label: "Privacy Policy", href: "/privacy" },
      { label: "California privacy", href: "/ccpa" },
      { label: "Health data privacy", href: "/consumer-health-privacy" },
      { label: "Cookie Policy", href: "/cookies" },
      { label: "Booking and refunds", href: "/booking-and-refunds" },
    ],
  },
] as const;

/** The public footer: the mark and one line, then Play, Run, Duna and Legal. */
export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="site-wrap site-footer__grid">
        <div className="site-footer__brand">
          <SiteBrand />
          <p>
            Beach and indoor volleyball near you: games, courts, clinics and
            events.
          </p>
        </div>
        <div className="site-footer__columns">
          {columns.map((column) => (
            <nav
              aria-label={column.heading}
              className="site-footer__column"
              key={column.heading}
            >
              <h2 className="site-footer__heading">{column.heading}</h2>
              <ul>
                {column.links.map((link) => (
                  <li key={link.label}>
                    <Link href={link.href}>{link.label}</Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
      </div>
      <div className="site-wrap site-footer__base">
        <span>© 2026 Duna</span>
        <span>People in photographs are illustrations, not Duna members.</span>
      </div>
    </footer>
  );
}
