"use client";

import type { StreamHost } from "@duna/api";
import {
  STREAM_LINK_MAX_LENGTH,
  isAllowedStreamHost,
  parseStreamEmbedTemplate,
  parseStreamHostPattern,
} from "@duna/core";
import { report } from "@duna/observability";
import {
  Button,
  Chip,
  Field,
  Input,
  Notice,
  Segmented,
  Textarea,
  useConfirm,
  useDebouncedValue,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { unwrap } from "../setup/setup-result";
import { PageSection } from "../shell/page-header";
import { addStreamHostAction, changeStreamHostAction } from "./admin-actions";
import { AdminTable } from "./admin-tables";

const day = new Intl.DateTimeFormat("en-US", { dateStyle: "medium" });

const modeWords = {
  embed: "Plays in the page",
  "open-outside": "Opens outside",
} as const;

/** Shown wherever a host is allowed or switched back on. */
export const streamHostAudienceWarning =
  "Links from this host will be shown to players and to juniors' guardians.";

const REASON_MIN = 10;

/**
 * Stream services (STREAM-ALLOW): the allow-list, the changes a Super Admin
 * can make to it (each asked first, with a reason kept in the audit log),
 * and a box that tests a link against the list as it stands.
 */
export function StreamServices({
  items,
}: {
  readonly items: readonly StreamHost[];
}) {
  return (
    <>
      <PageSection id="stream-hosts" title="Accepted hosts">
        <StreamHostTable items={items} />
      </PageSection>
      <PageSection id="stream-test" title="Test a link">
        <StreamLinkTester items={items} />
      </PageSection>
      <PageSection id="stream-add" title="Add a host">
        <AddStreamHost items={items} />
      </PageSection>
    </>
  );
}

function StreamHostTable({ items }: { readonly items: readonly StreamHost[] }) {
  const router = useRouter();
  const confirm = useConfirm();
  const [reason, setReason] = useState("");
  const short = reason.trim().length < REASON_MIN;

  const change = async (host: StreamHost, to: "on" | "off" | "removed") => {
    const outcome = await confirm.run({
      tier: "confirm",
      destructive: to !== "on",
      title:
        to === "removed"
          ? `Remove ${host.hostPattern} from the list?`
          : to === "off"
            ? `Turn off ${host.hostPattern}?`
            : `Turn on ${host.hostPattern}?`,
      description: `${host.service}. ${reason.trim()}`,
      affected:
        to === "on"
          ? streamHostAudienceWarning
          : "New links from this host are refused, and existing streams from it stop showing.",
      verb:
        to === "removed"
          ? "Remove this host"
          : to === "off"
            ? "Turn this host off"
            : "Turn this host on",
      cancelLabel: "Not yet",
      agentConfirm: `Changes the stream allow-list: ${host.hostPattern} ${to}`,
      perform: async ({ idempotencyKey }) =>
        unwrap(
          await changeStreamHostAction({
            id: host.id,
            to,
            reason,
            idempotencyKey,
          }),
        ),
      success:
        to === "removed"
          ? `${host.hostPattern} removed`
          : to === "off"
            ? `${host.hostPattern} turned off`
            : `${host.hostPattern} turned on`,
      report,
    });
    if (outcome.status === "done") {
      setReason("");
      router.refresh();
    }
  };

  return (
    <div className="adm-streams">
      {confirm.dialog}
      <Field
        hint={`Kept in the audit log. Write at least ${REASON_MIN} characters before you turn a host off or on, or remove it.`}
        label="Reason for a change"
      >
        <Textarea
          maxLength={500}
          onChange={(event) => setReason(event.currentTarget.value)}
          rows={2}
          value={reason}
        />
      </Field>
      <AdminTable
        caption="Stream services"
        count={items.length}
        empty="No hosts are on the list, so every pasted link is refused."
        head={[
          "Service",
          "Host",
          "How it plays",
          "Added by",
          "Active",
          "Change",
        ]}
      >
        {items.map((host) => (
          <tr key={host.id}>
            <th data-label="Service" scope="row">
              {host.service}
            </th>
            <td data-label="Host">
              <code className="adm-streams__host">{host.hostPattern}</code>
            </td>
            <td data-label="How it plays">{modeWords[host.mode]}</td>
            <td data-label="Added by">
              {host.addedByName
                ? `${host.addedByName} · ${day.format(new Date(host.addedAt))}`
                : "Duna's first list"}
            </td>
            <td data-label="Active">
              <Chip kind="status" tone={host.active ? "positive" : "attention"}>
                {host.active ? "On" : "Off"}
              </Chip>
            </td>
            <td data-label="Change">
              <span className="adm-streams__row-actions">
                <Button
                  aria-label={`${host.active ? "Turn off" : "Turn on"} ${host.hostPattern}`}
                  disabled={short || confirm.open}
                  onClick={() => void change(host, host.active ? "off" : "on")}
                  size="sm"
                  variant="secondary"
                >
                  {host.active ? "Turn off" : "Turn on"}
                </Button>
                <Button
                  aria-label={`Remove ${host.hostPattern}`}
                  disabled={short || confirm.open}
                  onClick={() => void change(host, "removed")}
                  size="sm"
                  variant="ghost"
                >
                  Remove
                </Button>
              </span>
            </td>
          </tr>
        ))}
      </AdminTable>
    </div>
  );
}

function StreamLinkTester({
  items,
}: {
  readonly items: readonly StreamHost[];
}) {
  const [link, setLink] = useState("");
  const settled = useDebouncedValue(link);
  const verdict = useMemo(
    () =>
      settled.trim().length === 0
        ? null
        : isAllowedStreamHost(
            settled,
            items.map((item) => ({
              hostPattern: item.hostPattern,
              service: item.service,
              mode: item.mode,
              embedTemplate: item.embedTemplate,
              active: item.active,
            })),
          ),
    [settled, items],
  );
  return (
    <div className="adm-streams">
      <Field
        hint="Checked here, against the list above. The link is never opened or fetched."
        label="Stream link"
      >
        <Input
          autoCapitalize="none"
          autoComplete="off"
          autoCorrect="off"
          inputMode="url"
          maxLength={STREAM_LINK_MAX_LENGTH + 1}
          onChange={(event) => setLink(event.currentTarget.value)}
          placeholder="https://"
          spellCheck={false}
          value={link}
        />
      </Field>
      <div
        aria-label="Verdict"
        aria-live="polite"
        className="adm-streams__verdict"
        role="status"
      >
        {verdict === null ? (
          <p className="adm-quiet">
            Paste a link to see whether it would be accepted.
          </p>
        ) : verdict.allowed ? (
          <>
            <p className="adm-streams__verdict-line">
              <Chip kind="status" tone="positive">
                Accepted
              </Chip>
              <strong>{verdict.service}</strong>
              <span>{modeWords[verdict.mode]}</span>
            </p>
            <dl className="adm-facts">
              <div>
                <dt className="td-meta">Host matched</dt>
                <dd>
                  <code className="adm-streams__host">{verdict.host}</code>
                </dd>
              </div>
              <div>
                <dt className="td-meta">
                  {verdict.embedUrl ? "Plays from" : "Opens"}
                </dt>
                <dd>
                  <code className="adm-streams__host">
                    {verdict.embedUrl ?? verdict.url}
                  </code>
                </dd>
              </div>
            </dl>
          </>
        ) : (
          <>
            <p className="adm-streams__verdict-line">
              <Chip kind="status" tone="danger">
                Refused
              </Chip>
              <span>{verdict.message}</span>
            </p>
            <p className="td-meta">
              Reason: <code>{verdict.reason}</code>
            </p>
          </>
        )}
      </div>
    </div>
  );
}

function AddStreamHost({ items }: { readonly items: readonly StreamHost[] }) {
  const router = useRouter();
  const confirm = useConfirm();
  const [host, setHost] = useState("");
  const [service, setService] = useState("");
  const [mode, setMode] = useState<"embed" | "open-outside">("open-outside");
  const [template, setTemplate] = useState("");
  const [reason, setReason] = useState("");

  const pattern = parseStreamHostPattern(host);
  const embed = mode === "embed" ? parseStreamEmbedTemplate(template) : null;
  const listed =
    pattern.ok && items.some((item) => item.hostPattern === pattern.pattern);
  const hostError =
    host.trim().length === 0
      ? undefined
      : !pattern.ok
        ? pattern.message
        : listed
          ? `${pattern.pattern} is already on the list.`
          : undefined;
  const templateError =
    embed && !embed.ok && template.trim().length > 0
      ? embed.message
      : undefined;
  const ready =
    pattern.ok &&
    !listed &&
    service.trim().length >= 2 &&
    (embed === null || embed.ok) &&
    reason.trim().length >= REASON_MIN;

  const add = async () => {
    if (!pattern.ok || !ready) return;
    const outcome = await confirm.run({
      tier: "confirm",
      title: `Allow stream links from ${pattern.pattern}?`,
      description: `${service.trim()}. ${modeWords[mode]}. ${reason.trim()}`,
      affected: streamHostAudienceWarning,
      verb: "Allow this host",
      cancelLabel: "Not yet",
      agentConfirm: `Adds ${pattern.pattern} to the stream allow-list`,
      perform: async ({ idempotencyKey }) =>
        unwrap(
          await addStreamHostAction({
            hostPattern: pattern.pattern,
            service,
            mode,
            embedTemplate: mode === "embed" ? template : undefined,
            reason,
            idempotencyKey,
          }),
        ),
      success: `${pattern.pattern} added`,
      report,
    });
    if (outcome.status === "done") {
      setHost("");
      setService("");
      setTemplate("");
      setReason("");
      setMode("open-outside");
      router.refresh();
    }
  };

  return (
    <form
      className="adm-streams adm-streams__form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void add();
      }}
    >
      {confirm.dialog}
      <Notice title="Who will see links from this host" tone="attention">
        {streamHostAudienceWarning} Add a service only if you would be
        comfortable with a child opening it.
      </Notice>
      <Field
        error={hostError}
        hint="The host only, like streams.example.org. Start with *. to accept any one name under it: *.example.org."
        label="Host"
      >
        <Input
          autoCapitalize="none"
          autoComplete="off"
          autoCorrect="off"
          maxLength={255}
          onChange={(event) => setHost(event.currentTarget.value)}
          spellCheck={false}
          value={host}
        />
      </Field>
      <Field
        hint="Shown to people as an accepted service. Hosts of one service share its name."
        label="Service name"
      >
        <Input
          autoComplete="off"
          maxLength={60}
          onChange={(event) => setService(event.currentTarget.value)}
          value={service}
        />
      </Field>
      <div className="adm-streams__mode">
        <span className="td-field__label" id="adm-streams-mode">
          How it plays
        </span>
        <Segmented
          aria-labelledby="adm-streams-mode"
          onValueChange={(value) =>
            setMode(value === "embed" ? "embed" : "open-outside")
          }
          options={[
            { value: "open-outside", label: modeWords["open-outside"] },
            { value: "embed", label: modeWords.embed },
          ]}
          value={mode}
        />
      </div>
      {mode === "embed" ? (
        <Field
          error={templateError}
          hint="Where the service plays a stream, with {id} where the stream's id goes: https://player.example.org/embed/{id}. Only the id from a link is ever placed in it."
          label="Embed address"
        >
          <Input
            autoCapitalize="none"
            autoComplete="off"
            autoCorrect="off"
            maxLength={300}
            onChange={(event) => setTemplate(event.currentTarget.value)}
            spellCheck={false}
            value={template}
          />
        </Field>
      ) : null}
      <Field
        hint={`Kept in the audit log. At least ${REASON_MIN} characters: who asked and why.`}
        label="Reason for adding"
      >
        <Textarea
          maxLength={500}
          onChange={(event) => setReason(event.currentTarget.value)}
          rows={2}
          value={reason}
        />
      </Field>
      <div className="adm-actions">
        <Button
          disabled={!ready}
          loading={confirm.open}
          type="submit"
          variant="primary"
        >
          Add host
        </Button>
      </div>
    </form>
  );
}
