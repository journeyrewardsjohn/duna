# The Player web shell (`duna.coach/app`)

Work package P1 (28 November 2026). How the signed-in Player web app is laid
out on the Duna Design System, what the shell gives a page, and how a screen
package moves a page out of `(legacy)`. It is the sibling of the public site
shell ([`web-shell.md`](web-shell.md)): same `(next)` root layout, fonts,
theme boot script and tokens. Boards: `P-Shell-Sidebar`, `P-Shell-Topbar`,
`P-Shell-MobileBar`, `P-Home`, `M-Home-390` (Player web canvas, see
[`tideline-4.1.1/canvases.md`](tideline-4.1.1/canvases.md)); it mirrors the
Player app's shell (`apps/player/src/app/router.ts`, Home, Account) so the two
feel like one product.

## Where things are

| Part                                   | File                                                   |
| -------------------------------------- | ------------------------------------------------------ |
| Group layout (session → shell)         | `apps/web/app/(next)/(app)/layout.tsx`                 |
| Styles (tokens only, `@layer app`)     | `apps/web/app/(next)/(app)/app-shell.css`              |
| Home, loading, error, not-found        | `apps/web/app/(next)/(app)/app/`                       |
| Route table (verbs, titles, rebuilt)   | `apps/web/lib/app-routes.ts` (+ `app-routes.test.ts`)  |
| Frame: rail, top bar, phone bar        | `components/app-shell/app-shell.tsx`, `navigation.tsx` |
| Person menu (acting for, clubs, theme) | `components/app-shell/person-menu.tsx`                 |
| Command palette commands               | `components/app-shell/commands.ts`                     |
| Ask Duna (player path, `/api/duna-ai`) | `components/app-shell/ask-duna.tsx`                    |
| Session and "acting for"               | `components/app-shell/session.ts`, `acting-for.ts`     |
| Server actions (club, acting for)      | `components/app-shell/actions.ts`                      |
| Home model, data and view              | `components/app-shell/home/`                           |
| Signed-out redirect (both layouts)     | `components/app-shell/signed-out.tsx`                  |

## The shell

- **Wide (1,024 px and up)**: a 248 px white rail with the brand, the four
  verbs Find · Play · Improve · Connect (contract R15) each with the pages it
  holds, the create action **New** (a menu: book a court, book a lesson, find
  a match, host a pickup, add a result, record a game) and the person at the
  foot. The top bar shows whose account and the page title, Search (Cmd/Ctrl
  K), Messages with the unread count, and Ask Duna (Crest mark; Cmd/Ctrl J).
- **Phones**: a top bar (Crest, search, messages, Ask Duna, the person) and a
  bottom bar Find, Play, **+**, Improve, Connect, 64 px tall above the home
  indicator. Every function is reachable at 375 px.
