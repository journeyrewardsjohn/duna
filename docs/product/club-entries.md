# A club enters its teams in a tournament

Where: `/events/<event>/enter-club` ("Entering a club's teams?" on the event page), then `/club-entries/<entry>`; for the host, "Entered by clubs" on the event's entries page in HQ.

Why (owner, 24 December 2026): in indoor juniors the club director enters several teams, pays once and hands in rosters. It has to work the same for a club that isn't on Duna yet.

## Entering

1. The director adds teams, picks a division for each and sees the total. A club already on Duna taps its own teams; a new one types names and the club's name and website.
2. They sign in and pay once for all teams. The club comes after the payment, so nothing stands between a director and their places.
3. Then four short steps, one open at a time: the free club, its look, coaches and teams (from its website; the director can add players while Duna reads), rosters, invitations.

## Rules

- **All the places or none.** Places are counted and held under a lock on the event, for 35 minutes; the payment page closes after 30.
- The total is worked out again when paying. If it changed, the entry is refused and the new total shown; nothing is charged.
- One order pays for every team. Each team has its own registration, marked `entered_by_club`; the entry has no state of its own.
- The director is the buyer, not a player. A team without a roster shows as entered with its roster to come.
- A roster is a copy of the team on the day it was handed in. It can be sent again until play starts. Nobody plays for two teams of one division.
- Players on a handed-in roster, and their guardians once linked, see the tournament among their own bookings.
- An unpaid entry can be cancelled by the director. **A paid team is withdrawn by the host**, with a reason: that team's share goes back to the card and the first team waiting moves up.
- If the news of a payment arrives after the hold ran out and the places are gone, the teams wait on the waitlist. They are paid, the host sees them, and can make the field bigger or refund.
- Divisions for members only are not open to clubs.
- Entering teams asks for Duna's Terms of Service, on their own box, in the version shown (`packages/core/src/legal-documents.ts`); setting up a club asks for the Duna HQ Terms. Both are kept in `legal_acceptances`. Optional email from Duna is a separate box, never ticked beforehand and never needed; only a yes is kept, with the sentence shown (`consents`). Texts are not offered here: they need a mobile number and their own box.
- A club that is on Duna but whose director isn't one of its people looks new to that director, who may create a second one. Joining the existing club is by invitation from its owner.

## Code

`packages/api/src/services/club-entries` (`checkout.ts`, `roster.ts`, `withdraw.ts`, `club.ts`, `look.ts`), contracts `club-entries.ts`, web `apps/web/components/club-entry`, HQ `apps/hq/components/events/event-clubs.tsx`. Model: `docs/state-machines/tla/ClubEntry.tla`.
