# Celebrations

The moments Duna celebrates, the components each one uses, and the rules
that keep celebration on brand. Owner direction (2026-12-02): motion that
celebrates, "like the color dust celebrations on color runs", in Duna's
gradient colours, with powder that dissipates; gold, silver and bronze for
1st to 3rd and a way to show the places below. Sharing is part of every
outcome (2026-12-01).

This is the **celebration exception** to the calm-motion rule in `AGENTS.md`
(Motion) and `tideline-5.md` (rule 10). It covers only the moments below.
Everyday UI (lists, forms, navigation, booking steps, settings) keeps the
calm rules: nothing bounces, springs or scales on hover; entrances play once.

## The rules

1. **Bloom, then dissipate.** A celebration may grow, drift and fade: a
   powder cloud, a medal landing, a card rising, a number counting up. Once.
   Nothing loops, nothing bounces back, nothing overshoots and returns.
2. **Duna's gradients, never Solar.** Powder is thrown in Golden hour (Dune,
   Hardwood, pale dune, Salt), Tide (the Night court blues with Dune) or Salt
   (the quiet one for light grounds), or in a club's own colours on its
   membership moment. Solar is for live only and is refused by
   `PowderBurst`.
3. **Words first.** The result is readable and reachable from the first
   frame; the celebration plays around it. Celebration layers are
   decorative (`aria-hidden`, not touchable) and never gate content
   (native motion runs through `runWithWatchdog`).
4. **Reduced motion gets a still frame.** The finished state: the cloud drawn
   once at its fullest and softened, the podium standing, the card in place
   with its final number. No dust, no count.
5. **Medals only on final results.** `PlaceMedal` and `Podium` draw no
   metal until `final` is true; until then every place is a quiet ordinal
   (dashed outline) and the podium is a list with "Places are not final
   yet."
6. **Losses are honest, not celebrated.** A loss uses `OutcomeMoment`
   `step-back` (web) with no powder, and sharing stays quiet (an icon).
7. **Cards carry no money, no health data and no junior photos or
   ratings.** A junior is first name and initial. Ratings are off by
   default. `toShareCard` enforces this and the image route enforces it
   again on the URL it is given.

## The moments

| Moment                         | Component(s)                                                             | Powder                                           | Share                                      | Haptic (native)              |
| ------------------------------ | ------------------------------------------------------------------------ | ------------------------------------------------ | ------------------------------------------ | ---------------------------- |
| Match won                      | `OutcomeMoment` rally / won with `powder`                                | Golden hour                                      | Leads (`match-won` card)                   | `confirmed(2)` on mark built |
| Match lost                     | `OutcomeMoment` step-back (web) / done (native), no powder               | None                                             | Quiet icon (`match-lost`)                  | None                         |
| Tournament placed (1st to 3rd) | `Podium` (medals land, powder over 1st), `PlaceMedal` in results         | Salt over 1st (light page), Golden on a dark one | Leads (`placed` card, medal)               | `onLanded`                   |
| Tournament placed (4th down)   | `Podium` rows / `PlaceMedal` quiet, `OutcomeMoment` cross                | None                                             | Leads (`placed` card, ordinal)             | None                         |
| League won                     | `OutcomeMoment` rally with `powder`, then `Podium` for the final table   | Golden hour                                      | Leads (`league-won` card)                  | `confirmed(2)`               |
| Team made                      | `OutcomeMoment` won with `powder` on the team colour (`crossTo`)         | Tide or Golden hour                              | Leads (`team-made` card)                   | `confirmed(2)`               |
| Membership                     | `MembershipMoment` (card rises, name letter by letter, number counts up) | Club colours or Golden                           | Leads (`membership` card)                  | `onLanded`                   |
| Rating up (a new level)        | `RatingRing` `levelUp`: fill, Rally, count up, Cross (in the ring)       | Golden hour, inside its card                     | Leads (`rating-up`, rating off by default) | `confirmed(2)` at the Rally  |
| Booking / purchase confirmed   | `OutcomeMoment` cross; no powder                                         | None                                             | None (money stays off cards)               | `confirmed(2)`               |

