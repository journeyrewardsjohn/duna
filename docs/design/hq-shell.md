# The HQ shell and the `(next)` route group

Work package S1 (28 November 2026). How HQ's rebuilt screens are laid out,
what the shell gives a screen, and how to add one. The IA is
[`tideline-4.1.1/ia-hq.md`](tideline-4.1.1/ia-hq.md); the decision to replace
legacy screens instead of preserving them is
[`docs/plan/legacy-styles.md`](../plan/legacy-styles.md).

## One root layout

`apps/hq/app` has no root `layout.tsx`. It has one route group, `(next)`, with
its own root layout, so the whole app is one design-system document:

| Group    | Root layout             | CSS it loads                                                                    | Holds                                 |
| -------- | ----------------------- | ------------------------------------------------------------------------------- | ------------------------------------- |
| `(next)` | `app/(next)/layout.tsx` | `@duna/ui/tideline/styles.css`, `app/(next)/hq.css`, the fonts (`app/fonts.ts`) | The shell, Today, Duna Admin, gallery |

The `(legacy)` group (the old root layout, `globals.css`, `design-v3.css`,
`work-focus.css`, `ask-duna.css`, `forms.css`, `@duna/ui/styles.css` and
`@duna/ui/hq-workspace.css`) was deleted by H-ADMIN (1 December 2026) and must
not come back; `scripts/design-contracts/hq.ts` pins its absence.

At the app root, outside the group, stay only the files Next serves without
a layout: `api/**`, `auth/callback`, `sign-in` and `sign-up` (route
handlers), `actions.ts` and `workspace-actions.ts` (server actions),
`fonts.ts`, the metadata files (icons, manifest, Open Graph image),
`global-error.tsx` and `global-not-found.tsx` (each its own document, on the
design system only, because Next loads `global-error`'s CSS with every page;
`experimental.globalNotFound` is on in `next.config.mjs`).

The place layout studio (`/setup/places/[venueId]/layout`) is on the new
shell (`components/setup/layout`): its own drawing surface, a satellite
picture behind it when the map service is set up and a plain grid when it is
not. Every Duna Admin page, including the tool consoles (people, sand data,
pro tour, player profiles and mapping, ratings lab, predictions, video and
Premium, vision models, an organization and Ask Duna operations), is in
`app/(next)/admin` (`components/admin`; `tool-page.tsx` is the shape of each
console page). The floating Ask Duna surface the old consoles used is gone:
the docked panel replaces it. Ask Duna has no page of its own:
`/ask`, `/ask/history` and `/ask/<id>` redirect to Today with the docked
panel open on the same thing (`components/shell/ask-link.ts`).

`scripts/design-contracts/hq.ts` pins this: the layout loads the font module and `app/(legacy)` does not exist;
`(next)`'s layout is a design-system document; nothing under `app/(next)`,
nor `global-error` / `global-not-found`, imports a legacy sheet; `hq.css` has
no `@import` and no important flag; `app/layout.tsx` does not exist.

## The document

`app/(next)/layout.tsx` renders `<body class="td" data-zone="hq">`: the whole
document is one design-system scope in the HQ zone (white ground, never sand).
A scope does not inherit a theme, so a tiny inline script, the first thing in
`<body>`, reads the person's choice (`localStorage["duna-theme"]`: `system`,
`light` or `dark`, the same key and options as the legacy layout) and sets
`data-theme` on `<html>` and `<body>` before anything paints. The account menu
changes it with `applyThemePreference` (`components/shell/theme.ts`), which
updates both. Fonts: `app/fonts.ts` puts the next/font variables on `<html>`;
the design-system font tokens read them (F7).

## The shell

`app/(next)/(hq)/layout.tsx` wraps every operator screen in `HqShell`
(`components/shell/hq-shell.tsx`, server) → `ShellFrame` (client):

- **Sidebar** (`sidebar.tsx`): white, hairline edge, 248 px expanded and 64 px
  collapsed. The choice is remembered in the `duna-hq-sidebar` cookie, so the
  server renders it with no jump; without a choice it is expanded from 1200 px
  and collapsed below (tablet). The 56 px brand row puts the Duna mark's left
  edge on the nav icons' drawn edge (checked at 400 %). Then the club switcher
  (`org-switcher.tsx`: club mark, name and role; the person's organisations;
  "Create new organisation"; "Your personal account"), the four groups from
  `components/navigation.ts` with the current item on the neutral wash in
  Night Court ink, and the account row (`account-menu.tsx`: profile, club
  settings, Duna Admin for staff, theme, sign out).
- **Top bar**: collapse button, breadcrumb, the command palette (Cmd/Ctrl K:
  every sidebar place, Settings, Account, the "create" pages and the theme,
  from `shell-commands.ts`; only HQ paths from the route map) and the **Ask
  Duna** button (Cmd/Ctrl J).
- **Ask Duna** (`ask-duna-panel.tsx`): docked on the right
  (`complementary` landmark), pushing the page on wide screens and over it
  below 1200 px. It re-houses the existing conversation (`AskDunaThread`,
  `AskDunaComposer`); proposals render as the kit's `ProposalCard`
  (`ask-duna-proposal.tsx`) and Approve goes through `useConfirm` at the
  action's tier (`strong` for money and removals, `confirm` otherwise).
  Without a working Ask Duna (demo, not configured, no access, signed out) it
  shows the honest state and makes no request. Escape closes it; focus returns
  to the button. Stays mounted while closed, so a draft survives.
- **Phone** (under 768 px): no sidebar; a bottom bar with Today, Schedule,
  Inbox, People and More (a sheet with Ask Duna, the switcher, every area and
  the account). Every function is reachable at 375 px.
