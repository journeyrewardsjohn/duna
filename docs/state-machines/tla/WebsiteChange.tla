--------------------------- MODULE WebsiteChange ---------------------------
(***************************************************************************)
(* A club's bespoke website: changes asked of Duna (or sent by a club's    *)
(* own assistant), each on its own preview; an owner's publish, undo and   *)
(* restore; the workers that write, build and deploy; and Duna staff who   *)
(* push to the same live branch by hand.                                   *)
(*                                                                         *)
(* Code modelled: packages/api/src/services/website-workspace/workspace.ts *)
(* (createChange, sendMessage, refreshChange, discardChange,               *)
(* publishChange, goBack, recordLive, connectWebsite) and worker.ts        *)
(* (edit, build, publish, putBranchBack, runWork, runPublish).             *)
(*                                                                         *)
(* A commit is what the club has changed (a set of changes) and how many   *)
(* pieces of staff work it holds. Database steps are atomic: each holds    *)
(* the site's source row. A worker's step is two actions, taking the work  *)
(* and saving it, so a discard, a publish or a crash can fall between.     *)
(* Leases outlast a run (LEASE_MS > the route's maxDuration), so a worker  *)
(* whose lease ran out is gone.                                            *)
(***************************************************************************)
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS
  Changes,
  MaxRounds,      \* how often one change is worked on
  MaxVersions,    \* how many versions go live (a bound on the model)
  MaxStaff,       \* how much work staff push by hand
  MaxCrashes,     \* how many runs die half way
  StaffWait,      \* staff push and deploy only while nothing is publishing
  FixStatusFollowsLive  \* undo and restore set every change's status from the
                        \* version that is live now, not only the undone one's

None == [club |-> {}, staff |-> 99]   \* no commit

VARIABLES
  live,      \* website_sources.live_commit: the version Duna records as live
  branch,    \* the live branch's newest commit in the repository
  hosted,    \* the commit visitors get
  events,    \* website_publish_events, oldest first: [commit, change]
  status,    \* [Changes -> a change's status]
  phase,     \* [Changes -> idle | edit | build]
  base,      \* [Changes -> the live commit its preview was built on]
  head,      \* [Changes -> its preview's commit]
  run,       \* [Changes -> the live commit a running editor started from, or None]
  round,     \* [Changes -> Nat]
  paying,    \* [Changes -> BOOLEAN]: this round reserved credits
  charged,   \* [Changes -> Nat]: rounds paid for
  previews,  \* [Changes -> Nat]: paid rounds that ended in a preview
  job,       \* the newest website_publish_jobs row
  approved,  \* changes an owner confirmed publishing
  crashes

vars == <<live, branch, hosted, events, status, phase, base, head, run, round,
          paying, charged, previews, job, approved, crashes>>
work == <<phase, base, head, run, round, paying, charged, previews>>

NoJob == [status |-> "none", kind |-> "none", change |-> "none",
          base |-> None, target |-> None]
Publishing == job.status \in {"queued", "deploying"}
Open(c) == status[c] \in {"working", "ready", "old", "failed"}

Init ==
  LET first == [club |-> {}, staff |-> 0] IN
  /\ live = first /\ branch = first /\ hosted = first
  /\ events = <<[commit |-> first, change |-> "none"]>>
  /\ status = [c \in Changes |-> "none"]
  /\ phase = [c \in Changes |-> "idle"]
  /\ base = [c \in Changes |-> None]
  /\ head = [c \in Changes |-> None]
  /\ run = [c \in Changes |-> None]
  /\ round = [c \in Changes |-> 0]
  /\ paying = [c \in Changes |-> FALSE]
  /\ charged = [c \in Changes |-> 0]
  /\ previews = [c \in Changes |-> 0]
  /\ job = NoJob
  /\ approved = {}
  /\ crashes = 0

---------------------------------------------------------------------------
(* People *)

(* createChange, sendMessage and refreshChange: a new round. *)
Ask(c) ==
  /\ round[c] < MaxRounds /\ phase[c] = "idle"
  /\ status[c] = "none" \/ (Open(c) /\ ~(Publishing /\ job.change = c))
  /\ status' = [status EXCEPT ![c] = "working"]
  /\ phase' = [phase EXCEPT ![c] = "edit"]
  /\ round' = [round EXCEPT ![c] = @ + 1]
  /\ UNCHANGED <<live, branch, hosted, events, base, head, run, paying, charged,
                 previews, job, approved, crashes>>

(* discardChange: takes the lease away and gives the reservation back. *)
Discard(c) ==
  /\ Open(c) /\ ~(Publishing /\ job.change = c)
  /\ status' = [status EXCEPT ![c] = "discarded"]
  /\ phase' = [phase EXCEPT ![c] = "idle"]
  /\ run' = [run EXCEPT ![c] = None]
  /\ paying' = [paying EXCEPT ![c] = FALSE]
  /\ UNCHANGED <<live, branch, hosted, events, base, head, round, charged,
                 previews, job, approved, crashes>>

(* publishChange: an owner, on a preview of exactly the next version. *)
AskPublish(c) ==
  /\ status[c] = "ready" /\ base[c] = live /\ ~Publishing
  /\ Len(events) < MaxVersions
  /\ job' = [status |-> "queued", kind |-> "publish", change |-> c,
             base |-> live, target |-> head[c]]
  /\ approved' = approved \cup {c}
  /\ UNCHANGED <<live, branch, hosted, events, status, work, crashes>>

(* goBack: the club's files of an earlier version, Duna's as they are. *)
GoBack(v, kind) ==
  /\ ~Publishing /\ Len(events) < MaxVersions /\ v < Len(events)
  /\ kind = "undo" => v = Len(events) - 1
  /\ events[v].commit.club # live.club
  /\ job' = [status |-> "queued", kind |-> kind,
             change |-> IF kind = "undo" THEN events[Len(events)].change ELSE "none",
             base |-> live,
             target |-> [club |-> events[v].commit.club, staff |-> live.staff]]
  /\ UNCHANGED <<live, branch, hosted, events, status, work, approved, crashes>>

---------------------------------------------------------------------------
(* The worker on a change *)

StartEdit(c) ==
  /\ phase[c] = "edit" /\ run[c] = None
  /\ run' = [run EXCEPT ![c] = live]
  /\ paying' = [paying EXCEPT ![c] = TRUE]   \* reserveCredits is idempotent
  /\ UNCHANGED <<live, branch, hosted, events, status, phase, base, head, round,
                 charged, previews, job, approved, crashes>>

SaveEdit(c) ==
  /\ phase[c] = "edit" /\ run[c] # None
  /\ base' = [base EXCEPT ![c] = run[c]]
  /\ head' = [head EXCEPT ![c] = [run[c] EXCEPT !.club = @ \cup {c}]]
  /\ phase' = [phase EXCEPT ![c] = "build"]
  /\ run' = [run EXCEPT ![c] = None]
  /\ UNCHANGED <<live, branch, hosted, events, status, round, paying, charged,
                 previews, job, approved, crashes>>

(* endRound: refused, a question, or out of attempts. *)
EndRound(c) ==
  /\ phase[c] = "build" \/ (phase[c] = "edit" /\ run[c] # None)
  /\ phase' = [phase EXCEPT ![c] = "idle"]
  /\ run' = [run EXCEPT ![c] = None]
  /\ paying' = [paying EXCEPT ![c] = FALSE]
  /\ status' = [status EXCEPT ![c] = "failed"]
  /\ UNCHANGED <<live, branch, hosted, events, base, head, round, charged,
                 previews, job, approved, crashes>>

CrashEdit(c) ==
  /\ run[c] # None /\ crashes < MaxCrashes
  /\ run' = [run EXCEPT ![c] = None]
  /\ crashes' = crashes + 1
  /\ UNCHANGED <<live, branch, hosted, events, status, phase, base, head, round,
                 paying, charged, previews, job, approved>>

(* The preview is ready: it is the next version, or already out of date. *)
FinishBuild(c) ==
  /\ phase[c] = "build"
  /\ phase' = [phase EXCEPT ![c] = "idle"]
  /\ status' = [status EXCEPT ![c] = IF base[c] = live THEN "ready" ELSE "old"]
  /\ charged' = [charged EXCEPT ![c] = @ + (IF paying[c] THEN 1 ELSE 0)]
  /\ previews' = [previews EXCEPT ![c] = @ + 1]
  /\ paying' = [paying EXCEPT ![c] = FALSE]
  /\ UNCHANGED <<live, branch, hosted, events, base, head, run, round, job,
                 approved, crashes>>

---------------------------------------------------------------------------
(* The worker on a publish. Each step can be the last before a crash: the  *)
(* next run reads the job and the branch again and goes on from there.     *)

MoveBranch ==
  /\ job.status = "queued" /\ branch = job.base
  /\ branch' = job.target
  /\ UNCHANGED <<live, hosted, events, status, work, job, approved, crashes>>

StartDeploy ==
  /\ job.status = "queued" /\ branch = job.target
  /\ job' = [job EXCEPT !.status = "deploying"]
  /\ UNCHANGED <<live, branch, hosted, events, status, work, approved, crashes>>

(* The branch is neither: staff pushed. Nothing of theirs is overwritten. *)
RefuseMoved ==
  /\ job.status = "queued" /\ branch \notin {job.base, job.target}
  /\ job' = [job EXCEPT !.status = "failed"]
  /\ UNCHANGED <<live, branch, hosted, events, status, work, approved, crashes>>

(* Hosting refuses to start, or the deployment fails: the branch goes back *)
(* to what hosting still serves, unless staff pushed on top.               *)
Fail ==
  /\ Publishing /\ hosted # job.target
  /\ job.status = "queued" => branch = job.target
  /\ branch' = IF branch = job.target THEN job.base ELSE branch
  /\ job' = [job EXCEPT !.status = "failed"]
  /\ UNCHANGED <<live, hosted, events, status, work, approved, crashes>>

Serve ==
  /\ job.status = "deploying" /\ hosted # job.target
  /\ hosted' = job.target
  /\ UNCHANGED <<live, branch, events, status, work, job, approved, crashes>>

(* recordLive. Every other ready preview is of an older site now. *)
StatusAfter(c) ==
  IF status[c] = "ready" /\ ~(job.kind = "publish" /\ job.change = c) THEN "old"
  ELSE IF job.kind = "publish" /\ job.change = c THEN "published"
  ELSE IF FixStatusFollowsLive THEN
    IF status[c] \in {"published", "undone"}
      THEN IF c \in job.target.club THEN "published" ELSE "undone"
      ELSE status[c]
  ELSE IF job.kind = "undo" /\ job.change = c THEN "undone"
  ELSE status[c]

Record ==
  /\ job.status = "deploying" /\ hosted = job.target
  /\ live' = job.target
  /\ events' = Append(events, [commit |-> job.target, change |-> job.change])
  /\ status' = [c \in Changes |-> StatusAfter(c)]
  /\ job' = [job EXCEPT !.status = "published"]
  /\ UNCHANGED <<branch, hosted, work, approved, crashes>>

---------------------------------------------------------------------------
(* Duna staff, by hand: push to the live branch, deploy it, connect again. *)

StaffPush ==
  /\ branch.staff < MaxStaff /\ Len(events) < MaxVersions
  /\ StaffWait => ~Publishing
  /\ branch' = [branch EXCEPT !.staff = @ + 1]
  /\ UNCHANGED <<live, hosted, events, status, work, job, approved, crashes>>

StaffDeploy ==
  /\ branch.staff > hosted.staff
  /\ StaffWait => ~Publishing
  /\ hosted' = branch
  /\ UNCHANGED <<live, branch, events, status, work, job, approved, crashes>>

StaffConnect ==
  /\ ~Publishing /\ hosted = branch /\ live # branch
  /\ live' = branch
  /\ events' = Append(events, [commit |-> branch, change |-> "none"])
  /\ status' = [c \in Changes |-> IF status[c] = "ready" THEN "old" ELSE status[c]]
  /\ UNCHANGED <<branch, hosted, work, job, approved, crashes>>

Next ==
  \/ \E c \in Changes : Ask(c) \/ Discard(c) \/ AskPublish(c) \/ StartEdit(c)
       \/ SaveEdit(c) \/ EndRound(c) \/ CrashEdit(c) \/ FinishBuild(c)
  \/ \E v \in 1..Len(events) : GoBack(v, "undo") \/ GoBack(v, "restore")
  \/ MoveBranch \/ StartDeploy \/ RefuseMoved \/ Fail \/ Serve \/ Record
  \/ StaffPush \/ StaffDeploy \/ StaffConnect

(* People are never forced to act; the cron and hosting do their part. *)
Fairness ==
  /\ \A c \in Changes : WF_vars(StartEdit(c)) /\ WF_vars(SaveEdit(c) \/ EndRound(c))
                        /\ WF_vars(FinishBuild(c) \/ EndRound(c))
  /\ WF_vars(MoveBranch \/ StartDeploy \/ RefuseMoved)
  /\ WF_vars(Serve \/ Fail) /\ WF_vars(Record)

Spec == Init /\ [][Next]_vars /\ Fairness

---------------------------------------------------------------------------
(* Safety *)

Statuses == {"none", "working", "ready", "old", "failed", "discarded",
             "published", "undone"}
TypeOK ==
  /\ status \in [Changes -> Statuses]
  /\ phase \in [Changes -> {"idle", "edit", "build"}]
  /\ job.status \in {"none", "queued", "deploying", "failed", "published"}
  /\ approved \subseteq Changes

(* Visitors only ever get changes an owner confirmed. *)
OnlyApprovedIsLive == hosted.club \subseteq approved

(* "Ready to review" is a preview of exactly what publishing would give. *)
ReadyIsTheNextVersion ==
  \A c \in Changes : status[c] = "ready" =>
    /\ base[c] = live
    /\ head[c] = [live EXCEPT !.club = @ \cup {c}]

(* A discarded change is worked on by no one and goes live never. *)
DiscardedIsOver ==
  \A c \in Changes : status[c] = "discarded" =>
    phase[c] = "idle" /\ run[c] = None /\ ~(Publishing /\ job.change = c)

(* Money: nothing stays reserved once a round ends, and only a round that  *)
(* gave a preview is paid for.                                             *)
CreditsExact ==
  \A c \in Changes :
    /\ phase[c] = "idle" => ~paying[c]
    /\ charged[c] <= previews[c] /\ previews[c] <= round[c]

(* With nothing on its way, the branch, the record and what visitors get   *)
(* agree, but for staff work not connected yet.                            *)
Settled ==
  ~Publishing => /\ branch = live \/ branch.staff > live.staff
                 /\ hosted = live \/ hosted.staff > live.staff

(* What the changes list says about a change that was once live is true. *)
StatusMatchesLive ==
  \A c \in Changes :
    /\ status[c] = "published" => c \in live.club
    /\ status[c] = "undone" => c \notin live.club

(* Undo, restore and publish never take staff work away from visitors. *)
StaffWorkStays == [][hosted'.staff >= hosted.staff]_vars
(* The version history is only added to. *)
HistoryGrows ==
  [][Len(events') >= Len(events) /\ SubSeq(events', 1, Len(events)) = events]_vars

(* Liveness: work and publishes always end. *)
WorkEnds == \A c \in Changes : status[c] = "working" ~> status[c] # "working"
PublishEnds == Publishing ~> ~Publishing

(* Witnesses, each violated to show the model reaches the case. *)
NoRestoreBringsBack ==
  ~(Len(events) > 3 /\ events[Len(events)].change = "none"
    /\ job.kind = "restore" /\ live.club = Changes)
NoStaffUnderAPublish == ~(job.status = "failed" /\ branch.staff > live.staff)
=============================================================================
