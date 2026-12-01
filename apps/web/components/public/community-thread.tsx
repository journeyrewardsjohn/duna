"use client";

import type {
  CommunityCommentSummary,
  CommunitySubjectSummary,
} from "@duna/api";
import {
  Avatar,
  Button,
  Field,
  Icon,
  IconButton,
  SectionHeadline,
  Textarea,
} from "@duna/ui/tideline";
import { useId, useState, useTransition } from "react";
import {
  createCommunityCommentAction,
  deleteCommunityCommentAction,
} from "@/app/community-actions";
import Link from "@/components/site/site-link";

export interface ThreadAccess {
  readonly verified: boolean;
  readonly paidPremium: boolean;
  readonly canComment: boolean;
  readonly reason?: string;
}

function commentDate(value: string) {
  return new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

const LEADS: Record<CommunitySubjectSummary["type"], string> = {
  match:
    "Public conversation from verified Duna members, about this match only.",
  "live-stream":
    "Public conversation from verified Duna members watching this stream.",
  "pro-event":
    "Public conversation from verified Duna members following this event.",
  "prediction-market":
    "Public conversation from verified Duna members following this prediction market.",
};

const EMPTY: Record<CommunitySubjectSummary["type"], string> = {
  match: "Encouragement, questions and match analysis belong here.",
  "live-stream": "React to the play, ask a question or add some analysis.",
  "pro-event": "Share a takeaway, a question or a moment worth following.",
  "prediction-market":
    "Discuss the matchup and your reasoning, without trying to move the market.",
};

/**
 * A public thread about one match, stream or market: comments as hairline
 * rows, then the composer for a verified Player Premium member, or one line
 * that says why a visitor cannot post (sign in, or the server's reason).
 * Posting and removing go through the community server actions, which
 * check access and moderate; a held comment says so instead of appearing.
 */
export function CommunityThread({
  access,
  comments: initialComments,
  returnTo,
  subject,
  title = "Match conversation",
}: {
  readonly access?: ThreadAccess;
  readonly comments: readonly CommunityCommentSummary[];
  readonly returnTo: string;
  readonly subject: CommunitySubjectSummary;
  readonly title?: string;
}) {
  const [comments, setComments] = useState([...initialComments]);
  const [body, setBody] = useState("");
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();
  const headingId = useId();

  const post = () =>
    startTransition(async () => {
      setMessage("");
      const result = await createCommunityCommentAction({
        subject,
        body: body.trim(),
        idempotencyKey: crypto.randomUUID(),
        returnTo,
      });
      if (!result.ok) {
        setMessage(result.error);
        return;
      }
      setBody("");
      if (result.comment.status === "visible") {
        setComments((current) => [...current, result.comment]);
        setMessage("Posted publicly.");
      } else {
        setMessage("Your comment is being reviewed before it appears.");
      }
    });

  const remove = (commentId: string) =>
    startTransition(async () => {
      const result = await deleteCommunityCommentAction({
        subject,
        commentId,
        returnTo,
      });
      if (result.ok) {
        setComments((current) =>
          current.filter((item) => item.id !== commentId),
        );
        setMessage("Your comment was removed.");
      } else {
        setMessage(result.error);
      }
    });

  return (
    <section aria-labelledby={headingId} className="pub-thread">
      <div className="pub-head">
        <SectionHeadline id={headingId}>{title}</SectionHeadline>
        <p className="site-lead">{LEADS[subject.type]}</p>
      </div>
      {comments.length ? (
        <ol className="pub-thread__list">
          {comments.map((comment) => (
            <li className="pub-thread__item" key={comment.id}>
              <Avatar
                decorative
                name={comment.author.displayName}
                size="sm"
                src={comment.author.avatarUrl}
              />
              <div className="pub-thread__body">
                <p className="pub-thread__who">
                  <Link href={comment.author.publicPath} prefetch={false}>
                    {comment.author.displayName}
                  </Link>
                  <time className="td-num" dateTime={comment.createdAt}>
                    {commentDate(comment.createdAt)}
                  </time>
                </p>
                <p className="pub-thread__text">{comment.body}</p>
              </div>
              {comment.viewerCanDelete ? (
                <IconButton
                  disabled={pending}
                  label="Remove your comment"
                  onClick={() => remove(comment.id)}
                  variant="ghost"
                >
                  <Icon name="delete" size="inline" />
                </IconButton>
              ) : null}
            </li>
          ))}
        </ol>
      ) : (
        <p className="site-meta pub-thread__empty">{EMPTY[subject.type]}</p>
      )}

      {access?.canComment ? (
        <div className="pub-thread__composer">
          <Field label="Your comment">
            <Textarea
              maxLength={1500}
              onChange={(event) => setBody(event.target.value)}
              placeholder="Encouragement, analysis or a question"
              value={body}
            />
          </Field>
          <div className="site-actions">
            <Button
              disabled={!body.trim()}
              icon={<Icon name="send" size="control" />}
              loading={pending}
              onClick={post}
              variant="secondary"
            >
              Post
            </Button>
          </div>
        </div>
      ) : (
        <p className="site-meta pub-thread__gate">
          {access?.reason ?? (
            <>
              <Link
                href={`/sign-in?returnTo=${encodeURIComponent(returnTo)}`}
                prefetch={false}
              >
                Sign in
              </Link>{" "}
              with a verified Player Premium account to comment.
            </>
          )}
        </p>
      )}
      <p aria-live="polite" className="site-meta" role="status">
        {message}
      </p>
    </section>
  );
}
