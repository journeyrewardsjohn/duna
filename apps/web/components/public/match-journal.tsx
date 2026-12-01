"use client";

import type { MatchJournalWorkspace } from "@duna/api";
import {
  Button,
  Field,
  Icon,
  SectionHeadline,
  Textarea,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  claimMatchNoteShareAction,
  createMatchJournalNoteAction,
  createMatchNoteShareAction,
  revokeMatchNoteShareAction,
} from "@/app/community-actions";
import { ArrowLink } from "@/components/site/link-button";

function Entries({
  notes,
}: {
  readonly notes: MatchJournalWorkspace["notes"];
}) {
  return (
    <ol className="pub-rows pub-journal__notes">
      {notes.map((note) => (
        <li className="pub-journal__note" key={note.id}>
          <p className="site-meta">
            {note.source === "voice" ? "Voice note" : "Match note"},{" "}
            <time className="td-num" dateTime={note.createdAt}>
              {new Intl.DateTimeFormat("en-US", {
                day: "numeric",
                month: "short",
              }).format(new Date(note.createdAt))}
            </time>
          </p>
          <p className="pub-thread__text">{note.body}</p>
          {note.aiSummary ? (
            <div className="pub-journal__summary">
              <p>
                <b>Duna summary</b>
              </p>
              <p className="site-body">{note.aiSummary}</p>
              {note.aiInsights?.playerInsights.length ? (
                <dl className="pub-facts">
                  {note.aiInsights.playerInsights.map((insight, index) => (
                    <div
                      key={`${note.id}:${insight.personId ?? insight.name}:${index}`}
                    >
                      <dt>{insight.name}</dt>
                      <dd>{insight.observation}</dd>
                    </div>
                  ))}
                </dl>
              ) : null}
              {note.aiInsights?.nextActions.length ? (
                <ol className="pub-journal__next">
                  {note.aiInsights.nextActions.map((action, index) => (
                    <li key={`${note.id}:action:${index}`}>{action}</li>
                  ))}
                </ol>
              ) : null}
            </div>
          ) : (
            <p className="site-meta">
              {note.aiStatus === "pending"
                ? "Duna is organising this reflection."
                : "Your note is saved. Organising it can be retried in the Duna app."}
            </p>
          )}
        </li>
      ))}
    </ol>
  );
}

/**
 * The private match journal: a player in the match writes notes only they
 * see (Player Premium), may invite one verified member to read them and
 * revoke that; an invited member accepts here. A host, a club, an opponent
 * and the public never inherit access. Every step is a community server
 * action that checks who is asking.
 */
