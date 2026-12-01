"use client";

import { SetupNeeded } from "@/components/shell/setup-needed";
import {
  Button,
  FeatureOff,
  Field,
  Notice,
  ProposalCard,
  RallyLoader,
  Textarea,
  useAction,
} from "@duna/ui/tideline";
import { useState } from "react";
import { askAction } from "@/app/(next)/(hq)/website/actions";
import { documentChanges } from "./website-model";
import { messageOf, reportFailure, unwrap } from "./website-result";
import type { WebsiteChange, WebsiteView } from "./website-view";

const EXAMPLE = "Change the headline to: Winter leagues start 6 January";

/**
 * Ask Duna for a change in words. Duna proposes: the change is saved as an
 * unpublished version, shown here as a before / after, and nothing goes
 * live until a person presses Publish. Behind the `ask` switch; says
 * honestly when Duna's AI or the plan's credits are missing.
 */
export function AskBox({
  view,
  proposal,
  previous,
  onShowProposal,
  onUndoProposal,
}: {
  readonly view: WebsiteView;
  /** The newest unpublished change Duna made, if any. */
  readonly proposal?: WebsiteChange;
  /** The version before that proposal, for its before / after. */
  readonly previous?: WebsiteChange;
  readonly onShowProposal: (change: WebsiteChange) => void;
  readonly onUndoProposal: (change: WebsiteChange) => void;
}) {
  const [request, setRequest] = useState("");
  const [problem, setProblem] = useState<string>();
  const [answer, setAnswer] = useState<string>();
  const ask = useAction(
    async ({ idempotencyKey }, text: string) =>
      unwrap(
        await askAction(
          { siteId: view.site.id, request: text },
          idempotencyKey,
        ),
      ),
    {
      onSuccess: (result) => {
        setRequest("");
        setAnswer(
          result.state === "working"
            ? "Duna is working on it. The change appears here for you to review; nothing is published."
            : undefined,
        );
      },
      onError: (error) =>
        setProblem(
          messageOf(error, "Duna couldn't take that request. Try again."),
        ),
      report: reportFailure("hq.website.ask_failed"),
    },
  );

  if (!view.capabilities.ask)
    return (
      <FeatureOff
        compact
        feature="Asking Duna for website changes"
        reason="It isn't switched on here yet. You can edit each section yourself."
      />
    );
  if (!view.setup.generation)
    return (
      <SetupNeeded
        compact
        feature="Asking Duna for website changes"
        needs="Duna's AI service"
      />
    );

  const built = Boolean(view.draft);
  const creditsShort =
    !view.demo &&
    built &&
    (!view.plan.active || view.plan.creditsAvailable < view.plan.editCredits);
  const working = Boolean(view.working);
  const hint = view.demo
    ? "This demo club understands changes to the headline, the introduction and the button."
    : !built
      ? "Duna's first version is free."
      : `Each change Duna makes uses ${view.plan.editCredits} credits · ${view.plan.creditsAvailable.toLocaleString("en-US")} left.`;

  return (
    <div className="ws-ask">
      {proposal ? (
        <ProposalCard
          actions={
            <>
              <Button
                onClick={() => onShowProposal(proposal)}
                size="sm"
                variant="secondary"
              >
                See before and after
              </Button>
              {view.capabilities.discard ? (
                <Button
                  onClick={() => onUndoProposal(proposal)}
                  size="sm"
                  variant="ghost"
                >
                  Undo this change
                </Button>
              ) : null}
            </>
          }
          affected="Nothing is published until someone presses Publish."
          changes={documentChanges(previous?.document, proposal.document!).map(
            (change) => ({
              label: change.label,
              before: change.before,
              after: change.after,
            }),
          )}
          reason={proposal.request}
          source="Duna"
          title={proposal.summary ?? "Duna's change"}
        />
      ) : null}
      {working ? (
        <div className="ws-working" role="status">
          <RallyLoader label="Duna is making the change" size="sm" />
          <p>
            Duna is working on “{view.working!.request}”. It appears here to
            review; nothing is published.
          </p>
        </div>
      ) : null}
      {creditsShort ? (
        <Notice tone="attention" title="Duna's changes need the website plan">
          Each change Duna makes uses {view.plan.editCredits} credits, which
          come with the website plan. You can still edit each section yourself.
        </Notice>
      ) : null}
      <form
        className="ws-ask__form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const text = request.trim();
          if (text.length < 5) {
            setProblem(`Say what to change, like “${EXAMPLE}”.`);
            return;
          }
          setProblem(undefined);
          setAnswer(undefined);
          void ask.run(text);
        }}
      >
        <Field error={problem} hint={hint} label="Ask Duna to change something">
          <Textarea
            disabled={working || creditsShort}
            maxLength={6000}
            name="request"
            onChange={(event) => {
              setRequest(event.currentTarget.value);
              if (problem) setProblem(undefined);
            }}
            placeholder={EXAMPLE}
            rows={3}
            value={request}
          />
        </Field>
        <Button
          disabled={working || creditsShort}
          loading={ask.pending}
          type="submit"
          variant="secondary"
        >
          Ask Duna
        </Button>
        {answer ? (
          <p className="ws-quiet" role="status">
            {answer}
          </p>
        ) : null}
      </form>
    </div>
  );
}
