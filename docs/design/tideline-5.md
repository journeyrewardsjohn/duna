# Tideline 5: the site and live visual language

Tideline 5 adds the visual language of the two boards the owner approved (the
site board and the live board, November 2026) to the shared design system, so
later packages use tokens and components instead of inventing their own.

It is additive. Nothing in an app changed with it: app defaults (the Salt
ground, the 4.x meshes, every existing screen) are as they were. Only the
gallery uses the new parts today; later packages adopt them screen by screen.

The 4.1.1 contract ([`tideline-4.1.1/README.md`](tideline-4.1.1/README.md))
still holds. Where a board and the contract differ, this file says which wins.

## The rules

The first site board "feels lacking of polish"; the second the owner loved.
These rules are the difference.

1. **White is the page.** The site ground is white (`ground-site`). Colour
   comes from photography and from the four named surfaces, never from tinted
   page backgrounds.
2. **Four surfaces, one per feature section.** Golden hour, Night court, Tide
   and First light. A section sits on at most one, and a page does not repeat
   one in adjacent sections.
3. **Glass only over a mesh or a washed photograph, never on white.** `Glass`
   enforces this: off a glass ground it renders a solid fill.
4. **Large soft radii.** 24 for cards, 28 for panels, 16 for fields, pills on
   controls.
5. **Faint, wide shadows, and only on things that float.** A card in the page
   flow has a hairline or nothing.
6. **One large light Jost headline per section, alone.** No eyebrow, label or
   icon above it. A lead paragraph may follow.
7. **One dark button per view.** Everything else is outlined, tonal or a
   link. The floating action counts as the dark button.
8. **Solar is for live only.** The live chip, the live dot, the live ring of
   a match in play. Never for scarcity, dates or calls to action.
9. **Motion explains a change and never gates content.** A digit rolls, a row
   warms, a line grows; the content is readable and reachable throughout.
   Reduced motion turns movement into a fade or a resting state.
10. **Celebrations may bloom.** The celebration moments
    (`docs/design/celebrations.md`) are the one exception to calm motion: a
    powder cloud in Duna's gradients blooms and dissipates, medals land, a
    membership card rises and its number counts up. Once each, never looped,
    never Solar, never gating the words; reduced motion gets a still frame
    (the cloud at its fullest, softened). Everyday UI keeps rule 9.

### Where the boards and the contract differ

| Board                                        | Shipped                                                   | Why                                                                           |
| -------------------------------------------- | --------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Headline tracking -0.035em                   | -0.03em                                                   | The contract's floor (`tracking` guard)                                       |
| Times, court numbers and scores in Jost      | Geist 600, tabular (no mono face since 2026-12-08)        | Contract R2: Jost never sets a numeral                                        |
| Text at 11 to 11.5 px (court tiles, meta)    | 12 px (`micro`)                                           | The 12 px floor                                                               |
| Fixed white floating controls in both themes | `float-fill` and `surface-raised`, which follow the theme | The system has a dark theme; the boards drew light only                       |
| Jost Light (300) headline                    | `font-weight: 300` on `--td-font-brand`                   | Only Jost Medium ships today; the headline shows Medium until Light is loaded |

## Tokens

All are additions in `packages/ui/src/tideline/tokens/tokens.additions.json`
(run `pnpm tideline:tokens` after changing it). Web reads them as `--td-*`,
native as `colors[...]`, `tokens.radius`, `tokens.shadow`.

