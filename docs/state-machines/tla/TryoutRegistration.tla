------------------------- MODULE TryoutRegistration -------------------------
(***************************************************************************)
(* A family registering for a tryout with a fee and a limited number of    *)
(* places: hold a place, pay, let the hold run out, pay late, withdraw,    *)
(* and the club closing or refunding.                                      *)
(*                                                                         *)
(* Code modelled: packages/api/src/services/training-teams/                *)
(* registration-service.ts (registerForTryout, withdrawRegistration,       *)
(* confirmPaidTryoutRegistration) and the catalog checkout that carries    *)
(* the fee (startCatalogCheckout, releaseUnpaidOrder).                     *)
(*                                                                         *)
(* Every write locks the tryout row, so each action below is atomic. The   *)
(* payment itself is not under our lock: money can arrive after a hold has *)
(* ended (PayLate). A place is counted when it is confirmed, or held and   *)
(* not past its time.                                                      *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS
  Players,
  Capacity,
  MaxTries,          \* registrations one player may start (a bound on the model)
  ReleaseOnExpiry,   \* a hold past its time stops counting without waiting for a sweep
  KeepLatePayment    \* money that arrives after the hold ended still gets the place

VARIABLES
  open,      \* the tryout takes registrations
  reg,       \* [Players -> none | held | lapsed | confirmed | cancelled]
  swept,     \* [Players -> BOOLEAN]: the order behind an ended hold was closed
  money,     \* [Players -> none | taken | refunded]
  late,      \* players whose place came from a payment after the hold ended
  tries

vars == <<open, reg, swept, money, late, tries>>

TypeOK ==
  /\ open \in BOOLEAN
  /\ reg \in [Players -> {"none", "held", "lapsed", "confirmed", "cancelled"}]
  /\ swept \in [Players -> BOOLEAN]
  /\ money \in [Players -> {"none", "taken", "refunded"}]
  /\ late \subseteq Players
  /\ tries \in [Players -> 0..MaxTries]

Init ==
  /\ open = TRUE
  /\ reg = [p \in Players |-> "none"]
  /\ swept = [p \in Players |-> FALSE]
  /\ money = [p \in Players |-> "none"]
  /\ late = {}
  /\ tries = [p \in Players |-> 0]

Counted == {p \in Players :
  \/ reg[p] \in {"held", "confirmed"}
  \/ ~ReleaseOnExpiry /\ reg[p] = "lapsed" /\ ~swept[p]}

(* A lapsed or cancelled registration may be started again. A hold still   *)
(* running is reused by the code, so it is not a new one.                  *)
Register(p) ==
  /\ open
  /\ reg[p] \in {"none", "lapsed", "cancelled"}
  /\ money[p] # "taken"
  /\ tries[p] < MaxTries
  /\ Cardinality(Counted \ {p}) < Capacity
  /\ reg' = [reg EXCEPT ![p] = "held"]
  /\ swept' = [swept EXCEPT ![p] = FALSE]
  /\ money' = [money EXCEPT ![p] = "none"]
  /\ tries' = [tries EXCEPT ![p] = @ + 1]
  /\ UNCHANGED <<open, late>>

Pay(p) ==
  /\ reg[p] = "held"
  /\ reg' = [reg EXCEPT ![p] = "confirmed"]
  /\ money' = [money EXCEPT ![p] = "taken"]
  /\ UNCHANGED <<open, swept, late, tries>>

HoldEnds(p) ==
  /\ reg[p] = "held"
  /\ reg' = [reg EXCEPT ![p] = "lapsed"]
  /\ UNCHANGED <<open, swept, money, late, tries>>

(* The payment page was still open when the hold ended, and money arrived. *)
PayLate(p) ==
  /\ reg[p] = "lapsed"
  /\ ~swept[p]
  /\ money[p] = "none"
  /\ money' = [money EXCEPT ![p] = "taken"]
  /\ IF KeepLatePayment
       THEN /\ reg' = [reg EXCEPT ![p] = "confirmed"]
            /\ late' = late \cup {p}
       ELSE UNCHANGED <<reg, late>>
  /\ UNCHANGED <<open, swept, tries>>

Sweep(p) ==
  /\ reg[p] = "lapsed"
  /\ ~swept[p]
  /\ money[p] = "none"
  /\ swept' = [swept EXCEPT ![p] = TRUE]
  /\ UNCHANGED <<open, reg, money, late, tries>>

(* A family leaves. If they paid, the club decides on the refund.          *)
Withdraw(p) ==
  /\ reg[p] \in {"held", "confirmed"}
  /\ reg' = [reg EXCEPT ![p] = "cancelled"]
  /\ late' = late \ {p}
  /\ UNCHANGED <<open, swept, money, tries>>

Refund(p) ==
  /\ reg[p] = "cancelled"
  /\ money[p] = "taken"
  /\ money' = [money EXCEPT ![p] = "refunded"]
  /\ UNCHANGED <<open, reg, swept, late, tries>>

Close == open /\ open' = FALSE /\ UNCHANGED <<reg, swept, money, late, tries>>

Next ==
  \/ Close
  \/ \E p \in Players :
       Register(p) \/ Pay(p) \/ HoldEnds(p) \/ PayLate(p) \/ Sweep(p)
       \/ Withdraw(p) \/ Refund(p)

Fairness ==
  /\ \A p \in Players : WF_vars(HoldEnds(p)) /\ WF_vars(Sweep(p))

Spec == Init /\ [][Next]_vars /\ Fairness

(* The limit holds, except for places already paid for after a hold ended. *)
WithinCapacity ==
  Cardinality({p \in Players : reg[p] \in {"held", "confirmed"}} \ late) <= Capacity

(* Nobody pays and is left without a place, unless they left themselves.   *)
PaidMeansPlace == \A p \in Players :
  money[p] = "taken" => reg[p] \in {"confirmed", "cancelled"}

ConfirmedMeansPaid == \A p \in Players :
  reg[p] = "confirmed" => money[p] = "taken"

(* Every hold is settled one way or the other.                             *)
HoldsSettle == \A p \in Players : (reg[p] = "held") ~> (reg[p] # "held")

(* While registration is open and nobody holds a counted place, a player   *)
(* who has not used up the model's tries can register.                     *)
FreePlaceIsUsable == \A p \in Players :
  (/\ open
   /\ reg[p] \in {"none", "lapsed"}
   /\ money[p] = "none"
   /\ tries[p] < MaxTries
   /\ \A q \in Players \ {p} : reg[q] \in {"none", "lapsed", "cancelled"})
  => ENABLED Register(p)
=============================================================================
