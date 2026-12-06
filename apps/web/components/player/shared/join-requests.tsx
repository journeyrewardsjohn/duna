"use client";

/**
 * Requests to join a match outside its Sand Rating range: a card per
 * request with the server's tally and Approve / Decline for those who may
 * decide; for the person who asked, the state of their request (approved is
 * a moment, then straight on to booking; declined is kind, with other games
 * to look at); and the short form that sends a request. Who may decide, the
 * tally and the outcome are the server's.
 */
import type { MatchStatusOutput } from "@duna/api";
import { JOIN_REQUEST_NOTE_MAX } from "@duna/core";
import { report } from "@duna/observability";
import {
  Avatar,
  Button,
  Card,
  Field,
  OutcomeMoment,
  StatusChip,
  Surface,
  Textarea,
  riseClassName,
  useAction,
} from "@duna/ui/tideline";
import { useEffect, useState } from "react";
import { ActionError, unwrap } from "../action-result";
import { requestToJoinAction, voteOnJoinRequestAction } from "./actions";
import {
  ratingRangeWords,
  requestStateWords,
  type JoinRequest,
} from "./shared-model";
import "./shared.css";

export type MatchStatus = MatchStatusOutput;

/** One request, with the tally and (for those who may decide) the answer. */
export function JoinRequestCard({
  request: initial,
  showMatch = false,
  onChanged,
}: {
  readonly request: JoinRequest;
  /** Name the match (the Messages thread lists several). */
  readonly showMatch?: boolean;
  readonly onChanged?: (request: JoinRequest) => void;
}) {
  const [request, setRequest] = useState(initial);
  useEffect(() => setRequest(initial), [initial]);
  const vote = useAction(
    async (context, choice: "approve" | "decline") =>
      unwrap(
        await voteOnJoinRequestAction({
          requestId: request.id,
          vote: choice,
          idempotencyKey: context.idempotencyKey,
        }),
      ),
    {
      messages: {
        success: (result) =>
          result.status === "approved"
            ? `${result.requester.displayName} is approved`
            : result.status === "declined"
              ? "Request declined"
              : `Your answer is in. ${result.tally}.`,
        error: (error) =>
          error instanceof ActionError
            ? error.message
            : "That didn’t go through. Nothing changed.",
      },
      report: (error) => report(error, { event: "web.shared.vote_failed" }),
      onSuccess: (result) => {
        setRequest(result);
        onChanged?.(result);
      },
    },
  );
  const name = request.requester.displayName;
  const range = ratingRangeWords(request.ratingRange);
  const state = requestStateWords(request);

  if (request.viewerIsRequester) {
    return <OwnRequest request={request} showMatch={showMatch} />;
  }
  return (
    <Card
      aria-label={`${name}’s request to join ${request.matchTitle}`}
      className="sb-request"
      data-testid="join-request"
      role="group"
    >
      <div className="sb-request__head">
        <Avatar
          decorative
          name={name}
          size="sm"
          {...(request.requester.avatarUrl
            ? { src: request.requester.avatarUrl }
            : {})}
        />
        <span className="sb-request__who">
          <b>
            {name}
            {request.requester.junior ? " · Junior" : ""}
          </b>
          <span className="sb-quiet td-num">
            Sand Rating {request.rating.toFixed(1)}
            {range ? ` · this match is ${range}` : ""}
            {showMatch ? ` · ${request.matchTitle}` : ""}
          </span>
        </span>
        <StatusChip tone={state.tone}>{state.label}</StatusChip>
      </div>
      {request.note ? (
        <p className="sb-request__note">“{request.note}”</p>
      ) : null}
      <div className="sb-request__foot">
        <span
          aria-live="polite"
          className={`sb-request__tally ${riseClassName()}`}
          data-testid="join-request-tally"
          key={request.tally}
        >
          {request.tally}
        </span>
        {request.mayDecide ? (
          <span className="sb-actions">
            <Button
              aria-label={`Approve ${name}`}
              disabled={vote.pending}
              onClick={() => void vote.run("approve")}
              variant="primary"
            >
              Approve
            </Button>
            <Button
              aria-label={`Decline ${name}`}
              disabled={vote.pending}
              onClick={() => void vote.run("decline")}
              variant="secondary"
            >
              Decline
            </Button>
          </span>
        ) : request.myVote ? (
          <span className="sb-quiet">
            You {request.myVote === "approve" ? "approved" : "declined"}.
          </span>
        ) : null}
      </div>
    </Card>
  );
}

