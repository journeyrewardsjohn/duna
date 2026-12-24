"use client";

import { Icon } from "@duna/ui/icons";
import { Button, Notice, useAction } from "@duna/ui/tideline";
import { useState } from "react";
import { checkoutAction } from "@/app/(next)/(hq)/website/actions";
import type { WebsiteFrame } from "./website-data";
import { messageOf, reportFailure, unwrap } from "./website-result";
import { planPrice } from "./website-words";

/** A requirement still missing, said as what is needed. */
export function Needs({ items }: { readonly items: readonly string[] }) {
  if (!items.length) return null;
  return (
    <ul className="ws-needs">
      {items.map((item) => (
        <li key={item}>
          <Icon name="info" size="inline" />
          {item}
        </li>
      ))}
    </ul>
  );
}

/**
 * Starting the website plan: its price from the plan table in code, what is
 * still missing, and the way to the payment page. Nothing is charged here;
 * an owner pays, or leaves, on that page.
 */
export function usePlanStart({
  site,
  plan,
  setup,
  permissions,
  demo,
}: WebsiteFrame) {
  const [problem, setProblem] = useState<string>();
  const checkout = useAction(
    async ({ idempotencyKey }) =>
      unwrap(await checkoutAction({ siteId: site.siteId }, idempotencyKey)),
    {
      onSuccess: ({ url }) => window.location.assign(url),
      onError: (error) =>
        setProblem(
          messageOf(
            error,
            "The plan couldn't be started. Nothing was charged.",
          ),
        ),
      report: reportFailure("hq.website.checkout_failed"),
    },
  );
  return {
    price: planPrice(plan.priceMinor, plan.currency),
    needs: demo
      ? ["A real club (this is the demo club)"]
      : [
          ...(setup.hosting
            ? []
            : ["Duna Hosting, which Duna sets up for the club"]),
          ...(plan.checkoutConfigured
            ? []
            : ["Billing, which Duna sets up for the club"]),
          ...(permissions.publish ? [] : ["A club owner to start it"]),
        ],
    pending: checkout.pending,
    problem,
    run: () => {
      setProblem(undefined);
      void checkout.run();
    },
  };
}

/** The website plan, offered under the film that shows what it does. */
export function PlanOffer({
  frame,
  outcome,
}: {
  readonly frame: WebsiteFrame;
  readonly outcome?: string;
}) {
  const { plan } = frame;
  const start = usePlanStart(frame);
  const changes = Math.floor(plan.monthlyCredits / plan.changeCredits);
  return (
    <>
      <div className="wh-offer__terms">
        <h3 className="wh-offer__name">Website plan</h3>
        <p className="wh-offer__price">{start.price}</p>
      </div>
      <ul className="wh-offer__list">
        {[
          `Up to ${changes} changes a month (${plan.monthlyCredits.toLocaleString("en-US")} AI credits)`,
          "Hosting on Duna Hosting, and a domain you own",
          "Undo a change, or go back to an earlier version",
          "Events, booking and prices stay connected to Duna",
        ].map((line) => (
          <li key={line}>
            <Icon name="check" size="inline" />
            {line}
          </li>
        ))}
      </ul>
      <div className="wh-offer__start">
        {outcome === "started" ? (
          <Notice role="status" tone="positive" title="Plan started">
            You can ask for changes as soon as billing confirms it.
          </Notice>
        ) : start.needs.length ? (
          <>
            <p>To start the plan, this needs:</p>
            <Needs items={start.needs} />
          </>
        ) : (
          <>
            <Button
              loading={start.pending}
              onClick={start.run}
              size="lg"
              variant="light"
            >
              Start the plan
            </Button>
            <p>
              You pay on the next page. End it any time; it stays active until
              the month you paid for is over.
            </p>
          </>
        )}
        {start.problem ? (
          <p className="wh-offer__problem" role="alert">
            <Icon name="alert" size="inline" />
            {start.problem}
          </p>
        ) : null}
      </div>
    </>
  );
}
