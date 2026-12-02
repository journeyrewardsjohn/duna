------------------------------- MODULE Session -------------------------------
(***************************************************************************)
(* One group session: capacity, the waitlist with held offers, payment,    *)
(* and the minimum-players decision at the cutoff.                         *)
(*                                                                         *)
(* Code modelled: packages/api/src/catalog-checkout.ts startCatalogCheckout *)
(* (unlocked pre-check, insert with placeClaimPending);                    *)
(* services/participation/engine.ts claimOccurrencePlace (row lock);       *)
(* services/participation/waitlist.ts offerOpenPlaces, expireWaitlistOffers,*)
(* joinParticipationWaitlist, acceptWaitlistOnBooking;                     *)
(* catalog-participation.ts evaluateCatalogSessionParticipation,           *)
(* refundCancelledOccurrenceBookings, processDueCatalogParticipation.      *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS
  Users, Capacity, Minimum,
  Runners,             \* concurrent runs of offerOpenPlaces (the cron, a leave)
  FixOfferLocked,      \* an offer is written only under the occurrence lock, after a re-count
  FixDecisionLocked    \* the decision counts the bookings under the same lock it decides in

VARIABLES
  bk,        \* bk[u]: none, inserted (place claim pending), claimed, paid, cancelled, refunded
  wl,        \* wl[u]: none, waiting, offered, accepted, expired
  snap,      \* snap[r]: open places a run of offerOpenPlaces read, or 99 when not running
  due,       \* the decision time has passed
  head,      \* the head-count the decision read, or 99 before it reads
  outcome,   \* null, met, cancel
  occ,       \* occurrence mirror: scheduled, cancelled
  wrong      \* the session was cancelled although the minimum had been met

vars == <<bk, wl, snap, due, head, outcome, occ, wrong>>
Idle == 99

Taken == Cardinality({u \in Users : bk[u] \in {"claimed", "paid"}})
Pending == Cardinality({u \in Users : bk[u] = "inserted"})
Offered == {u \in Users : wl[u] = "offered"}
Paid == Cardinality({u \in Users : bk[u] = "paid"})

Init ==
  /\ bk = [u \in Users |-> "none"] /\ wl = [u \in Users |-> "none"]
  /\ snap = [r \in Runners |-> Idle]
  /\ due = FALSE /\ head = Idle /\ outcome = "null" /\ occ = "scheduled" /\ wrong = FALSE

(* startCatalogCheckout steps 1 to 3: the pre-check takes no lock and does *)
(* not count waitlist holds.                                               *)
Begin(u) ==
  /\ bk[u] = "none" /\ occ = "scheduled"
  /\ Taken + Pending < Capacity
  /\ bk' = [bk EXCEPT ![u] = "inserted"]
  /\ UNCHANGED <<wl, snap, due, head, outcome, occ, wrong>>

(* claimOccurrencePlace: under the row lock; other people's offers count. *)
Claim(u) ==
  /\ bk[u] = "inserted"
  /\ LET heldForOthers == Cardinality(Offered \ {u})
     IN bk' = [bk EXCEPT ![u] =
                 IF Taken + heldForOthers + 1 <= Capacity THEN "claimed" ELSE "cancelled"]
  /\ UNCHANGED <<wl, snap, due, head, outcome, occ, wrong>>

Pay(u) ==
  /\ bk[u] = "claimed"
  /\ bk' = [bk EXCEPT ![u] = "paid"]
  /\ wl' = [wl EXCEPT ![u] = IF wl[u] = "offered" THEN "accepted" ELSE wl[u]]
  /\ UNCHANGED <<snap, due, head, outcome, occ, wrong>>

(* The checkout hold runs out unpaid. *)
PayLapses(u) ==
  /\ bk[u] = "claimed"
  /\ bk' = [bk EXCEPT ![u] = "cancelled"]
  /\ UNCHANGED <<wl, snap, due, head, outcome, occ, wrong>>

(* A booked person cancels before the decision. *)
Leave(u) ==
  /\ bk[u] = "paid" /\ outcome = "null"
  /\ bk' = [bk EXCEPT ![u] = "refunded"]
  /\ UNCHANGED <<wl, snap, due, head, outcome, occ, wrong>>

Join(u) ==
  /\ bk[u] = "none" /\ wl[u] = "none" /\ occ = "scheduled"
  /\ Taken + Cardinality(Offered) >= Capacity
  /\ wl' = [wl EXCEPT ![u] = "waiting"]
  /\ UNCHANGED <<bk, snap, due, head, outcome, occ, wrong>>

Open == Capacity - Taken - Cardinality(Offered)

(* offerOpenPlaces: read the open count ... *)
OfferRead(r) ==
  /\ snap[r] = Idle /\ occ = "scheduled" /\ Taken + Cardinality(Offered) < Capacity
  /\ \E u \in Users : wl[u] = "waiting"
  /\ snap' = [snap EXCEPT ![r] = Open]
  /\ UNCHANGED <<bk, wl, due, head, outcome, occ, wrong>>

(* ... then offer; each update is conditional only on its own row. *)
OfferWrite(r, u) ==
  /\ snap[r] # Idle /\ snap[r] > 0 /\ wl[u] = "waiting"
  /\ (FixOfferLocked => Taken + Cardinality(Offered) < Capacity)
  /\ wl' = [wl EXCEPT ![u] = "offered"]
  /\ snap' = [snap EXCEPT ![r] = snap[r] - 1]
  /\ UNCHANGED <<bk, due, head, outcome, occ, wrong>>

OfferEnd(r) ==
  /\ snap[r] # Idle
  /\ snap' = [snap EXCEPT ![r] = Idle]
  /\ UNCHANGED <<bk, wl, due, head, outcome, occ, wrong>>

(* expireWaitlistOffers: the two hour hold passes. *)
OfferExpires(u) ==
  /\ wl[u] = "offered" /\ bk[u] \notin {"claimed", "paid"}
  /\ wl' = [wl EXCEPT ![u] = "expired"]
  /\ UNCHANGED <<bk, snap, due, head, outcome, occ, wrong>>

Due ==
  /\ ~due /\ due' = TRUE
  /\ UNCHANGED <<bk, wl, snap, head, outcome, occ, wrong>>

(* evaluateCatalogSessionParticipation step 3: a plain read of the head-count. *)
DecisionRead ==
  /\ due /\ outcome = "null" /\ head = Idle
  /\ head' = Paid
  /\ UNCHANGED <<bk, wl, snap, due, outcome, occ, wrong>>

(* step 5: the conditional update that claims the outcome. *)
DecisionClaimStep ==
  /\ head # Idle /\ outcome = "null"
  /\ LET n == IF FixDecisionLocked THEN Paid ELSE head
     IN /\ outcome' = (IF n >= Minimum THEN "met" ELSE "cancel")
        /\ wrong' = (n < Minimum /\ Paid >= Minimum)
  /\ UNCHANGED <<bk, wl, snap, due, head, occ>>

(* step 6: the mirror on the occurrence, a second statement. *)
Mirror ==
  /\ outcome = "cancel" /\ occ = "scheduled"
  /\ occ' = "cancelled"
  /\ UNCHANGED <<bk, wl, snap, due, head, outcome, wrong>>

(* step 8 and the cron's re-run: every booking on a cancelled session is refunded. *)
RefundOne(u) ==
  /\ outcome = "cancel" /\ occ = "cancelled" /\ bk[u] \in {"inserted", "claimed", "paid"}
  /\ bk' = [bk EXCEPT ![u] = IF bk[u] = "paid" THEN "refunded" ELSE "cancelled"]
  /\ UNCHANGED <<wl, snap, due, head, outcome, occ, wrong>>

Next ==
  \/ Due \/ DecisionRead \/ DecisionClaimStep \/ Mirror
  \/ \E u \in Users :
       Begin(u) \/ Claim(u) \/ Pay(u) \/ PayLapses(u) \/ Leave(u) \/ Join(u)
       \/ OfferExpires(u) \/ RefundOne(u)
       \/ \E r \in Runners : OfferWrite(r, u)
  \/ \E r \in Runners : OfferRead(r) \/ OfferEnd(r)

Fairness ==
  /\ WF_vars(DecisionRead) /\ WF_vars(DecisionClaimStep) /\ WF_vars(Mirror)
  /\ \A u \in Users : WF_vars(RefundOne(u)) /\ WF_vars(Claim(u))

Spec == Init /\ [][Next]_vars /\ Fairness

--------------------------------------------------------------------------
TypeOK ==
  /\ \A u \in Users : bk[u] \in {"none", "inserted", "claimed", "paid", "cancelled", "refunded"}
  /\ \A u \in Users : wl[u] \in {"none", "waiting", "offered", "accepted", "expired"}
  /\ outcome \in {"null", "met", "cancel"}

(* Capacity is never exceeded. *)
CapacityHolds == Taken <= Capacity

(* Places taken plus places offered never exceed capacity, so every offer can be used. *)
OffersFit ==
  Taken + Cardinality({u \in Offered : bk[u] \notin {"claimed", "paid"}}) <= Capacity

(* A session is never cancelled for low numbers when the minimum was met at that moment. *)
NeverCancelledWithTheMinimum == ~wrong

(* After a cancellation every booking is eventually given back. *)
CancelledRefundsEveryone ==
  (outcome = "cancel") ~> (\A u \in Users : bk[u] \notin {"inserted", "claimed", "paid"})

=============================================================================
