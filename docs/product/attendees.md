# Names and players on a booking

How Duna knows who each place is for, in plain words for the owner and for
support. Dated 23 December 2026. The owner's rule: Duna must be able to require
names on a registration or not, and a clinic registers players the way a match
does, parents included.

## The setting

Every offering (except a plan, which belongs to its buyer) and every event
ticket type has one setting for names at checkout:

- **Required:** nobody can pay until every place is named.
- **Optional:** checkout asks, and names can be left out.
- **Don't ask:** checkout only asks how many.

| What is sold                                   | New ones start as | Saved before the setting |
| ---------------------------------------------- | ----------------- | ------------------------ |
| Sessions on set dates (clinic, group, program) | Required          | Optional                 |
| Passes, products, lessons from availability    | Don't ask         | Don't ask                |
| Event tickets                                  | Don't ask         | Don't ask                |

Nothing that could be bought before starts refusing: an existing clinic only
insists once the club chooses Required in HQ (Offerings, the offering, Settings,
"Player names at checkout"). For tickets it is in the event studio, on each
ticket.

## Players on a clinic

One order, one payment, up to the places left. For each place the buyer picks
themselves, picks a child on their account, or types a name.

- **A person with a Duna profile is registered as a player.** The session is on
  their schedule, they join the club's people, coaches see them on the roster,
  they can check in, and they get the session's messages through the usual
  guardian rules.
- **A typed name is a guest.** It is on the roster and nowhere else.
- **Only the buyer and children they are the verified guardian of, with spending
  approval, can be picked.** Anyone else is a typed name. This is the same rule
  as for paying into a child's wallet.
- **Nobody is booked twice.** If the other parent already booked the child, the
  second order is refused by name before it is paid.
- **The booking is filed under the buyer when they play,** otherwise under the
  first child. Membership access, member prices and included bookings follow
  that person.
- **An included booking is one place.** With more than one on an order, every
  place is paid; book the member alone first to use it.

The buyer sees and cancels the whole booking. Another guardian sees only their
own child on it, and can cancel only when every place is their own child.

Deleting an account or merging two people carries the names with them: a deleted
person's name is removed, and a merge that would put one person on two places of
a booking is stopped.

## For a club's own website

`player.startCatalogCheckout` takes `attendees`: one entry per place, either
`{ "personId": "…" }` (the signed-in buyer, or a `dependent` from
`player.siteProfile` that is verified) or `{ "name": "…" }`. The item's
`configuration.attendeeNames` says whether they are needed (`required`,
`optional`, `off`). One order still holds one option, so two kinds of pass are
two orders.

## Not built yet

- Checking in, or cancelling, one player of a family booking on its own.
- Several players on one order for the older clinics that are event sessions
  (`/app/checkout`). Their orders hold one registration each.

Code: `packages/core/src/attendee-names.ts`,
`packages/api/src/services/attendees`, table `catalog_booking_attendees`. The
races are model-checked in `docs/state-machines/tla/ClinicPlayers.tla`.
