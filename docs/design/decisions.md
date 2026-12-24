# Design decisions log

The owner's design decisions since Tideline 4.1.1, with the reason behind each,
so that any person or agent, on any account, works from the same direction. The
contract is still [`tideline-4.1.1/README.md`](tideline-4.1.1/README.md) with
[`tideline-5.md`](tideline-5.md) on top; this file records why, and the calls
those documents do not cover yet.

Quotes are the owner's words. Lines marked **Default (unconfirmed)** are calls
made while building that the owner has not confirmed: keep them unless the
owner says otherwise, and do not present them as the owner's.

When the owner decides something new about design, add it here in the same
change that acts on it.

## Design boards

The boards are claude.ai artifacts, private to the owner's account. Another
account can open them only if the owner shares them. The app canvases are listed
in [`tideline-4.1.1/canvases.md`](tideline-4.1.1/canvases.md); the later boards:

| Board                  | Artifact                                                                    | What it decided                                                |
| ---------------------- | --------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Site board v2          | [3QAJjZazsZ1miy4mqbv3K4](https://claude.ai/artifact/3QAJjZazsZ1miy4mqbv3K4) | White pages, four mesh surfaces, glass, floating action system |
| Duna Live              | [YJFzgovS1VtET5gRQ1z4Tn](https://claude.ai/artifact/YJFzgovS1VtET5gRQ1z4Tn) | Live tournament: courts, brackets, HQ event desk, Pro scoring  |
| Duna Outcomes          | [EGobS5xTge6gabsDYdUrSZ](https://claude.ai/artifact/EGobS5xTge6gabsDYdUrSZ) | Win / loss / purchase moments, podium, membership, sharing     |
| Duna Website           | [3cQ67tRUAvnFTeYPkQrv3w](https://claude.ai/artifact/3cQ67tRUAvnFTeYPkQrv3w) | Public site pages ([`website.md`](website.md))                 |
| Duna Wallet            | [NnrLyBNsDz6Vys6J7E5XF2](https://claude.ai/artifact/NnrLyBNsDz6Vys6J7E5XF2) | Swipeable card wallet ([`wallet.md`](wallet.md))               |
| Waypoint 2.1 (Journey) | [M3N4zuDd6Jj3q29XX5yMN8](https://claude.ai/artifact/M3N4zuDd6Jj3q29XX5yMN8) | Reference only. Never copy its brand; never modify it          |

## Brand (Brand Book 2.0, 26 November)

The owner's own brand book supersedes earlier taste calls wherever they differ.
Its rules are in [`tideline-4.1.1/brand-book.md`](tideline-4.1.1/brand-book.md).
Follow-ups the same week:

- **Club identity.** Grey initials in a white-bordered square "do not elevate a
  club's brand". Use the club's mark on a colour it picks, a full-bleed tile it
  uploads, or a two-character Jost monogram. No white border; pending states
  never desaturate a club's brand. "Keep Jost instead of a Serif": no serif
  anywhere.
- **Brand marks as glyphs stay small.** "The time for example can just be small
  icons instead of the large Ds." 14 px in chips, 16 inline, 20 in buttons and
  rows, 24 in navigation, never above 24 px inside a control. Every chip
  contains its content with padding: test with "10:30 PM".
- **No decoration that carries no meaning.** "I don't think I like the left side
  color indicator. Doesn't mean anything to the user." No coloured left edges,
  no unexplained dots, no text pills like "Golden hour".
- **The "ball in sand" illustration is gone** ("get rid of this mark
  universally"). Do not draw a replacement ball.
- **Map pins** follow Waypoint's zoom pattern (dot, then icon, then icon and
  label, then photo, then cluster). "Yours" is the inverted pin; Solar only on a
  live pin. The Map / Satellite switch is one icon button.
- **Search** is Where · When · What: places plus Duna clubs live with small club
  avatars; a range date picker with presets; For you, Events, Tournaments,
  Leagues, Training, Matches, Court rentals.

## Surfaces, gradients and glass (Tideline 5, 29–30 November)

The first site board, on flat Night Court / Salt / Dune grounds, "still feels
lacking of polish". The second, built on white, gradients and glass, the owner
loved ("I love it") and asked to extend "to the mobile apps, HQ and the player
web app", with components that keep "motion, loading states, updating states".
The rules are in [`tideline-5.md`](tideline-5.md). The ones agents most often
miss:

- White is the page; colour comes from photography and the four named mesh
  surfaces (Golden hour, Night court, Tide, First light), one per section.
- Glass only over a mesh or a washed photograph, never on white.
- One dark button per view. One large light Jost headline per section, alone.
- Real photography from `apps/web/public/media/` (provenance in
  `brand/imagery-log.json`) before anything generated.
- On phones, a floating action system: round button, floating booking bar,
  notice pill.

**30 November, on Player screens built before Tideline 5:** "They don't feel on
brand or polished using our glass effects and gradients etc … I don't like the
bright blue colors and the icons seem way different than our design system here
we updated with Duna Live." So:

- The Duna Live screens (`apps/player/src/features/event-day/**`) are the
  visual reference for native work.
- No saturated blue grounds: Night court, white, mesh and glass instead.
- Icons only from the Tideline set Duna Live uses (24 grid, 1.75 stroke, square
  ends). No stock icons, no emoji.
- Solar orange only for something live now.

## How the native apps must feel (TestFlight, 28 November)

"Feels very bland and tan everywhere." "Motion and tap and haptics just isn't
there." "I don't like using stock icons." The owner judges the apps on a real
phone, by feel. Before calling native work done, check every screen for:

1. Brand grounds (Night court, mesh, white) used as real screen backgrounds, not
   Salt everywhere.
2. People shown wherever a roster or identity appears: the signed-in person
   included, with photos.
3. Motion and haptics on every primary tap, selection, success and failure,
   built as Duna motion, not stock.
4. No choice asked twice (picking a time and then picking it again).
5. A way back from every screen.
6. Primary actions where the platform expects them (top right, bottom bar).
7. No leftover bright blue or old icons on any tab root.

Player-to-player invites open the person's own Messages or WhatsApp with the
text and link filled in; Duna does not text invitees.

## Motion and celebrations (1–2 December)

The calm rule in `AGENTS.md` (Rise, Rally, Cross; nothing bounces) still governs
everyday UI. Celebrations are the exception the owner asked for:

> "Let's remove those design rules a bit. We can still have some motion and
> animation that celebrates. Confetti isn't bouncing per se, but sure, it may be
> overdone so what else says celebration? Maybe something that looks like the
> color dust celebrations on color runs? But using our gradient colors and real
> powder cloud effects that dissipates? … We also may have a 1st, 2nd, 3rd medal
> concept and how we show places below that."

> "The duna app is cool and well functioning, but I think it needs to have a bit
> more fun on celebrating matches, outcomes, purchases, etc. in a way that feels
> on brand … then embed sharing in all outcomes."

- **Moments:** match won and lost, tournament placed (gold, silver, bronze, then
  places below), league won, making a team, becoming a member (special in
  its own way), booking and purchase confirmed. Design for 4v4 and
  6v6 as well as pairs.
- **The look:** a coloured powder burst in Duna's palette that blooms and
  dissipates; on a win the ground warms toward Golden hour, on a loss it cools.
  Content is readable within about 600 ms; the moment plays around it. Reduced
  motion gets a still.
- **In code:** `OutcomeMoment`, `PowderBurst`, `Podium` and `PlaceMedal`,
  `MembershipMoment`, `ShareCardArt` and `ShareSheet` (web
  `packages/ui/src/tideline/outcome/`, native `packages/ui/src/native/outcome/`),
  the share image route `apps/web/app/api/og/share/`, and haptics in
  `packages/ui/src/native/motion/haptics.tsx`. Component rules are in
  [`celebrations.md`](celebrations.md); a playable preview is the claude.ai
  artifact [JKSjEQCHkFkFRWgCb2NJEh](https://claude.ai/artifact/JKSjEQCHkFkFRWgCb2NJEh)
  (private to the owner's account).
- **Default (unconfirmed):** share leads on a win, is a quiet icon on a loss, and
  is absent on failures and payments; confirmed results only; rating on a share
  card is off by default; no money or health data on cards; juniors are first
  name and initial, no photo, no rating; no sound.

## Duna Live (30 November)

- Picks are on for amateur events labelled competitive, and off for junior
  matches.
- Streams may be added by the players in the match, the club, or Duna Premium
  members; anyone else's is labelled "Fan video" with lower priority. Fan videos
  on junior matches only from a Duna Premium member. Allowed hosts: YouTube,
  Cloudflare Stream, Vimeo, volleyballworld.com, avp.com, plus a super-admin
  allow-list. Details in [`duna-live-streams.md`](duna-live-streams.md).
- **Default (unconfirmed):** no odds or predictions on public player pages;
  Duna proposes court changes and the director approves.

## After a confirmation (6 December)

- "Once someone confirms a booking or finishes on a screen ... not take them
  back to the pre-booking screen (which may be below it) ... take them to the
  details of that event or back to their home screen."
- Leaving a confirmation (Done, the close control, a swipe down, Back) shows
  what the person just got when it has a page (a booking, an open match, an
  event or its event day, a booked session, a club's card in the wallet), and
  Home otherwise. The flow's screens leave the stack, so Back from there goes
  Home. A failed or cancelled payment stays in the flow. One helper per app:
  `finishFlowTo` in `apps/player/src/app/finish-flow.ts`; on the web,
  `FinishFlow` in `apps/web/components/player/flow/` replaces the checkout in
  the browser's history.

## Demo clubs (6 December)

- Every signed-in HQ user can open **their own demo club**, one per person
  (unique on `organizations.demo_owner_person_id`). It is a real
  organization flagged in the database (`organizations.demo_kind = 'instance'`,
  `demo_expires_at` for reaping), not a mock: every HQ and app screen works on
  it unchanged. Its sample people carry `people.demo_organization_id` and are
  deleted with the club.
- **Hidden from discovery.** Public lists, search, the sitemap, coaches,
  venues, prediction discovery, rating statistics and Super Admin KPIs
  (accounts, active operators, Platform GMV) leave demo clubs and demo people
  out (`publicTenantCondition()` and its siblings in
  `packages/api/src/demo-workspaces.ts`). A demo club's own club, product and
  event pages still open by direct link so HQ can show them, marked `noindex`.
- **No sends.** Email, texts, iMessage, WhatsApp, push, Live Activities, live
  notices, invite texts and Google Meet provisioning check
  `isSuppressedRecipient()` (or the club's demo flag) and record a skip with
  reason `demo`. Demo people cannot hold a phone number or a deliverable email
  (only `.invalid`), enforced by the database.
- **Simulated money.** A demo club can never hold a Stripe account, customer
  or subscription (database check). Paid event, catalog and court checkouts
  complete with an order paid by a single payment of method `demo`
  (`recordSimulatedDemoPayment()`), shown as "Demo: payment simulated";
  refunds of those orders are simulated too. Connect onboarding and plan
  billing refuse with a clear message. Demo matches never move a real Sand
  Rating.
- The old Super Admin "Demo data" toggle, which seeded whichever club was
  named Beach Elite Academy, is retired; `demo_data_sets` / `demo_data_records`
  stay for the new seeder's teardown tracking.
- **Opening, resetting and leaving (PR 2).** "Open a demo club" sits in the
  HQ account menu (and on "You need access" for someone with no club). It
  makes the person the demo club's Owner and selects it with the club-context
  cookie, since a demo club has no sign-in organization; switching to a real
  club clears the cookie. The switcher lists it with a Demo label. While it
  is open, every HQ page carries the banner "Demo club. Sample people;
  nothing is sent or charged." with Reset demo (asks first) and Leave demo,
  on Dune, the warm signal. It is built in the background, about a minute,
  behind a "Building your demo club" state. Nobody opening it for 30 days
  deletes it.
- **What it holds.** Harbor Sands Beach Club: 41 people aged 6 to 64 (staff,
  adults, teens, six households with guardians and juniors), memberships,
  packs and credits bought through the real (simulated) checkout, clinics,
  lessons, open play and a junior academy with players booked, court rentals
  past, today and ahead, a tournament in each lifecycle state (draft,
  registration open, closed with a waitlist, draw published, live with points
  being scored, finished awaiting confirmation, confirmed with prizes marked
  paid, cancelled with refunds) and two leagues. Six people have stable
  persona keys for "view as" (PR 3).
- **Leagues are provisional.** Duna has no season model yet, so the demo's
  leagues are events of kind `league` with pools and computed standings, in
  one module (`packages/api/src/demo/leagues.ts`) to replace once real
  seasons are decided.
- A demo club's purchase held for a required membership, and refunds when its
  event is cancelled, are simulated like its other payments. Split court
  shares and shared-booking terms are not simulated yet.
- **Showcase demos (10 December).** A real club can have one demo copy of
  itself (`demo_kind = 'showcase'`, `demo_source_organization_id`), so its
  own website can show every Duna flow before the club runs it: the real
  club's name, brand and place, with sample members, memberships, court
  bookings, leagues with results, tournaments, and the club's two coaches
  with public profiles and a bookable private lesson. Only the real club's
  Owner or a Super Admin opens it (`demo.showcase.open`, which always
  rebuilds it from empty under the same address); the names, prices, venue
  and coaches are what that person supplies
  (`packages/api/src/demo/profile.ts`), never invented. It is a demo club in
  every other way: hidden from discovery, silent, simulated payments, and
  deleted after 90 days unopened. Its storefront reports `paymentsReady`
  because its card checkouts complete (simulated). Its coaches appear only
  on its own pages (`public.coaches` by club slug).
- **Sand vs Snow (10 December).** `public.conditions.weatherYear` gives a
  club's year so far as two counts: days that reached 70°F and days with new
  snow, from Tomorrow.io's historical data (about a week behind, so the
  count runs through a week ago, and the first week of January shows the
  whole previous year). Monthly counts are cached per location
  (`conditions_month_tallies`): a finished month is fetched once, the
  current month at most daily. Without the provider key it answers
  "not-configured", never zero; the credit "Weather data: Tomorrow.io"
  shows wherever the counts do.
- **View as a demo member.** HQ › Demo members (`/demo/view-as`) lists the
  demo club's sample people: "Open as …" opens duna.coach as one of them in a
  new tab, "Preview" shows them in a phone frame docked beside HQ (the top
  bar's "Phone preview", demo clubs only). Only the club's owner can start
  it, only for that club's sample people, never a real member. Each start is
  an audit row (`demo.view_as.start`) that is also the grant: the token is the
  row id plus a secret whose hash the row keeps, because HQ and duna.coach
  share the database but not a signing secret. It lasts two hours and ends
  early if the club is reset or changes hands. On duna.coach it is an
  HttpOnly, Secure, `SameSite=None; Partitioned` cookie; a Night Court band
  says "Viewing as Sam (demo)" with Exit, and Exit replaces Sign out.
- **Held to the demo club on the server** (`auth.ts`, rules in
  `packages/api/src/services/demo-view-as/gate.ts`): staff procedures and
  every mutation outside a short list of player flows are refused (account,
  identity, sign-in, devices and push, messaging and sends, follows,
  sharing, Premium, Duna+ and Pro, wallet top-ups, payouts); each allowed
  flow must name something in the demo club; no person id but the demo
  club's own people, no email or phone in a change. Sign-in pages exit
  view-as first, and every `/api/*` route that resolves its own actor
  (messaging, Duna AI, uploads, MCP, operator) is refused while the cookie
  is present (`apps/web/lib/view-as-api.ts`); Ask Duna is hidden.
- **Live preview.** After any change HQ makes in a demo club, it posts
  `duna-demo:refresh` to the preview (the web origin only); duna.coach accepts
  it only from the HQ origin and its parent frame, and re-reads the page.
  Pages may be framed by HQ only while viewing as someone.

## Forms and feedback (22 December)

> "All form fields should get green check marks once complete AND if required
> fields, they should say as much. Duna should add that including info help
> into our design systems by default that we use WHENEVER generating Duna sites
> and across Duna. We should also always build using UI-SDK.dev for agent use,
> etc."

> "We need better animations an debounce to also be a requirement in all
> design systems we implement. Celebrations on success, beautiful error
> messages, debounce on loading or things working, skeleton loaders that are
> detailed, etc."

- **In Tideline:** `Field` shows "Required" for a required control, a green
  check once a field holds a valid answer and the person has moved on, and an
  `info` button that opens help in a popover. All three are on by default
  ([`interaction-kit.md`](interaction-kit.md), Forms). The feedback defaults
  (delayed loaders, debounce, detailed skeletons, success moments, error
  states) are listed there under Feedback defaults and are required on every
  screen.
- **UI SDK.** Tideline is already built on UI SDK (`@ui-sdk/react`, Vercel
  Labs, ui-sdk.dev), which gives every control its keyboard, focus and ARIA
  behaviour and lets an agent read and fill a form with a person approving.
  New controls wrap a UI SDK part; they never re-implement one. Duna Sites
  follow the same rule.
- **Duna Sites** ship the same three field defaults and feedback rules in each
  site's own look; the site kit carries the behaviour.

> "Our button styles should also have some rules around how we design buttons
> in general. Hover effects, use of color, icons or not, debounce elements, and
> more. Buttons are a way to bring the site alive and shouldn't ever be just
> generic form buttons either. Just like form focus should generally be soft
> and not have hard borders inside, etc."

- **Buttons and focus** are in [`buttons.md`](buttons.md): pills, one dark
  button, icons only when they add meaning, a 1 px lift and wider shadow on
  hover with a Dune light crossing the primary once, a check when done, and
  soft focus (halo and lift, no ring) on buttons and fields. This settles the
  open "hover lift" question: a 1 px lift is allowed; scale on hover still is
  not.
- **Default (unconfirmed):** on a Duna Site, the club's own colour may fill the
  primary button when its label passes 4.5:1.

> "The dropdowns in general should be custom … more beautiful instead of stock
> browser dropdowns. Like this should add some depth." "Our dropdowns should
> all be custom too where possible and on brand."

- **Dropdowns** are never the browser's stock popup, in Duna or on a Duna
  Site: Tideline's `Select`, `Combobox` and `Menu` (UI SDK underneath) with a
  raised, shadowed panel; sites build theirs on UI SDK in their own look (site
  kit README, Dropdowns).

- **Phones:** "intelligently handle phone numbers, with our country code being
  a selector dropdown" (22 December). `PhoneInput` and `ContactInput`
  everywhere; see [`interaction-kit.md`](interaction-kit.md).
  "More beautiful … so it includes the flags", padding between the dropdown
  and the number, and forms that "always work seamlessly with auto-complete /
  auto-fill best practices" (23 December).

## Club websites (24 December)

- **Edit on the site itself.** Open any page with `?preview=` and a code, as
  hosting previews do, and an "Ask Duna" editor shows "IF you are logged in and
  have access". People type what they want, Duna uses the page they are on, and
  changes show there; everything is saved as a version and "stays in 'preview'
  of sorts until published". The page keeps the room, Ask Duna sits beside it,
  and under it on a phone.
- **Default (unconfirmed).** The link only opens the preview; editing needs an
  HQ sign-in as owner or manager, and only an owner publishes. People without
  that see one small line saying it's a preview, with "Sign in to edit".
- **Default (unconfirmed).** When a version can go live, Publish is the one
  dark button and Send steps back.

## HQ

- HQ stays on white. Setup must be "much simpler" and agent-ready: every setup
  screen is a Tideline / UI SDK form that the operator or Ask Duna can fill, with
  Ask Duna staging values and a person saving.
- Keep the Mapbox satellite layout studio for outdoor facilities ("our layout
  screens were even cooler"): simplify the chrome around the map, never the map.
- 19 December: HQ is SaaS first. "We don't need excessive imagery inside HQ
  … the larger images could be better as more typical SaaS like rows, etc.
  for space and ease of understanding and actions." Lists are rows with a
  40px thumbnail or an avatar; no photo cards or photo sheet headers. Avatars
  and the Tideline 5 gradients stay (the live summary, "starts next",
  schedule blocks). The parts are the Tideline `data` family:
  [`tideline-data.md`](tideline-data.md).
- Products have options (22 December: "age groups is a thing (aka options) to
  allow for flexibility"). Any product can have them, such as age
  group, level or size, with one price or a price for each, on a new or an
  existing product. Adding one shows what players will see beside the form.
- Players move between a division's teams by drag and drop (23 December: "easy
  drag and dropping or moving of players between teams"). Every drag has a
  button that does the same, and saves with Undo. **Default (unconfirmed):**
  dropping on a player swaps the two, a pasted list asks about any name it
  isn't sure of, and a team's first listed player is its captain. Rules:
  [`team-board.md`](../product/team-board.md).
- A club can add a **guest coach** with only a name (24 December: "add the
  coaches without their emails, we need a concept of a guest coach").
  **Default (unconfirmed):** they coach offerings on set dates only, players
  see their name, and they have no hours, pay or access. Rules:
  [`team.md`](../product/team.md#guest-coaches).
- HQ's Website page shows how it works before it sells it (24 December:
  "explain with some visuals that are amazing and animated how it works on the
  website section inside HQ and use it as a way to upsell to the $200 plan").
  A film on the `tide` surface plays a change on a small copy of the club's own
  site, with the plan under it. **Default (unconfirmed):** it plays once, can
  be paused, and each step can be picked; clubs that have the plan find it
  under "How it works"; the price comes from the plan table in code.
- **Recruiting** (24 December: "a way for players to put their profiles up",
  clubs that "see their players that are attempting to be recruited", and a
  "College/University" account). **Defaults (unconfirmed):** a person at Duna
  confirms each college before it sees anyone; a player sees how many colleges
  are interested, and a name only once that college's rules let it write to the
  class; the open listing on duna.coach is off until the family turns it on.
  Rules: [`recruiting.md`](../product/recruiting.md).
- **Recruiting, second pass** (24 December, owner's review). The contact
  calendar shows "the actual dates" and "gracefully goes to the next season": a
  year from the running period, each block dated, short ones listed below, and a
  line where one season ends. Schools show their own mark, read from the
  school's own website and never redrawn; a monogram where there is none. "Home
  Country" comes before home state. Film comes from Duna Film first, a link
  second, and plays inside the college's account. Email and mobile are each
  shared with colleges and with the club or not, for the player and "through my
  Parent". Every recruiting screen uses the shared HQ look: filter bar, data
  table, one dark panel with glass figures.
- 24 December: the elevated HQ prototype is the look of the design system
  itself, not of one screen ("fully updating our Tideline design system with
  our updated Duna HQ design components"; "move everything on to the newer,
  more rich design system"). Tideline's own fields, chips, dropdowns, tabs,
  segmented control, cards and avatars take it, so every screen that uses them
  changes together; there is no second, opt-in look. Details:
  [`tideline-components.md`](tideline-components.md#fields-chips-and-filters).
- 24 December, the event-day desk: "This screen looks a bit confusing". What
  needs a person is one list at the top. Duna's suggested court is the button
  on the waiting match, not a second card. Courts in use are cards; free
  courts are one row of numbers. A court leads with its score and two or three
  buttons; everything rarer is in its More menu, and the event's switches are
  in Desk settings. The club can watch a match's streams in HQ.
- 24 December, invitations: they "should also use the organization branding,
  video, logo", put the person in the club, and take someone invited to HQ
  "into Duna HQ with a quick guided tour based on their role and access". The tour
  is a welcome and at most six stops. Later that day: the invitations "still
  are not optimized with the call to action clear. I don't think we need the
  default image". So the page and the email carry one full-width button before
  any detail, the site header's own buttons step aside, and a club without a
  picture shows its colour and logo, never a stock photograph. **Default (unconfirmed):** it can be
  skipped, plays once per club, and stays in the account menu. Rules:
  [`team.md`](../product/team.md#joining-by-invitation).
- In anything a club operator sees, infrastructure vendors are not named: say
  "Duna Hosting" and "Duna Database", and show no `vercel.app` addresses.

## How to work

- **Rewrite, don't preserve.** "Get rid of the legacy rules all together and
  re-write them entirely for our new system." Rebuild a screen on Tideline and
  delete its old code and styles in the same change. Add a check only when it
  catches a real risk that CI, the persona journeys or looking at the result
  would not.
- **A broken ambitious feature gets rebuilt, not dropped.** When the owner says
  something "never worked properly", rebuild it so it works and goes further;
  manual controls are an addition, never the substitute.
- **Look before you approve.** Correct-but-flat screens approved from
  simulators with demo data are what the owner rejected. Look at the real
  screen, at phone size, before calling design work done.
