import type { SurfaceContract } from "./types";

/** Legacy sheets that no design-system document may import. */
const legacySheets = [
  "@duna/ui/styles.css",
  "@duna/ui/hq-workspace.css",
  "globals.css",
  "design-v3.css",
  "work-focus.css",
  "training.css",
  "ask-duna.css",
  "forms.css",
  "legacy-bridge",
  "mapbox-gl/dist/mapbox-gl.css",
];

/** Duna HQ (`apps/hq`). Owners: S1, S2, S3, S4, H1–H14, F5a–e. */
export const hq: SurfaceContract = {
  surface: "hq",
  owners: "S1, S2, S3, S4, H1–H14, F5a–e",
  // Rebuilt screens on the design system (the Tideline guard checks them).
  migrated: [
    "apps/hq/app/(next)/(hq)/people/",
    "apps/hq/components/people/",
    // The short tour after accepting an invitation.
    "apps/hq/components/tour/",
    "apps/hq/app/(next)/(hq)/team/",
    "apps/hq/components/team/",
    "apps/hq/app/(next)/(hq)/schedule/",
    "apps/hq/components/schedule/",
    "apps/hq/app/(next)/(hq)/training/",
    "apps/hq/components/training/",
    // A club's teams (docs/product/club-teams.md), under Training.
    "apps/hq/components/club-teams/",
    "apps/hq/app/(next)/(hq)/events/",
    "apps/hq/components/events/",
    // Recruiting for clubs and colleges (docs/product/recruiting.md).
    "apps/hq/app/(next)/(hq)/recruiting/",
    "apps/hq/components/recruiting/",
    // League seasons (docs/product/leagues.md), under Events.
    "apps/hq/components/leagues/",
    "apps/hq/app/(next)/(hq)/inbox/",
    "apps/hq/components/inbox/",
    "apps/hq/app/(next)/(hq)/reports/",
    "apps/hq/components/reports/",
    "apps/hq/app/(next)/(hq)/website/",
    "apps/hq/components/website/",
    "apps/hq/app/(next)/site-editor/",
    "apps/hq/components/site-editor/",
    "apps/hq/app/(next)/(hq)/settings/",
    "apps/hq/app/(next)/(hq)/account/",
    "apps/hq/app/(next)/(hq)/demo/",
    "apps/hq/components/demo/",
    "apps/hq/components/settings/",
    // Shared bookings (SPLIT): settings form, a booking's split with the
    // desk share, balances owed and the waive form.
    "apps/hq/components/shared-bookings/",
    "apps/hq/app/(next)/(hq)/marketing/",
    "apps/hq/components/marketing/",
    "apps/hq/app/(next)/(hq)/setup/places/[venueId]/layout/",
    "apps/hq/components/setup/layout/",
    "apps/hq/app/(next)/admin/",
    "apps/hq/components/admin/",
  ],
  checks: [
    { kind: "noFontPackages", app: "hq" },
    // HQ has one root layout, app/(next) (docs/design/hq-shell.md): every
    // page is on the design system. The (legacy) group and its sheets were
    // deleted by H-ADMIN (1 December 2026) and must not come back. The
    // layout loads the brand fonts through the one font module.
    { kind: "absent", path: "apps/hq/app/(legacy)" },
    {
      kind: "includes",
      file: "apps/hq/app/(next)/layout.tsx",
      values: [
        'import { dunaFontClassName } from "../fonts"',
        "dunaFontClassName",
      ],
      message:
        "apps/hq/app/(next)/layout.tsx must load Jost, Geist and Geist Mono through the brand font module (app/fonts.ts)",
    },
    {
      kind: "includes",
      file: "apps/hq/app/(next)/layout.tsx",
      values: [
        'import "@duna/ui/tideline/styles.css"',
        'import "./hq.css"',
        'className="td"',
        'data-zone="hq"',
        "hqThemeBootScript",
      ],
      message:
        "apps/hq/app/(next)/layout.tsx must be a design-system document: the Tideline styles, HQ's token sheet, the .td body in the HQ zone and the theme boot script",
    },
    {
      // Nothing under app/(next) (and neither root-level document that
      // loads with it) may bring a legacy sheet into a rebuilt screen.
      kind: "treeExcludes",
      root: "apps/hq/app/(next)",
      values: legacySheets,
      message:
        "app/(next) imports only the design system (docs/plan/legacy-styles.md)",
    },
    // The shell and rebuilt screens' components render only inside
    // app/(next), so they may not reach a legacy sheet either (the legacy
    // pages' AccessDenied wrapper and ThemedTideline load the bridge).
    ...[
      "apps/hq/components/shell",
      "apps/hq/components/today",
      "apps/hq/components/money",
      "apps/hq/components/people",
      "apps/hq/components/team",
      "apps/hq/components/training",
      "apps/hq/components/offerings",
      "apps/hq/components/participation",
      "apps/hq/components/setup",
      "apps/hq/components/schedule",
      "apps/hq/components/events",
      "apps/hq/components/leagues",
      "apps/hq/components/reports",
      "apps/hq/components/website",
      "apps/hq/components/site-editor",
      "apps/hq/components/settings",
      "apps/hq/components/marketing",
      "apps/hq/components/admin",
    ].map((root) => ({
      kind: "treeExcludes" as const,
      root,
      values: [...legacySheets, '"@/lib/access"', "themed-tideline"],
      message: `${root} renders inside app/(next): design system only`,
    })),
    ...["apps/hq/app/global-error.tsx", "apps/hq/app/global-not-found.tsx"].map(
      (file) => ({
        kind: "excludes" as const,
        file,
        values: legacySheets,
        message: `${file} loads with app/(next) pages, so it imports only the design system`,
      }),
    ),
    {
      kind: "excludes",
      file: "apps/hq/app/(next)/hq.css",
      values: ["@import", "!important"],
      message:
        "apps/hq/app/(next)/hq.css is HQ's own token-based sheet: no imports, no !important",
    },
    { kind: "absent", path: "apps/hq/app/layout.tsx" },
    {
      kind: "includes",
      file: "apps/hq/app/fonts.ts",
      values: [
        "next/font/google",
        "Jost({",
        "Geist({",
        "Geist_Mono({",
        '"--duna-font-brand"',
        '"--duna-font-ui"',
        '"--duna-font-mono"',
        'weight: "500"',
        'display: "swap"',
      ],
      message:
        "apps/hq/app/fonts.ts must expose Jost 500, Geist and Geist Mono as the --duna-font-* variables the Tideline font tokens read",
    },
  ],
};
