-------------------------------- MODULE Event --------------------------------
(***************************************************************************)
(* The event lifecycle: Draft, Published, Registration closed, Seeded,     *)
(* Live, Finished, Results confirmed, with reopen, unpublish, entries,     *)
(* one match that is scored, and prize awards.                             *)
(*                                                                         *)
(* Code modelled: packages/api/src/operator-service.ts (publish,           *)
(* unpublishEvent, close registration); services/live/finish.ts            *)
(* (finishEvent, confirmResults, reopenResults, writePrizeAwards);         *)
(* services/live/scorekeeper.ts claimScoring; packages/league-engine/      *)
(* src/prizes.ts and markPrizeAward; publishTournamentLive,                *)
(* finalizeDivisionSeeding.                                                *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS
  Teams,                 \* two teams
  MaxVersion,            \* how many times results may be confirmed
  FixClaimLocksEvent,    \* claiming a match takes the same lock as finishing the event
  FixConfirmChecksPlay,  \* confirming results refuses while a match is in play
  FixReopenFreezesAwards \* reopening puts the standing awards on hold

VARIABLES
  phase,     \* draft, published, closed, seeded, live, finished, confirmed
  entered,   \* teams with a confirmed entry
  match,     \* the final: scheduled, live, decided
  winner,    \* its winner on record
  keeper,    \* a scorekeeper row is open
  claim,     \* a claim is half-way: it has read "event not finished"
  version,   \* results_version
  awards,    \* set of [v, team, status]: status is owed, paid, hold, void
  paidStale  \* a prize was marked paid while its results were not confirmed

vars == <<phase, entered, match, winner, keeper, claim, version, awards, paidStale>>
None == "none"

Init ==
  /\ phase = "draft" /\ entered = {} /\ match = "scheduled" /\ winner = None
  /\ keeper = FALSE /\ claim = FALSE /\ version = 0 /\ awards = {} /\ paidStale = FALSE

Publish ==
  /\ phase = "draft" /\ phase' = "published"
  /\ UNCHANGED <<entered, match, winner, keeper, claim, version, awards, paidStale>>

(* unpublishEvent: refused once anyone has entered. *)
Unpublish ==
  /\ phase = "published" /\ entered = {} /\ phase' = "draft"
  /\ UNCHANGED <<entered, match, winner, keeper, claim, version, awards, paidStale>>

Enter(t) ==
  /\ phase = "published" /\ t \notin entered /\ entered' = entered \cup {t}
  /\ UNCHANGED <<phase, match, winner, keeper, claim, version, awards, paidStale>>

Withdraw(t) ==
  /\ phase \in {"published", "closed"} /\ t \in entered /\ entered' = entered \ {t}
  /\ UNCHANGED <<phase, match, winner, keeper, claim, version, awards, paidStale>>

CloseRegistration ==
  /\ phase = "published" /\ phase' = "closed"
  /\ UNCHANGED <<entered, match, winner, keeper, claim, version, awards, paidStale>>

(* finalizeDivisionSeeding + finalize draw. *)
Seed ==
  /\ phase = "closed" /\ entered = Teams /\ phase' = "seeded"
  /\ UNCHANGED <<entered, match, winner, keeper, claim, version, awards, paidStale>>

GoLive ==
  /\ phase = "seeded" /\ phase' = "live"
  /\ UNCHANGED <<entered, match, winner, keeper, claim, version, awards, paidStale>>

(* claimScoring: reads "event not finished" (match row lock only) ... *)
ClaimRead ==
  /\ phase = "live" /\ match = "scheduled" /\ ~claim
  /\ claim' = TRUE
  /\ UNCHANGED <<phase, entered, match, winner, keeper, version, awards, paidStale>>

(* ... then sets the match live and inserts the scorekeeper row. *)
ClaimWrite ==
  /\ claim /\ match = "scheduled"
  /\ (FixClaimLocksEvent => phase = "live")
  /\ claim' = FALSE
  /\ match' = "live" /\ keeper' = TRUE
  /\ UNCHANGED <<phase, entered, winner, version, awards, paidStale>>

ClaimRefused ==
  /\ claim /\ FixClaimLocksEvent /\ phase # "live"
  /\ claim' = FALSE
  /\ UNCHANGED <<phase, entered, match, winner, keeper, version, awards, paidStale>>

(* The final point, while scoring is still accepted (scorekeeperGate    *)
(* refuses every entry once the event is finished).                     *)
Decide(t) ==
  /\ match = "live" /\ phase = "live" /\ t \in Teams
  /\ match' = "decided" /\ winner' = t /\ keeper' = FALSE
  /\ UNCHANGED <<phase, entered, claim, version, awards, paidStale>>

(* finishEvent: no match in play; every open scorekeeper is ended. *)
Finish ==
  /\ phase = "live" /\ match # "live"
  /\ (FixClaimLocksEvent => ~claim)
  /\ phase' = "finished" /\ keeper' = FALSE
  /\ UNCHANGED <<entered, match, winner, claim, version, awards, paidStale>>

(* A correction of the result while finished and not confirmed. *)
Correct(t) ==
  /\ phase = "finished" /\ match = "decided" /\ t \in Teams /\ t # winner
  /\ winner' = t
  /\ UNCHANGED <<phase, entered, match, keeper, claim, version, awards, paidStale>>

(* confirmResults + writePrizeAwards: a new version; earlier awards are  *)
(* voided, except a paid one, which is kept (flagged paid before the     *)
(* correction).                                                          *)
ConfirmResults ==
  /\ phase = "finished" /\ match # "scheduled" /\ version < MaxVersion
  /\ (match = "live" => ~FixConfirmChecksPlay)
  /\ phase' = "confirmed" /\ version' = version + 1
  /\ awards' = {[a EXCEPT !.status = IF a.status = "paid" THEN "paid" ELSE "void"] : a \in awards}
                 \cup (IF winner = None THEN {}
                       ELSE {[v |-> version + 1, team |-> winner, status |-> "owed"]})
  /\ UNCHANGED <<entered, match, winner, keeper, claim, paidStale>>

(* reopenResults: writes nothing to the awards.  With the fix (F18) the   *)
(* standing owed awards are on hold.  In code "hold" is derived, not      *)
(* stored: prizes.ts prizeAwardOnHold is an owed award whose results are  *)
(* not the current, confirmed ones, and markPrizeAward refuses to mark    *)
(* it paid under the session lock reopenResults takes.  Modelled as a     *)
(* stored status: the two agree, since only a confirmation (which voids   *)
(* or replaces the earlier version's awards) ends a hold.                 *)
Reopen ==
  /\ phase = "confirmed"
  /\ phase' = "finished"
  /\ awards' = (IF FixReopenFreezesAwards
                  THEN {[a EXCEPT !.status = IF a.status = "owed" THEN "hold" ELSE a.status] : a \in awards}
                  ELSE awards)
  /\ UNCHANGED <<entered, match, winner, keeper, claim, version, paidStale>>

(* markPrizeAward: as built refuses only a void award; fixed, only an     *)
(* owed award of the current confirmed results (never one on hold).      *)
MarkPaid(a) ==
  /\ a \in awards /\ a.status = "owed"
  /\ awards' = (awards \ {a}) \cup {[a EXCEPT !.status = "paid"]}
  /\ paidStale' = (paidStale \/ phase # "confirmed" \/ a.v # version)
  /\ UNCHANGED <<phase, entered, match, winner, keeper, claim, version>>

Next ==
  \/ Publish \/ Unpublish \/ CloseRegistration \/ Seed \/ GoLive
  \/ ClaimRead \/ ClaimWrite \/ ClaimRefused \/ Finish \/ ConfirmResults \/ Reopen
  \/ \E t \in Teams : Enter(t) \/ Withdraw(t) \/ Decide(t) \/ Correct(t)
  \/ \E a \in awards : MarkPaid(a)

Spec == Init /\ [][Next]_vars

--------------------------------------------------------------------------
TypeOK ==
  /\ phase \in {"draft", "published", "closed", "seeded", "live", "finished", "confirmed"}
  /\ match \in {"scheduled", "live", "decided"}
  /\ version \in 0..MaxVersion

(* A draft event has no entries. *)
DraftHasNoEntries == (phase = "draft") => (entered = {})

(* Play starts only with a full, seeded field. *)
LiveHasEveryone == (phase \in {"seeded", "live", "finished", "confirmed"}) => (entered = Teams)

(* A finished event has no scorekeeper and no match in play. *)
FinishedIsQuiet == (phase \in {"finished", "confirmed"}) => (~keeper /\ match # "live")

(* Results are never confirmed with a match still in play. *)
ConfirmedIsDecided == (phase = "confirmed") => (match = "decided")

(* Only the current, confirmed results can be owed a prize. *)
OwedMeansConfirmed ==
  \A a \in awards : (a.status = "owed") => (phase = "confirmed" /\ a.v = version)

(* A prize is never marked paid on results that are reopened or replaced. *)
NeverPaidOnOpenResults == ~paidStale

(* At most one award per team and version (the unique index). *)
OneAwardPerTeamAndVersion ==
  \A a, b \in awards : (a.v = b.v /\ a.team = b.team) => (a = b)

=============================================================================
