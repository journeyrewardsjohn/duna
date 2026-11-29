"use client";

import type {
  MarketingAudience,
  MarketingCampaignReview,
  MarketingChannels,
} from "@duna/api";
import { report } from "@duna/observability";
import {
  Button,
  Chip,
  Field,
  Input,
  Notice,
  PaneTransition,
  Select,
  Textarea,
  useAction,
  useLeaveGuard,
} from "@duna/ui/tideline";
import { useState } from "react";
import { reviewCampaignAction } from "@/app/(next)/(hq)/marketing/actions";
import { CampaignReview } from "./campaign-review";
import {
  availabilityWords,
  channelWords,
  MESSAGE_LIMIT,
  peopleCount,
} from "./marketing-model";
import { failureMessage, unwrap } from "./marketing-result";

export interface CampaignDraft {
  readonly campaignId?: string;
  readonly name: string;
  readonly audienceId: string;
  readonly body: string;
}

/**
 * Write a campaign, choose who it goes to, and review it (H-MARKETING).
 * "Review who gets it" asks the server, which resolves the audience now and
 * prepares each person's Concierge review: nothing is sent. The review then
 * offers the one Send, behind a confirmation.
 */
export function CampaignComposer({
  initial,
  audiences,
  everyoneCount,
  audiencesUnavailable,
  channels,
  organization,
  canSend,
}: {
  readonly initial?: CampaignDraft;
  readonly audiences: readonly MarketingAudience[];
  readonly everyoneCount?: number;
  /** Audiences could not be read: only "Everyone" can be chosen. */
  readonly audiencesUnavailable?: boolean;
  readonly channels?: MarketingChannels["channels"];
  readonly organization: string;
  readonly canSend: boolean;
}) {
  const start: CampaignDraft = initial ?? {
    name: "",
    audienceId: "",
    body: "",
  };
  const [draft, setDraft] = useState<CampaignDraft>(start);
  const [problems, setProblems] = useState<
    Partial<Record<"name" | "audienceId" | "body", string>>
  >({});
  const [review, setReview] = useState<MarketingCampaignReview>();
  const dirty =
    !review &&
    (draft.name !== start.name ||
      draft.body !== start.body ||
      draft.audienceId !== start.audienceId);
  useLeaveGuard(dirty);

  const prepare = useAction(
    async (_context, next: CampaignDraft) =>
      unwrap(
        await reviewCampaignAction({
          ...(next.campaignId ? { campaignId: next.campaignId } : {}),
          name: next.name,
          audienceId: next.audienceId,
          body: next.body,
        }),
      ),
    {
      report,
      onSuccess: (prepared) => {
        setReview(prepared);
        // A second review of the same draft replaces this one's sends.
        setDraft((current) => ({
          ...current,
          campaignId: prepared.campaignId,
        }));
      },
    },
  );

  const choices = [
    { value: "", label: "Choose who it goes to", disabled: true },
    {
      value: "everyone",
      label:
        everyoneCount !== undefined
          ? `Everyone at the club · ${peopleCount(everyoneCount)}`
          : "Everyone at the club",
    },
    ...audiences
      .filter((audience) => audience.status === "active")
      .map((audience) => ({
        value: audience.id,
        label: audience.restricted
          ? `${audience.name} · uses payment information`
          : `${audience.name} · ${peopleCount(audience.estimatedSize)}`,
        disabled: audience.restricted,
      })),
  ];

  const submit = () => {
    const found: typeof problems = {};
    if (draft.name.trim().length < 2) found.name = "Give the campaign a name.";
    if (!draft.audienceId) found.audienceId = "Choose who it goes to.";
    if (!draft.body.trim()) found.body = "Write the message.";
    else if (draft.body.length > MESSAGE_LIMIT)
      found.body = `Keep it under ${MESSAGE_LIMIT} characters.`;
    setProblems(found);
    if (Object.keys(found).length) return;
    void prepare.run(draft);
  };

  return (
    <PaneTransition
      direction={review ? "forward" : "back"}
      transitionKey={review ? "review" : "compose"}
    >
      {review ? (
        <CampaignReview
          canSend={canSend}
          onEdit={() => setReview(undefined)}
          organization={organization}
          review={review}
        />
      ) : (
        <form
          aria-label="New campaign"
          className="mk-form hqs-section mk-pad"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <fieldset className="mk-fieldset">
            <legend>Who it goes to</legend>
            <Field error={problems.name} label="Campaign name">
              <Input
                maxLength={120}
                onValueChange={(value) =>
                  setDraft({ ...draft, name: String(value ?? "") })
                }
                placeholder="Spring clinics"
                value={draft.name}
              />
            </Field>
            <Field
              error={problems.audienceId}
              hint="An audience is evaluated again when you review, so it counts who is in it today."
              label="Audience"
            >
              <Select
                onValueChange={(value) =>
                  setDraft({ ...draft, audienceId: value ?? "" })
                }
                options={choices}
                value={draft.audienceId}
              />
            </Field>
            {audiencesUnavailable ? (
              <Notice tone="warning">
                Your audiences couldn&apos;t be loaded, so only everyone at the
                club can be chosen right now.
              </Notice>
            ) : null}
          </fieldset>

          <fieldset className="mk-fieldset">
            <legend>The message</legend>
            <Field
              error={problems.body}
              hint={`${draft.body.length.toLocaleString("en-US")} of ${MESSAGE_LIMIT.toLocaleString("en-US")} characters. Plain text; each person sees it in their conversation with ${organization}.`}
              label="Message"
            >
              <Textarea
                maxLength={MESSAGE_LIMIT}
                onValueChange={(value) =>
                  setDraft({ ...draft, body: String(value ?? "") })
                }
                placeholder="Spring clinics start on Monday. Book a spot in the Duna app."
                rows={8}
                value={draft.body}
              />
            </Field>
          </fieldset>

          <section
            aria-labelledby="mk-channels-title"
            className="mk-fieldset mk-fieldset--last"
          >
            <h2 className="mk-fieldset__title" id="mk-channels-title">
              How it&apos;s delivered
            </h2>
            <p className="mk-quiet">
              Each person on the one channel they chose. People who said no to
              club marketing are left out, and nothing is sent inside
              someone&apos;s quiet hours.
            </p>
            {channels ? (
              <ul aria-label="Channels" className="mk-chips">
                {channels.map((entry) => (
                  <li key={entry.channel}>
                    <Chip
                      tone={
                        entry.availability === "available"
                          ? "positive"
                          : "neutral"
                      }
                    >
                      {`${channelWords[entry.channel]} · ${availabilityWords[entry.availability]}`}
                    </Chip>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mk-quiet">
                Channel status couldn&apos;t be loaded; the review shows each
                person&apos;s channel.
              </p>
            )}
          </section>

          {prepare.status === "error" ? (
            <Notice
              role="alert"
              tone="danger"
              title="The review couldn't be prepared"
            >
              {failureMessage(
                prepare.error,
                "Something went wrong. Nothing was sent.",
              )}
              {prepare.reference ? ` Reference: ${prepare.reference}.` : ""}
            </Notice>
          ) : null}

          <div className="mk-actions mk-actions--bar">
            <p className="mk-quiet">Reviewing sends nothing.</p>
            <div className="mk-actions__buttons">
              <Button href="/marketing" variant="ghost">
                Cancel
              </Button>
              <Button
                loading={prepare.showPending}
                type="submit"
                variant="primary"
              >
                Review who gets it
              </Button>
            </div>
          </div>
        </form>
      )}
    </PaneTransition>
  );
}
