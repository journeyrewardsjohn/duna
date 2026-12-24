"use client";

import { Icon } from "@duna/ui/icons";
import {
  Button,
  Chip,
  Field,
  Input,
  Notice,
  useAction,
  useConfirm,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  billingAction,
  cancelPlanAction,
  checkoutAction,
  type DomainResult,
  domainAction,
} from "@/app/(next)/(hq)/website/actions";
import { planPrice } from "./website-words";
import { messageOf, reportFailure, unwrap } from "./website-result";
import type { WebsiteView } from "./website-data";

const dateOf = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone }).format(
    new Date(iso),
  );

/** A requirement still missing, said as what is needed. */
function Needs({ items }: { readonly items: readonly string[] }) {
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
 * The site's address (Duna Hosting, and a domain the club owns) and the
 * website plan, each as its true state. Anything that needs the owner or a
 * provider says "not set up" and what is needed. The price comes from the
 * plan table in code, never typed here.
 */
export function AddressAndPlan({
  view,
  planOutcome,
}: {
  readonly view: WebsiteView;
  readonly planOutcome?: string;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const { site, plan, setup, permissions } = view;
  const owner = permissions.publish;
  const [domain, setDomain] = useState("");
  const [domainProblem, setDomainProblem] = useState<string>();
  const [result, setResult] = useState<DomainResult>();
  const [planProblem, setPlanProblem] = useState<string>();

  const connect = useAction(
    async (_context, value: string) =>
      unwrap(await domainAction({ siteId: site.siteId, domain: value })),
    {
      onSuccess: (data) => {
        setResult(data);
        router.refresh();
      },
      onError: (error) =>
        setDomainProblem(
          messageOf(error, "The domain couldn't be checked. Try again."),
        ),
      report: reportFailure("hq.website.domain_failed"),
    },
  );
  const checkout = useAction(
    async ({ idempotencyKey }) =>
      unwrap(await checkoutAction({ siteId: site.siteId }, idempotencyKey)),
    {
      onSuccess: ({ url }) => window.location.assign(url),
      onError: (error) =>
        setPlanProblem(
          messageOf(
            error,
            "The plan couldn't be started. Nothing was charged.",
          ),
        ),
      report: reportFailure("hq.website.checkout_failed"),
    },
  );
  const billing = useAction(
    async () => unwrap(await billingAction({ siteId: site.siteId })),
    {
      onSuccess: ({ url }) => window.location.assign(url),
      onError: (error) =>
        setPlanProblem(
          messageOf(error, "Billing couldn't be opened. Try again."),
        ),
      report: reportFailure("hq.website.billing_failed"),
    },
  );

  const domainNeeds = [
    ...(setup.hosting ? [] : ["Duna Hosting, which Duna sets up for the club"]),
    ...(plan.active ? [] : ["An active website plan"]),
    ...(owner ? [] : ["A club owner to connect it"]),
  ];
  const canConnect = domainNeeds.length === 0 && !view.demo;
  const planNeeds = [
    ...(setup.hosting ? [] : ["Duna Hosting, which Duna sets up for the club"]),
    ...(plan.checkoutConfigured
      ? []
      : ["Billing, which Duna sets up for the club"]),
    ...(owner ? [] : ["A club owner to start it"]),
  ];
  const price = planPrice(plan.priceMinor, plan.currency);

  return (
    <div className="ws-cards">
      <article aria-labelledby="ws-address-title" className="ws-card">
        <h3 className="ws-card__title" id="ws-address-title">
          Address
        </h3>
        {site.address ? (
          <p className="ws-card__line">
            Live at{" "}
            {view.demo ? (
              site.address
            ) : (
              <a
                className="ws-link"
                href={`https://${site.address}`}
                rel="noopener noreferrer"
                target="_blank"
              >
                {site.address}
                <Icon name="chevron-right" size="inline" />
              </a>
            )}
          </p>
        ) : (
          <p className="ws-card__line">
            <Chip tone="neutral">Not live</Chip> The site gets its address when
            it goes live.
          </p>
        )}
        <p className="ws-card__line">
          Use a domain the club owns, like www.yourclub.com. The site keeps
          working at its address on Duna Hosting too.
        </p>
        {canConnect ? (
          <form
            className="ws-inline-form"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              if (!domain.trim()) {
                setDomainProblem("Write the domain, like www.yourclub.com.");
                return;
              }
              setDomainProblem(undefined);
              void connect.run(domain.trim());
            }}
          >
            <Field error={domainProblem} label="Your domain">
              <Input
                autoComplete="off"
                inputMode="url"
                name="domain"
                onChange={(event) => setDomain(event.currentTarget.value)}
                placeholder="www.yourclub.com"
                value={domain}
              />
            </Field>
            <Button loading={connect.pending} type="submit" variant="secondary">
              Check and connect
            </Button>
          </form>
        ) : (
          <>
            <p className="ws-quiet">To connect a domain, this needs:</p>
            <Needs
              items={
                view.demo
                  ? ["A real club (this is the demo club)"]
                  : domainNeeds
              }
            />
          </>
        )}
        {result ? (
          <div className="ws-dns" role="status">
            <p>
              {result.ready
                ? `${result.domain} is connected and works.`
                : result.records.length
                  ? `Add these records where you bought ${result.domain}, then check again. It can take up to a day to work.`
                  : `${result.domain} isn't pointing here yet. Check again in a few minutes.`}
            </p>
            {result.records.length ? (
              <table className="ws-dns__table">
                <caption className="td-sr">
                  Records to add at your domain provider
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Type</th>
                    <th scope="col">Name</th>
                    <th scope="col">Value</th>
                  </tr>
                </thead>
                <tbody>
                  {result.records.map((record) => (
                    <tr key={`${record.type}:${record.name}:${record.value}`}>
                      <td>{record.type}</td>
                      <td>
                        <code>{record.name}</code>
                      </td>
                      <td>
                        <code>{record.value}</code>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
          </div>
        ) : null}
      </article>

      <article aria-labelledby="ws-plan-title" className="ws-card">
        <h3 className="ws-card__title" id="ws-plan-title">
          Website plan
        </h3>
        {planOutcome === "started" ? (
          <Notice role="status" tone="positive" title="Plan started">
            It shows as active as soon as billing confirms it.
          </Notice>
        ) : planOutcome === "cancelled" ? (
          <Notice role="status" tone="info" title="Nothing was charged">
            You left the payment page before finishing.
          </Notice>
        ) : null}
        <p className="ws-card__price">
          {plan.comped ? "Comped by Duna" : price}
        </p>
        <p className="ws-card__line">
          Hosting on Duna Hosting, a domain you own, and{" "}
          {plan.monthlyCredits.toLocaleString("en-US")} AI credits a month. Each
          change Duna makes uses {plan.changeCredits}, once its preview is
          ready. Changes your own assistant sends use none.
        </p>
        {plan.active ? (
          <>
            <p className="ws-card__line">
              <Chip tone={plan.ending ? "attention" : "positive"}>
                {plan.ending ? "Ending" : "Active"}
              </Chip>{" "}
              {plan.creditsAvailable.toLocaleString("en-US")} credits left
              {plan.ending && plan.periodEndsAt
                ? ` · ends ${dateOf(plan.periodEndsAt, view.timeZone)} and won't renew`
                : ""}
            </p>
            {owner && (!plan.comped || plan.paysByCard) ? (
              <div className="ws-card__actions">
                <Button
                  iconEnd={<Icon name="chevron-right" size="inline" />}
                  loading={billing.pending}
                  onClick={() => void billing.run()}
                  variant="secondary"
                >
                  Manage billing
                </Button>
                {!plan.ending ? (
                  <Button
                    onClick={() =>
                      void confirm
                        .run({
                          tier: "confirm",
                          destructive: true,
                          title: "End the website plan?",
                          description: `It won't renew. It stays active until ${
                            plan.periodEndsAt
                              ? dateOf(plan.periodEndsAt, view.timeZone)
                              : "the end of this billing period"
                          }; after that, Duna stops making changes to the site.`,
                          affected:
                            "Your club's Duna plan, memberships and bookings aren't affected.",
                          verb: "End the website plan",
                          cancelLabel: "Keep the plan",
                          agentConfirm:
                            "Ends the club's website plan at the end of the paid period",
                          perform: async () =>
                            unwrap(
                              await cancelPlanAction({
                                siteId: site.siteId,
                                confirmed: true,
                              }),
                            ),
                          success: "The website plan won't renew",
                          report: reportFailure("hq.website.cancel_failed"),
                        })
                        .then((outcome) => {
                          if (outcome.status === "done") router.refresh();
                        })
                    }
                    variant="ghost"
                  >
                    End plan
                  </Button>
                ) : null}
              </div>
            ) : null}
          </>
        ) : (
          <>
            <p className="ws-card__line">
              <Chip tone="neutral">Not active</Chip> Asking Duna for changes
              needs the plan.
            </p>
            {view.demo ? (
              <Needs items={["A real club (this is the demo club)"]} />
            ) : planNeeds.length === 0 ? (
              <Button
                loading={checkout.pending}
                onClick={() => void checkout.run()}
                variant="secondary"
              >
                Start the plan · {price}
              </Button>
            ) : (
              <>
                <p className="ws-quiet">To start the plan, this needs:</p>
                <Needs items={planNeeds} />
              </>
            )}
          </>
        )}
        {planProblem ? (
          <p className="ws-error" role="alert">
            <Icon name="alert" size="inline" />
            {planProblem}
          </p>
        ) : null}
      </article>
      {confirm.dialog}
    </div>
  );
}