| Token                                              | Value (light)                           | Use it for                                                | Not for                                    |
| -------------------------------------------------- | --------------------------------------- | --------------------------------------------------------- | ------------------------------------------ |
| `ground-site`                                      | white (Night Court in dark)             | The public site's page ground: `<Tideline ground="site">` | App screens: they keep `ground` (Salt)     |
| `sf-golden-hour-base`, `-a` to `-d`                | warm sand mesh on #6A4324               | Play and community sections                               | Text colours; more than one section a page |
| `sf-night-court-base`, `-a` to `-d`                | Night Court with tide light             | Live and event-day sections                               | A whole page background                    |
| `sf-tide-base`, `-a` to `-d`                       | deep water on #234A77                   | Club and coach tool sections                              |                                            |
| `sf-first-light-base`, `-a`, `-b`                  | pale warm mesh on #FBFAF7 (dark: slate) | Quiet summaries; the one light surface                    | Under glass                                |
| `on-sf`, `on-sf-muted`                             | white, white 82%                        | Text and icons on the dark surfaces and washed photos     | Text on white                              |
| `glass-fill`, `glass-edge` (4.x)                   | white 16%, white 36%                    | The glass pane and its 1 px inner edge                    |                                            |
| `glass-solid`                                      | #2E3E4A                                 | Glass without blur, and glass off a surface               | A general dark fill                        |
| `blur-glass-pane`                                  | 24px                                    | Glass panes (`blur-glass` 16px stays for small controls)  |                                            |
| `shadow-glass` (4.x)                               |                                         | The soft shadow under a pane                              |                                            |
| `photo-wash`, `photo-wash-soft`, `photo-wash-none` | Night Court 72%, 28%, 0%                | The wash that makes a photograph a glass ground           | Tinting photographs for style              |
| `float-fill`                                       | white 94%                               | Small floating controls (Ask button, notice pill)         | Cards in the page flow                     |
| `shadow-float`                                     | hairline + 24/60 at 28%                 | The floating bar and other floating cards                 | Anything in the page flow                  |
| `shadow-float-action`, `shadow-float-small`        |                                         | The floating action; small floating controls              |                                            |
| `radius-card` / `radius-panel` / `radius-field`    | 24 / 28 / 16                            | Cards and photos / surfaces, bars, sheets / fields, tiles | Dense HQ tables (they keep the 4.x radii)  |
| `float-warm`                                       | #F6EEDD                                 | The wash a changed pool row warms with once               | A resting highlight                        |
| `match-live-ring`                                  | Solar 55%                               | The ring of a bracket match in play                       | Anything that is not live                  |

The grain of the three dark surfaces is part of `Surface` (an SVG noise at
10% in overlay), not a token. Native does not draw it.

## Components

Web: `@duna/ui/tideline`. Native: `@duna/ui/native` (also
`@duna/ui/native/site` and `@duna/ui/native/event-day`). The logic both
share (state words, the court sentence, bracket pairs, pool order) is
`packages/ui/src/tideline/event-day/event-day-core.ts`.

### Site parts

| Component                    | Use it when                                                           | Do not                                                                    |
| ---------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `Surface variant radius as`  | A feature section needs colour. `variant` is one of the four surfaces | Stack two; nest one in another. (`mesh` is the 4.x prop and still works.) |
| `SectionHeadline level`      | The one headline of a section                                         | Put a label above it; put a numeral in it                                 |
| `Glass variant`              | A few lines over a dark `Surface` or a washed `PhotoWash`             | Use it on white or on First light (it renders solid and warns in dev)     |
| `GlassCard`                  | The white card inside `Glass variant="frame"`                         |                                                                           |
| `PhotoWash wash ratio focus` | A photograph that carries a caption, chips or glass                   | Put text on `wash="none"`                                                 |
| `FloatingAction`             | The page's one action must stay in reach on a phone                   | Float two; use it on desktop where the action fits in the page            |
| `FloatingBar`                | A choice has been made and one action commits it (the booking bar)    | Show it before there is a choice; give it two actions                     |
| `NoticePill`                 | A short fact for a while: "Court changed: 7 to 9"                     | Put an action in it; cover the floating action                            |

`Glass` forms: `pane` (the default), `frame` (a thin glass edge around a
`GlassCard`), `compact` (one line), `pill` (a row of chips).

`FloatingAction`: the label shows at the top of the page and collapses once
it scrolls more than 8 px (it returns at the top); the accessible name is
always the label. `variant="quiet"` is the small round button (Ask Duna)
that steps in when a `FloatingBar` takes over. Every floating part is at
least 44 px, sits above the safe area, and steps aside (hidden, inert) when
`concealed` or while a Tideline `Sheet` or `Dialog` is open in the same
scope. `position="absolute"` floats it inside a frame instead of the page.

### Live parts

