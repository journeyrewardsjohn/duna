"use client";

import { hqHref } from "@duna/core/hq-routes";
import { Icon } from "@duna/ui/icons";
import { Button, Field, Input, Textarea, useAction } from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createSiteAction } from "@/app/(next)/(hq)/website/actions";
import { planPrice } from "./website-model";
import { messageOf, reportFailure, unwrap } from "./website-result";

/**
 * No website yet (or "New website"): a name and what the site should lead
 * with. With Duna's AI, Duna builds a first version to review; without it,
 * the club starts from a page of placeholders and edits it by hand. Either
 * way nothing is published until an owner presses Publish.
 */
export function WebsiteStart({
  club,
  generation,
  plan,
  canCreate,
}: {
  readonly club: string;
  readonly generation: boolean;
  readonly plan: {
    readonly priceMinor: number;
    readonly currency: string;
    readonly monthlyCredits: number;
  };
  readonly canCreate: boolean;
}) {
  const router = useRouter();
  const [name, setName] = useState(club);
  const [brief, setBrief] = useState("");
  const [problems, setProblems] = useState<{ name?: string; brief?: string }>(
    {},
  );
  const [failure, setFailure] = useState<string>();
  const create = useAction(
    async ({ idempotencyKey }) =>
      unwrap(await createSiteAction({ name, brief }, idempotencyKey)),
    {
      onSuccess: ({ siteId }) =>
        router.replace(`${hqHref("website")}?site=${siteId}`),
      onError: (error) =>
        setFailure(
          messageOf(error, "The website couldn't be started. Try again."),
        ),
      report: reportFailure("hq.website.create_failed"),
    },
  );
  return (
    <div className="ws-start">
      <form
        aria-labelledby="ws-start-title"
        className="ws-start__form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const found = {
            name: name.trim().length < 2 ? "Give the site a name." : undefined,
            brief:
              brief.trim().length < 10
                ? "Say in a sentence or two what the site should lead with."
                : undefined,
          };
          setProblems(found);
          if (found.name || found.brief) return;
          setFailure(undefined);
          void create.run();
        }}
      >
        <h2 className="ws-start__title" id="ws-start-title">
          Start your club&apos;s website
        </h2>
        <p className="ws-quiet">
          {generation
            ? "Duna builds a first version from this and your club's offerings. You review it, change anything, and publish when you're ready. The first version is free."
            : "Duna's AI isn't set up here yet, so you start from a simple page and edit each section yourself. Nothing is published until you press Publish."}
        </p>
        <Field error={problems.name} label="Website name">
          <Input
            maxLength={100}
            onChange={(event) => setName(event.currentTarget.value)}
            value={name}
          />
        </Field>
        <Field
          error={problems.brief}
          hint="For example: lead with junior programs and make court booking easy to find."
          label="What should the site lead with?"
        >
          <Textarea
            maxLength={6000}
            onChange={(event) => setBrief(event.currentTarget.value)}
            rows={4}
            value={brief}
          />
        </Field>
        {failure ? (
          <p className="ws-error" role="alert">
            <Icon name="alert" size="inline" />
            {failure}
          </p>
        ) : null}
        <Button
          disabled={!canCreate}
          loading={create.pending}
          type="submit"
          variant="primary"
        >
          {generation ? "Build the first version" : "Start from a simple page"}
        </Button>
      </form>
      <aside aria-labelledby="ws-start-plan" className="ws-card">
        <h3 className="ws-card__title" id="ws-start-plan">
          Website plan
        </h3>
        <p className="ws-card__price">
          {planPrice(plan.priceMinor, plan.currency)}
        </p>
        <p className="ws-card__line">
          Needed to publish. Includes hosting on Duna Hosting, a domain you own
          and {plan.monthlyCredits.toLocaleString("en-US")} AI credits a month.
          Building and previewing don&apos;t need it.
        </p>
      </aside>
    </div>
  );
}
