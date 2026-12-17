--------------------------- MODULE VideoUploadQueue ---------------------------
(***************************************************************************)
(* The Player app's queue of saved videos waiting to reach Duna Cloud, and *)
(* what the server says to each one.  Each flush walks the saved videos in *)
(* order; a network drop pauses the flush until the next network change or *)
(* return to the app.  The server can also refuse a video outright.        *)
(*                                                                         *)
(* Code modelled: apps/player/video-studio.tsx (flushOfflineUploads,       *)
(* transferOfflineDraft) and packages/api/src/video-service.ts             *)
(* (beginVideoUpload -> validateAssociation).  Finding F31.                *)
(***************************************************************************)
EXTENDS Naturals, Sequences

CONSTANTS
  FixQuickMatch,      \* validateAssociation accepts a match with no event
  FixRefusalMoveOn,   \* a refusal is shown as such and the flush moves on
  MaxDrops            \* network drops in a run (finite: the network recovers)

Order == <<"d1", "d2">>
Drafts == {"d1", "d2"}
\* event: a tournament match.  quick: started from the phone or Watch, no
\* division.  missing: the match is gone.
Kinds == {"event", "quick", "missing"}

VARIABLES
  kind,     \* what each saved video is linked to
  done,     \* the server holds the completed upload
  local,    \* the original is still on the phone
  shown,    \* the banner for each video: none, paused (a network drop),
            \* pausedOverRefusal ("will retry" shown for a refusal), attention
  pc,       \* the flush: idle or at position i of Order
  drops     \* network drops so far

vars == <<kind, done, local, shown, pc, drops>>

Refused(d) ==
  \/ kind[d] = "missing"
  \/ kind[d] = "quick" /\ ~FixQuickMatch

Init ==
  /\ kind \in [Drafts -> Kinds]
  /\ done = [d \in Drafts |-> FALSE]
  /\ local = [d \in Drafts |-> TRUE]
  /\ shown = [d \in Drafts |-> "none"]
  /\ pc = 0
  /\ drops = 0

(* A network change, the app coming back, or Sync now. *)
Trigger ==
  /\ pc = 0
  /\ \E d \in Drafts : ~done[d]
  /\ pc' = 1
  /\ UNCHANGED <<kind, done, local, shown, drops>>

Next1(i) == IF i = Len(Order) THEN 0 ELSE i + 1

Skip ==
  /\ pc > 0 /\ done[Order[pc]]
  /\ pc' = Next1(pc)
  /\ UNCHANGED <<kind, done, local, shown, drops>>

Drop ==
  /\ pc > 0 /\ ~done[Order[pc]] /\ drops < MaxDrops
  /\ shown' = [shown EXCEPT ![Order[pc]] = "paused"]
  /\ drops' = drops + 1
  /\ pc' = 0
  /\ UNCHANGED <<kind, done, local>>

Upload ==
  /\ pc > 0 /\ ~done[Order[pc]] /\ ~Refused(Order[pc])
  /\ done' = [done EXCEPT ![Order[pc]] = TRUE]
  /\ local' = [local EXCEPT ![Order[pc]] = FALSE]
  /\ shown' = [shown EXCEPT ![Order[pc]] = "none"]
  /\ pc' = Next1(pc)
  /\ UNCHANGED <<kind, drops>>

Refuse ==
  /\ pc > 0 /\ ~done[Order[pc]] /\ Refused(Order[pc])
  /\ IF FixRefusalMoveOn
       THEN /\ shown' = [shown EXCEPT ![Order[pc]] = "attention"]
            /\ pc' = Next1(pc)
       ELSE /\ shown' = [shown EXCEPT ![Order[pc]] = "pausedOverRefusal"]
            /\ pc' = 0
  /\ UNCHANGED <<kind, done, local, drops>>

Next == Trigger \/ Skip \/ Drop \/ Upload \/ Refuse

Spec == Init /\ [][Next]_vars /\ WF_vars(Next)

\* The original never leaves the phone before the server holds the upload.
KeptUntilDone == \A d \in Drafts : ~done[d] => local[d]
\* "Duna will retry automatically" is never shown over a refusal.
HonestBanner == \A d \in Drafts : shown[d] # "pausedOverRefusal"
\* A refusal is never shown as a pause for long: it ends up explained.
RefusalExplained == \A d \in Drafts : Refused(d) ~> shown[d] = "attention"
\* Every video the server accepts eventually uploads, whatever is ahead of it.
AcceptedUploads == \A d \in Drafts : ~Refused(d) ~> done[d]
\* Every video filmed on a quick match uploads.
QuickMatchUploads == \A d \in Drafts : kind[d] = "quick" ~> done[d]
===============================================================================