| Component                                   | Use it when                                                 | Do not                                                                  |
| ------------------------------------------- | ----------------------------------------------------------- | ----------------------------------------------------------------------- |
| `StatusChip tone`                           | A state in words: neutral, live, ok, warn                   | Show a bare dot or colour; use `live` for anything but play in progress |
| `NumberRoll`                                | A number changes in place (a score, a court number)         | Money or a rating before it is final                                    |
| `UpdatingLine`                              | Fresh data is on its way and the old value stays readable   | A first load (that is a skeleton)                                       |
| `Skeleton kind="block"` + `LoadingBoundary` | The shape of an answer that takes over 250 ms (held 400 ms) | A spinner on a blank page                                               |
| `LiveFrame state`                           | Any part that loads, refreshes, saves or can go offline     | Invent a seventh state                                                  |
| `SyncStatus`                                | The words for a state on their own                          |                                                                         |
| `DayTimeline`, `TimelineRow`                | A person's day in order                                     | A schedule grid (use the time parts)                                    |
| `PathBranches`, `PathBranch`                | What the format guarantees next, by outcome                 | Predict a result                                                        |
| `CourtMap`                                  | "Which court am I on" among all of them                     | A real map (use `Map`)                                                  |
| `CourtCard`                                 | One court on the event-day desk                             | Money: it never appears on event-day screens                            |
| `BracketTree`, `BracketMatch`               | A single-elimination bracket                                | Pools (use `PoolTable`)                                                 |
| `PoolTable`                                 | Pool standings that update during play                      | Sorting by hand: it sorts itself                                        |
| `ScoreStepper`                              | Scoring one team, a point at a time                         | Editing a finished score (use a form)                                   |

**The six states.** `LiveFrame` shows them the same way everywhere:
`loading` swaps the content for its skeleton after 250 ms and holds it
400 ms; `updating` draws the growing line over content that stays readable;
`changed` is shown where it happened (a rolled digit, a warmed row); `saved`,
`offline` ("Offline. Showing 10:32 AM") and `failed` (plain words, a
reference, one "Try again") are said in words under content that stays on
screen.

**Keyboard and screen readers.** `CourtMap` is a picture with a text
equivalent ("16 courts. Your court is 7. Courts 4, 9 and 12 are in play.").
Each bracket match and each pool row is one sentence. `BracketTree`'s round
list is Tideline `Tabs` (arrow keys, Home, End). `PoolTable` announces which
teams changed place. `ScoreStepper`'s buttons say whose point they change,
the score is announced, and the up and down arrows step it. A `CourtCard`
with `onSelect` is one button with `aria-pressed`.

**BracketTree.** `mode="tree"` draws rounds left to right; matches `2n` and
`2n + 1` of a round are joined by a drawn connector to match `n` of the next
(`bracketLayout`), dark along the followed team's path. `mode="list"` is one
round at a time and opens on the round in play. `mode="auto"` (the default)
is the tree from 720 px of container width and the list below it.

**PoolTable.** Order: wins, then fewest losses, then point difference. Teams
still level share a place ("T2") in name order, so the table never implies a
tie-break that has not happened. A new result re-sorts in place; rows whose
place or record changed warm once.

### Native

The same names, from the same tokens and the same logic:

`Surface` (radial lights in SVG, no grain), `Glass`, `FloatingAction` (with
`useFloatingCollapse` for the list's `onScroll`), `FloatingBar`,
`NoticePill`, `StatusChip`, `SyncStatus`, `NumberRoll`, `UpdatingLine`,
`TimelineRow`, `PathBranch`, `CourtMap`, `BracketMatch`, `BracketRoundList`
(the round list; there is no tree on a phone), `PoolTable`, `ScoreStepper`.
Skeleton timing is `LoadingState skeleton=...` from the state parts.

- **Glass has no blur on native.** Neither app ships a blur module and this
  package may not add a native dependency, so `Glass` is the solid form: a
  62% slate pane with a light edge on a dark `Surface` or inside
  `GlassGround` (a washed photograph), and a fully solid fill with a
  development warning anywhere else. `GLASS_BLUR_AVAILABLE` marks the one
  place to add a blur view later.
- **Haptics.** A floating action tap is a selection tick; the floating bar's
  action is the medium impact (it commits); a point added is the point
  tick, a point removed gives none; changing round is a selection tick.
- **Motion** runs through `runWithWatchdog` (stepping aside) or `Rise`
  (digits, warmed rows, the updating line) and never gates content: a
  concealed part is unreachable at once, a returning one reachable at once.
- **Safe area.** Floating parts take `bottomInset`; pass
  `useSafeAreaInsets().bottom`.
- `apps/player`'s `BrandBand` (`src/app/BrandBand.tsx`) is the Night court
  `Surface` since M-LOOK: every root, hub and detail band of the Player sits
  on it, with `BandGlass`, `GlassDoor` and `GlassIconButton` as the glass
  parts. A band under the shell's Back row is `flush` (no light on its top
  edge, so the row and the band are one ground).
