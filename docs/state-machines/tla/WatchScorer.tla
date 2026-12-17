------------------------------ MODULE WatchScorer ------------------------------
(***************************************************************************)
(* The Apple Watch scorer (17 December 2026): the serve and serve order    *)
(* it keeps on the wrist, undo, and the copy of a Watch-only score it      *)
(* keeps on the iPhone without being asked.                                *)
(*                                                                         *)
(* Serve (beach): a rally won by the serving side keeps the same server;   *)
(* on a side-out the winning side serves with the other player from the    *)
(* one who served its last turn (A1, B1, A2, B2).  Undo puts back the      *)
(* score, the server and each side's last server.                          *)
(*                                                                         *)
(* Sync: every change bumps a revision and the Watch sends the draft two   *)
(* ways at once: its application context (only the latest is kept and     *)
(* watchOS delivers it on its own once the phone is reachable) and, while  *)
(* reachable, an immediate message.  The two channels are not ordered with *)
(* respect to each other, so an older message can land after a newer       *)
(* context.  The phone offers to save the score only once a draft says the *)
(* match is complete.                                                      *)
(*                                                                         *)
(* Code modelled: apps/player/targets/DunaWatch/WatchScoringStore.swift    *)
(* (addPoint, undoLastPoint, nextServer, syncDraft) and                    *)
(* apps/player/modules/duna-watch-scoring/ios/DunaWatchScoringModule.swift *)
(* (receive, duna.scoreDraft).  Finding F35.                               *)
(***************************************************************************)
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS
  FixNewestDraft,  \* the phone keeps the newest revision of a draft
  MaxPoints,       \* rallies in a run (the match is complete at MaxPoints)
  MaxUndos         \* undos in a run

Sides == {"A", "B"}
Other(s) == IF s = "A" THEN "B" ELSE "A"
None == 2  \* "this side has not served yet in the set"

VARIABLES
  pts,      \* points per side
  server,   \* [side, player]
  last,     \* each side's player who served its last turn, or None
  hist,     \* saved states, one per point, for undo
  turns,    \* ghost: each side's service turns, the player who started it
  undos,    \* undos so far
  rev,      \* the Watch's draft revision
  ctx,      \* revision waiting in the application context (0: none)
  msgs,     \* revisions of messages in flight
  phone     \* the revision the phone holds (0: none)

vars == <<pts, server, last, hist, turns, undos, rev, ctx, msgs, phone>>

Total == pts["A"] + pts["B"]

Init ==
  /\ pts = [s \in Sides |-> 0]
  /\ \E s \in Sides, p \in {0, 1} :
       /\ server = [side |-> s, player |-> p]
       /\ last = [t \in Sides |-> IF t = s THEN p ELSE None]
       /\ turns = [t \in Sides |-> IF t = s THEN <<p>> ELSE <<>>]
  /\ hist = <<>>
  /\ undos = 0
  /\ rev = 0
  /\ ctx = 0
  /\ msgs = {}
  /\ phone = 0

(* The Watch's nextServer. *)
Next(w) ==
  IF server.side = w THEN server
  ELSE [side |-> w, player |-> IF last[w] = None THEN 0 ELSE 1 - last[w]]

(* Every change sends the draft both ways. *)
Send ==
  /\ rev' = rev + 1
  /\ ctx' = rev + 1
  /\ msgs' = msgs \cup {rev + 1}

Point(w) ==
  /\ Total < MaxPoints
  /\ LET n == Next(w) IN
       /\ server' = n
       /\ last' = [last EXCEPT ![n.side] = n.player]
       /\ turns' = IF n.side = server.side THEN turns
                   ELSE [turns EXCEPT ![n.side] = Append(@, n.player)]
  /\ pts' = [pts EXCEPT ![w] = @ + 1]
  /\ hist' = Append(hist, [pts |-> pts, server |-> server, last |-> last,
                           turns |-> turns])
  /\ Send
  /\ UNCHANGED <<undos, phone>>

Undo ==
  /\ Len(hist) > 0
  /\ undos < MaxUndos
  /\ LET h == hist[Len(hist)] IN
       /\ pts' = h.pts
       /\ server' = h.server
       /\ last' = h.last
       /\ turns' = h.turns
  /\ hist' = SubSeq(hist, 1, Len(hist) - 1)
  /\ undos' = undos + 1
  /\ Send
  /\ UNCHANGED phone

(* Which draft the phone stores when one arrives. *)
Store(r) ==
  IF FixNewestDraft THEN IF r > phone THEN r ELSE phone ELSE r

DeliverContext ==
  /\ ctx > 0
  /\ phone' = Store(ctx)
  /\ ctx' = 0
  /\ UNCHANGED <<pts, server, last, hist, turns, undos, rev, msgs>>

DeliverMessage ==
  /\ \E r \in msgs :
       /\ phone' = Store(r)
       /\ msgs' = msgs \ {r}
  /\ UNCHANGED <<pts, server, last, hist, turns, undos, rev, ctx>>

(* A message the phone never got (out of range): the context still has it. *)
LoseMessage ==
  /\ \E r \in msgs : msgs' = msgs \ {r}
  /\ UNCHANGED <<pts, server, last, hist, turns, undos, rev, ctx, phone>>

NextStep ==
  \/ \E w \in Sides : Point(w)
  \/ Undo
  \/ DeliverContext
  \/ DeliverMessage
  \/ LoseMessage

Spec == Init /\ [][NextStep]_vars /\ WF_vars(DeliverContext)
           /\ WF_vars(DeliverMessage \/ LoseMessage)

TypeOK ==
  /\ server.side \in Sides /\ server.player \in {0, 1}
  /\ phone \in 0..rev

(* A side's service turns alternate its two players. *)
ServeOrderAlternates ==
  \A s \in Sides : \A i \in 1..(Len(turns[s]) - 1) : turns[s][i] # turns[s][i + 1]

(* The server is the player who started the serving side's current turn. *)
ServerIsCurrentTurn ==
  /\ Len(turns[server.side]) > 0
  /\ server.player = turns[server.side][Len(turns[server.side])]
  /\ last[server.side] = server.player

(* Once everything sent has landed, the phone holds the Watch's latest score
   (so a finished match is always offered). *)
PhoneCaughtUp ==
  (ctx = 0 /\ msgs = {}) => phone = rev

EventuallyCaughtUp == <>[](phone = rev)
================================================================================
