--------------------------- MODULE CheckoutHosted ---------------------------
(***************************************************************************)
(* One order paid on the hosted payment page (or, with WithHold, a court   *)
(* booking whose hold can lapse before the payment lands).                 *)
(*                                                                         *)
(* Code modelled: packages/api/src/webhooks.ts processStripeWebhook;       *)
(* packages/api/src/workflows.ts processStripeWorkflow (the                *)
(* order.payment_failed / order.checkout_expired branch),                  *)
(* releaseUnpaidOrder, projectSucceededOrderPayment; SQL function          *)
(* duna_project_order_payment (order_not_payable,                          *)
(* court_booking_hold_expired); native-checkout.ts expireAbandonedCheckouts.*)
(*                                                                         *)
(* Each processor event is emitted once and delivered at any later time,   *)
(* in any order.  A repeat delivery is dropped by the unique provider      *)
(* event id, so it is not modelled.  A handler that throws is retried      *)
(* eight times and then marked failed: "dead".                             *)
(***************************************************************************)
EXTENDS Naturals

CONSTANTS
  WithHold,               \* the order holds a court whose hold can lapse
  FixDeclineKeepsOrder,   \* a decline on an open hosted page does not end the order
  FixGuardedEnding,       \* failed / expired webhooks only end a pending order
  FixRefundUnappliable,   \* money that cannot be applied is refunded automatically
  FixRetakeHold           \* a lapsed court hold is taken again when the court is still free

VARIABLES
  ord,       \* pending, paid, failed, cancelled
  page,      \* hosted page: open, completed, expired
  charged,   \* the processor took the money
  refunded,  \* the money went back
  evFail,    \* payment_intent.payment_failed: none, sent, done
  evOk,      \* payment_intent.succeeded: none, sent, done, dead
  evExp,     \* checkout.session.expired: none, sent, done
  holdLive,  \* the court hold is still live
  place,     \* held, confirmed, released
  wasPaid    \* history: the order has been paid at some point

vars == <<ord, page, charged, refunded, evFail, evOk, evExp, holdLive, place, wasPaid>>

TypeOK ==
  /\ ord \in {"pending", "paid", "failed", "cancelled"}
  /\ page \in {"open", "completed", "expired"}
  /\ charged \in BOOLEAN /\ refunded \in BOOLEAN /\ holdLive \in BOOLEAN
  /\ evFail \in {"none", "sent", "done"}
  /\ evOk \in {"none", "sent", "done", "dead"}
  /\ evExp \in {"none", "sent", "done"}
  /\ place \in {"held", "confirmed", "released"}
  /\ wasPaid \in BOOLEAN

Init ==
  /\ ord = "pending" /\ page = "open" /\ charged = FALSE /\ refunded = FALSE
  /\ evFail = "none" /\ evOk = "none" /\ evExp = "none"
  /\ holdLive = TRUE /\ place = "held" /\ wasPaid = FALSE

(* The buyer's first card is declined; the page stays open. *)
Decline ==
  /\ page = "open" /\ evFail = "none"
  /\ evFail' = "sent"
  /\ UNCHANGED <<ord, page, charged, refunded, evOk, evExp, holdLive, place, wasPaid>>

(* The buyer pays (first try, or another card after a decline). *)
Pay ==
  /\ page = "open"
  /\ page' = "completed" /\ charged' = TRUE /\ evOk' = "sent"
  /\ UNCHANGED <<ord, refunded, evFail, evExp, holdLive, place, wasPaid>>

(* The page times out, or the sweep expires it after asking the processor. *)
PageExpires ==
  /\ page = "open"
  /\ page' = "expired" /\ evExp' = "sent"
  /\ UNCHANGED <<ord, charged, refunded, evFail, evOk, holdLive, place, wasPaid>>

(* The court hold runs out (checkout expiry + 5 minutes). *)
HoldLapses ==
  /\ WithHold /\ holdLive /\ ord = "pending"
  /\ holdLive' = FALSE
  /\ UNCHANGED <<ord, page, charged, refunded, evFail, evOk, evExp, place, wasPaid>>

End(status) ==
  /\ ord' = status /\ place' = "released"

(* order.payment_failed: releaseUnpaidOrder without onlyIfPending. *)
DeliverFailed ==
  /\ evFail = "sent"
  /\ evFail' = "done"
  /\ IF FixDeclineKeepsOrder \/ (FixGuardedEnding /\ ord # "pending")
       THEN UNCHANGED <<ord, place>>
       ELSE End("failed")
  /\ UNCHANGED <<page, charged, refunded, evOk, evExp, holdLive, wasPaid>>

(* order.checkout_expired: the same function. *)
DeliverExpired ==
  /\ evExp = "sent"
  /\ evExp' = "done"
  /\ IF FixGuardedEnding /\ ord # "pending"
       THEN UNCHANGED <<ord, place>>
       ELSE End("cancelled")
  /\ UNCHANGED <<page, charged, refunded, evFail, evOk, holdLive, wasPaid>>

Payable == ord = "pending" /\ (~WithHold \/ holdLive)

(* payment_intent.succeeded, or the sweep / direct read of the same       *)
(* payment: duna_project_order_payment.                                   *)
DeliverSucceeded ==
  /\ evOk = "sent"
  /\ IF Payable
       THEN /\ ord' = "paid" /\ place' = "confirmed" /\ wasPaid' = TRUE
            /\ evOk' = "done" /\ UNCHANGED <<refunded, holdLive>>
       ELSE IF ord = "paid"
         THEN evOk' = "done" /\ UNCHANGED <<ord, place, wasPaid, refunded, holdLive>>
         ELSE \* order_not_payable or court_booking_hold_expired: nothing catches it
           IF FixRefundUnappliable
             THEN \/ \* the court is still free: the hold is taken again and the
                     \* payment applied (workflows.ts retakeLapsedCourtHold)
                     /\ FixRetakeHold /\ WithHold /\ ord = "pending" /\ ~holdLive
                     /\ holdLive' = TRUE /\ ord' = "paid" /\ place' = "confirmed"
                     /\ wasPaid' = TRUE /\ evOk' = "done" /\ UNCHANGED refunded
                  \/ \* the court is gone (or the order ended): refunded in full
                     /\ refunded' = TRUE /\ evOk' = "done"
                     /\ ord' = (IF ord = "pending" THEN "cancelled" ELSE ord)
                     /\ place' = "released" /\ UNCHANGED <<wasPaid, holdLive>>
             ELSE evOk' = "dead" /\ UNCHANGED <<ord, place, wasPaid, refunded, holdLive>>
  /\ UNCHANGED <<page, charged, evFail, evExp>>

Next ==
  \/ Decline \/ Pay \/ PageExpires \/ HoldLapses
  \/ DeliverFailed \/ DeliverExpired \/ DeliverSucceeded

Fairness ==
  /\ WF_vars(DeliverFailed) /\ WF_vars(DeliverExpired) /\ WF_vars(DeliverSucceeded)

Spec == Init /\ [][Next]_vars /\ Fairness

--------------------------------------------------------------------------
(* The processor never holds money for an order that is failed or cancelled. *)
NoMoneyOnADeadOrder ==
  (charged /\ ~refunded) => (ord \notin {"failed", "cancelled"})

(* A paid order is never ended by a late webhook. *)
PaidStaysPaid == wasPaid => (ord = "paid")

(* A paid order holds its place. *)
PaidHasPlace == (ord = "paid") => (place = "confirmed")

(* Every charge is eventually applied to the order or returned. *)
ChargeResolves == charged ~> (ord = "paid" \/ refunded)

=============================================================================
