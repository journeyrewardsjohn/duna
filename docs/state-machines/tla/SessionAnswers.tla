--------------------------- MODULE SessionAnswers ---------------------------
(***************************************************************************)
(* "I'm in" and "Can't make it" for one practice: players and guardians    *)
(* answer and change their minds, while the club moves or cancels it, takes *)
(* people off the program and puts them back, and the start time arrives.  *)
(*                                                                         *)
(* Code modelled: packages/api/src/services/training-programs/             *)
(* answers-service.ts (answerSession, answerState, sessionAnswers,         *)
(* answerCounts) and sessions-service.ts (resolveConflict's move-practice, *)
(* cancelSession).                                                         *)
(*                                                                         *)
(* A page is opened (Open) and answered later (Answer), so the practice    *)
(* may have moved in between. answerSession locks the session and compares *)
(* the time the family was shown with the time it has now.                 *)
(***************************************************************************)
EXTENDS Naturals

CONSTANTS
  Players,
  Times,           \* start times the practice can have
  CheckShownTime,  \* an answer is refused when the practice moved since
  CountOnlyCurrent \* an answer about an earlier time stops counting

VARIABLES
  time,      \* when the practice is now
  status,    \* open | cancelled | started
  onProgram, \* who is on the program
  shown,     \* [Players -> Times \cup {0}]: the time on their open page
  answer,    \* [Players -> none | in | out]
  about,     \* [Players -> Times \cup {0}]: the time stored with the answer
  meant      \* ghost: the time the family was looking at when they answered

vars == <<time, status, onProgram, shown, answer, about, meant>>

TypeOK ==
  /\ time \in Times
  /\ status \in {"open", "cancelled", "started"}
  /\ onProgram \subseteq Players
  /\ shown \in [Players -> Times \cup {0}]
  /\ answer \in [Players -> {"none", "in", "out"}]
  /\ about \in [Players -> Times \cup {0}]
  /\ meant \in [Players -> Times \cup {0}]

Init ==
  /\ time \in Times
  /\ status = "open"
  /\ onProgram = Players
  /\ shown = [p \in Players |-> 0]
  /\ answer = [p \in Players |-> "none"]
  /\ about = [p \in Players |-> 0]
  /\ meant = [p \in Players |-> 0]

Open(p) ==
  /\ p \in onProgram
  /\ status = "open"
  /\ shown' = [shown EXCEPT ![p] = time]
  /\ UNCHANGED <<time, status, onProgram, answer, about, meant>>

Answer(p, says) ==
  /\ shown[p] # 0
  /\ p \in onProgram
  /\ status = "open"
  /\ CheckShownTime => shown[p] = time
  /\ answer' = [answer EXCEPT ![p] = says]
  /\ about' = [about EXCEPT ![p] = time]
  /\ meant' = [meant EXCEPT ![p] = shown[p]]
  /\ UNCHANGED <<time, status, onProgram, shown>>

Move(t) ==
  /\ status = "open"
  /\ t # time
  /\ time' = t
  /\ UNCHANGED <<status, onProgram, shown, answer, about, meant>>

Cancel ==
  /\ status = "open"
  /\ status' = "cancelled"
  /\ UNCHANGED <<time, onProgram, shown, answer, about, meant>>

Start ==
  /\ status = "open"
  /\ status' = "started"
  /\ UNCHANGED <<time, onProgram, shown, answer, about, meant>>

TakeOff(p) ==
  /\ p \in onProgram
  /\ onProgram' = onProgram \ {p}
  /\ UNCHANGED <<time, status, shown, answer, about, meant>>

PutBack(p) ==
  /\ p \notin onProgram
  /\ onProgram' = onProgram \cup {p}
  /\ UNCHANGED <<time, status, shown, answer, about, meant>>

Next ==
  \/ Cancel \/ Start
  \/ \E t \in Times : Move(t)
  \/ \E p \in Players :
       \/ Open(p) \/ Answer(p, "in") \/ Answer(p, "out")
       \/ TakeOff(p) \/ PutBack(p)

Spec == Init /\ [][Next]_vars

(* What the coach reads.                                                   *)
Current(p) == IF CountOnlyCurrent THEN about[p] = time ELSE TRUE
CountedIn == {p \in onProgram : answer[p] = "in" /\ Current(p)}
CountedOut == {p \in onProgram : answer[p] = "out" /\ Current(p)}
AskAgain == {p \in onProgram : answer[p] # "none" /\ ~Current(p)}
Waiting == {p \in onProgram : answer[p] = "none"}

(* Everyone the coach counts meant the time the practice is at now.        *)
CountedMeantThisTime == \A p \in CountedIn \cup CountedOut : meant[p] = time

(* Each person on the program is in exactly one of the coach's groups.     *)
EveryoneOnce ==
  /\ CountedIn \cup CountedOut \cup AskAgain \cup Waiting = onProgram
  /\ CountedIn \cap CountedOut = {}
  /\ (CountedIn \cup CountedOut) \cap (AskAgain \cup Waiting) = {}
  /\ AskAgain \cap Waiting = {}

(* Once it starts or is cancelled, no answer changes.                      *)
ClosedMeansNoAnswers == [][status # "open" => UNCHANGED <<answer, about>>]_vars

(* Not an error: shows that a move asks a family again.                    *)
WitnessAskAgain == AskAgain = {}
=============================================================================
