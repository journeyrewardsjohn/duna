--------------------------- MODULE CheckoutBundle ---------------------------
(***************************************************************************)
(* A purchase bought together with the membership it requires (native      *)
(* checkout only).  Two orders: M (the membership) and P (the held         *)
(* purchase).  P is paid by a card authorisation captured later, or by     *)
(* club credits debited at the start.                                      *)
(*                                                                         *)
(* Code modelled: packages/api/src/catalog-checkout.ts                     *)
(*   startMembershipBundleCheckout, settleMembershipFollowOnOrders,        *)
(*   releaseMembershipFollowOnOrders, releaseHeldCatalogOrder;             *)
(* packages/api/src/native-checkout.ts                                     *)
(*   cancelUnpaidCheckout, endUnpaidOrder, expireAbandonedCheckouts;       *)
(* packages/api/src/workflows.ts                                           *)
(*   projectSucceededOrderPayment, projectSubscriptionOrderPaid,           *)
(*   releaseUnpaidOrder.                                                   *)
(*                                                                         *)
(* Webhooks are not queued messages here: the processor's truth (mPay,     *)
(* pPay) persists, and the projecting actions may fire at any later time,  *)
(* any number of times.  That covers late, duplicated and reordered        *)
(* delivery, the direct read by the client, and the sweep's own read.      *)
(* Every multi-step handler is split into its steps, so a crash between    *)
(* any two steps is simply the next step not (yet) happening.              *)
(***************************************************************************)
EXTENDS Naturals

CONSTANTS
  Method,                     \* "card" or "credit": how P is paid
  FixSweepDefersToMembership, \* the sweep never ends a held purchase by itself
  FixReleaseResumable         \* a half-done credit release can be finished later

VARIABLES
  mOrd,      \* membership order: none, pending, paid, cancelled, refunded
  pOrd,      \* held purchase order: none, pending, paid, cancelled, refunded
  mPay,      \* processor truth for M: none, open, succeeded, canceled
  pPay,      \* processor truth for P: none, open, authorized, captured, canceled
  hold,      \* fulfilment keys: no, held, settled, released
  wallet,    \* credits the buyer can still spend
  locked,    \* credits debited into P
  place,     \* P's place on the session: free, claimed
  expired,   \* the 30 minute checkout hold has run out
  auth,      \* the buyer confirmed the first sheet at some point
  threw      \* settle has thrown at least once (the membership's job failed)

vars == <<mOrd, pOrd, mPay, pPay, hold, wallet, locked, place, expired, auth, threw>>

TypeOK ==
  /\ mOrd \in {"none", "pending", "paid", "cancelled", "refunded"}
  /\ pOrd \in {"none", "pending", "paid", "cancelled", "refunded"}
  /\ mPay \in {"none", "open", "succeeded", "canceled"}
  /\ pPay \in {"none", "open", "authorized", "captured", "canceled"}
  /\ hold \in {"no", "held", "settled", "released"}
  /\ wallet \in 0..1 /\ locked \in 0..1
  /\ place \in {"free", "claimed"}
  /\ expired \in BOOLEAN /\ auth \in BOOLEAN /\ threw \in BOOLEAN

Init ==
  /\ mOrd = "none" /\ pOrd = "none" /\ mPay = "none" /\ pPay = "none"
  /\ hold = "no" /\ wallet = 1 /\ locked = 0 /\ place = "free"
  /\ expired = FALSE /\ auth = FALSE /\ threw = FALSE

(* startMembershipBundleCheckout: the purchase first, then the membership. *)
Start ==
  /\ mOrd = "none"
  /\ mOrd' = "pending" /\ mPay' = "open" /\ hold' = "held" /\ place' = "claimed"
  /\ IF Method = "card"
       THEN pOrd' = "pending" /\ pPay' = "open" /\ UNCHANGED <<wallet, locked>>
       ELSE wallet >= 1 /\ pOrd' = "paid" /\ pPay' = "none"
            /\ wallet' = wallet - 1 /\ locked' = 1
  /\ UNCHANGED <<expired, auth, threw>>

(* The buyer confirms the first sheet: an authorisation, not a charge. *)
AuthorizeP ==
  /\ pOrd = "pending" /\ pPay = "open" /\ mOrd = "pending"
  /\ pPay' = "authorized" /\ auth' = TRUE
  /\ UNCHANGED <<mOrd, pOrd, mPay, hold, wallet, locked, place, expired, threw>>

(* The buyer pays the membership sheet (the client shows it second). *)
PayM ==
  /\ mPay = "open" /\ (Method = "credit" \/ auth)
  /\ mPay' = "succeeded"
  /\ UNCHANGED <<mOrd, pOrd, pPay, hold, wallet, locked, place, expired, auth, threw>>

(* The membership payment is projected: webhook, direct read or sweep.    *)
(* projectSubscriptionOrderPaid has no "still pending" condition.         *)
ProjectM ==
  /\ mPay = "succeeded" /\ mOrd \in {"pending", "cancelled"}
  /\ mOrd' = "paid"
  /\ UNCHANGED <<pOrd, mPay, pPay, hold, wallet, locked, place, expired, auth, threw>>

(* settleMembershipFollowOnOrders *)
Settle ==
  /\ mOrd = "paid" /\ hold = "held"
  /\ IF Method = "card" /\ pOrd = "pending"
       THEN IF pPay = "authorized"
              THEN pPay' = "captured" /\ hold' = "settled" /\ UNCHANGED threw
              ELSE threw' = TRUE /\ UNCHANGED <<pPay, hold>> \* capture throws
       ELSE hold' = "settled" /\ UNCHANGED <<pPay, threw>>
  /\ UNCHANGED <<mOrd, pOrd, mPay, wallet, locked, place, expired, auth>>

(* P's own payment_intent.succeeded after the capture. *)
ProjectP ==
  /\ pPay = "captured" /\ pOrd = "pending"
  /\ pOrd' = "paid"
  /\ UNCHANGED <<mOrd, mPay, pPay, hold, wallet, locked, place, expired, auth, threw>>

Expire ==
  /\ mOrd # "none" /\ ~expired
  /\ expired' = TRUE
  /\ UNCHANGED <<mOrd, pOrd, mPay, pPay, hold, wallet, locked, place, auth, threw>>

(* expireAbandonedCheckouts on P itself: a held card purchase carries its  *)
(* own payment reference, so it takes the ordinary branch: endUnpaidOrder  *)
(* voids the authorisation, then releaseUnpaidOrder cancels the order.     *)
(* Nothing in that branch looks at the membership order.                   *)
SweepVoidP ==
  /\ ~FixSweepDefersToMembership
  /\ expired /\ Method = "card" /\ pOrd = "pending" /\ pPay \in {"open", "authorized"}
  /\ pPay' = "canceled"
  /\ UNCHANGED <<mOrd, pOrd, mPay, hold, wallet, locked, place, expired, auth, threw>>

SweepReleaseP ==
  /\ ~FixSweepDefersToMembership
  /\ expired /\ pOrd = "pending" /\ pPay = "canceled"
  /\ pOrd' = "cancelled" /\ place' = "free"   \* neither follow-on key is set
  /\ UNCHANGED <<mOrd, mPay, pPay, hold, wallet, locked, expired, auth, threw>>

(* The buyer closes a sheet, or the sweep reaches M: the processor is      *)
(* asked first; a payment that succeeded cannot be voided.                 *)
VoidM ==
  /\ mOrd = "pending" /\ mPay = "open"
  /\ mPay' = "canceled"
  /\ UNCHANGED <<mOrd, pOrd, pPay, hold, wallet, locked, place, expired, auth, threw>>

ReleaseM ==
  /\ mOrd = "pending" /\ mPay = "canceled"
  /\ mOrd' = "cancelled"
  /\ UNCHANGED <<pOrd, mPay, pPay, hold, wallet, locked, place, expired, auth, threw>>

(* releaseHeldCatalogOrder, card: void, then one batch. *)
ReleaseHeldVoid ==
  /\ hold = "held" /\ mOrd = "cancelled" /\ Method = "card"
  /\ pOrd = "pending" /\ pPay \in {"open", "authorized"}
  /\ pPay' = "canceled"
  /\ UNCHANGED <<mOrd, pOrd, mPay, hold, wallet, locked, place, expired, auth, threw>>

ReleaseHeldFinish ==
  /\ hold = "held" /\ mOrd = "cancelled" /\ Method = "card"
  /\ pOrd = "pending" /\ pPay = "canceled"
  /\ pOrd' = "cancelled" /\ hold' = "released" /\ place' = "free"
  /\ UNCHANGED <<mOrd, mPay, pPay, wallet, locked, expired, auth, threw>>

(* releaseHeldCatalogOrder, credits: refundOrganizationOrder returns the   *)
(* credits and marks the order refunded; a later batch writes the key.     *)
ReleaseCreditsRefund ==
  /\ hold = "held" /\ mOrd = "cancelled" /\ Method = "credit" /\ pOrd = "paid"
  /\ pOrd' = "refunded" /\ wallet' = wallet + locked /\ locked' = 0
  /\ place' = "free"
  /\ UNCHANGED <<mOrd, mPay, pPay, hold, expired, auth, threw>>

(* The batch after the refund.  As built it only runs in the same call:    *)
(* a later call returns early because the order is no longer "paid".       *)
ReleaseCreditsKey ==
  /\ hold = "held" /\ mOrd = "cancelled" /\ Method = "credit" /\ pOrd = "refunded"
  /\ hold' = "released"
  /\ UNCHANGED <<mOrd, pOrd, mPay, pPay, wallet, locked, place, expired, auth, threw>>

(* Staff refund the membership by hand (never automatic).  Bound: only    *)
(* once the hold has resolved; a refund in the moment between projection  *)
(* and settle is not explored (nothing in code links the two orders).     *)
RefundM ==
  /\ mOrd = "paid" /\ hold # "held"
  /\ mOrd' = "refunded"
  /\ UNCHANGED <<pOrd, mPay, pPay, hold, wallet, locked, place, expired, auth, threw>>

Next ==
  \/ Start \/ AuthorizeP \/ PayM \/ ProjectM \/ Settle \/ ProjectP \/ Expire
  \/ SweepVoidP \/ SweepReleaseP \/ VoidM \/ ReleaseM
  \/ ReleaseHeldVoid \/ ReleaseHeldFinish
  \/ ReleaseCreditsRefund \/ ReleaseCreditsKey \/ RefundM

(* Fairness: every system action eventually runs when it stays possible.  *)
(* The buyer's and staff's actions are never forced.  The credit key is   *)
(* only guaranteed when the release is resumable.                         *)
Fairness ==
  /\ WF_vars(ProjectM) /\ WF_vars(Settle) /\ WF_vars(ProjectP) /\ WF_vars(Expire)
  /\ WF_vars(SweepVoidP) /\ WF_vars(SweepReleaseP)
  /\ WF_vars(mOrd = "pending" /\ expired /\ VoidM) /\ WF_vars(ReleaseM)
  /\ WF_vars(ReleaseHeldVoid) /\ WF_vars(ReleaseHeldFinish)
  /\ WF_vars(ReleaseCreditsRefund)
  /\ (FixReleaseResumable => WF_vars(ReleaseCreditsKey))

Spec == Init /\ [][Next]_vars /\ Fairness

--------------------------------------------------------------------------
(* Safety *)

CreditsConserved == wallet + locked = 1

(* The buyer ends with both or neither: never a paid membership whose     *)
(* purchase was let go.                                                   *)
BothOrNeither == ~(mOrd = "paid" /\ pOrd \in {"cancelled", "refunded"})

HoldNeverReleasedOncePaid == ~(mOrd = "paid" /\ hold = "released")

PaidPurchaseKeepsItsPlace == (pOrd = "paid") => (place = "claimed")

NoCaptureForAnEndedOrder == ~(pPay = "captured" /\ pOrd = "cancelled")

SettledMeansAlive == (hold = "settled") => (pOrd \in {"pending", "paid"})

(* Liveness *)

(* Every held purchase is eventually completed or released. *)
HeldResolves == (hold = "held") ~> (hold # "held")

(* A paid membership eventually delivers the purchase, unless staff refund it. *)
PaidMembershipDelivers == (mOrd = "paid") ~> (pOrd = "paid" \/ mOrd = "refunded")

=============================================================================
