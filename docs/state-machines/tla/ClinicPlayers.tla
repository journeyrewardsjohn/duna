---------------------------- MODULE ClinicPlayers ----------------------------
(***************************************************************************)
(* Families booking one clinic session: a booking holds several places,    *)
(* names who each is for, and registers the linked people as players.      *)
(*                                                                         *)
(* Code modelled: packages/api/src/catalog-checkout.ts startCatalogCheckout *)
(* (names and guardian checks, unlocked duplicate check, insert with       *)
(* placeClaimPending); services/attendees/index.ts resolveAttendees,       *)
(* bookingPlayerIds; services/participation/engine.ts                      *)
(* assertNotAlreadyBooked, claimOccurrencePlace (row lock);                *)
(* cancelCatalogSessionBooking and the release of unpaid orders.           *)
(*                                                                         *)
(* A booking is one row whatever its size: it is paid, cancelled and       *)
(* refunded whole, so the money states of CheckoutHosted are unchanged.    *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS
  Buyers, People, Capacity,
  Self,              \* Self[b]: the buyer's own profile
  Children,          \* Children[b]: people the buyer is a verified guardian of
  MaxPlaces,
  Required,          \* the names setting is "required"
  CheckUnderLock,    \* claimOccurrencePlace compares players under the row lock
  CheckGuardian,     \* a linked person must be the buyer or their child
  OneFilingPerson    \* the 0118 index: one active booking per filed person

VARIABLES
  st,       \* st[b]: none, checked, inserted, claimed, paid, cancelled, refunded
  who,      \* who[b]: the linked players on the booking
  guests,   \* guests[b]: places with a typed name only
  blank     \* blank[b]: places with no name at all

vars == <<st, who, guests, blank>>
Active == {"inserted", "claimed", "paid"}
Placed == {"claimed", "paid"}
Size(b) == Cardinality(who[b]) + guests[b] + blank[b]

RECURSIVE Sum(_)
Sum(S) == IF S = {} THEN 0
          ELSE LET b == CHOOSE x \in S : TRUE IN Size(b) + Sum(S \ {b})
Taken == Sum({b \in Buyers : st[b] \in Placed})

(* The person the booking is filed under: the buyer when they play or when *)
(* nobody linked does, otherwise one of the children.                      *)
Filed(b) == IF who[b] = {} \/ Self[b] \in who[b] THEN Self[b]
            ELSE CHOOSE p \in who[b] : TRUE
(* bookingPlayerIds: with a place unnamed, the filed person plays too.     *)
Players(b) == IF blank[b] = 0 THEN who[b] ELSE who[b] \cup {Filed(b)}

Init == /\ st = [b \in Buyers |-> "none"]
        /\ who = [b \in Buyers |-> {}]
        /\ guests = [b \in Buyers |-> 0]
        /\ blank = [b \in Buyers |-> 0]

(* The names are settled and the unlocked checks run; nothing is written.  *)
Check(b) ==
  /\ st[b] \in {"none", "cancelled", "refunded"}
  /\ \E S \in SUBSET People, g \in 0..MaxPlaces, n \in 0..MaxPlaces :
       /\ Cardinality(S) + g + n \in 1..MaxPlaces
       /\ CheckGuardian => S \subseteq ({Self[b]} \cup Children[b])
       /\ Required => n = 0
       /\ \A o \in Buyers \ {b} : st[o] \in Active => S \cap who[o] = {}
       /\ who' = [who EXCEPT ![b] = S]
       /\ guests' = [guests EXCEPT ![b] = g]
       /\ blank' = [blank EXCEPT ![b] = n]
       /\ Taken + Cardinality(S) + g + n <= Capacity
  /\ st' = [st EXCEPT ![b] = "checked"]

(* The insert, with the partial unique index on the filed person.          *)
Insert(b) ==
  /\ st[b] = "checked"
  /\ LET clash == \E o \in Buyers \ {b} : st[o] \in Active /\ Filed(o) = Filed(b)
     IN st' = [st EXCEPT ![b] =
                 IF OneFilingPerson /\ clash THEN "cancelled" ELSE "inserted"]
  /\ UNCHANGED <<who, guests, blank>>

(* claimOccurrencePlace, under the session's row lock.                     *)
Claim(b) ==
  /\ st[b] = "inserted"
  /\ LET twice == \E o \in Buyers \ {b} :
                    st[o] \in Placed /\ Players(o) \cap Players(b) # {}
     IN st' = [st EXCEPT ![b] =
                 IF (CheckUnderLock /\ twice) \/ Taken + Size(b) > Capacity
                 THEN "cancelled" ELSE "claimed"]
  /\ UNCHANGED <<who, guests, blank>>

Pay(b) == /\ st[b] = "claimed"
          /\ st' = [st EXCEPT ![b] = "paid"]
          /\ UNCHANGED <<who, guests, blank>>
(* The hold runs out, or the checkout fails.                               *)
Lapse(b) == /\ st[b] \in {"inserted", "claimed"}
            /\ st' = [st EXCEPT ![b] = "cancelled"]
            /\ UNCHANGED <<who, guests, blank>>
(* The buyer cancels: every place goes back together.                      *)
Cancel(b) == /\ st[b] = "paid"
             /\ st' = [st EXCEPT ![b] = "refunded"]
             /\ UNCHANGED <<who, guests, blank>>

Next == \E b \in Buyers :
          Check(b) \/ Insert(b) \/ Claim(b) \/ Pay(b) \/ Lapse(b) \/ Cancel(b)
Spec == Init /\ [][Next]_vars

----------------------------------------------------------------------------
NeverOverfull == Taken <= Capacity
NobodyTwice ==
  \A a, b \in Buyers :
    (a # b /\ st[a] \in Placed /\ st[b] \in Placed)
      => Players(a) \cap Players(b) = {}
OnlyOwnFamily ==
  \A b \in Buyers : st[b] \in Active => who[b] \subseteq ({Self[b]} \cup Children[b])
EveryPlaceNamed ==
  Required => \A b \in Buyers : st[b] \in Active => blank[b] = 0

(* Witnesses: these must be violated, so the good outcomes are reachable.  *)
WitnessFamily ==
  ~(\E b \in Buyers : st[b] = "paid" /\ Self[b] \in who[b] /\ who[b] \cap Children[b] # {})
WitnessOtherParentAfterCancel ==
  ~(\E a, b \in Buyers, p \in People :
      a # b /\ st[a] = "refunded" /\ st[b] = "paid" /\ p \in who[a] \cap who[b])
=============================================================================
