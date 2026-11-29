"use client";

import type { MarketingCampaignReview } from "@duna/api";
import { report } from "@duna/observability";
import {
  Button,
  Chip,
  Notice,
  Rise,
  rallyStyle,
  riseClassName,
  useConfirm,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { confirmCampaignAction } from "@/app/(next)/(hq)/marketing/actions";
import {
  channelBreakdown,
  channelWords,
  type MarketingChannel,
  peopleCount,
  reasonWords,
} from "./marketing-model";
import { unwrap } from "./marketing-result";

const SHOWN = 8;

function timeOf(value: string) {
  return new Intl.DateTimeFormat("en-US", { timeStyle: "short" }).format(
    new Date(value),
  );
}

/** A name, and whose guardian they are when that is why they get it. */
function who(person: {
  readonly displayName: string;
  readonly guardianOf?: string;
}) {
  return person.guardianOf
    ? `${person.displayName} (for ${person.guardianOf})`
    : person.displayName;
}

/**
 * A campaign's review (H-MARKETING, Concierge's Send review for many people):
 * the message, everyone who gets it grouped by the ONE channel they will be
 * reached on, everyone who can't be reached and why, and one primary action
 * naming the count. Pressing it asks once more, restating who gets it and on
 * what; only that answer sends, for the exact review shown. If anything
 * changed meanwhile the send is refused and nothing is sent.
 */
export function CampaignReview({
  review,
  organization,
  canSend,
  onEdit,
}: {
  readonly review: MarketingCampaignReview;
  readonly organization: string;
  readonly canSend: boolean;
  /** Back to writing (the composer keeps the text). */
  readonly onEdit?: () => void;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const [showAll, setShowAll] = useState(false);
  const byChannel = useMemo(() => {
    const groups = new Map<MarketingChannel, string[]>();
    for (const recipient of review.recipients) {
      const list = groups.get(recipient.channel) ?? [];
      list.push(who(recipient));
      groups.set(recipient.channel, list);
    }
    return [...groups.entries()].sort((a, b) => b[1].length - a[1].length);
  }, [review.recipients]);
  const count = review.recipientCount;

  const send = () =>
    void confirm
      .run({
        tier: "confirm",
        title: `Send “${review.name}” to ${peopleCount(count)}?`,
        description: `Each person gets it in their own conversation with ${organization}: ${channelBreakdown(review.recipients)}.`,
        affected: review.unreachableCount
          ? `${peopleCount(review.unreachableCount)} in the audience can't be reached and won't get it.`
          : `Everyone in ${review.audience.name} can be reached.`,
        verb: `Send to ${peopleCount(count)}`,
        cancelLabel: "Not yet",
        agentConfirm: `Sends the ${review.name} campaign to ${peopleCount(count)}`,
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await confirmCampaignAction({
              campaignId: review.campaignId,
              reviewHash: review.reviewHash,
              idempotencyKey,
            }),
          ),
        success: (sent) =>
          sent.sentCount === count
            ? `Sent to ${peopleCount(count)}`
            : `Sent to ${peopleCount(sent.sentCount ?? 0)}. The others are listed with the reason.`,
        report,
      })
      .then((outcome) => {
        if (outcome.status === "done") {
          router.push(`/marketing/campaigns/${review.campaignId}`);
          router.refresh();
        }
      });

  return (
    <Rise className="mk-review" from="bottom">
      <section aria-labelledby="mk-review-message" className="hqs-section">
        <div className="hqs-section__head">
          <h2 className="hqs-section__title" id="mk-review-message">
            The message
          </h2>
          <div className="hqs-section__aside">
            <Chip kind="taxonomy">{review.audience.name}</Chip>
          </div>
        </div>
        <div className="hqs-section__body">
          <p className="mk-message">{review.body}</p>
          <p className="mk-quiet">
            From {organization}, in each person&apos;s own conversation with the
            club. Nobody sees who else got it. Replies come back to your Inbox.
          </p>
        </div>
      </section>

      <section aria-labelledby="mk-review-reached" className="hqs-section">
        <div className="hqs-section__head">
          <h2 className="hqs-section__title" id="mk-review-reached">
            Who gets it
          </h2>
          <div className="hqs-section__aside">
            <Chip kind="metric" value={count.toLocaleString("en-US")}>
              {count === 1 ? "Person" : "People"}
            </Chip>
          </div>
        </div>
        <div className="hqs-section__body">
          {count === 0 ? (
            <Notice tone="warning" title="Nobody can be reached right now">
              Everyone in this audience is listed below with the reason. Choose
              another audience, or try again later.
            </Notice>
          ) : (
            <ul aria-label="People who get it" className="mk-channels">
              {byChannel.map(([channel, names], index) => (
                <li
                  className={`mk-channel ${riseClassName()}`}
                  key={channel}
                  style={rallyStyle(index)}
                >
                  <p className="mk-channel__head">
                    <Chip kind="taxonomy">{channelWords[channel]}</Chip>
                    <span className="td-num">{names.length}</span>
                  </p>
                  <p className="mk-channel__names">
                    {(showAll ? names : names.slice(0, SHOWN)).join(", ")}
                    {!showAll && names.length > SHOWN
                      ? ` and ${names.length - SHOWN} more`
                      : ""}
                  </p>
                </li>
              ))}
            </ul>
          )}
          {byChannel.some(([, names]) => names.length > SHOWN) ? (
            <div>
              <Button
                onClick={() => setShowAll((value) => !value)}
                size="sm"
                variant="ghost"
              >
                {showAll ? "Show fewer names" : "Show every name"}
              </Button>
            </div>
          ) : null}
          {review.guardianNote ? (
            <Notice tone="info">{review.guardianNote}</Notice>
          ) : null}
          {review.audience.partial ? (
            <Notice title="This audience may be missing people" tone="warning">
              Some of its rules can&apos;t be checked yet, so people they would
              match aren&apos;t included.
            </Notice>
          ) : null}
        </div>
      </section>

      {review.unreachable.length ? (
        <section aria-labelledby="mk-review-unreached" className="hqs-section">
          <div className="hqs-section__head">
            <h2 className="hqs-section__title" id="mk-review-unreached">
              Who won&apos;t get it, and why
            </h2>
            <div className="hqs-section__aside">
              <Chip
                kind="metric"
                value={review.unreachableCount.toLocaleString("en-US")}
              >
                {review.unreachableCount === 1 ? "Person" : "People"}
              </Chip>
            </div>
          </div>
          <ul aria-label="People who won't get it" className="mk-rows">
            {review.unreachable.map((person) => (
              <li
                className="mk-row"
                key={`${person.personId}:${person.guardianOf ?? ""}`}
              >
                <p className="mk-row__label">{who(person)}</p>
                <p className="mk-row__meta">{reasonWords[person.reason]}</p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="mk-actions mk-actions--bar">
        <p className="mk-quiet">
          Nothing has been sent. This review holds until{" "}
          {timeOf(review.expiresAt)}.
        </p>
        <div className="mk-actions__buttons">
          {onEdit ? (
            <Button onClick={onEdit} variant="secondary">
              Edit the message
            </Button>
          ) : null}
          {canSend ? (
            <Button disabled={count === 0} onClick={send} variant="primary">
              Send campaign
            </Button>
          ) : (
            <p className="mk-quiet">
              Someone who can send club messages has to send it.
            </p>
          )}
        </div>
      </div>
      {confirm.dialog}
    </Rise>
  );
}
