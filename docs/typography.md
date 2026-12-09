# Duna typography

The Duna Design System (Tideline 4.1.1) owns typography; the full rules are in
[`design/tideline-4.1.1/README.md`](design/tideline-4.1.1/README.md) (rule R2)
and [`design/tideline-4.1.1/brand-book.md`](design/tideline-4.1.1/brand-book.md).

- **Jost Medium 500**, tracking −0.015em: marketing headlines and one title per
  screen. Never below 22px, never on a numeral. Club monograms are set in Jost.
- **Geist** for every other word: body, controls, labels, metadata.
- **Figures** (ratings, scores, times, counts, prices, court numbers, seeds,
  ranks) and **codes** (region codes, join codes, order numbers, QR fallback
  codes) are Geist 600 with `font-variant-numeric: tabular-nums` and normal
  tracking: `font-family: var(--td-font-figure)` or the `.td-figure` utility
  on web, `<Numerals>` or `<Text figure>` on native.
- **Labels and eyebrows** are Geist 500 or 600 at their size, in sentence
  case with normal tracking. No tracked capitals, no `text-transform:
uppercase`.
- **No mono face.** The owner removed Geist Mono on 2026-12-08 ("Geist 600
  looks way better"). The one exception is literal developer-facing code
  (JSON in Super Admin), which uses the platform `ui-monospace` stack.
  `pnpm verify:design-system` fails on any other mono family.
- No serif anywhere. Satoshi, Fellix, Archivo and DM Mono are legacy faces
  that remain only until each surface migrates; do not add new uses.
- Product text must never render below 12px (0.75rem). Treat 12px as compact
  metadata only; use at least 14px for controls and form labels and 16px for
  reading copy and input text. Run `pnpm verify:readable-type` before shipping
  typography changes.
- Web and HQ load Jost and Geist through the shared font module
  (`next/font/google`, work package F3); Player and Pro bundle the static faces
  through Expo Font for reliable offline use. Record font licences in
  `docs/licenses/`.

## How it is wired (F3)

- **Module.** Each web app loads the two families in its own
  `app/fonts.ts` (`apps/web/app/fonts.ts`, `apps/hq/app/fonts.ts`; identical
  files, because `next/font` must be called inside the app that ships the
  font). It uses `next/font/google` (Next.js 16, no new dependency): Jost
  (the web app loads the variable face, HQ weight 500 only) and Geist as a
  variable font, both `display: "swap"`, subset `latin`, both preloaded.
- **Variables.** The module sets one variable per loaded face on `<html>`
  through `dunaFontClassName`, which each root layout adds to the `<html>`
  element: `--duna-font-brand` (Jost) and `--duna-font-ui` (Geist). The Tideline font-family tokens read them,
  with the contract's stack as the fallback: `--td-font-brand`,
  `--td-font-ui` (and `--td-font-display`, `--td-font-numeric`,
  `--td-font-figure`) resolve to the loaded faces at `:root`
  (`tokens.root.css`) and in every nested `.td` scope (`tokens.css`), so a
  dark, live or HQ scope never swaps a loaded face for a family name
  `next/font` does not serve. The legacy `--font-*` names (`--font-display`,
  `--font-body`, `--font-data` and the public `--public-font`) point at the tokens until each surface migrates.
  Never name Jost or Geist directly in a `font-family`, and never
  read `--duna-font-*` directly: use the `--td-font-*` tokens.
- **Title role.** Use `font-family: var(--td-font-brand); font-weight: 500;
letter-spacing: -0.015em` for a marketing headline or the ONE title of a
  screen, at 22px or larger. Never put it on a control, a label, a table cell
  or a numeral, and never below 22px.
- **Figures rule.** Numbers, times, scores, ratings, money and codes are
  `var(--td-font-figure)` (Geist) at weight 600 with `font-variant-numeric:
tabular-nums` and normal tracking; `.td-figure` sets all three. A
  `font: var(--td-type-code)` shorthand resets the numeric variant, so add
  `font-variant-numeric: tabular-nums` after it. A numeral is never set in
  Jost, even inside a Jost title.
- **Marks.** Logo components live in `packages/ui/src/brand/` (`DunaMark`,
  `DunaLogo`) and draw the Crest and the wordmark as SVG, never as text.