- **The Player has no tide blue.** `ThemeProvider roleAliases` lets an app
  draw a role with another role's colour; the Player sends `link`, `focus`,
  `selected`, `on-selected`, `selected-ring`, `info` and `info-wash` to its
  ink and Dune roles (`src/app/player-roles.ts`), so library parts follow.
- **Pro has no tide blue either**, and no Tide band (P-LOOK): the same
  seven aliases (`apps/pro/src/app/pro-roles.ts`), and one Night court band
  (`apps/pro/src/app/Band.tsx`) under everything. `RootBand` is the top of a
  tab root (the top bar on glass, the tab's Jost title, then what the tab
  puts first on glass); `RouteHeader` is a pushed route's Back and title;
  `WindowBand` is the top of a whole-window screen (Close, or Back to a step
  with Close beside it). The band's lights stay off its top edge, and each
  tab keeps a strip of the band's ground behind the status bar, so the bar
  is light over every pane, scrolled or not.
- **One back and close control for both apps**: `BackControl` (a chevron and
  the name of the place it returns to), `CloseControl` (the close mark) and
  `SheetTopRow`, from `@duna/ui/native`. 44 pt, one selection tick, named
  for VoiceOver ("Back to Schedule", "Close"); `tone="surface"` on a band.
- The system tab bar may carry the app's own glyphs: `ChromeTab.image` is a
  template image shown instead of the SF Symbol (the Player's four verbs and
  the plus are in `apps/player/assets/tabs`; Pro's five tabs, drawn from the
  `home`, `schedule`, `users`, `thread` and `wallet` glyphs, are in
  `apps/pro/assets/tabs`).

## From the boards' class names

| Board class                         | Component                                                        |
| ----------------------------------- | ---------------------------------------------------------------- |
| `.sf` + `.sf-golden`                | `<Surface variant="golden-hour">`                                |
| `.sf-night`                         | `<Surface variant="night-court">`                                |
| `.sf-tide`                          | `<Surface variant="tide">`                                       |
| `.sf-first`                         | `<Surface variant="first-light">`                                |
| `.mesh` (grain)                     | Part of the three dark `Surface`s                                |
| `.h1`, `.h2`                        | `<SectionHeadline level={1}>`, `<SectionHeadline>`               |
| `.gl`                               | `<Glass>`                                                        |
| `.gl-frame` + `.gl-card`            | `<Glass variant="frame"><GlassCard>`                             |
| `.gl-compact`                       | `<Glass variant="compact">`                                      |
| `.gl-pill`                          | `<Glass variant="pill">`                                         |
| `.ph.wash`, `.ph.washfull`, `.ph`   | `<PhotoWash>`, `wash="full"`, `wash="none"`                      |
| `.fab`                              | `<FloatingAction>`                                               |
| `.fab-ask`                          | `<FloatingAction variant="quiet">`                               |
| `.bbar`                             | `<FloatingBar>`                                                  |
| `.notice`                           | `<NoticePill>`                                                   |
| `.sheet`, `.scrim`                  | Tideline `Sheet` (4.x); floating parts hide under it             |
| `.b-dark`, `.b-out`, `.b-ton`       | `Button` `primary`, `secondary`, `ghost` (4.x)                   |
| `.chip`, `.chip-g`, `.gchip`        | `FilterChip`, `Chip` (4.x); `StatusChip` inside a glass pill     |
| `.st`, `.st.lv`, `.st.ok`, `.st.wn` | `<StatusChip>` `neutral`, `live`, `ok`, `warn`                   |
| `.live` + `.dot`                    | `<StatusChip tone="live">`, `<NoticePill tone="live">`           |
| `.roll`                             | `<NumberRoll>`                                                   |
| `.sk`                               | `<Skeleton kind="block">` in `LoadingBoundary` or `LiveFrame`    |
| `.grow`                             | `<UpdatingLine>`                                                 |
| `.tl`, `.tl.done`, `.tl.now`        | `<TimelineRow>` `state="upcoming"`, `"done"`, `"now"`            |
| `.br`, `.brc`, `.brc.win`           | `<PathBranches>`, `<PathBranch>`, `lead`                         |
| `.x-map`, `.x-c.me`, `.x-c.lv`      | `<CourtMap mine live>`                                           |
| `.ct`, `.ct.open`, `.ct.dl`, `.sel` | `<CourtCard>` `look="open"`, `look="delayed"`, `selected`        |
| `.bk`, `.rd`, `.pair.j`             | `<BracketTree>` (connectors from `bracketLayout`)                |
| `.m`, `.m.lv`, `.m.me`, `.m.tbd`    | `<BracketMatch>` status `live`, a `followed` team, status `tbd`  |
| `.pool`, `tr.adv`, `tr.flash`       | `<PoolTable advance>`; changed rows warm by themselves           |
| `.sc`, `.pm`                        | `<ScoreStepper>`                                                 |
| `.sr` (player search row)           | Not in this package: `AddPlayers` and `SearchField` cover search |

