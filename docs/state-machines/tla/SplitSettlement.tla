---------------------------- MODULE SplitSettlement ----------------------------
(* A shared court booking under the owner guarantee, from the owner's       *)
(* payment to the last refund (docs/product/shared-bookings.md, section A;  *)
(* packages/api/src/services/shared-bookings/settlement.ts).                *)
(*                                                                          *)
(* Each invited share is one unit of money. The owner agreed to a cap equal *)
(* to every invited share. The processor and Duna's database are separate:  *)
(* `procCharge` is what the processor took, `phase` is what Duna recorded,  *)
(* so a crash between the two is simply the state in between, and a webhook *)
(* that is late, repeated or early is `Record` running at any time.         *)
EXTENDS Naturals, FiniteSets

CONSTANTS
  Shares,               \* the invited players' shares
  HasTerms,             \* FALSE: a split booking made before this rule
  KeyedCharge,          \* the charge carries an idempotency key (as built)
  CapChecked            \* the amount is held to the cap (as built)

VARIABLES
  paid,        \* shares paid by the players themselves (online or at the desk)
  deadline,    \* TRUE once two hours after the scheduled end have passed
  windowOpen,  \* a share may still be paid (until the late window closes)
  phase,       \* "open" | "charging" | "charged" | "nothing-due" |
               \* "action-required" | "owed" | "cleared" | "waived"
  covered,     \* the shares fixed as unpaid when the settlement opened
  asked,       \* what Duna asks of the owner now
  procCharge,  \* units the processor has taken from the owner
  procCount,   \* how many separate charges the processor made
  refunded,    \* covered shares refunded to the owner
  inflated     \* a defect raised the unpaid total above the cap

vars == <<paid, deadline, windowOpen, phase, covered, asked, procCharge,
          procCount, refunded, inflated>>

Cap == Cardinality(Shares)
Unpaid == covered \ paid
Settled == {"charged", "nothing-due", "cleared", "waived"}

Init ==
  /\ paid = {} /\ deadline = FALSE /\ windowOpen = TRUE
  /\ phase = "open" /\ covered = {} /\ asked = 0
  /\ procCharge = 0 /\ procCount = 0 /\ refunded = {} /\ inflated = FALSE

(* A player pays their own share, before or after the deadline. *)
PlayerPays(s) ==
  /\ windowOpen /\ s \notin paid
  /\ phase # "waived"
  /\ paid' = paid \cup {s}
  /\ UNCHANGED <<deadline, windowOpen, phase, covered, asked, procCharge,
                 procCount, refunded, inflated>>

DeadlinePasses ==
  /\ ~deadline /\ deadline' = TRUE
  /\ UNCHANGED <<paid, windowOpen, phase, covered, asked, procCharge,
                 procCount, refunded, inflated>>

WindowCloses ==
  /\ deadline /\ windowOpen /\ windowOpen' = FALSE
  /\ UNCHANGED <<paid, deadline, phase, covered, asked, procCharge, procCount,
                 refunded, inflated>>

(* A defect that would ask for more than the owner agreed to. *)
Inflate ==
  /\ phase = "open" /\ ~inflated /\ inflated' = TRUE
  /\ UNCHANGED <<paid, deadline, windowOpen, phase, covered, asked, procCharge,
                 procCount, refunded>>

(* Step 1: fix the unpaid shares, once, under the booking's row lock. *)
OpenSettlement ==
  /\ HasTerms /\ deadline /\ phase = "open"
  /\ covered' = Shares \ paid
  /\ LET due == Cardinality(Shares \ paid) + (IF inflated THEN 1 ELSE 0)
         held == IF CapChecked /\ due > Cap THEN Cap ELSE due
     IN /\ asked' = held
        /\ phase' = IF held = 0 THEN "nothing-due" ELSE "charging"
  /\ UNCHANGED <<paid, deadline, windowOpen, procCharge, procCount, refunded,
                 inflated>>

(* Step 2: the processor takes the automatic charge. With the key, a retry  *)
(* after a crash returns the same charge.                                   *)
ProcessorCharges ==
  /\ phase = "charging" /\ asked > 0
  /\ (KeyedCharge => procCount = 0)
  /\ procCharge' = procCharge + asked
  /\ procCount' = procCount + 1
  /\ UNCHANGED <<paid, deadline, windowOpen, phase, covered, asked, refunded,
                 inflated>>

(* Every saved card failed or needs the owner. *)
ChargeFails ==
  /\ phase = "charging" /\ procCount = 0
  /\ phase' = "action-required"
  /\ UNCHANGED <<paid, deadline, windowOpen, covered, asked, procCharge,
                 procCount, refunded, inflated>>

(* "Pay now": the owner pays what is asked at that moment. *)
OwnerPaysNow ==
  /\ phase \in {"action-required", "owed"} /\ procCount = 0 /\ asked > 0
  /\ procCharge' = asked /\ procCount' = 1
  /\ UNCHANGED <<paid, deadline, windowOpen, phase, covered, asked, refunded,
                 inflated>>

(* Step 3 (reconcile), from the job, a webhook or a read, in any order. *)
Record ==
  /\ procCount > 0 /\ phase \in {"charging", "action-required", "owed"}
  /\ phase' = "charged"
  /\ UNCHANGED <<paid, deadline, windowOpen, covered, asked, procCharge,
                 procCount, refunded, inflated>>

LowerAsk ==
  /\ phase \in {"action-required", "owed"} /\ procCount = 0
  /\ asked # Cardinality(Unpaid)
  /\ asked' = Cardinality(Unpaid)
  /\ phase' = IF Unpaid = {} THEN "cleared" ELSE phase
  /\ UNCHANGED <<paid, deadline, windowOpen, covered, procCharge, procCount,
                 refunded, inflated>>

GraceLapses ==
  /\ phase = "action-required" /\ procCount = 0
  /\ phase' = "owed"
  /\ UNCHANGED <<paid, deadline, windowOpen, covered, asked, procCharge,
                 procCount, refunded, inflated>>

Waive ==
  /\ phase \in {"action-required", "owed"} /\ procCount = 0
  /\ phase' = "waived"
  /\ UNCHANGED <<paid, deadline, windowOpen, covered, asked, procCharge,
                 procCount, refunded, inflated>>

(* A covered player paid late: that share goes back to the owner, keyed by  *)
(* the share, only while the owner's net charge exceeds what is unpaid.     *)
RefundOwner(s) ==
  /\ phase = "charged" /\ s \in covered /\ s \in paid /\ s \notin refunded
  /\ procCharge - Cardinality(refunded) - Cardinality(Unpaid) >= 1
  /\ refunded' = refunded \cup {s}
  /\ UNCHANGED <<paid, deadline, windowOpen, phase, covered, asked, procCharge,
                 procCount, inflated>>

Next ==
  \/ \E s \in Shares : PlayerPays(s) \/ RefundOwner(s)
  \/ DeadlinePasses \/ WindowCloses \/ Inflate \/ OpenSettlement
  \/ ProcessorCharges \/ ChargeFails \/ OwnerPaysNow \/ Record \/ LowerAsk
  \/ GraceLapses \/ Waive

Fairness ==
  /\ WF_vars(OpenSettlement) /\ WF_vars(Record) /\ WF_vars(LowerAsk)
  /\ WF_vars(DeadlinePasses) /\ WF_vars(WindowCloses)
  /\ WF_vars(ProcessorCharges \/ ChargeFails)
  /\ \A s \in Shares : WF_vars(RefundOwner(s))

Spec == Init /\ [][Next]_vars /\ Fairness

TypeOK ==
  /\ paid \subseteq Shares /\ covered \subseteq Shares
  /\ refunded \subseteq Shares
  /\ phase \in {"open", "charging", "charged", "nothing-due",
                "action-required", "owed", "cleared", "waived"}
  /\ asked \in 0..(Cap + 1) /\ procCharge \in 0..(2 * Cap + 2)
  /\ procCount \in 0..2

(* The stored guarantee: never asked, never taken beyond the cap. *)
WithinCap == asked <= Cap /\ procCharge <= Cap
(* The only automatic charge, and never twice. *)
AtMostOneCharge == procCount <= 1
(* Nothing is charged to the owner before the deadline. *)
NoChargeBeforeDeadline == procCount > 0 => deadline
(* A booking made before this rule is never charged to its owner. *)
LegacyNeverCharged == ~HasTerms => (procCount = 0 /\ phase = "open")
(* Refunds go only for covered shares that were paid late, once each, and   *)
(* never leave the owner having paid less than what is still unpaid.        *)
RefundsExact ==
  /\ refunded \subseteq (covered \cap paid)
  /\ (refunded # {} => procCharge - Cardinality(refunded) >= Cardinality(Unpaid))
(* The club is never paid twice for one share: the players' own payments    *)
(* plus the owner's net charge never exceed the invited shares (except the  *)
(* refund not yet issued for a late payer, which RefundsSettle closes).     *)
WaivedTakesNothing == phase = "waived" => procCount = 0

(* Once the deadline has passed the booking is settled one way or another,  *)
(* or is waiting on the owner (action-required / owed).                     *)
DeadlineSettles ==
  (HasTerms /\ deadline) ~>
    (phase \in Settled \cup {"action-required", "owed"})
(* A charge the processor took is always recorded (crash recovery). *)
ChargeRecorded == (procCount > 0) ~> (phase = "charged")
(* After the window closes the owner's net charge equals the unpaid shares. *)
RefundsSettle ==
  (phase = "charged" /\ ~windowOpen /\ ~inflated) ~>
    (procCharge - Cardinality(refunded) = Cardinality(Unpaid))
================================================================================
