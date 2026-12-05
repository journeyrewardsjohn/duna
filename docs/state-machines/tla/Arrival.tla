------------------------------- MODULE Arrival -------------------------------
(***************************************************************************)
(* A person's location switches and the ETA they share.  Two changes to    *)
(* different switches at once (two devices, or a junior and a guardian),   *)
(* and an ETA report racing "stop sharing".                                *)
(*                                                                         *)
(* Code modelled: packages/api/src/services/arrival/index.ts               *)
(* (setLocationPreference, switchesOf, reportArrivalEta,                   *)
(* runArrivalRetention).                                                   *)
(***************************************************************************)
EXTENDS Naturals

CONSTANTS
  FixWriteOneSwitch,    \* a change writes only the switch it changes (as built since F27)
  FixConditionalEta     \* the ETA upsert re-checks the switch in the same statement

Keys == {"eta", "arrival", "nearby"}
\* Two writers, each changing a different switch once.
Writers == {"w1", "w2"}
KeyOf(w) == IF w = "w1" THEN "eta" ELSE "nearby"
ValOf(w) == IF w = "w1" THEN FALSE ELSE TRUE

VARIABLES
  sw,      \* location_preferences: sw[k]
  wpc,     \* wpc[w]: idle, read, wrote, done
  snap,    \* snap[w]: the three switches as the writer read them
  eta,     \* an arrival_etas row exists
  rpc      \* the ETA report: idle, checked, done

vars == <<sw, wpc, snap, eta, rpc>>

Init ==
  /\ sw = [k \in Keys |-> k = "eta"]    \* sharing ETA is on; the others are off
  /\ wpc = [w \in Writers |-> "idle"]
  /\ snap = [w \in Writers |-> sw]
  /\ eta = FALSE /\ rpc = "idle"

(* setLocationPreference step 3: read all three switches. *)
SetRead(w) ==
  /\ wpc[w] = "idle"
  /\ wpc' = [wpc EXCEPT ![w] = "read"] /\ snap' = [snap EXCEPT ![w] = sw]
  /\ UNCHANGED <<sw, eta, rpc>>

(* step 4: upsert all three (next = { ...before, [key]: value }). *)
SetWrite(w) ==
  /\ wpc[w] = "read"
  /\ sw' = (IF FixWriteOneSwitch THEN [sw EXCEPT ![KeyOf(w)] = ValOf(w)]
                                 ELSE [snap[w] EXCEPT ![KeyOf(w)] = ValOf(w)])
  /\ wpc' = [wpc EXCEPT ![w] = "wrote"]
  /\ UNCHANGED <<snap, eta, rpc>>

(* step 5: turning ETA sharing off deletes what was shared (a separate commit). *)
SetCleanUp(w) ==
  /\ wpc[w] = "wrote"
  /\ eta' = (IF KeyOf(w) = "eta" /\ ~ValOf(w) THEN FALSE ELSE eta)
  /\ wpc' = [wpc EXCEPT ![w] = "done"]
  /\ UNCHANGED <<sw, snap, rpc>>

(* reportArrivalEta step 2: read the switch ... *)
ReportCheck ==
  /\ rpc = "idle" /\ sw["eta"]
  /\ rpc' = "checked"
  /\ UNCHANGED <<sw, wpc, snap, eta>>

(* ... step 5: upsert the row. *)
ReportWrite ==
  /\ rpc = "checked"
  /\ eta' = (IF FixConditionalEta THEN sw["eta"] \/ eta ELSE TRUE)
  /\ rpc' = "done"
  /\ UNCHANGED <<sw, wpc, snap>>

Next ==
  \/ ReportCheck \/ ReportWrite
  \/ \E w \in Writers : SetRead(w) \/ SetWrite(w) \/ SetCleanUp(w)

Spec == Init /\ [][Next]_vars

--------------------------------------------------------------------------
Quiet == (\A w \in Writers : wpc[w] = "done") /\ rpc # "checked"

(* When both changes have finished, each switch has the value it was given. *)
EveryChangeSticks == Quiet => (\A w \in Writers : sw[KeyOf(w)] = ValOf(w))

(* With sharing off and nothing in flight, nothing shared is left. *)
OffMeansDeleted == (Quiet /\ ~sw["eta"]) => ~eta

=============================================================================
