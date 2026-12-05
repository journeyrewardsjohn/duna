------------------------------- MODULE CheckIn -------------------------------
(***************************************************************************)
(* One person and one booked session: the check-in window, blockers,       *)
(* desk confirm with override, self check-in, two desks at once, a crash   *)
(* between the two writes, and a cancellation racing the check-in.         *)
(*                                                                         *)
(* Code modelled: packages/api/src/services/check-in/index.ts              *)
(* (resolveCheckIn, confirmCheckIn, selfCheckIn, recordArrival,            *)
(* writeAttendance, assertScanTime); services/check-in/candidates.ts       *)
(* (loadCheckInCandidates, checkInWindowState);                            *)
(* people-service.ts recordSessionAttendance; idempotency.ts.              *)
(***************************************************************************)
EXTENDS Naturals

CONSTANTS
  Desks,                  \* two members of staff at the desk
  FixOneTransaction,      \* attendance and the check-in ledger commit together
  FixGuardedWrite,        \* the registration is only set checked-in from confirmed
  FixSelfUsesServerTime,  \* self check-in judges the window with the server's clock
  FixRepairOnRetry        \* "already checked in" writes a missing ledger row (F24 as fixed)

Actors == Desks \cup {"self"}
Times == {1, 2, 3}        \* 1 before the window, 2 inside it, 3 after it

VARIABLES
  now,         \* the real time
  paid,        \* the order is paid (otherwise the blocker payment-owed)
  reg,         \* registrations.status: confirmed, cancelled, checked-in
  att,         \* session_attendance says attended
  ledger,      \* a check_ins row exists
  pc,          \* pc[a]: idle, go (read said ready or overridden), att (attendance written)
  overrode,    \* overrode[a]: this confirm carries a desk override
  revived,     \* history: a cancelled registration was set checked-in
  selfOutside, \* history: a self check-in was accepted outside the window
  unpaidIn,    \* history: checked in while payment was owed, with no override
  shortList    \* history: "already checked in" was answered and the ledger stayed missing

vars == <<now, paid, reg, att, ledger, pc, overrode, revived, selfOutside, unpaidIn, shortList>>

Init ==
  /\ now = 1 /\ paid \in BOOLEAN /\ reg = "confirmed" /\ att = FALSE /\ ledger = FALSE
  /\ pc = [a \in Actors |-> "idle"] /\ overrode = [a \in Actors |-> FALSE]
  /\ revived = FALSE /\ selfOutside = FALSE /\ unpaidIn = FALSE /\ shortList = FALSE

Clock ==
  /\ now < 3 /\ now' = now + 1
  /\ UNCHANGED <<paid, reg, att, ledger, pc, overrode, revived, selfOutside, unpaidIn, shortList>>

Pays ==
  /\ ~paid /\ paid' = TRUE
  /\ UNCHANGED <<now, reg, att, ledger, pc, overrode, revived, selfOutside, unpaidIn, shortList>>

(* The booking is cancelled or refunded. *)
Cancel ==
  /\ reg = "confirmed" /\ reg' = "cancelled"
  /\ UNCHANGED <<now, paid, att, ledger, pc, overrode, revived, selfOutside, unpaidIn, shortList>>

(* confirmCheckIn / selfCheckIn step 2 and 3: read the candidate.  `at`  *)
(* is the scan time the device sent, accepted when it is up to 24 hours  *)
(* old; the desk sends the present.                                      *)
Read(a, at, override) ==
  /\ pc[a] = "idle" /\ reg = "confirmed"
  /\ at \in Times /\ at <= now
  /\ a \in Desks => at = now
  /\ (a = "self" /\ FixSelfUsesServerTime) => at = now
  /\ LET blocked == ~paid \/ at # 2
     IN /\ blocked => (override /\ a \in Desks)
        /\ ~blocked => ~override
  /\ pc' = [pc EXCEPT ![a] = "go"]
  /\ overrode' = [overrode EXCEPT ![a] = override]
  /\ selfOutside' = (selfOutside \/ (a = "self" /\ now # 2))
  /\ UNCHANGED <<now, paid, reg, att, ledger, revived, unpaidIn, shortList>>

