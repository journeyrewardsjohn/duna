------------------------------- MODULE Streams -------------------------------
(***************************************************************************)
(* One Duna camera attached to a match: its stream row, its video row,     *)
(* the recorder heartbeat (lost / revive / dead), reports, removal, the    *)
(* provider's webhooks and every public read with the visibility gate.     *)
(*                                                                         *)
(* Code modelled: packages/api/src/services/live/streams.ts (attachStream, *)
(* touchStream, rowsOfMatch -> settled -> writeDeadCaptures,               *)
(* settleStaleCaptures, reportStream); services/live/stream-rules.ts       *)
(* (publicStreams, streamShows, streamPlay);                               *)
(* video-service.ts (handleCloudflareLiveWebhook, loadPublicVideos,        *)
(* loadVideoPlayback); video-link-gate.ts videoLinksBarredFromPublic.      *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS
  Relation,            \* the adder's relation to the match: "player" or "fan"
  Viewers,             \* people who can report
  FixShareGate,        \* share links are also barred from a removed camera (as built since F19; the owner keeps it)
  FixListGate,         \* the stream list re-checks the adder's Premium at read time (as built since F20)
  FixGuardedWebhook,   \* provider webhooks only move a video along its allowed transitions
  FixSweepDead         \* a job ends dead cameras (as built only the next reader does)

VARIABLES
  st,        \* stream row: none, live, ended, removed
  heard,     \* recorder: fresh (< 5 min), quiet (5 min to 6 h), dead (> 6 h)
  hidden,    \* hidden_at set by reports
  reports,   \* who reported
  vid,       \* video row: none, draft, live, processing, ready, deleted
  premium,   \* the adder's Premium is active
  share,     \* a share link exists
  sent,      \* provider events emitted so far (never forgotten: late and repeated delivery)
  recovered, \* history: a lost camera came back
  deleted    \* history: the owner deleted the video

vars == <<st, heard, hidden, reports, vid, premium, share, sent, recovered, deleted>>

Init ==
  /\ st = "none" /\ heard = "fresh" /\ hidden = FALSE /\ reports = {}
  /\ vid = "none" /\ premium = TRUE /\ share = FALSE /\ sent = {}
  /\ recovered = FALSE /\ deleted = FALSE

Attach ==
  /\ st = "none" /\ (Relation = "fan" => premium)
  /\ st' = "live" /\ heard' = "fresh" /\ vid' = "draft"
  /\ UNCHANGED <<hidden, reports, premium, share, sent, recovered, deleted>>

(* The phone starts or stops sending; the provider emits an event. *)
Emit(e) ==
  /\ st # "none" /\ e \notin sent
  /\ e = "disconnected" => "connected" \in sent
  /\ sent' = sent \cup {e}
  /\ UNCHANGED <<st, heard, hidden, reports, vid, premium, share, recovered, deleted>>

(* handleCloudflareLiveWebhook: no status guard and no event de-duplication. *)
Deliver(e) ==
  /\ e \in sent
  /\ vid' = IF e = "connected"
              THEN IF FixGuardedWebhook /\ vid \notin {"draft", "processing"} THEN vid ELSE "live"
              ELSE IF FixGuardedWebhook /\ vid # "live" THEN vid ELSE "processing"
  /\ UNCHANGED <<st, heard, hidden, reports, premium, share, sent, recovered, deleted>>

Ready ==
  /\ vid = "processing" /\ vid' = "ready"
  /\ UNCHANGED <<st, heard, hidden, reports, premium, share, sent, recovered, deleted>>

DeleteVideo ==
  /\ vid \in {"draft", "live", "processing", "ready"}
  /\ vid' = "deleted" /\ deleted' = TRUE
  /\ UNCHANGED <<st, heard, hidden, reports, premium, share, sent, recovered>>

(* Time passes without a touch. *)
Tick ==
  /\ st = "live" /\ heard # "dead"
  /\ heard' = (IF heard = "fresh" THEN "quiet" ELSE "dead")
  /\ UNCHANGED <<st, hidden, reports, vid, premium, share, sent, recovered, deleted>>

(* touchStream: one conditional update; a dead camera is not revived. *)
Touch ==
  /\ st = "live" /\ heard # "dead"
  /\ heard' = "fresh" /\ recovered' = (recovered \/ heard = "quiet")
  /\ UNCHANGED <<st, hidden, reports, vid, premium, share, sent, deleted>>

(* writeDeadCaptures, run by the next reader (or by a job when fixed). *)
EndDead ==
  /\ st = "live" /\ heard = "dead"
  /\ st' = "ended"
  /\ UNCHANGED <<heard, hidden, reports, vid, premium, share, sent, recovered, deleted>>

End ==
  /\ st = "live" /\ st' = "ended"
  /\ UNCHANGED <<heard, hidden, reports, vid, premium, share, sent, recovered, deleted>>

Remove ==
  /\ st \in {"live", "ended"} /\ st' = "removed"
  /\ UNCHANGED <<heard, hidden, reports, vid, premium, share, sent, recovered, deleted>>

Report(v) ==
  /\ st \in {"live", "ended"} /\ v \notin reports
  /\ reports' = reports \cup {v}
  /\ hidden' = (hidden \/ Cardinality(reports') >= 3)
  /\ UNCHANGED <<st, heard, vid, premium, share, sent, recovered, deleted>>