- **Person menu**: who is signed in, **Whose account** (a guardian's juniors),
  the clubs with "Manage … in Duna HQ" and "Create new organisation",
  Profile / Account and household / Wallet, Appearance (Match device, Light,
  Dark: the same `duna-theme` key as the rest of Duna), and Sign out after a
  confirmation.
- **States**: route `loading.tsx` (skeletons), `error.tsx` (kit `ErrorState`
  with the reference, reported through `@duna/observability`; an ended session
  becomes the signed-out state), `not-found.tsx`, an offline banner, and
  signed out → `/sign-in?returnTo=<the page>`. If the session itself cannot be
  read the layout shows the error with its reference inside the frame.
- Skip link to `#main`, one `main`, navigation landmarks "Duna Player" (rail)
  and "Main" (phone bar); pages Cross in (`PageTransition`), cards Rise; under
  reduced motion both are a short fade.

## Acting for a junior

A guardian chooses a junior in the person menu (or "Act for …" in the
palette). `switchActingFor` stores the junior's person id in the httpOnly
`duna-acting-for` cookie; every request re-reads the guardian's own links
(`player.households.mine` guardianship links and `player.settings` household)
and ignores an id that is not one of their juniors, so the cookie never grants
anything. The API still authorises every read and write as the guardian.
While acting, a band on every screen says "You're acting for Remy Lewis" with
"Back to my account", the top bar says "Remy's account", and Home shows
Remy's plans only. Pages whose reads are the signed-in person's own (Health,
Messages, Film, My picks, live scoring) say so instead of showing the junior's. In demo mode only the `parent` persona has a household.

## Every page is in the shell (WEB-LAST, 1 December 2026)

The `(legacy)` route group, its layout and its five sheets are deleted. Every
`/app/**` page lives in `app/(next)/(app)/app/` with `rebuilt: true` in
`lib/app-routes.ts`. A new page: add its route-table entry, read the person
with `getAppSession()` (server) or `useAppShell()` (client), respect
`session.actingFor` and `session.junior`, put its styles in one token-only
sheet beside its components (own prefix, `@layer app`), and give it
`loading.tsx`.

## Home

Greeting and where (date · active club), then Next up (the next future
booking or club session, its state, countdown, the group-session words from
the shared participation copy table, and one `ConditionsLine`: "No weather for
this location" when the event has no forecast), the four actions (Find a game,
Book a court, Find a coach, Add a score), Your game (`RatingRing` and the last
five), Who is Duna for (until onboarding is complete), Needs you, Your
household (a guardian's juniors and each one's next thing), This week, Your
clubs (`MembershipCard` / `WalletStack`, linking to the wallet) and Ask Duna.

Data: `player.dashboard`, `player.settings`, `player.catalogSessionBookings`
(with dependents), `player.paymentSchedules`, `player.organizationWallets`,
`messaging.inbox` (unread), `player.organizationAccess`,
`player.households.mine`. No new API.

**Needs API**: waivers due across clubs (today `waiverRequirements` needs an
organisation and an offering); the full participation copy on
`catalogSessionBookings` (it carries the state, not the session's rule, so the
"confirms Thu 6 PM if 2 more join" line is not shown); an occurrence id on
those bookings (to ask `participation.quote`); a junior's Duna Rating and
sessions readable by their guardian; sunrise / sunset for a booking's place on
the web; a demo junior booking fixture.

## Test-only switch (demo mode)

With no sign-in, demo mode, `DUNA_DEMO_PERSONAS=enabled` and never on a
production deployment: `duna-demo-player=first-day` shows Home for a player
with nothing booked, played or joined yet, and `duna-demo-wallet=0|1|5|12`
gives the Wallet that many example club cards (fictional clubs, a sample pass
labelled as one; `tests/e2e/player-wallet.spec.ts`).

Specs: `tests/e2e/player-web-shell.spec.ts`; persona steps PL-1.1, PA-7.1,
PA-7.2, VI-3.2, VI-4.2; unit tests `lib/app-routes.test.ts`,
`components/app-shell/home/home-model.test.ts`.

## Play, results, profile and settings (P-WEB-1)

Pages in `app/(next)/(app)/app/` (`play`, `pickup/new`, `pickup/[slug]/edit`,
`matches`, `matches/[id]`, `score`, `profile`, `settings`, `onboarding`,
`booking-invite/[inviteToken]`, `team/claim/[token]`); components, models and
the sheet (`player.css`, `pp-*`) in `components/player/`.

- **Play**: `agenda-model.ts` builds the agenda from the dashboard's bookings
  and the catalog session bookings: the day where it happens (with "(9:00 PM
  your time)"), the group state in the shared participation words, the price
  line, the free-cancellation line from `cancellable` / `refundIfCancelledNow`
  / `refundableUntil` / `lateCancelCharge` (`cancellationDeadline` for
  registrations), and the actions the procedures allow (`cancelCatalogSessionBooking`,
  `cancelBooking`, `leavePickup`, `participation.joinWaitlist`,
  `participation.createInvite`, `cancelPickup`). Acting for a junior shows the
  junior's plans; the guardian acts.
- **Results**: `result-copy.ts` holds the result words of the Player app and
  `/add-score`; `result-copy.test.ts` imports both and fails on any drift
  (Needs core: move them to a shared package). `/app/score` saves through
  `recordCompletedMatch` with Duna players or people added by name and lands
  on the result. `?match=` goes to live point-by-point scoring at
  `/app/score/live` (below).
- **Profile and settings**: privacy in sentences (`privacy-model.ts`) with the
  public preview; the consent text shown is the text recorded.
- **Demo switches** (demo mode, `DUNA_DEMO_PERSONAS=enabled`, never on
  production; `components/player/demo.ts`): `duna-demo-plans=<scope>` (sample
  plans dated from today), `duna-demo-side=opponent` (see a demo result as the
  other side). Specs: `tests/e2e/player-plans-results.spec.ts`; persona steps
  PL-3.1, PL-4.1 to PL-4.4, PA-1.1, PA-5.1.

## The last pages (WEB-LAST)

| Address                                  | Components and sheet                                   | Notes                                                                                                                                              |
| ---------------------------------------- | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/app/checkout/[slug]`                   | `components/checkout/checkout-panel.tsx`, `ck-*`       | Same steps, lines and agreements; `priceConsumerOrder` computes the lines, the server starts and confirms payment                                  |
| `/app/score/live`                        | `components/live/casual-start.tsx`, `casual-score.tsx` | A match outside an event, on the event score sheet's parts; `?watch=` goes to `/app/score`; an event's match goes to its own sheet                 |
| `/app/health`                            | `components/player/health/`, `hl-*`                    | Mirrors the Player app: "How ready am I today?", the drivers, the check-in on the page, "Who can see this". Same reads; no health value in any log |
| `/app/messages`, `/app/messages/connect` | `components/player/messages/`, `ms-*`                  | Inbox and thread (two panes from 1,024 px); every form also works without script                                                                   |
| `/app/video`, `/app/video/[videoId]`     | `components/player/video/`, `vd-*`                     | The film library and one recording with its report                                                                                                 |
| `/app/wallet/predictions`                | `components/player/picks/`, `pk-*`                     | "My picks": free-play credits only, with the Player app's "for fun, no cash value" sentence; adults only                                           |

Outside the app shell, in the site shell (`app/(next)/(site)`): the signed-out
event cart `/checkout/[slug]`, the club catalog checkout
`/clubs/[slug]/products/[productSlug]/checkout` (`components/checkout/`), the
link landings `/join/{guardian,match,organization,team}/[token]`
(`components/join/`, `jn-*`: a Night court surface with the facts in glass,
the action on white; an unknown, expired, cancelled, used or wrong-account
link each says so), `/waivers/complete` (`components/waiver/`, `wv-*`) and the
Duna Vision remote `/vision/remote/[token]` (`components/vision/`, `vr-*`).
The `/sign-in/start` and `/sign-up/start` handlers sit under `(auth)`.
