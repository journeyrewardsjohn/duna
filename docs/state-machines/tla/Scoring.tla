------------------------------- MODULE Scoring -------------------------------
(***************************************************************************)
(* One event match being scored: the scorekeeper turn, two devices with    *)
(* offline queues, staff removal and the club's set-score override.        *)
(*                                                                         *)
(* Code modelled: packages/api/src/services/live/scorekeeper.ts            *)
(* (claimScoring, scorekeeperGate, isStale, removeScorekeeper);            *)
(* services/live/scoring.ts (recordPoints, overrideScore);                 *)
(* match-service.ts appendMatchEvents;                                     *)
(* packages/tideline-core/src/scorekeeper.ts (rebaseQueue,                 *)
(* putEntriesAside); packages/ui/src/native/event-day/use-scorekeeper.ts.  *)
(*                                                                         *)
(* "played" is the truth: points really played.  Every device that         *)
(* believes it is the scorekeeper records each point as it is played.      *)
(* The server's score is "server"; "len" is the length of the point log    *)
(* (the sequence number that makes two writers collide).                   *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS
  Devices,              \* two devices, each a different person
  MaxPoints,            \* points explored
  FixNoImplicitClaim,   \* sending never claims the turn; only an explicit claim does
  FixAppendUnderLock,   \* the turn is re-checked in the same transaction as the insert
  FixOverrideEndsTurn   \* a club override ends the turn; unsent points are put aside

VARIABLES
  holder,     \* the open scorekeeper row: a device or "none"
  stale,      \* the open row has been silent for more than 3 minutes
  removed,    \* devices staff removed that have not explicitly claimed again
  online,     \* online[d]
  believes,   \* believes[d]: the sheet on d thinks it holds the turn
  queue,      \* queue[d]: points recorded on d and not yet on the server
  aside,      \* aside[d]: points the sheet put aside (never sent)
  gate,       \* gate[d]: "idle", or the log length read when the gate passed
  server,     \* the score the server holds
  len,        \* the log length
  played,     \* points really played
  overridden, \* the club has typed the score once
  rogue       \* a point batch landed from a device that was not the holder

vars == <<holder, stale, removed, online, believes, queue, aside, gate,
          server, len, played, overridden, rogue>>

None == "none"
Idle == 99

Init ==
  /\ holder = None /\ stale = FALSE /\ removed = {}
  /\ online = [d \in Devices |-> TRUE]
  /\ believes = [d \in Devices |-> FALSE]
  /\ queue = [d \in Devices |-> 0]
  /\ aside = [d \in Devices |-> 0]
  /\ gate = [d \in Devices |-> Idle]
  /\ server = 0 /\ len = 0 /\ played = 0
  /\ overridden = FALSE /\ rogue = FALSE

(* claimScoring: one transaction under the match row lock. *)
Claim(d) ==
  /\ online[d] /\ ~believes[d] /\ queue[d] = 0
  /\ holder = None \/ (holder # d /\ stale)
  /\ holder' = d /\ stale' = FALSE /\ removed' = removed \ {d}
  /\ believes' = [believes EXCEPT ![d] = TRUE]
  /\ UNCHANGED <<online, queue, aside, gate, server, len, played, overridden, rogue>>

(* A point is played; every sheet that thinks it is scoring records it. *)
Rally ==
  /\ played < MaxPoints
  /\ \E d \in Devices : believes[d]
  /\ played' = played + 1
  /\ queue' = [d \in Devices |-> IF believes[d] THEN queue[d] + 1 ELSE queue[d]]
  /\ UNCHANGED <<holder, stale, removed, online, believes, aside, gate, server, len, overridden, rogue>>

Offline(d) ==
  /\ online[d] /\ gate[d] = Idle
  /\ online' = [online EXCEPT ![d] = FALSE]
  /\ UNCHANGED <<holder, stale, removed, believes, queue, aside, gate, server, len, played, overridden, rogue>>

Online(d) ==
  /\ ~online[d]
  /\ online' = [online EXCEPT ![d] = TRUE]
  /\ UNCHANGED <<holder, stale, removed, believes, queue, aside, gate, server, len, played, overridden, rogue>>

(* Three minutes without a heartbeat or an entry. *)
GoStale ==
  /\ holder # None /\ ~online[holder] /\ ~stale
  /\ stale' = TRUE
  /\ UNCHANGED <<holder, removed, online, believes, queue, aside, gate, server, len, played, overridden, rogue>>

Heartbeat(d) ==
  /\ online[d] /\ holder = d /\ stale
  /\ stale' = FALSE
  /\ UNCHANGED <<holder, removed, online, believes, queue, aside, gate, server, len, played, overridden, rogue>>

PutAside(d) ==
  /\ believes' = [believes EXCEPT ![d] = FALSE]
  /\ aside' = [aside EXCEPT ![d] = aside[d] + queue[d]]
  /\ queue' = [queue EXCEPT ![d] = 0]
  /\ gate' = [gate EXCEPT ![d] = Idle]

(* The heartbeat (or any call) tells a sheet its turn has ended. *)
Learn(d) ==
  /\ online[d] /\ believes[d] /\ holder # d /\ gate[d] = Idle
  /\ PutAside(d)
  /\ UNCHANGED <<holder, stale, removed, online, server, len, played, overridden, rogue>>

(* recordPoints step 1, scorekeeperGate: plain reads, no lock.  When      *)
(* nobody holds the turn and the match is live, the sender is claimed.    *)
GatePass(d) ==
  /\ online[d] /\ believes[d] /\ queue[d] > 0 /\ gate[d] = Idle
  /\ \/ /\ holder = d
        /\ UNCHANGED <<holder, removed>>
     \/ /\ holder = None /\ ~FixNoImplicitClaim
        /\ holder' = d /\ UNCHANGED removed
  /\ stale' = FALSE
  /\ gate' = [gate EXCEPT ![d] = len]
  /\ UNCHANGED <<online, believes, queue, aside, server, len, played, overridden, rogue>>

(* recordPoints step 4: insert at sequence last + 1; a taken sequence is  *)
(* a conflict, after which the sheet re-reads, re-bases and sends again.  *)
Insert(d) ==
  /\ online[d] /\ gate[d] # Idle
  /\ IF FixAppendUnderLock /\ holder # d
       THEN PutAside(d) /\ UNCHANGED <<server, len, rogue>>
       ELSE IF gate[d] = len
         THEN /\ server' = server + queue[d] /\ len' = len + 1
              /\ queue' = [queue EXCEPT ![d] = 0]
              /\ gate' = [gate EXCEPT ![d] = Idle]
              /\ rogue' = (rogue \/ holder # d)
              /\ UNCHANGED <<believes, aside>>
         ELSE /\ gate' = [gate EXCEPT ![d] = Idle]   \* CONFLICT: rebaseQueue
              /\ UNCHANGED <<believes, queue, aside, server, len, rogue>>
  /\ UNCHANGED <<holder, stale, removed, online, played, overridden>>

(* removeScorekeeper: the turn ends; the match is not locked. *)
StaffRemove ==
  /\ holder # None
  /\ removed' = removed \cup {holder} /\ holder' = None /\ stale' = FALSE
  /\ UNCHANGED <<online, believes, queue, aside, gate, server, len, played, overridden, rogue>>

(* overrideScore (current set): the club types the real score.  As built  *)
(* the turn is not ended.                                                 *)
Override ==
  /\ ~overridden /\ played > 0 /\ server # played
  /\ server' = played /\ len' = len + 1 /\ overridden' = TRUE
  /\ IF FixOverrideEndsTurn /\ holder # None
       THEN removed' = removed \cup {holder} /\ holder' = None /\ stale' = FALSE
       ELSE UNCHANGED <<holder, removed, stale>>
  /\ UNCHANGED <<online, believes, queue, aside, gate, played, rogue>>

Next ==
  \/ Rally \/ GoStale \/ StaffRemove \/ Override
  \/ \E d \in Devices :
       Claim(d) \/ Offline(d) \/ Online(d) \/ Heartbeat(d) \/ Learn(d)
       \/ GatePass(d) \/ Insert(d)

Spec == Init /\ [][Next]_vars

--------------------------------------------------------------------------
TypeOK ==
  /\ holder \in Devices \cup {None}
  /\ removed \subseteq Devices
  /\ server \in 0..(3 * MaxPoints) /\ played \in 0..MaxPoints

(* Only the device that holds the turn puts points on the server. *)
OnlyHolderAppends == ~rogue

(* A scorekeeper staff removed holds the turn again only by claiming it. *)
RemovedStaysOut == holder \notin removed

(* The server never counts a point more than once. *)
ServerNeverAhead == server <= played

(* No recorded point is ever thrown away. *)
NothingPutAside == \A d \in Devices : aside[d] = 0

(* When every sheet has sent everything, the server has the true score. *)
QuietMeansRight ==
  ((\A d \in Devices : queue[d] = 0 /\ aside[d] = 0 /\ gate[d] = Idle) /\ ~overridden)
    => (server = played)

=============================================================================