Keep ==
  /\ hidden /\ hidden' = FALSE
  /\ UNCHANGED <<st, heard, reports, vid, premium, share, sent, recovered, deleted>>

PremiumLapses ==
  /\ premium /\ premium' = FALSE
  /\ UNCHANGED <<st, heard, hidden, reports, vid, share, sent, recovered, deleted>>

MakeShareLink ==
  /\ vid \in {"live", "processing", "ready"} /\ ~share /\ share' = TRUE
  /\ UNCHANGED <<st, heard, hidden, reports, vid, premium, sent, recovered, deleted>>

Next ==
  \/ Attach \/ Ready \/ DeleteVideo \/ Tick \/ Touch \/ EndDead \/ End \/ Remove
  \/ Keep \/ PremiumLapses \/ MakeShareLink
  \/ \E e \in {"connected", "disconnected"} : Emit(e) \/ Deliver(e)
  \/ \E v \in Viewers : Report(v)

(* The phone keeps touching while it can; reads are not forced. *)
Fairness == WF_vars(Touch) /\ (FixSweepDead => WF_vars(EndDead))

Spec == Init /\ [][Next]_vars /\ Fairness

--------------------------------------------------------------------------
(* The read paths *)

PremiumBar == Relation = "fan" /\ ~premium
\* publicStreams -> streamShows
StreamListed ==
  /\ st \in {"live", "ended"} /\ ~hidden
  /\ (FixListGate => ~PremiumBar)
\* videoLinksBarredFromPublic
Barred == st = "removed" \/ PremiumBar
\* loadPublicVideos, loadMatchVideosForActor, loadVideoStudio.liveNow
VideoListed == vid \in {"live", "ready"} /\ ~Barred
\* loadVideoPlayback for a share-link holder (a linked player, filmed in the match, keeps access: not modelled)
SharePlays == vid \in {"live", "ready"} /\ share /\ (FixShareGate => st # "removed")

Lost == st = "live" /\ heard = "quiet"

TypeOK ==
  /\ st \in {"none", "live", "ended", "removed"}
  /\ heard \in {"fresh", "quiet", "dead"}
  /\ vid \in {"none", "draft", "live", "processing", "ready", "deleted"}

(* A camera the club removed is shown nowhere. *)
RemovedShowsNowhere == (st = "removed") => (~StreamListed /\ ~VideoListed /\ ~SharePlays)

(* A stream hidden by reports is not in the public list. *)
HiddenNotListed == hidden => ~StreamListed

(* A fan's camera is public only while their Premium is active. *)
LapsedFanNotPublic == PremiumBar => (~StreamListed /\ ~VideoListed)

(* A deleted video stays deleted. *)
DeletedStaysDeleted == deleted => (vid = "deleted")

(* Control: "a lost camera never comes back" must be FALSE (it can). *)
LostNeverRecovers == ~recovered

(* A lost camera returns, ends, or dies; it is never stuck as lost. *)
LostResolves == Lost ~> (heard # "quiet" \/ st # "live")

(* A dead camera's row is eventually ended. *)
DeadIsEnded == (st = "live" /\ heard = "dead") ~> (st # "live")

=============================================================================