## What is checked

- `pnpm verify:design-system` (the Tideline guard,
  `scripts/design-contracts/tideline-guard.ts`), rule
  `glass-outside-surface`: a migrated app file that renders `<Glass>` with
  no dark `Surface`, `PhotoWash` or `GlassGround` in the same file fails
  (First light does not count). The existing rules still apply: tracking no
  tighter than -0.03em, Solar only in live states, no `!important`.
- Not checked yet: app CSS that blurs a backdrop itself. Five site sheets do
  today (`apps/web/app/(next)/site.css`, `(site)/detail.css`,
  `(site)/pages.css`, `(auth)/auth.css` and
  `apps/web/components/discover/discover.css`). When the adoption packages
  have moved them to `Glass` and the floating parts, add a
  `backdrop-filter` check for app CSS to the same rule.
- Unit tests in `packages/ui`: bracket connectors from data, pool order,
  ties and re-sort, the number roll's spoken text, the floating action's
  collapse, skeleton timing, glass only on a ground, and the native twins.
- `tests/e2e/tideline-site-live.spec.ts` (the `gallery-e2e` job): every
  part in light, dark and live on desktop, tablet and phone, with its
  keyboard paths and reduced motion.

The guard works file by file. A screen that puts `Glass` in one file and its
`Surface` in another needs both in the same file, or an exemption with a
reason.

## The public site (SITE-V2)

The public site (`apps/web/app/(next)/(site)`) is the first full adoption: the shell, home, For
clubs, For coaches, Pricing, the events index, Rankings, About and Safety are built from these
parts, and the remaining public pages take the same shell, ground and type.

- White ground and the site's metrics apply only under the site shell
  (`body.td.site:has(> .site-header)` in `apps/web/app/(next)/site.css`); the player app and
  sign-in share that document's sheet and keep their own ground.
- One `SiteFab` (a `FloatingAction` link) per page on phones, hidden from 760 px, with 124 px of
  room under the footer. The page's own dark button carries `site-wide-only`, so a phone shows one
  dark button. On home `SearchFab` opens the search sheet and falls back to the link without script.
- A fixed floating part must not sit inside `Glass`: a blurred pane becomes the containing block of
  a fixed child. Render it beside the pane.
- Headlines are `SectionHeadline`; `PageHero`, `SectionHead` and `Split`
  (`components/site/page-parts.tsx`) no longer take a label. Jost loads as the variable face in
  `apps/web/app/fonts.ts`, so Light 300 is real on the web.
- Numbers on these pages are Geist 600 with tabular numerals, as everywhere since the owner
  removed Geist Mono on 2026-12-08 (`website-performance.md` §9 has the earlier reason).
- The header's menu mark is drawn in `components/site/menu-glyph.tsx`; the icon set has no menu
  glyph yet.

## Gallery

Web: `TIDELINE_GALLERY=1 pnpm dev:hq`, then `/tideline#site` and
`/tideline#event-day` (`?theme=dark`, `?theme=live`). Native: the
foundations screen's "Tideline 5" section.