export function MatchJournal({
  accessKnown,
  matchId,
  returnTo,
  shareToken,
  workspace,
}: {
  readonly accessKnown: boolean;
  readonly matchId: string;
  readonly returnTo: string;
  readonly shareToken?: string;
  readonly workspace?: MatchJournalWorkspace;
}) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();

  const share = () =>
    startTransition(async () => {
      const result = await createMatchNoteShareAction({ matchId, returnTo });
      if (!result.ok) {
        setMessage(result.error);
        return;
      }
      const url = `${window.location.origin}${result.share.path}`;
      try {
        if (navigator.share) {
          await navigator.share({
            title: "Private Duna match notes",
            text: "I invited you to see my private notes from this match.",
            url,
          });
          setMessage(
            "Private invite shared. One verified member can accept it.",
          );
        } else {
          await navigator.clipboard.writeText(url);
          setMessage(
            "Private invite copied. One verified member can accept it.",
          );
        }
      } catch (error) {
        await revokeMatchNoteShareAction({
          matchId,
          returnTo,
          shareId: result.share.id,
        });
        setMessage(
          error instanceof DOMException && error.name === "AbortError"
            ? "Sharing cancelled. No private access was granted."
            : "Sharing could not open. No private access was granted.",
        );
      } finally {
        router.refresh();
      }
    });

  const signIn = `/sign-in?returnTo=${encodeURIComponent(returnTo)}`;

  return (
    <section aria-labelledby="journal-title" className="pub-journal">
      <div className="pub-head">
        <SectionHeadline id="journal-title">Your match journal</SectionHeadline>
        <p className="site-lead">
          Private notes for what you learned. A host, club, opponent or the
          public never sees them.
        </p>
      </div>

      {shareToken ? (
        <div className="pub-journal__invite">
          <p>
            <b>A player shared private match notes with you.</b>{" "}
            <span className="site-meta">
              The invite belongs to the first verified Duna member who accepts
              it, and its owner can revoke it.
            </span>
          </p>
          {accessKnown ? (
            <Button
              loading={pending}
              onClick={() =>
                startTransition(async () => {
                  const result = await claimMatchNoteShareAction({
                    token: shareToken,
                  });
                  if (result.ok) {
                    setMessage("Private notes accepted.");
                    router.replace(`/matches/${result.result.matchId}`);
                    router.refresh();
                  } else {
                    setMessage(result.error);
                  }
                })
              }
              variant="secondary"
            >
              Accept private notes
            </Button>
          ) : (
            <ArrowLink href={signIn}>Sign in to accept</ArrowLink>
          )}
        </div>
      ) : null}

      {workspace?.access.participant ? (
        workspace.access.canWriteNotes ? (
          <div className="pub-thread__composer">
            <Field
              hint={
                workspace.access.canUseAi
                  ? "Voice notes and editable transcripts are in the Duna app."
                  : "Typed notes stay private. Voice tools need an adult account."
              }
              label="A note for yourself"
            >
              <Textarea
                maxLength={5000}
                onChange={(event) => setBody(event.target.value)}
                placeholder="What worked? What did you notice about their play? What changes next time?"
                value={body}
              />
            </Field>
            <div className="site-actions">
              <Button
                disabled={!body.trim()}
                icon={<Icon name="send" size="control" />}
                loading={pending}
                onClick={() =>
                  startTransition(async () => {
                    const result = await createMatchJournalNoteAction({
                      matchId,
                      body: body.trim(),
                      idempotencyKey: crypto.randomUUID(),
                      returnTo,
                    });
                    if (result.ok) {
                      setBody("");
                      setMessage("Saved privately.");
                      router.refresh();
                    } else {
                      setMessage(result.error);
                    }
                  })
                }
                variant="secondary"
              >
                Save privately
              </Button>
            </div>
          </div>
        ) : (
          <div className="pub-journal__invite">
            <p>
              <b>Keep a private match memory with Player Premium.</b>{" "}
              <span className="site-meta">
                Typed or spoken notes, organised into your play, your
                partnership, their tendencies and what to try next.
              </span>
            </p>
            <ArrowLink href="/app/settings">See Premium</ArrowLink>
          </div>
        )
      ) : null}

      {workspace?.notes.length ? (
        <>
          <Entries notes={workspace.notes} />
          <div className="site-actions">
            <Button
              disabled={!workspace.access.canWriteNotes}
              icon={<Icon name="user-plus" size="control" />}
              loading={pending}
              onClick={share}
              variant="ghost"
            >
              Invite one Duna member
            </Button>
          </div>
        </>
      ) : workspace?.access.participant ? (
        <p className="site-meta">
          Your first note will live here, beside the result and the film.
        </p>
      ) : workspace && !shareToken && !workspace.sharedJournals.length ? (
        <p className="site-meta">
          Private journals are for the players in this match. The public
          conversation is separate, below.
        </p>
      ) : null}

      {workspace?.shares.some((item) => item.status === "active") ? (
        <ul className="pub-rows">
          {workspace.shares
            .filter((item) => item.status === "active")
            .map((item) => (
              <li className="pub-row" key={item.id}>
                <span className="pub-row__main">
                  <b>
                    {item.claimedBy?.displayName ??
                      "Invite waiting to be accepted"}
                  </b>
                  <span className="site-meta">
                    {item.claimedBy
                      ? "Can read this match journal"
                      : "One verified member, expires after 30 days"}
                  </span>
                </span>
                <Button
                  disabled={pending}
                  onClick={() =>
                    startTransition(async () => {
                      const result = await revokeMatchNoteShareAction({
                        matchId,
                        returnTo,
                        shareId: item.id,
                      });
                      setMessage(result.ok ? "Access revoked." : result.error);
                      if (result.ok) router.refresh();
                    })
                  }
                  size="sm"
                  variant="ghost"
                >
                  Revoke
                </Button>
              </li>
            ))}
        </ul>
      ) : null}

      {workspace?.sharedJournals.map((journal) => (
        <div className="pub-journal__shared" key={journal.owner.id}>
          <p>
            <b>{journal.owner.displayName} shared this journal with you</b>
          </p>
          <Entries notes={journal.notes} />
        </div>
      ))}

      {!accessKnown && !shareToken ? (
        <p className="site-meta">
          <ArrowLink href={signIn}>Sign in</ArrowLink> to open your private
          journal for this match.
        </p>
      ) : null}
      <p aria-live="polite" className="site-meta" role="status">
        {message}
      </p>
    </section>
  );
}