(* recordArrival -> writeAttendance -> recordSessionAttendance: one batch *)
(* that sets registrations.status with no guard on the current status.   *)
WriteAttendance(a) ==
  /\ pc[a] = "go"
  /\ IF FixGuardedWrite /\ reg = "cancelled"
       THEN /\ pc' = [pc EXCEPT ![a] = "idle"]
            /\ UNCHANGED <<reg, att, ledger, revived, unpaidIn, shortList>>
       ELSE /\ att' = TRUE /\ reg' = "checked-in"
            /\ revived' = (revived \/ reg = "cancelled")
            /\ unpaidIn' = (unpaidIn \/ (~paid /\ ~overrode[a]))
            /\ IF FixOneTransaction
                 THEN ledger' = TRUE /\ pc' = [pc EXCEPT ![a] = "idle"]
                 ELSE UNCHANGED ledger /\ pc' = [pc EXCEPT ![a] = "att"]
  /\ UNCHANGED <<now, paid, overrode, selfOutside, shortList>>

(* The check_ins insert, its own commit (onConflictDoNothing). *)
WriteLedger(a) ==
  /\ pc[a] = "att"
  /\ ledger' = TRUE /\ pc' = [pc EXCEPT ![a] = "idle"]
  /\ UNCHANGED <<now, paid, reg, att, overrode, revived, selfOutside, unpaidIn, shortList>>

(* The function dies between the two commits.  A retry reads "checked    *)
(* in" and answers "already checked in" without writing anything.        *)
Crash(a) ==
  /\ pc[a] = "att"
  /\ pc' = [pc EXCEPT ![a] = "idle"]
  /\ UNCHANGED <<now, paid, reg, att, ledger, overrode, revived, selfOutside, unpaidIn, shortList>>

(* A later scan or tap for the same person (a retry, a second desk, the  *)
(* member's own tap) reads "checked in" and answers "already checked     *)
(* in".  As built it writes nothing; fixed (confirmCheckIn / selfCheckIn *)
(* writeLedger, repaired) it inserts the missing check_ins row.           *)
AlreadyCheckedIn(a) ==
  /\ pc[a] = "idle" /\ att
  /\ ledger' = (ledger \/ FixRepairOnRetry)
  /\ shortList' = (shortList \/ ~ledger')
  /\ UNCHANGED <<now, paid, reg, att, pc, overrode, revived, selfOutside, unpaidIn>>

Next ==
  \/ Clock \/ Pays \/ Cancel
  \/ \E a \in Actors :
       \/ \E at \in Times, o \in BOOLEAN : Read(a, at, o)
       \/ WriteAttendance(a) \/ WriteLedger(a) \/ Crash(a) \/ AlreadyCheckedIn(a)

Spec == Init /\ [][Next]_vars

--------------------------------------------------------------------------
Quiet == \A a \in Actors : pc[a] = "idle"

TypeOK ==
  /\ reg \in {"confirmed", "cancelled", "checked-in"}
  /\ \A a \in Actors : pc[a] \in {"idle", "go", "att"}

(* When nothing is in flight, the ledger and the attendance agree. *)
LedgerMatchesAttendance == Quiet => (ledger <=> att)

(* The fix as built (F24): a crash can still leave the list short, but  *)
(* the next check-in attempt for that person never answers "already      *)
(* checked in" without completing it.                                    *)
RetryRepairsLedger == ~shortList

(* A cancelled booking is never checked in. *)
CancelledStaysCancelled == ~revived

(* Self check-in only happens inside the window. *)
SelfOnlyInTheWindow == ~selfOutside

(* Nobody who owes money is checked in without a desk override. *)
OwingNeedsOverride == ~unpaidIn

(* Attended means the registration says so. *)
AttendedMeansCheckedIn == att => (reg = "checked-in")

=============================================================================
