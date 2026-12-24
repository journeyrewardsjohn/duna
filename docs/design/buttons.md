# Buttons and focus

The owner, 22 December 2026:

> "Our button styles should also have some rules around how we design buttons
> in general. Hover effects, use of color, icons or not, debounce elements, and
> more. Buttons are a way to bring the site alive and shouldn't ever be just
> generic form buttons either. Just like form focus should generally be soft
> and not have hard borders inside, etc. Be a soft drop shadow or other modern
> way to show it in focus"

These rules hold on every Duna surface (site, Player, Pro, HQ) and every Duna
Site. In code they are `Button` and `IconButton` in
`packages/ui/src/tideline/button/`; a site draws the same rules in its own
look. They sit inside the contract: nothing bounces, springs or scales on
hover, Solar is for live only, and reduced motion keeps every state with no
travel.

## 1. Choose the kind

| Kind         | Use it for                                                            | Never                                     |
| ------------ | --------------------------------------------------------------------- | ----------------------------------------- |
| `primary`    | The one main action in a view, sheet or dialog: Book, Pay, Publish    | Two in one view; a floating action counts |
| `secondary`  | Every other action that matters: Add player, Export, Edit             | A dark fill                               |
| `ghost`      | Quiet actions next to others: Cancel, Not now, Show more              | The only action on a screen               |
| `danger`     | An action that deletes, removes or refunds, after it is confirmed     | Warnings, or anything that can be undone  |
| `light`      | The main action on a dark mesh or photograph, where dark would vanish | On white                                  |
| `IconButton` | A familiar action with no room for a word: Share, Close, More         | An action people would not recognise      |

A link that goes somewhere is a link; a button does something. Use
`Button href` only when a navigation must look like the main action.

## 2. Colour

- The primary is Night Court (Dune in dark). Nothing else is dark.
- Solar and the retired orange are never a button colour, including for
  "limited", "last spots" or a sale.
- A button never takes a club's colour inside Duna's chrome. On a Duna Site,
  the club's own colour may fill the primary when it passes contrast (4.5:1
  for the label), and only the primary.
- Shadows are Night Court at low strength, never the fill's colour: no glow.

## 3. Shape and size

- Pills. Every button and icon button is fully rounded (Tideline 5: pills on
  controls). Cards stay 24, fields 16.
- `md` is the 48 px target and the default; `lg` (56) is the primary action
  on a phone; `sm` (40) is for dense rows on desktop and still gets a 48 px
  target on touch screens.
- Labels are a verb and an object in sentence case: "Book court", "Add
  player", "Send 12 invites". Never "Submit", "OK", "Click here" or a bare
  "Yes". A count or price in the label uses tabular figures.

## 4. Icons

- An icon earns its place only when it adds meaning: what kind of action
  (plus to add, share, download, external) at the start, or where it goes (a
  chevron or arrow) at the end. Most buttons have no icon.
- At most one icon per button, 20 px (16 in `sm`), from `Icon`, in
  `currentColor`. Never an icon in a coloured circle or box, and never a brand
  mark larger than 24 px inside a control.
- An `IconButton` always has a `label` (its accessible name) and a tooltip on
  desktop.

## 5. How it comes alive

Every state says something, and nothing bounces.

| State    | What happens                                                                                                                                  |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Hover    | Raised buttons lift 1 px and their shadow widens; the primary's fill warms as a Dune light crosses it once; a trailing arrow travels 2 px     |
| Press    | It settles back down to rest and its shadow tightens (a 2% press, never on hover)                                                             |
| Focus    | Soft: a wide translucent halo in the focus colour and a soft lift; the button's own edge takes the focus colour. No ring inside or gap        |
| Loading  | The press is blocked at once; the brand loader appears only after 250 ms and stays at least 400 ms, in the icon's place; width and label hold |
| Done     | A check Rises in where the icon was and the label may say "Saved", "Booked", "Sent", held 1.6 s, then back to rest                            |
| Disabled | Grey fill, muted label, no lift; the reason is written next to it                                                                             |

Under reduced motion nothing travels: hover and press change colour and
shadow only, the sheen is off, and the done check fades.

## 6. Debounce and repeat presses

- Every action runs through `useAction`, `useSubmit` or `useFormBehaviour`:
  one request in flight, an idempotency key for money, messages and bookings,
  and a second press within 500 ms of a success ignored.
- Spread `action.buttonProps` on the `Button`: it wires `loading`, `done` and
  the key-repeat guard.
- Never disable a button just because a request is out; `loading` keeps it
  focusable and announced.

## 7. Focus for fields

Fields follow the same soft focus: at rest a hairline (it is the field's
boundary, so it stays), and on focus the edge takes the focus colour with the
same halo and lift. No outline ring on top and no second border inside. The
transparent outline under it is what forced-colours mode paints, so the
indicator never disappears there.

## Checks

The definition of done applies: light, dark, live and bright contexts,
keyboard path (Tab shows the halo on every control), reduced motion, 390 px,
and 200% text without clipping a label.
