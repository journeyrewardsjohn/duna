"use client";

import { report } from "@duna/observability";
import { Button, Notice, useAction, useConfirm } from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import {
  cancelCampaignAction,
  reviewCampaignAction,
} from "@/app/(next)/(hq)/marketing/actions";
import { failureMessage, unwrap } from "./marketing-result";

/**
 * A campaign that hasn't been sent: review it again (an expired review, or
 * to check who is in the audience now) or cancel it. Neither sends.
 */
export function CampaignDraftActions({
  campaignId,
  name,
  audienceId,
  body,
  canReview,
  hasOpenReview,
}: {
  readonly campaignId: string;
  readonly name: string;
  readonly audienceId?: string;
  readonly body: string;
  readonly canReview: boolean;
  readonly hasOpenReview: boolean;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const again = useAction(
    async () =>
      unwrap(
        await reviewCampaignAction({
          campaignId,
          name,
          audienceId: audienceId ?? "",
          body,
        }),
      ),
    { report, onSuccess: () => router.refresh() },
  );
  const cancel = () =>
    void confirm
      .run({
        tier: "confirm",
        destructive: true,
        title: `Cancel “${name}”?`,
        description: "It won't be sent. It stays in the list as cancelled.",
        verb: "Cancel campaign",
        cancelLabel: "Keep it",
        agentConfirm: `Cancels the unsent ${name} campaign`,
        perform: async () => unwrap(await cancelCampaignAction({ campaignId })),
        success: `${name} cancelled. Nothing was sent.`,
        report,
      })
      .then((outcome) => {
        if (outcome.status === "done") router.refresh();
      });
  return (
    <div className="mk-actions">
      {again.status === "error" ? (
        <Notice role="alert" tone="danger">
          {failureMessage(again.error, "The review couldn't be prepared.")}
          {again.reference ? ` Reference: ${again.reference}.` : ""}
        </Notice>
      ) : null}
      <div className="mk-actions__buttons">
        <Button onClick={cancel} variant="ghost">
          Cancel campaign
        </Button>
        {canReview && audienceId ? (
          <Button
            loading={again.showPending}
            onClick={() => void again.run()}
            variant={hasOpenReview ? "secondary" : "primary"}
          >
            {hasOpenReview ? "Check the audience again" : "Review it again"}
          </Button>
        ) : canReview ? (
          <Button
            href={`/marketing/create?from=${campaignId}`}
            variant="primary"
          >
            Choose an audience
          </Button>
        ) : null}
      </div>
      {confirm.dialog}
    </div>
  );
}
