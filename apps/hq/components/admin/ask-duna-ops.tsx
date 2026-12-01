"use client";

import { report } from "@duna/observability";
import {
  Button,
  Chip,
  EmptyState,
  Field,
  Input,
  Notice,
  useConfirm,
} from "@duna/ui/tideline";
import { useEffect, useState } from "react";
import {
  askDunaFetch,
  type AskAction,
  type AskConversation,
} from "../ask-duna-client";
import { ToolSection } from "./tool-parts";

type Overview = {
  usage: {
    modelCalls: number;
    costReportedCalls: number;
    costUsd: number;
    inputTokens: number;
    outputTokens: number;
  };
  conversations: {
    conversation: AskConversation;
    operator: string;
    organization: string;
  }[];
  actions: AskAction[];
  controls: { enabled: boolean; mutationsEnabled: boolean };
  runtime: {
    gatewayConfigured: boolean;
    sessionSecretConfigured: boolean;
    model: string;
    engine: string;
    channels: string[];
  };
};
type Inspection = {
  conversation: AskConversation;
  actions: AskAction[];
  events: {
    id: string;
    type: string;
    data: Record<string, unknown>;
    createdAt: string;
  }[];
};

/**
 * Ask Duna operations for Super Admins: availability controls, usage,
 * recent conversations and a read-only inspector. Pausing the agent or its
 * changes affects every operator, so each asks first.
 */