/** The requester's own view of their request. */
function OwnRequest({
  request,
  showMatch,
}: {
  readonly request: JoinRequest;
  readonly showMatch: boolean;
}) {
  const match = showMatch ? request.matchTitle : "this match";
  if (request.status === "approved") {
    return (
      <Surface
        className="sb-approved"
        data-testid="join-request-approved"
        radius="card"
        variant="night-court"
      >
        <OutcomeMoment kind="rally" label="Approved" powder size="sm" />
        <p className="sb-approved__title">You’re approved to join {match}.</p>
        <p className="sb-approved__text">Book your place now so it is yours.</p>
        <Button
          href={`/app/checkout/${encodeURIComponent(request.matchSlug)}`}
          variant="secondary"
        >
          Book my place
        </Button>
      </Surface>
    );
  }
  if (request.status === "declined") {
    return (
      <Card className="sb-request" data-testid="join-request-declined">
        <p className="sb-next">
          Not this time. The players kept {match} inside its Sand Rating range,
          and that is no reflection on you.
        </p>
        <div className="sb-actions">
          <Button href="/app/discover" variant="secondary">
            Find games near your level
          </Button>
        </div>
      </Card>
    );
  }
  const state = requestStateWords(request);
  return (
    <Card className="sb-request" data-testid="join-request-own">
      <div className="sb-request__foot">
        <span className="sb-next">Your request to join {match}</span>
        <StatusChip tone={state.tone}>{state.label}</StatusChip>
      </div>
      {request.status === "requested" ? (
        <p className="sb-quiet td-num">
          {request.tally}. You’ll hear as soon as it is decided, and nothing is
          charged until you book.
        </p>
      ) : null}
    </Card>
  );
}

/**
 * "Request to join", offered when the server refused a join for Sand Rating
 * and said a request is possible. One optional short note.
 */
export function RequestToJoin({
  pickupSessionId,
  subjectPersonId,
  reason,
  matchHref,
}: {
  readonly pickupSessionId: string;
  readonly subjectPersonId?: string;
  /** The server's own words for why the join was refused. */
  readonly reason?: string;
  readonly matchHref?: string;
}) {
  const [note, setNote] = useState("");
  const [sent, setSent] = useState(false);
  const send = useAction(
    async (context) =>
      unwrap(
        await requestToJoinAction({
          pickupSessionId,
          ...(subjectPersonId ? { subjectPersonId } : {}),
          note,
          idempotencyKey: context.idempotencyKey,
        }),
      ),
    {
      messages: {
        success: "Request sent",
        error: (error) =>
          error instanceof ActionError
            ? error.message
            : "The request didn’t go through. Nothing was sent.",
      },
      report: (error) =>
        report(error, { event: "web.shared.request_to_join_failed" }),
      onSuccess: () => setSent(true),
    },
  );
  if (sent) {
    return (
      <Card
        className={`sb-request ${riseClassName()}`}
        data-testid="request-sent"
        role="status"
      >
        <p className="sb-next">
          Your request is with the match. The owner, or the players, decide.
        </p>
        <p className="sb-quiet">
          You’ll hear as soon as it is decided. Nothing is charged until you
          book your place.
        </p>
        {matchHref ? (
          <div className="sb-actions">
            <Button href={matchHref} variant="secondary">
              Back to the match
            </Button>
          </div>
        ) : null}
      </Card>
    );
  }
  return (
    <Card className="sb-request" data-testid="request-to-join">
      {reason ? <p className="sb-next">{reason}</p> : null}
      <p className="sb-quiet">
        You can ask to join anyway. The people in the match decide, and nothing
        is charged unless they say yes and you book.
      </p>
      <Field
        hint={`Up to ${JOIN_REQUEST_NOTE_MAX} characters.`}
        label="A note to the match"
        optional
      >
        <Textarea
          maxLength={JOIN_REQUEST_NOTE_MAX}
          onChange={(event) => setNote(event.currentTarget.value)}
          rows={2}
          value={note}
        />
      </Field>
      <div className="sb-actions">
        <Button
          disabled={send.pending}
          onClick={() => void send.run()}
          variant="primary"
        >
          Request to join
        </Button>
      </div>
    </Card>
  );
}
