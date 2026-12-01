"use client";

/**
 * Someone reported a match with a guest in it and sent the guest this link
 * (`/join/match/[inviteToken]`): the score, where, what joining does to the
 * Sand Rating, then "which guest are you" and one action.
 */
import { report } from "@duna/observability";
import {
  Button,
  Field,
  Input,
  Notice,
  Rise,
  useAction,
} from "@duna/ui/tideline";
import { useId, useState } from "react";
import { claimMatchParticipantInvitationAction } from "@/app/(next)/(site)/join/match/[inviteToken]/actions";
import { unwrap } from "@/components/player/action-result";
import { JoinFrame } from "./join-frame";
import { errorWords, JoinClosed, JoinRefused } from "./join-states";

interface MatchParticipantInvitation {
  readonly matchId: string;
  readonly invitedName: string;
  readonly reporterName: string;
  readonly opponentNames: readonly string[];
  readonly playedAt: string;
  readonly venueName: string;
  readonly sets: readonly { readonly a: number; readonly b: number }[];
  readonly status: "pending" | "claimed" | "expired" | "cancelled";
  readonly expiresAt: string;
  readonly appDeepLink: string;
  readonly availablePlayers: readonly {
    readonly personId: string;
    readonly displayName: string;
    readonly side: "A" | "B";
  }[];
}

export function MatchInvitation({
  invitation,
  inviteToken,
  signedIn,
}: {
  readonly invitation: MatchParticipantInvitation;
  readonly inviteToken: string;
  readonly signedIn: boolean;
}) {
  const selectId = useId();
  const alreadyClaimed =
    invitation.status === "claimed" && invitation.availablePlayers.length === 0;
  const [complete, setComplete] = useState(alreadyClaimed);
  const [justClaimed, setJustClaimed] = useState(false);
  const [selectedPersonId, setSelectedPersonId] = useState(
    invitation.availablePlayers[0]?.personId ?? "",
  );
  const selectedPlayer = invitation.availablePlayers.find(
    (player) => player.personId === selectedPersonId,
  );
  const [correctedDisplayName, setCorrectedDisplayName] = useState("");
  const returnPath = `/join/match/${encodeURIComponent(inviteToken)}`;
  const opponentLabel =
    invitation.opponentNames.join(" & ") || "your opponents";
  const claim = useAction(
    async ({ idempotencyKey }) =>
      unwrap(
        await claimMatchParticipantInvitationAction({
          inviteToken,
          provisionalPersonId: selectedPersonId,
          correctedDisplayName: correctedDisplayName.trim() || undefined,
          idempotencyKey,
        }),
      ),
    {
      onSuccess: () => {
        setComplete(true);
        setJustClaimed(true);
      },
      report: (error) =>
        report(error, { event: "web.join.match_claim_failed" }),
    },
  );
  const closed =
    invitation.status === "expired" || invitation.status === "cancelled";

  return (
    <JoinFrame
      facts={[
        {
          icon: "score",
          title: (
            <>
              Final score{" "}
              <span className="jn-fact__figure">
                {invitation.sets.length > 0
                  ? invitation.sets.map((set) => `${set.a}–${set.b}`).join("  ")
                  : "Result recorded"}
              </span>
            </>
          ),
          text: (
            <time dateTime={invitation.playedAt}>
              {new Date(invitation.playedAt).toLocaleDateString("en-US", {
                month: "short",
                day: "numeric",
                year: "numeric",
              })}
            </time>
          ),
        },
        {
          icon: "pin",
          title: invitation.venueName,
          text: "Reported match location",
        },
        {
          icon: "policy",
          title: "Sand Rating stays protected",
          text: "This match will not affect Sand Rating until every required player joins Duna and the result is confirmed.",
        },
      ]}
      from={`Match reported by ${invitation.reporterName}`}
      lead={`Your match against ${opponentLabel} has been reported in Duna. Join now to see your rating and track your progress for free.`}
      title={
        complete
          ? "This match is yours."
          : invitation.availablePlayers.length > 1
            ? "Choose your place in this match."
            : `${selectedPlayer?.displayName ?? invitation.invitedName}, your result is waiting.`
      }
    >
      {claim.status === "error" ? (
        <JoinRefused
          message={errorWords(
            claim.error,
            "This match invitation could not be accepted.",
          )}
          reference={claim.reference}
          signInHref={`/sign-in?returnTo=${encodeURIComponent(returnPath)}`}
        />
      ) : null}
      {!complete && !closed && invitation.availablePlayers.length > 0 ? (
        signedIn ? (
          <div className="jn-fields">
            <div className="td-field">
              <label className="td-field__label" htmlFor={selectId}>
                Which guest are you?
              </label>
              <select
                className="jn-select"
                id={selectId}
                onChange={(event) => {
                  setSelectedPersonId(event.target.value);
                  setCorrectedDisplayName("");
                }}
                value={selectedPersonId}
              >
                {invitation.availablePlayers.map((player) => (
                  <option key={player.personId} value={player.personId}>
                    {player.displayName} · Team {player.side}
                  </option>
                ))}
              </select>
            </div>
            <Field label="Correct your Duna profile name if needed" optional>
              <Input
                autoComplete="name"
                onValueChange={(value) =>
                  setCorrectedDisplayName(String(value ?? ""))
                }
                placeholder={selectedPlayer?.displayName}
                value={correctedDisplayName}
              />
            </Field>
            <div className="jn-actions">
              <Button
                {...claim.buttonProps}
                data-agent-confirm="Connects this Duna profile to the reported match"
                disabled={!selectedPersonId}
                size="lg"
                variant="primary"
              >
                Claim my place in this match
              </Button>
            </div>
          </div>
        ) : (
          <div className="jn-actions">
            <Button
              href={`/sign-up?returnTo=${encodeURIComponent(returnPath)}`}
              size="lg"
              variant="primary"
            >
              Join Duna to see the result
            </Button>
            <Button
              href={`/sign-in?returnTo=${encodeURIComponent(returnPath)}`}
              size="lg"
              variant="secondary"
            >
              I already have Duna
            </Button>
          </div>
        )
      ) : null}
      {!complete &&
      !closed &&
      invitation.availablePlayers.length === 0 &&
      invitation.status === "pending" ? (
        <Notice title="Every guest place is taken" tone="info">
          The guests in this match have all been claimed. If one of them should
          be you, ask {invitation.reporterName} to send it again.
          <div className="jn-actions">
            <Button href="/app/matches" size="sm" variant="secondary">
              Your results
            </Button>
          </div>
        </Notice>
      ) : null}
      <JoinClosed
        cancelled="This match invitation was cancelled."
        expired={`This match invitation expired. Ask ${invitation.reporterName} to send it again.`}
        status={invitation.status}
      />
      {complete ? (
        <Rise>
          <Notice
            role="status"
            title={
              justClaimed
                ? "Your Duna profile is now connected to this match."
                : "This place was already claimed"
            }
            tone="positive"
          >
            {justClaimed
              ? "The result still needs player confirmation before any eligible rating update."
              : "If that was you, the match is in your results. If it wasn’t, ask the person who reported it to send it again."}
            <div className="jn-actions">
              <Button
                href={`/app/matches/${invitation.matchId}`}
                size="sm"
                variant="primary"
              >
                Open match in Duna
              </Button>
            </div>
          </Notice>
        </Rise>
      ) : null}
    </JoinFrame>
  );
}