- **States**: `(hq)/loading.tsx`, `(hq)/error.tsx` (kit `ErrorState`, reported
  through `@duna/observability` with the reference), `(hq)/not-found.tsx`, and
  "You don't have access to Duna HQ" (kit `PermissionDenied`) for a signed-in
  player or guardian, all inside the shell.
- **Keyboard and motion**: skip link, `banner` / `navigation` / `main` /
  `complementary` landmarks, visible focus, Escape closes panels; pages Cross
  in (`PageTransition`), the panel Rises from the end; reduced motion turns
  both into a short fade.

## What a screen uses

| Need                                  | Use                                                                                       |
| ------------------------------------- | ----------------------------------------------------------------------------------------- |
| Person, organisation, roles, Ask Duna | `getHqSession()` (server, cached per request) or `useShellSession()` (client)             |
| A permission                          | `hasScope(session, "payments:read")`; `<RequireScope scope area>` around a section        |
| The title row                         | `<PageHeader title description actions back meta subnav>`: the ONE Jost title per screen  |
| Sub-navigation (S3)                   | `PageHeader`'s `subnav` slot: an object's `SubNav`, a settings `SectionNav`, list filters |
| A card section                        | `<PageSection id title aside flush>`                                                      |
| Breadcrumb and Ask Duna's context     | `<ShellPage crumb parentHref askLabel askStarters />` once in the page                    |
| Open Ask Duna with a task             | `useShell().openAsk("Draft next week's clinics")`                                         |
| A palette command                     | Add an entry to `components/shell/shell-commands.ts` (`go:<path>` from `hqHref`)          |
| Styles                                | `app/(next)/hq.css`, tokens only, in `@layer hq`; container queries on `hqs-main`         |

`ShellSession` (`components/shell/session-types.ts`) is serialisable:
`access` is `operator`, `denied` or `none`; `askDuna` is `ready`, `demo`,
`not-configured`, `no-access` or `signed-out`.

## Add a screen

1. Add the route under `app/(next)/(hq)/…` (or `app/(next)/admin/…` for Duna
   Admin).
2. Rebuild it on `@duna/ui/tideline` with the parts above; give every block
   loading, empty, error (with reference), not-configured and
   permission-denied states.
3. Delete the old page's components, style rules and tests; update e2e
   selectors that pinned the old layout.
4. Look at it at 1440, 1024 and 375 px, light and dark.

```tsx
// app/(next)/(hq)/reports/page.tsx
import { Button } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { RequireScope } from "@/components/shell/hq-shell";
import { getHqSession } from "@/components/shell/hq-session";
import { PageHeader, PageSection } from "@/components/shell/page-header";
import { ShellPage } from "@/components/shell/shell-context";

export const metadata: Metadata = { title: "Reports" };

export default async function ReportsPage() {
  const session = await getHqSession();
  if (session.access !== "operator") return null; // the shell says why
  return (
    <>
      <ShellPage
        askLabel="Reports"
        askStarters={["How did October compare?"]}
      />
      <PageHeader
        title="Reports"
        description={session.organization?.name}
        actions={<Button variant="primary">Export</Button>}
      />
      <RequireScope area="Reports" scope="reports:read">
        <PageSection id="revenue" title="Revenue">
          …
        </PageSection>
      </RequireScope>
    </>
  );
}
```

## Sheets and dialogs that hold unsaved input

`(hq)`, `admin` and `(first-run)` wrap their pages in `HoldUnsavedInput`
(`@duna/ui/tideline`). Under it every Tideline `Dialog` and `Sheet` holds
input from the first change to a field inside it until it closes: a swipe,
an outside press, Escape and the back gesture no longer close it. Escape,
an outside press and back ask "Close this?" in the dialog; a swipe (and a
phone sheet scrolled out of its host while its height changes) is refused
without a question. The dialog's own Close and confirming buttons always
work. A sheet whose fields lose nothing by closing (a filter, a lookup)
passes `holdsInput={false}`; a screen that knows exactly when it holds input
passes a boolean.

On every surface, with or without `HoldUnsavedInput`, a phone sheet closes on
a swipe only when a finger or pointer dragged it. A sheet that its own growing
content pushed out of its host (an error line right after it opens) goes back.

## Setup wording by role

A feature that is on but not set up is said with `SetupNeeded`
(`components/shell/setup-needed.tsx`), never the kit's `NotConfigured`, and
a server action answers with `notSetUpMessage()` (`lib/setup-message.ts`).
Staff read one plain sentence and who at their club can fix it; only the
owner or an admin (`seesSetupDetail`) reads what it needs. No screen says
"ask the Duna team", names a key or a provider, or talks about an
"environment" (`components/shell/setup-words.ts` and its test).

## The first-visit tour

`components/tour/`: `tour-model.ts` holds what each role sees and where the
card sits (pure, tested); `hq-tour.tsx` draws it. A stop points at the shell
item with `data-tour="<slug>"`; an item that isn't on screen (a phone's bar
has four) points at More. A new area joins the tour by adding it to a role's
stops, its scope and its words; keep a role to six. The club's pending terms
come first; the tour waits for the next page.

`/welcome/open?organization=<id>` opens HQ on a club the person works at.
Link to it from outside HQ instead of to `/`.

## Test-only switches (demo mode)

Honoured only with no sign-in, demo mode, `DUNA_DEMO_PERSONAS=enabled` and
never on a production deployment (the persona switch's guard):

- `duna-demo-club=first-day`: Today shows a club with nothing in it yet.
- `duna-demo-ask=fixture`: Ask Duna is "ready", for the browser suites that
  answer `/api/ask-duna` themselves (`tests/ask-duna-fixture.ts` sets it).

Specs: `tests/e2e/hq-shell.spec.ts`; persona steps CO-11.2, CO-13.1, CO-13.2.
