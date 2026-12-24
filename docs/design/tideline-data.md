# Tideline data: rows, numbers, tables and the day by court

The `data` family (`packages/ui/src/tideline/data/`) is the SaaS layer of
Tideline: the parts an operator uses all day in HQ, and that Pro and the
Player web app reuse for lists, numbers and schedules. Gallery: HQ
`/tideline`, group "Data and lists" (`app/(next)/tideline/data-demo.tsx`).

## Why it exists (owner, 19 December 2026)

> "We don't need excessive imagery inside HQ though. I like the avatars and
> gradients, and some like the 'Night social starts next', but the larger
> images could be better as more typical SaaS like rows, etc. for space and
> ease of understanding and actions … Duna HQ … should focus on SaaS ease of
> use."

So in HQ:

- **Rows, not photo cards.** A list of events, offerings or people is a
  `RowList`. A photo appears only as a 40px `RowThumb` at the start of a row,
  or as an avatar. No 16:10 photo cards, no photo headers on sheets.
- **Faces and gradients stay.** Avatars wherever a person or roster
  appears; Tideline 5 surfaces for the one live summary on a screen ("On the
  courts now", "starts next") and as the fill of schedule blocks.
- **The action is in the row.** A task is settled from its row
  (`TaskRow`); a row's own buttons never open the row.

## Parts

| Component             | Use it for                                                    | Rules                                                                                                                                                                                                                                                                                |
| --------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `RowList`             | Any list in HQ: events, offerings, people, payouts            | One white card, hairlines inset 16px; `comfortable` 64px rows for summaries, `compact` 48px for long lists                                                                                                                                                                           |
| `ListRow`             | One item: leading, title, meta, trailing, actions             | `href` or `onOpen` makes the whole row the target with a chevron; `actions` are separate buttons; under 760px they hide on a row that opens and move to their own line on one that doesn't; `changeKey` warms the row once with `float-warm`                                         |
| `RowThumb`            | The only photo size in an HQ list                             | 40px, `radius-md`, decorative by default                                                                                                                                                                                                                                             |
| `StatTile`            | A number at a glance                                          | Geist 600 tabular, rolls on change (`NumberChange`); change has a sign and words, never colour alone; `downIsGood` for refunds and no-shows; a `capacity` adds a meter                                                                                                               |
| `Sparkline`           | A trend beside a number                                       | 1.75 stroke, square ends, Hardwood wash under it; draws once (Cross), still under reduced motion                                                                                                                                                                                     |
| `Meter`               | How full something is: "27 of 32", "Full", "2 over"           | Ink open, Hardwood from 80%, positive when full, danger when over; **never Solar** (nearly full is not live); an unknown capacity reads as a count                                                                                                                                   |
| `TaskRow`, `TaskList` | "Needs you": who, why, and the action that settles it         | First action primary, at most three; with a `done` line the row warms, says what happened, then leaves (Cross); `TaskList` has the all-clear state                                                                                                                                   |
| `DataTable`           | Members, bookings, payments: anything compared across columns | Real `<table>`, sticky header, `aria-sort`, sort cycles up / down / off, empty values sink last; selection with shift-range and a bulk bar; 56px rows; numbers right-aligned; low-priority columns hide on phones and the table scrolls inside its card                              |
| `ResourceTimeline`    | A day by court or coach                                       | Lanes per resource, blocks on Tideline surfaces by kind (open play Night court, league Tide, lesson Golden hour, rental neutral), a live now line, past blocks dimmed; every block says its whole time and place; labels pinned when it scrolls; narrow blocks drop faces and detail |

The logic (sparkline path, change words, meter reading, sort, selection,
block placement, clock labels) is pure and tested in `data-core.ts`.

## Not yet

- Column resizing, column choice and saved views on `DataTable`.
- Drag to create or move a block on `ResourceTimeline` (it opens blocks only).
- A week view (`CalendarWeek`) and a native port in `@duna/ui/native`.
