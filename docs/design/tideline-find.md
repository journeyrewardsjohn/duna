# Tideline Find: the search bar

Find is how a person asks Duna for volleyball: **Where**, **When**, **What**, then
Search. It replaces three separate pickers with one bar and one panel. The code is
the `find` family in `@duna/ui/tideline` (`packages/ui/src/tideline/find/`); the
gallery shows the reference build under Interactions (`find-demo.tsx`); the
homepage prototype is the [Duna homepage prototype](https://claude.ai/artifact/TtwNtB9zz1tTwHXnZj2f1k).

The owner asked for it on 17 December 2026 (see [`decisions.md`](decisions.md),
"Search"). The behaviour of each picker in [`website.md`](website.md) 2.3 still
holds; this document says how it looks and moves.

## Borrowed, not copied

The structure comes from Journey's Waypoint 2.1 search (SB-04 WherePicker, SB-05
DatePicker, SB-06 GuestPicker): labelled fields in one pill, a raised field while
its picker is open, popovers on wide screens and one full-height sheet on phones,
past days disabled, the range on a band, a "no results" state that is never a dead
end. Waypoint stays a reference only: none of its brand, type, icons or copy is
used. Everything below is drawn in Tideline: Night Court ink and actions, Salt
and white grounds, Dune for the range band and club monograms, Hardwood for
busyness, Solar only for "Playing now", Geist and Geist Mono, Jost for monograms.

## The parts

| Part      | Component                   | What it does                                                                                     |
| --------- | --------------------------- | ------------------------------------------------------------------------------------------------ |
| The bar   | `FindBar`                   | Fields in one pill, a marker that glides to the open field, one panel, the search button         |
| Where     | `SuggestList`, `useSuggest` | A combobox list in groups: start rows, On Duna, Places; the typed part set apart; supply         |
| When      | `RangeCalendar` + presets   | Quick picks, two months, tap a day or a start and an end, a live preview band, busyness marks    |
| What      | `ChoiceTiles`               | Several kinds at once, each with an icon and live supply; none chosen means all                  |
| The logic | `find-model.ts`             | `highlightParts`, `rankMatches`, `tapDay`, `previewSpan`, `whenPresets`, `spanLabel`, `marksFor` |

## FindBar

- **One pill, labelled fields.** Each field shows a small Geist Mono label (WHERE,
  WHEN, WHAT) over its value in Geist 600 17px; an empty value shows the
  placeholder in `text-3` ("City, club or court", "Any time", "All volleyball").
  The search button is Night Court with Salt text and, once anything is chosen, the
  result count in Geist Mono on Dune ("Search 38"). The count is real supply,
  never a guess; leave it out when the API cannot say.
- **One panel that moves.** Opening a field sinks the bar to `surface-sunken`,
  raises the open field on a white marker and opens the panel under it. Moving to
  another field slides the marker and the panel together (Cross, 320 ms,
  `ease-cross`) and the panel's content Rises once; it never closes and reopens.
  The panel opens up instead of down when the space below is short (a hero near
  the fold). Widths: Where 520, When 760, What 600.
- **A pick moves on.** Choosing a place opens When; Next in When opens What. The
  owner of the bar decides this through the controlled `open` prop.
- **Close.** Escape (focus returns to the field), a press outside, or Search.
- **Phones (760 and below).** One pill ("Find a game" over a summary of the three
  values) opens a full-height `Sheet`: three cards, the open one titled "Where?"
  with its own input and the panel, the others one tappable row each, and a full
  width "Search · 38 results" at the foot.

## Where

1. **Empty:** Near me first ("Asks for your location once, only now"; the
   browser is asked only when this row is chosen, never on load), Anywhere, up to
   three Recent, then up to three Popular on Duna. "Use my location" is never a
   link inside the field.
2. **Typing:** On Duna first (clubs with their monogram, courts and venues with
   the venue icon, each with area and kind), then Places, then Near me again as
   the last row. The typed part is set apart (800 weight, a 2px Dune ink
   underline). The right column carries real supply ("11 this week") and, only
   while a game is in progress, a Solar dot with "Playing now".
3. **Keyboard:** the combobox pattern: arrows, Home, End, Enter; the active row
   takes a 1.5px ink ring; `aria-activedescendant` follows it.
4. **Nothing found:** a Salt panel that names the text and offers the next step
   (`/add-score` with the text, or "Start a club there"), never a blank list.

## When

- **Quick picks** on the left (a row on phones): Today, Tonight (evening), This
  weekend, Next 7 days, Any time, each with its dates in Geist Mono ("Dec 19–20").
  A pick fills the calendar, so the two always agree.
- **The calendar:** two months side by side (stacked on phones), 48px day targets,
  44px day circles. The first tap sets the start; pointing previews the span on a
  lighter band; the second tap sets the end; a second tap on the start makes one
  day. Ends are Night Court circles with Salt numerals; the nights between sit on
  a Dune band at 45%. Past days are `text-disabled` and cannot be picked. Today is
  underlined. One tab stop; arrows by day and week, Page keys by month.
- **Busyness marks:** up to three Hardwood dots under a numeral, scaled to the
  busiest day (`marksFor`), always with the key "Busier days near you". Days with
  no data carry none: no mark is not zero. Names read "Saturday, December 19,
  lots of games".
- **Time of day:** Any time, Morning, Midday, Evening, as toggle chips.
- **Footer:** the span in words, its days and results ("Dec 19–23 · 5 days · 27
  results"), Clear, Next.

## What

Six tiles (Open games, Clinics and training, Leagues, Tournaments, Court time,
Coaches), two to a row on desktop and one per row on phones. Each tile is one
compact row, 56px tall: a 20px icon inline, the label and live supply (owner,
17 December: the icons must not take up the tile). A chosen tile takes a 2px
ink ring, a Salt wash and a check. Then Surface (Any, Sand, Indoor, Grass) and
Level by Duna Rating range as chips. None chosen means everything.

## Rules

- Solar appears only on "Playing now". The search button and every chosen state
  are Night Court (dark theme: Dune action, per tokens).
- Example data is labelled as example wherever it shows.
- No hover scale, no bounce; the only movements are the marker and panel Cross and
  the content Rise. Reduced motion keeps opacity only.
- Every target is at least 48px on phones; chips inside a desktop panel may be 40.