export function AskDunaOps() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [inspection, setInspection] = useState<Inspection | null>(null);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const confirm = useConfirm();
  const load = () =>
    askDunaFetch<Overview>("admin")
      .then(setOverview)
      .catch((failure: Error) => setError(failure.message));
  useEffect(() => {
    void load();
  }, []);

  async function controls(
    input: Overview["controls"],
    words: { title: string; verb: string; affected: string },
  ) {
    await confirm.run({
      tier: "confirm",
      title: words.title,
      description: "This applies to every operator at once.",
      affected: words.affected,
      verb: words.verb,
      cancelLabel: "Not yet",
      agentConfirm: `${words.title} for Ask Duna operations`,
      perform: async () => {
        await askDunaFetch("admin/controls", {
          method: "PATCH",
          body: JSON.stringify({
            enabled: input.enabled,
            mutationsEnabled: input.mutationsEnabled,
          }),
        });
        await load();
      },
      success: "Saved",
      report: (failure) =>
        void report(failure, { event: "hq.admin.ask_duna_controls_failed" }),
    });
  }

  if (error && !overview) {
    return (
      <Notice
        action={
          <Button
            onClick={() => {
              setError("");
              void load();
            }}
            size="sm"
            variant="secondary"
          >
            Try again
          </Button>
        }
        role="alert"
        title="Agent operations didn't load"
        tone="danger"
      >
        {error}
      </Notice>
    );
  }
  if (!overview) {
    return (
      <p className="adm-quiet" role="status">
        Loading agent operations…
      </p>
    );
  }
  const pendingActions = overview.actions.filter(
    (action) => action.status === "pending",
  ).length;
  const toInspect = overview.actions.filter((action) =>
    ["failed", "uncertain", "executing"].includes(action.status),
  ).length;
  const rows = overview.conversations.filter((row) =>
    `${row.operator} ${row.organization} ${row.conversation.title}`
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  return (
    <div className="adm-stack">
      {confirm.dialog}
      {error ? (
        <Notice role="alert" tone="danger">
          {error}
        </Notice>
      ) : null}
      <div className="adm-grid">
        <ToolSection id="ask-availability" title="Agent availability">
          <p>
            {overview.controls.enabled
              ? "Operators can start and continue conversations."
              : "New agent work is paused. Saved conversations remain readable."}
          </p>
          <div className="adm-actions">
            <Button
              loading={confirm.open}
              onClick={() =>
                void controls(
                  {
                    ...overview.controls,
                    enabled: !overview.controls.enabled,
                  },
                  overview.controls.enabled
                    ? {
                        title: "Pause the agent?",
                        verb: "Pause agent",
                        affected:
                          "Operators can read saved conversations but cannot start new agent work.",
                      }
                    : {
                        title: "Resume the agent?",
                        verb: "Resume agent",
                        affected: "Operators can start new agent work again.",
                      },
                )
              }
              type="button"
              variant="secondary"
            >
              {overview.controls.enabled ? "Pause agent" : "Resume agent"}
            </Button>
          </div>
        </ToolSection>
        <ToolSection id="ask-changes" title="Changes through Duna">
          <p>
            {overview.controls.mutationsEnabled
              ? "Changes require an operator’s explicit review."
              : "New proposals and approved executions are paused."}
          </p>
          <div className="adm-actions">
            <Button
              loading={confirm.open}
              onClick={() =>
                void controls(
                  {
                    ...overview.controls,
                    mutationsEnabled: !overview.controls.mutationsEnabled,
                  },
                  overview.controls.mutationsEnabled
                    ? {
                        title: "Pause changes through Duna?",
                        verb: "Pause changes",
                        affected:
                          "New proposals and approved executions stop until you turn them back on.",
                      }
                    : {
                        title: "Enable reviewed changes?",
                        verb: "Enable reviewed changes",
                        affected:
                          "Operators can again approve changes the agent proposes.",
                      },
                )
              }
              type="button"
              variant="secondary"
            >
              {overview.controls.mutationsEnabled
                ? "Pause changes"
                : "Enable reviewed changes"}
            </Button>
          </div>
        </ToolSection>
        <ToolSection id="ask-runtime" title="Runtime connection">
          <dl>
            <div>
              <dt>AI Gateway</dt>
              <dd>
                {overview.runtime.gatewayConfigured
                  ? "Credential configured"
                  : "Needs configuration"}
              </dd>
            </div>
            <div>
              <dt>Session signing</dt>
              <dd>
                {overview.runtime.sessionSecretConfigured
                  ? "Configured"
                  : "Needs configuration"}
              </dd>
            </div>
            <div>
              <dt>Agent</dt>
              <dd>Eve · {overview.runtime.model}</dd>
            </div>
            <div>
              <dt>Action cards</dt>
              <dd>Duna chat cards</dd>
            </div>
          </dl>
          <small>Configuration status does not confirm a live request.</small>
        </ToolSection>
      </div>
      <div className="adm-chips">
        <Chip kind="metric" value={overview.usage.modelCalls.toLocaleString()}>
          Model calls, last 24 hours
        </Chip>
        <Chip
          kind="metric"
          value={
            overview.usage.costReportedCalls
              ? new Intl.NumberFormat(undefined, {
                  style: "currency",
                  currency: "USD",
                  maximumFractionDigits: 4,
                }).format(overview.usage.costUsd)
              : "—"
          }
        >
          {`Reported model cost, ${overview.usage.costReportedCalls} calls`}
        </Chip>
        <Chip
          kind="metric"
          value={(
            overview.usage.inputTokens + overview.usage.outputTokens
          ).toLocaleString()}
        >
          Reported tokens, last 24 hours
        </Chip>
        <Chip kind="metric" value={overview.conversations.length}>
          Recent conversations
        </Chip>
        <Chip kind="metric" value={pendingActions}>
          Proposals awaiting review
        </Chip>
        <Chip kind="metric" value={toInspect}>
          Actions to inspect
        </Chip>
      </div>
      <div className="adm-split">
        <ToolSection
          description="Latest 100 across organizations"
          id="ask-conversations"
          title="Conversations"
        >
          <div className="adm-stack">
            <Field label="Search operator conversations">
              <Input
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search operator, organization, or title…"
                value={query}
              />
            </Field>
            {rows.length === 0 ? (
              <p className="adm-quiet">No conversations match this search.</p>
            ) : (
              <ul className="adm-list">
                {rows.map((row) => (
                  <li key={row.conversation.id}>
                    <button
                      aria-pressed={
                        inspection?.conversation.id === row.conversation.id
                      }
                      className="adm-pick"
                      onClick={() => {
                        void askDunaFetch<Inspection>(
                          `admin/${row.conversation.id}`,
                        )
                          .then(setInspection)
                          .catch((failure: Error) => setError(failure.message));
                      }}
                      type="button"
                    >
                      <strong>{row.conversation.title}</strong>
                      <small>
                        {row.operator} · {row.organization} ·{" "}
                        {row.conversation.status}
                      </small>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </ToolSection>
        <ToolSection
          description="Read-only oversight. Operators retain ownership of their conversations and approvals."
          id="ask-inspector"
          title={inspection?.conversation.title ?? "Conversation inspector"}
        >
          {inspection ? (
            <div className="adm-stack">
              <dl>
                <div>
                  <dt>Session</dt>
                  <dd>{inspection.conversation.sessionId ?? "Not started"}</dd>
                </div>
                <div>
                  <dt>Effort</dt>
                  <dd>{inspection.conversation.effort}</dd>
                </div>
              </dl>
              {inspection.events
                .filter((event) => typeof event.data.text === "string")
                .map((event) => (
                  <article key={event.id}>
                    <strong>
                      {event.data.role === "user" ? "Operator" : "Duna"}
                    </strong>
                    <p>{String(event.data.text)}</p>
                  </article>
                ))}
              <h3>Action receipts</h3>
              {inspection.actions.length === 0 ? (
                <p className="adm-quiet">No actions in this conversation.</p>
              ) : null}
              {inspection.actions.map((action) => (
                <details key={action.id}>
                  <summary>
                    {action.status} · {action.summary}
                  </summary>
                  <pre className="adm-mono">
                    {JSON.stringify(
                      {
                        operation: action.operation,
                        input: action.input,
                        result: action.result,
                      },
                      null,
                      2,
                    )}
                  </pre>
                </details>
              ))}
              <h3>Runtime events</h3>
              <details>
                <summary>Model usage, status, and timing</summary>
                <pre className="adm-mono">
                  {JSON.stringify(
                    inspection.events.filter((event) => !event.data.text),
                    null,
                    2,
                  )}
                </pre>
              </details>
            </div>
          ) : (
            <EmptyState
              description="Choose a conversation to inspect its saved messages and action receipts."
              title="Nothing selected"
            />
          )}
        </ToolSection>
      </div>
    </div>
  );
}