A booking invite to friends may still use a `booking` card with no price on
it; a purchase never gets one.

**A new level plays in the ring** (owner, 2026-12-08). Where the rating shows
(Home, a confirmed result, Results, Profile; web and the Player app) the
`RatingRing` itself celebrates a whole level the person has not seen: the old
level's arc completes, the ring Rallies with a Golden hour powder burst that
stays inside its card (`td-ring-stage` on the web), the number counts up, the
chip reads "Level N reached" ("You're a Pro" at 6, the badge Rising in above
the label), then the ring Crosses into the new level with the arc from 0. It
waits while a full-screen moment is up, and the full-screen layer never shows
a level-up itself, so it plays once. Reduced motion: the end state with the
powder still. A personal best (`rating-milestone:best:*`) stays a full-screen
moment.

## Components

All in `@duna/ui/tideline` (web) and `@duna/ui/native/outcome` (native),
with the pure parts shared from
`packages/ui/src/tideline/outcome/celebration-core.ts`.

- **`PowderBurst`**: the cloud. Web draws soft radial-gradient puffs and fine
  dust on one canvas; native draws each puff as an SVG radial gradient
  (`react-native-svg`, already a peer) moved by `Animated` on the native
  driver. No new dependency (no Skia, no Reanimated). Props: `tone`,
  `colours`, `size`, `delay` / `delayMs`, `still`, a replay key.
- **`OutcomeMoment`** gains `powder` (`true` or a tone) for `rally` (web) and
  `won` (native): the burst blooms behind the mark on the rally's beat
  (620 ms).
- **`PlaceMedal`**: gold, silver, bronze or the quiet ordinal. One drawing
  for every platform, as plain data in
  `packages/ui/src/tideline/outcome/medal-art.ts` (web draws it with
  `MedalArt`, the share card image and the native apps read the same
  numbers): a disc with the Crest and the place numeral (Geist, never Jost;
  `on-medal` ink at 5.8:1 or more), an inner ring and a soft highlight, hung
  from a ribbon in the event's or club's colour (`ribbon`; Night court by
  default, Solar refused). `arrive` crosses one band of light over the face,
  once; reduced motion keeps the still highlight. A shared place reads
  "3rd, shared".
- **`Podium`**: silver, gold, bronze across on rising steps, the rest as
  rows (ties as "T-5th"), powder over 1st. Web keeps place order in the DOM
  and moves gold to the middle with CSS `order`.
- **`MembershipMoment`**: the club's ground, the line, the card rising, the
  name set letter by letter (the full name is in the DOM / accessibility
  label from the start), `No. 0142` counting up.
- **`ShareSheet`**: web shows the card, then Share (system sheet, with the
  image where the browser can attach files), Copy link, Save image. Native
  opens the system share sheet with the link; sharing the image file itself
  (Stories) needs a native file-share module in each app, which is a new
  dependency and is not added yet.
- **`ShareCardArt`** and the route **`/api/og/share`** (`apps/web`): one
  drawing for the image and the in-app preview. `?f=link` is the 1200 x 630
  link preview; the default is the 1080 x 1920 story card. Club first, Duna
  at the foot, "Meet you at the net."

## Tokens

`medal-gold` (Dune), `medal-gold-deep`, `medal-silver`, `medal-silver-deep`,
`medal-bronze`, `medal-bronze-deep` and `on-medal`, in
`tokens.additions.json` (the same in light, dark and live: they are metal).
Celebration only: never a button, chip or status colour.

## Gallery

Web: `TIDELINE_GALLERY=1 pnpm dev:hq`, then `/tideline#outcome` (each demo
has Replay and a reduced-motion still). Native: the foundations screen's
"Celebrations" section (`duna://dev/foundations?section=celebrations`, add
`&motion=reduced` for the stills).
