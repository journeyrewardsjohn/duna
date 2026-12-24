---------------------------- MODULE WebsiteComp ----------------------------
(***************************************************************************)
(* A club's website plan: paid by card, or comped by a super admin.        *)
(* Code modelled: packages/api/src/website-billing.ts (setClubWebsiteComp, *)
(* startWebsiteCheckout, reserveWebsiteCredits, processWebsiteStripeEvent).*)
(* One site. Each action is one transaction that holds the row it changes. *)
(***************************************************************************)
EXTENDS Naturals

CONSTANTS
  Months,             \* calendar months in the model
  Credits,            \* changes a month's credits pay for
  CompChecksCard,     \* a comp is refused while the card is charged
  OnceAMonth,         \* the credits' source names the month
  OpenPageCanFinish   \* a payment page opened before the comp still works

VARIABLES
  month, comped,
  card,       \* the card subscription: none, active or ended
  page,       \* a payment page is open
  granted,    \* comped credits written, per month
  usedComp,   \* comped credits used, per month
  compLive,   \* this month's comped credits can be used
  paidLeft,   \* credits left from a paid month
  badUse      \* a change was made with no plan at all
vars == <<month, comped, card, page, granted, usedComp, compLive, paidLeft, badUse>>

M == 1..Months
Init ==
  /\ month = 1 /\ comped = FALSE /\ card = "none" /\ page = FALSE
  /\ granted = [m \in M |-> 0] /\ usedComp = [m \in M |-> 0]
  /\ compLive = FALSE /\ paidLeft = 0 /\ badUse = FALSE

Comp ==
  /\ ~comped
  /\ CompChecksCard => card # "active"
  /\ comped' = TRUE
  /\ UNCHANGED <<month, card, page, granted, usedComp, compLive, paidLeft, badUse>>
EndComp ==
  /\ comped /\ comped' = FALSE /\ compLive' = FALSE
  /\ UNCHANGED <<month, card, page, granted, usedComp, paidLeft, badUse>>

OpenPage ==
  /\ ~comped /\ card # "active" /\ page' = TRUE
  /\ UNCHANGED <<month, comped, card, granted, usedComp, compLive, paidLeft, badUse>>
Pay ==
  /\ page /\ (OpenPageCanFinish \/ ~comped)
  /\ page' = FALSE /\ card' = "active" /\ paidLeft' = Credits
  /\ UNCHANGED <<month, comped, granted, usedComp, compLive, badUse>>
EndCard ==
  /\ card = "active" /\ card' = "ended" /\ paidLeft' = 0
  /\ UNCHANGED <<month, comped, page, granted, usedComp, compLive, badUse>>

\* A comped month's credits are written with its first change.
Write == comped /\ (granted[month] = 0 \/ (~OnceAMonth /\ ~compLive))
Total == granted[month] + (IF Write THEN Credits ELSE 0)
Change ==
  /\ comped \/ card = "active"
  /\ \/ /\ comped /\ usedComp[month] < Total
        /\ granted' = [granted EXCEPT ![month] = Total]
        /\ usedComp' = [usedComp EXCEPT ![month] = @ + 1]
        /\ compLive' = TRUE /\ UNCHANGED paidLeft
     \/ /\ paidLeft > 0 /\ paidLeft' = paidLeft - 1
        /\ UNCHANGED <<granted, usedComp, compLive>>
  /\ badUse' = (badUse \/ (~comped /\ card # "active"))
  /\ UNCHANGED <<month, comped, card, page>>

NextMonth ==
  /\ month < Months /\ month' = month + 1 /\ compLive' = FALSE
  /\ paidLeft' = IF card = "active" THEN Credits ELSE 0
  /\ UNCHANGED <<comped, card, page, granted, usedComp, badUse>>

Next == Comp \/ EndComp \/ OpenPage \/ Pay \/ EndCard \/ Change \/ NextMonth
Spec == Init /\ [][Next]_vars

TypeOK ==
  /\ month \in M /\ comped \in BOOLEAN /\ page \in BOOLEAN
  /\ card \in {"none", "active", "ended"} /\ paidLeft \in 0..Credits
OneMonthsCredits == \A m \in M : granted[m] <= Credits /\ usedComp[m] <= granted[m]
EndedMeansStopped == ~comped => ~compLive
NoPlanNoChange == ~badUse
NeverBoth == ~(comped /\ card = "active")
=============================================================================
