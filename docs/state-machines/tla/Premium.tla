------------------------------- MODULE Premium -------------------------------
(***************************************************************************)
(* Duna Premium for one person, from two sources: an Apple subscription    *)
(* (App Store Server Notifications, purchase / restore) and a web          *)
(* subscription (processor events).                                        *)
(*                                                                         *)
(* Code modelled: packages/api/src/services/premium-iap/index.ts            *)
(* (handleAppleNotification, storeAppleState, verifyApplePurchase) and     *)
(* state.ts (deriveAppleState, appleSubscriptionGrants,                    *)
(* appleGrantingEnvironments); getDunaPlusEntitlement in membership.ts;    *)
(* workflows.ts synchronizeMembership, markMembershipPaymentFailed;        *)
(* apps/player/src/features/premium/purchase-flow.ts purchaseBlock.        *)
(*                                                                         *)
(* Apple's truth is a short history: each change gets the next signed      *)
(* stamp and emits one notification.  Notifications are kept for ever and  *)
(* may be delivered at any time, in any order, any number of times, or     *)
(* never (lost).  Web events work the same way but, as built, carry no     *)
(* ordering stamp that the handler compares.                               *)
(***************************************************************************)
EXTENDS Naturals

CONSTANTS
  MaxApple,            \* how many Apple changes to explore
  MaxWeb,              \* how many web subscription changes to explore
  PurchaseEnv,         \* "production" or "sandbox": where the Apple purchase was made
  ServerEnv,           \* "production" or "preview": which deployment answers
  AllowSandbox,        \* APPLE_IAP_ALLOW_SANDBOX on the production deployment
  AppleStaleGuard,     \* storeAppleState compares state_signed_at (TRUE as built)
  FixWebOrdering,      \* web events older than the stored one are ignored
  FixReconcile,        \* a job re-reads Apple for rows about to lapse
  FixPurchaseBlock     \* each side refuses while the other side's stored subscription can still bill

AppleStates == {"none", "active", "grace", "retry", "expired", "refunded"}
WebStates == {"none", "active", "past_due", "canceled"}

VARIABLES
  aTruth,    \* Apple's truth: [status, period, stamp]
  aNotes,    \* notifications emitted: set of [status, period, stamp]
  aRow,      \* stored apple_subscriptions row: [status, period, stamp]
  aSeen,     \* stamps of notifications already applied (unique notification id)
  wTruth,    \* the processor's truth: [sub, status, stamp]
  wEvents,   \* events emitted: set of [sub, status, stamp]
  wRow,      \* stored memberships row of the newest subscription: [sub, status, stamp]
  wSeen      \* stamps of web events already processed (unique provider event id)

vars == <<aTruth, aNotes, aRow, aSeen, wTruth, wEvents, wRow, wSeen>>

Init ==
  /\ aTruth = [status |-> "none", period |-> 0, stamp |-> 0]
  /\ aNotes = {} /\ aSeen = {}
  /\ aRow = [status |-> "none", period |-> 0, stamp |-> 0]
  /\ wTruth = [sub |-> 0, status |-> "none", stamp |-> 0]
  /\ wEvents = {} /\ wSeen = {}
  /\ wRow = [sub |-> 0, status |-> "none", stamp |-> 0]

(* The granting rule, exactly as read at request time. *)
Granting ==
  IF ServerEnv = "production"
    THEN {"production"} \cup (IF AllowSandbox THEN {"sandbox"} ELSE {})
    ELSE {"sandbox"}

\* "active" and "grace" grant only while their date is in the future: the
\* stored period must be Apple's current period.
AppleRowActive ==
  /\ aRow.status \in {"active", "grace"}
  /\ aRow.period = aTruth.period
AppleEntitled == AppleRowActive /\ PurchaseEnv \in Granting
WebEntitled == wRow.status = "active"
Entitled == AppleEntitled \/ WebEntitled

AppleTruthPaying == aTruth.status \in {"active", "grace"}
WebTruthPaying == wTruth.status = "active"
\* A web subscription the processor can still charge.
WebCanStillBill == wTruth.status \in {"active", "past_due"}

--------------------------------------------------------------------------
(* Apple side *)

AppleChange(status, period, stored) ==
  /\ aTruth.stamp < MaxApple
  /\ LET next == [status |-> status, period |-> period, stamp |-> aTruth.stamp + 1]
     IN /\ aTruth' = next
        /\ aNotes' = aNotes \cup {next}
        /\ aRow' = (IF stored THEN next ELSE aRow)
  /\ UNCHANGED <<aSeen, wTruth, wEvents, wRow, wSeen>>

(* The person buys in the app.  As first built, purchaseBlock refused only *)
(* while the web entitlement read active; with FixPurchaseBlock (as built  *)
(* since F9) the server reports no purchase while a stored web            *)
(* subscription can still bill.  Bound: the purchase is verified and stored*)
(* at once (the app calls verify straight after buying); the short window *)
(* before that first store is not explored.                               *)
BuyApple ==
  /\ aTruth.status \in {"none", "expired", "refunded"}
  /\ IF FixPurchaseBlock THEN wRow.status \notin {"active", "past_due"}
                         ELSE ~WebEntitled
  /\ AppleChange("active", aTruth.period + 1, TRUE)

Renew        == aTruth.status \in {"active", "grace", "retry"} /\ AppleChange("active", aTruth.period + 1, FALSE)
FailToRenew  == aTruth.status = "active" /\ \E s \in {"grace", "retry"} : AppleChange(s, aTruth.period + 1, FALSE)
AppleExpires == aTruth.status \in {"active", "grace", "retry"} /\ AppleChange("expired", aTruth.period + 1, FALSE)
AppleRefund  == aTruth.status \in {"active", "grace"} /\ AppleChange("refunded", aTruth.period, FALSE)

(* handleAppleNotification -> storeAppleState, one transaction. *)
DeliverApple(n) ==
  /\ n \in aNotes /\ n.stamp \notin aSeen
  /\ aSeen' = aSeen \cup {n.stamp}
  /\ IF AppleStaleGuard /\ n.stamp < aRow.stamp
       THEN UNCHANGED aRow          \* recorded as stale
       ELSE aRow' = n
  /\ UNCHANGED <<aTruth, aNotes, wTruth, wEvents, wRow, wSeen>>

(* verifyApplePurchase (purchase or Restore) and, when FixReconcile (as   *)
(* built since F10: reconcileAppleSubscriptions, hourly), a job: read      *)
(* Apple's current state and store it under the same guard.  The job      *)
(* reads only rows not known ended whose end has passed or is within a    *)
(* day; the model lets it read any row that differs from Apple, which      *)
(* changes nothing for PayingAppleGetsPremium: a paying subscriber's row   *)
(* that differs from Apple is always one the job reads.                    *)
ReadApple ==
  /\ aTruth.status # "none"
  /\ aRow # aTruth
  /\ aRow.stamp <= aTruth.stamp
  /\ aRow' = aTruth
  /\ UNCHANGED <<aTruth, aNotes, aSeen, wTruth, wEvents, wRow, wSeen>>

--------------------------------------------------------------------------
(* Web side *)

\* `sub` is the processor's subscription id.  A new web purchase is a new
\* subscription and a new memberships row (memberships.stripe_subscription_id
\* is unique), so a late event of an ended subscription updates that old row,
\* never the new one.
WebChange(status, sub, stored) ==
  /\ wTruth.stamp < MaxWeb
  /\ LET next == [sub |-> sub, status |-> status, stamp |-> wTruth.stamp + 1]
     IN /\ wTruth' = next
        /\ wEvents' = wEvents \cup {next}
        /\ wRow' = (IF stored THEN next ELSE wRow)
  /\ UNCHANGED <<aTruth, aNotes, aRow, aSeen, wSeen>>

(* Web checkout refuses while an App Store entitlement is active; with     *)
(* FixPurchaseBlock also in grace or billing retry.  Bound:               *)
(* the new subscription is stored at once, as for the app purchase.       *)
BuyWeb ==
  /\ wTruth.status \in {"none", "canceled"}
  /\ IF FixPurchaseBlock THEN aRow.status \notin {"active", "grace", "retry"}
                         ELSE ~AppleEntitled
  /\ WebChange("active", wTruth.sub + 1, TRUE)
CardFails    == wTruth.status = "active" /\ WebChange("past_due", wTruth.sub, FALSE)
RetryWorks   == wTruth.status = "past_due" /\ WebChange("active", wTruth.sub, FALSE)
WebCancelled == wTruth.status \in {"active", "past_due"} /\ WebChange("canceled", wTruth.sub, FALSE)

(* customer.subscription.* -> synchronizeMembership: upsert from the payload. *)
DeliverWeb(e) ==
  /\ e \in wEvents /\ e.stamp \notin wSeen
  /\ wSeen' = wSeen \cup {e.stamp}
  /\ IF e.sub # wRow.sub \/ (FixWebOrdering /\ e.stamp < wRow.stamp)
       THEN UNCHANGED wRow     \* another subscription's row, or older news
       ELSE wRow' = e
  /\ UNCHANGED <<aTruth, aNotes, aRow, aSeen, wTruth, wEvents>>

Next ==
  \/ BuyApple \/ Renew \/ FailToRenew \/ AppleExpires \/ AppleRefund
  \/ \E n \in aNotes : DeliverApple(n)
  \/ ReadApple
  \/ BuyWeb \/ CardFails \/ RetryWorks \/ WebCancelled
  \/ \E e \in wEvents : DeliverWeb(e)

(* Fairness: web events are eventually delivered.  Apple notifications    *)
(* are NOT forced (one can be lost); the re-read job is forced only when  *)
(* FixReconcile is on.                                                    *)
Fairness ==
  /\ \A s \in 1..MaxWeb : WF_vars(\E e \in wEvents : e.stamp = s /\ DeliverWeb(e))
  /\ (FixReconcile => WF_vars(ReadApple))

Spec == Init /\ [][Next]_vars /\ Fairness

--------------------------------------------------------------------------
TypeOK ==
  /\ aTruth.status \in AppleStates /\ aRow.status \in AppleStates
  /\ wTruth.status \in WebStates /\ wRow.status \in WebStates
  /\ aTruth.stamp \in 0..MaxApple /\ wTruth.stamp \in 0..MaxWeb

(* The entitlement is active exactly when at least one stored source is. *)
EntitledIffASource == Entitled <=> (AppleEntitled \/ WebEntitled)

(* A production purchase grants nothing on a non-production deployment. *)
ProductionStaysInProduction ==
  (PurchaseEnv = "production" /\ ServerEnv # "production") => ~AppleEntitled

(* A sandbox purchase grants nothing on production once sandbox is switched off. *)
SandboxOffMeansOff ==
  (PurchaseEnv = "sandbox" /\ ServerEnv = "production" /\ ~AllowSandbox) => ~AppleEntitled

(* Once every Apple notification has been delivered, the row is Apple's truth. *)
AppleConverges == (aSeen = {n.stamp : n \in aNotes}) => (aRow = aTruth)

(* Once every web event has been delivered, the row is the processor's truth. *)
WebConverges == (wSeen = {e.stamp : e \in wEvents}) => (wRow = wTruth)

(* Stored Apple access never outlives a refund that has been delivered. *)
NoAccessAfterDeliveredRefund ==
  (aTruth.status = "refunded" /\ aTruth.stamp \in aSeen) => ~AppleRowActive

(* The person is never billed by both sources at once. *)
NeverBilledTwice == ~(AppleTruthPaying /\ WebCanStillBill)

(* Someone paying Apple eventually has Premium (or stops paying). *)
PayingAppleGetsPremium ==
  (AppleTruthPaying /\ PurchaseEnv \in Granting) ~> (AppleEntitled \/ ~AppleTruthPaying)

(* The stored web state eventually matches the processor. *)
WebEventuallyRight == <>[](wRow = wTruth)

=============================================================================
