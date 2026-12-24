import type { SurfaceContract } from "./types";

/** Legacy sheets that no design-system document may import. */
const legacySheets = [
  "@duna/ui/styles.css",
  "@duna/ui/public-website.css",
  "@duna/ui/player-workspace.css",
  "@duna/ui/hq-workspace.css",
  "globals.css",
  "design-v3.css",
  "design-v4.css",
  "public-website.css",
  "player-focus.css",
  "legacy-bridge",
  "flag-icons/css",
  "mapbox-gl/dist/mapbox-gl.css",
  ".module.css",
];

/**
 * Public web (`apps/web` marketing, discovery, events, rankings, pro tour).
 * Owners: SITE-1…SITE-10 (the rebuilt site in `app/(next)`), P3/P4 for
 * discovery and club pages until they move.
 *
 * The web app has one root layout, `app/(next)` (docs/design/web-shell.md):
 * every page is on the design system. The `(legacy)` group and its sheets
 * were deleted by WEB-LAST (1 December 2026) and must not come back.
 */
export const publicWeb: SurfaceContract = {
  surface: "public",
  owners: "SITE-1…SITE-10, P3, P4",
  // The rebuilt public site: the (next) root layout, the site shell and
  // home page, and the legal center (L2, moved into the shell by SITE-1).
  // Looping concepts hydrate late as client islands; their Surface or
  // PhotoWash stays in the server component that places them.
  glassParts: [
    {
      path: "apps/web/components/site/concepts/club-concepts.tsx",
      placedBy: [
        "apps/web/components/site/chapter.tsx",
        "apps/web/app/(next)/(site)/run-your-club/page.tsx",
      ],
    },
    {
      path: "apps/web/components/site/concepts/home-live.tsx",
      placedBy: ["apps/web/components/site/home/home-sections.tsx"],
    },
  ],
  migrated: [
    "apps/web/app/(next)/",
    "apps/web/components/site/",
    "apps/web/components/legal/",
    "apps/web/components/public/",
    "apps/web/components/pro/",
    // WEB-LAST: the checkouts, the link landings, the waiver and the remote.
    "apps/web/components/checkout/",
    "apps/web/components/lessons/",
    "apps/web/components/join/",
    "apps/web/components/waiver/",
    "apps/web/components/vision/",
    "apps/web/components/live/",
    "apps/web/components/club-entry/",
  ],
  checks: [
    // WEB-LAST: the old route group, its layout and its five sheets are gone.
    ...[
      "apps/web/app/(legacy)",
      "apps/web/components/checkout-panel.tsx",
      "apps/web/components/catalog-checkout-panel.tsx",
      "apps/web/components/public-event-registration.tsx",
      "apps/web/components/player-shell.tsx",
      "apps/web/components/site-header.tsx",
      "apps/web/components/live-scoreboard.tsx",
      "apps/web/components/match-recorder.tsx",
      "apps/web/components/vision-remote-control.tsx",
    ].map(
      (path) =>
        ({
          kind: "absent",
          path,
          message:
            "The (legacy) route group and the components only it used are deleted (WEB-LAST); every web page lives in app/(next)",
        }) as const,
    ),
    ...[
      "apps/web/components/checkout",
      "apps/web/components/club-entry",
      "apps/web/components/join",
      "apps/web/components/waiver",
      "apps/web/components/vision",
    ].map(
      (root) =>
        ({
          kind: "treeExcludes",
          root,
          values: [...legacySheets, "lucide-react"],
          message: `${root} renders in app/(next): design-system parts and Tideline icons only`,
        }) as const,
    ),
    ...["apps/web/app/(next)/layout.tsx"].map((file) => ({
      kind: "includes" as const,
      file,
      values: [
        'import { dunaFontClassName } from "../fonts"',
        "dunaFontClassName",
      ],
      message: `${file} must load Jost, Geist and Geist Mono through the brand font module (app/fonts.ts)`,
    })),
    {
      kind: "includes",
      file: "apps/web/app/(next)/layout.tsx",
      values: [
        'import "@duna/ui/tideline/styles.css"',
        'import "./site.css"',
        'className="td site"',
        "siteBootScript",
      ],
      message:
        "apps/web/app/(next)/layout.tsx must be a design-system document: the Tideline styles, the site's token sheet, the .td body and the theme boot script",
    },
    {
      // Nothing under app/(next), the site components or the legal center
      // may bring a legacy sheet into a rebuilt page.
      kind: "treeExcludes",
      root: "apps/web/app/(next)",
      values: legacySheets,
      message:
        "app/(next) imports only the design system (docs/plan/legacy-styles.md)",
    },
    ...["apps/web/components/site", "apps/web/components/legal"].map(
      (root) => ({
        kind: "treeExcludes" as const,
        root,
        values: legacySheets,
        message: `${root} renders in app/(next): no legacy sheet`,
      }),
    ),
    ...[
      "apps/web/app/global-error.tsx",
      "apps/web/app/global-not-found.tsx",
    ].map((file) => ({
      kind: "excludes" as const,
      file,
      values: legacySheets,
      message: `${file} loads with app/(next) pages, so it imports only the design system`,
    })),
    {
      kind: "excludes",
      file: "apps/web/app/(next)/site.css",
      values: ["@import", "!important"],
      message:
        "apps/web/app/(next)/site.css is the site's own token-based sheet: no imports, no !important",
    },
    { kind: "absent", path: "apps/web/app/layout.tsx" },
    { kind: "absent", path: "apps/web/app/page.tsx" },
    // SITE-V2B: the public player, match, live and watch pages moved out
    // of (legacy) at the same addresses; their old parts are deleted.
    ...[
      "apps/web/app/(legacy)/players/[handle]/page.tsx",
      "apps/web/app/(legacy)/matches/[matchId]/page.tsx",
      "apps/web/app/(legacy)/live/[matchId]/page.tsx",
      "apps/web/app/(legacy)/watch/[videoId]/page.tsx",
      "apps/web/components/player-follow-button.tsx",
      "apps/web/components/partnership-history-card.tsx",
      "apps/web/components/rating-trend-chart.tsx",
      "apps/web/components/pro-stat-trend-chart.tsx",
      "apps/web/components/match-journal-panel.tsx",
      "apps/web/components/public-live-score.tsx",
    ].map((path) => ({
      kind: "absent" as const,
      path,
      message:
        "Player, match, live and watch pages live in app/(next)/(site) on components/public; the old page and its parts are deleted",
    })),
    ...["apps/web/components/public", "apps/web/components/pro"].map(
      (root) => ({
        kind: "treeExcludes" as const,
        root,
        values: [...legacySheets, "lucide-react"],
        message: `${root} renders in app/(next): design-system parts and @duna/ui icons only`,
      }),
    ),
    // SITE-V2B: the Pro Tour event, match, AVP, predictions and pickup pages
    // moved out of (legacy) at the same addresses; their old parts are deleted.
    ...[
      "apps/web/app/(legacy)/avp/page.tsx",
      "apps/web/app/(legacy)/avp/avp-page.module.css",
      "apps/web/app/(legacy)/events/[slug]/tour/page.tsx",
      "apps/web/app/(legacy)/events/[slug]/match/[matchSlug]/[matchId]/page.tsx",
      "apps/web/app/(legacy)/events/[slug]/predictions/page.tsx",
      "apps/web/app/(legacy)/events/[slug]/pickup/page.tsx",
      "apps/web/app/(legacy)/events/[slug]/actions.ts",
      "apps/web/components/pro-event-detail.tsx",
      "apps/web/components/pro-match-detail.tsx",
      "apps/web/components/pro-live-match-scoreboard.tsx",
      "apps/web/components/professional-match-card.tsx",
      "apps/web/components/pro-event-card.tsx",
      "apps/web/components/prediction-market.tsx",
      "apps/web/components/pickup-event-actions.tsx",
    ].map((path) => ({
      kind: "absent" as const,
      path,
      message:
        "Pro Tour event, match, AVP, predictions and pickup pages live in app/(next)/(site) on components/pro; the old page and its parts are deleted",
    })),
    ...(
      [
        ["players/[handle]", "canonical"],
        ["matches/[matchId]", "canonical"],
      ] as const
    ).map(([route, value]) => ({
      kind: "includes" as const,
      file: `apps/web/app/(next)/(site)/${route}/page.tsx`,
      values: [value, '"text/markdown"', "application/ld+json"],
      message: `/${route} keeps its canonical address, Markdown companion and structured data`,
    })),
    {
      kind: "includes",
      file: "apps/web/app/(next)/(site)/legal/layout.tsx",
      values: ["<Rise", "<LegalScope>"],
      message:
        "The legal center keeps its first-paint Rise and Tideline scope inside the site shell",
    },
    {
      kind: "includes",
      file: "apps/web/components/site/site-shell.tsx",
      values: ['href="#main"', "<SiteHeader", "<SiteFooter"],
      message: "The site shell keeps its skip link, header and footer",
    },
    {
      // Tideline 5: on a phone the page's one dark button floats.
      kind: "includes",
      file: "apps/web/components/site/site-fab-action.tsx",
      values: ["<FloatingAction", 'className="site-fab"'],
      message:
        "The site's phone action is the design system's FloatingAction (docs/design/tideline-5.md)",
    },
    {
      kind: "includes",
      file: "apps/web/app/(next)/(site)/events/page.tsx",
      values: ['canonical: "/events"', "ItemList"],
      message:
        "The events index keeps its canonical address and item list (the footer links to it)",
    },
    {
      kind: "includes",
      file: "apps/web/components/site/site-header.tsx",
      values: ['aria-label="I am here to"', "I play", "I run a club"],
      message:
        "The header keeps the audience switch (it changes the call to action only)",
    },
    {
      kind: "includes",
      file: "apps/web/app/(next)/(site)/page.tsx",
      values: ['canonical: "/"', "SearchAction"],
      message:
        "The home page keeps its canonical address and site search action",
    },
    // SITE-2: the marketing pages moved out of (legacy), at the same
    // addresses, each with its canonical URL and its Markdown companion.
    ...(
      [
        ["run-your-club", "/run-your-club"],
        ["coaches", "/coaches"],
        ["pricing", "/pricing"],
        ["apps", "/apps"],
        ["duna-rating", "/duna-rating"],
        ["pro", "/pro"],
      ] as const
    ).map(([folder, path]) => ({
      kind: "includes" as const,
      file: `apps/web/app/(next)/(site)/${folder}/page.tsx`,
      values: [`canonical: "${path}"`, `"${path}.md"`, 'import "../pages.css"'],
      message: `${path} lives in the new shell with its canonical address and Markdown companion`,
    })),
    ...[
      "apps/web/app/(legacy)/run-your-club/page.tsx",
      "apps/web/app/(legacy)/run-your-club/training/page.tsx",
      "apps/web/app/(legacy)/run-your-club/training-os/page.tsx",
      "apps/web/app/(legacy)/run-your-club/features/page.tsx",
      "apps/web/app/(legacy)/pro/page.tsx",
      "apps/web/app/(legacy)/pro/teams/[teamNo]/page.tsx",
      "apps/web/app/(legacy)/pro/onboarding-complete/page.tsx",
      "apps/web/app/(legacy)/methodology/page.tsx",
      "apps/web/app/(legacy)/apps/apple-watch/page.tsx",
      "apps/web/components/run-your-business-page.tsx",
      "apps/web/components/training-os-page.tsx",
      "apps/web/components/watch-marketing-page.tsx",
      "apps/web/components/pro-tour-browser.tsx",
      "apps/web/components/pro-player-discovery.tsx",
      "apps/web/components/rating-backtest-chart.tsx",
      // SITE-V2: the last marketing pages left (legacy), and the first
      // rebuild's parts the approved board replaced.
      "apps/web/app/(legacy)/about/page.tsx",
      "apps/web/app/(legacy)/safety/page.tsx",
      "apps/web/app/(legacy)/rankings/page.tsx",
      "apps/web/components/editorial-page.tsx",
      "apps/web/components/rankings-country-filter.tsx",
      "apps/web/components/site/thumb-bar.tsx",
      "apps/web/components/site/net-line.tsx",
      "apps/web/components/site/home/story-scroller.tsx",
      // SITE-V2B: the club feature pages and the event starter moved out of
      // (legacy) at the same addresses; their old parts are deleted.
      "apps/web/app/(legacy)/run-your-club/features/[...slug]/page.tsx",
      "apps/web/app/(legacy)/create/page.tsx",
      "apps/web/components/club-feature-page.tsx",
      "apps/web/components/club-feature-page.module.css",
      "apps/web/components/public-create-starter.tsx",
      "apps/web/components/duna-watch-device.tsx",
      "apps/web/components/duna-watch-device.module.css",
    ].map((path) => ({ kind: "absent" as const, path })),
    {
      kind: "includes",
      file: "apps/web/app/(next)/(site)/run-your-club/features/[...slug]/page.tsx",
      values: [
        "generateStaticParams",
        "notFound()",
        "canonical: feature.href",
        '"text/markdown"',
        "application/ld+json",
      ],
      message:
        "Club feature pages keep their static addresses, 404, canonical, Markdown companion and structured data",
    },
    {
      kind: "includes",
      file: "apps/web/app/(next)/(site)/pro/teams/[teamNo]/page.tsx",
      values: ["professionalTeamJsonLd", "`/pro/teams/${team.teamNo}`"],
      message:
        "Pro Tour team pages keep their address, JSON-LD and Markdown companion",
    },
    {
      // Prices on the site come from the plan tables, never typed in.
      kind: "includes",
      file: "apps/web/components/site/pricing/pricing-data.ts",
      values: [
        "ORGANIZATION_PLANS",
        "MEMBERSHIP_PLANS",
        "DUNA_SERVICE_FEE_BPS",
        "quoteCheckoutFees",
      ],
      message:
        "Pricing figures derive from @duna/core and @duna/pricing (docs/design/website.md §2.8)",
    },
    {
      kind: "excludes",
      file: "apps/web/app/(next)/(site)/pages.css",
      values: ["@import", "!important"],
      message:
        "apps/web/app/(next)/(site)/pages.css is token-based: no imports, no !important",
    },
    {
      kind: "excludes",
      file: "apps/web/app/(next)/(site)/depth.css",
      values: ["@import", "!important"],
      message:
        "apps/web/app/(next)/(site)/depth.css is token-based: no imports, no !important",
    },
    {
      kind: "includes",
      file: "apps/web/proxy.ts",
      values: [
        '"/methodology": "/duna-rating#method"',
        '"/run-your-club/training": "/coaches#plan"',
        '"/apps/apple-watch": "/apps#watch"',
      ],
      message:
        "Moved public pages answer with a 301 to their new home (docs/design/website.md §2.2)",
    },
    {
      kind: "includes",
      file: "apps/web/components/legal/legal-document-view.tsx",
      values: [
        "DocumentSectionList",
        "SectionHeading",
        'className="td-display lc-doc__title"',
        "<DraftNotice",
      ],
      message:
        "Legal documents keep one Jost title, the section list, linkable headings and the draft notice",
    },
    {
      kind: "includes",
      file: "apps/web/components/legal/legal-status.tsx",
      values: ['"Draft for review. Not yet in effect."'],
    },
    {
      kind: "includes",
      file: "apps/web/components/legal/legal-blocks.tsx",
      values: ["To be confirmed"],
      message:
        "A placeholder in a legal draft must render as “To be confirmed”",
    },
    { kind: "noFontPackages", app: "web" },
    {
      kind: "maxBytes",
      path: "apps/web/public/site/coach-portrait.webp",
      bytes: 250 * 1024,
      message:
        "apps/web/public/site/coach-portrait.webp is a single WebP source under 250 KB (next/image serves the widths)",
    },
    ...[
      "apps/web/public/site/hero-loop.mp4",
      "apps/web/public/site/attack-loop.mp4",
    ].map((path) => ({
      kind: "maxBytes" as const,
      path,
      bytes: 500 * 1024,
      message: `${path} must stay under 500 KB (docs/design/website.md §6)`,
    })),
    {
      kind: "includes",
      file: "apps/web/app/fonts.ts",
      values: [
        "next/font/google",
        "Jost({",
        "Geist({",
        "Geist_Mono({",
        '"--duna-font-brand"',
        '"--duna-font-ui"',
        '"--duna-font-mono"',
        'display: "swap"',
      ],
      message:
        "apps/web/app/fonts.ts must expose Jost (the variable face: Light for site headlines, Medium for titles), Geist and Geist Mono as the --duna-font-* variables the Tideline font tokens read",
    },
    {
      kind: "includes",
      file: "apps/web/components/pro/pro-match-view.tsx",
      values: ["match.liveScore?.status ?? match.status"],
      message:
        "the pro match page must derive its live state from the live score feed",
    },
  ],
};
