"use client";

/**
 * Starting a conversation: who (mutual follows, or for a Pro everyone who
 * follows them), its name and the first message. "Create and send" is the
 * person's confirmation for a message to the people they ticked; a message
 * to every follower restates how many people get it and asks once more.
 * Native checkboxes, so the form also posts without script.
 */
import type { MessagingComposeOptions } from "@duna/messaging-client";
import { report } from "@duna/observability";
import {
  Avatar,
  Button,
  Field,
  Icon,
  Input,
  Notice,
  Textarea,
  useAction,
  useConfirm,
  useOnline,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  createConversationAction,
  createConversationForm,
} from "@/app/(next)/(app)/app/messages/actions";
import { AppLink } from "@/components/app-shell/navigation";
import { unwrap } from "../action-result";

export function NewConversationForm({
  options,
  fallbackMessageId,
}: {
  readonly options: MessagingComposeOptions;
  /** The key a form posted without script uses. */
  readonly fallbackMessageId: string;
}) {
  const router = useRouter();
  const online = useOnline();
  const confirm = useConfirm();
  const [recipients, setRecipients] = useState<readonly string[]>([]);
  const [broadcast, setBroadcast] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [missing, setMissing] = useState<string | null>(null);

  const create = (idempotencyKey: string) =>
    createConversationAction({
      title: title.trim(),
      body: body.trim(),
      recipientPersonIds: recipients,
      followerBroadcast: broadcast,
      clientMessageId: idempotencyKey,
    });
  const opened = (conversationId: string) =>
    router.push(`/app/messages?thread=${encodeURIComponent(conversationId)}`);

  const send = useAction(
    async ({ idempotencyKey }) => unwrap(await create(idempotencyKey)),
    {
      onSuccess: (result) => opened(result.conversationId),
      report: (error) => report(error, { event: "web.messages.create_failed" }),
    },
  );

  const followers = `${options.followerCount} follower${options.followerCount === 1 ? "" : "s"}`;
  const submit = () => {
    if (!online || send.pending) return;
    if (!title.trim() || !body.trim()) {
      setMissing("Add a conversation name and a first message.");
      return;
    }
    if (!broadcast && recipients.length === 0) {
      setMissing("Choose at least one person to message.");
      return;
    }
    setMissing(null);
    if (!broadcast) {
      void send.run();
      return;
    }
    void confirm
      .run({
        tier: "confirm",
        title: `Send to all ${followers}?`,
        description: `“${title.trim()}” is created as an updates-only conversation and your first message is sent now.`,
        affected: `Everyone who follows you: ${followers}.`,
        verb: `Send to ${followers}`,
        cancelLabel: "Keep editing",
        agentConfirm: `Sends a message to all ${followers} of this Pro`,
        perform: async ({ idempotencyKey }) =>
          unwrap(await create(idempotencyKey)),
        success: `Sent to ${followers}`,
        report: (error) =>
          report(error, { event: "web.messages.create_failed" }),
      })
      .then((outcome) => {
        if (outcome.status === "done") opened(outcome.result.conversationId);
      });
  };

  const failed = send.status === "error";
  return (
    <>
      <form
        action={createConversationForm}
        aria-busy={send.pending || undefined}
        className="ms-form"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <input name="clientMessageId" type="hidden" value={fallbackMessageId} />
        <div className="ms-trust">
          <Icon name="verified" />
          <div>
            <p className="ms-trust__title">Relationship protected</p>
            <p className="ms-trust__text">
              Direct messages require a mutual follow. Duna adds verified
              guardians and safety screening whenever a minor is included.
            </p>
            <p className="ms-trust__text">
              <AppLink className="ms-link" href="/app/messages/connect">
                Connect your phone
              </AppLink>
            </p>
          </div>
        </div>

        {options.canBroadcastFollowers ? (
          <label className="ms-choice">
            <input
              checked={broadcast}
              className="ms-check"
              name="followerBroadcast"
              onChange={(event) => setBroadcast(event.currentTarget.checked)}
              type="checkbox"
              value="true"
            />
            <span className="ms-choice__text">
              <b>Send to all my followers</b>
              <span className="td-meta">
                <span className="td-num">{options.followerCount}</span> follower
                {options.followerCount === 1 ? "" : "s"} · Pro broadcast
              </span>
            </span>
          </label>
        ) : null}

        <fieldset className="ms-people" disabled={broadcast}>
          <legend className="ms-label">Mutual follows</legend>
          {options.candidates.length > 0 ? (
            <ul className="ms-people__list">
              {options.candidates.map((candidate) => (
                <li key={candidate.principal.id}>
                  <label className="ms-choice">
                    <input
                      checked={recipients.includes(candidate.principal.id)}
                      className="ms-check"
                      name="recipientPersonId"
                      onChange={(event) => {
                        const { checked } = event.currentTarget;
                        setRecipients((current) =>
                          checked
                            ? [...current, candidate.principal.id]
                            : current.filter(
                                (id) => id !== candidate.principal.id,
                              ),
                        );
                      }}
                      type="checkbox"
                      value={candidate.principal.id}
                    />
                    <Avatar
                      decorative
                      name={candidate.principal.displayName}
                      size="sm"
                      src={candidate.principal.avatarUrl}
                    />
                    <span className="ms-choice__text">
                      <b>{candidate.principal.displayName}</b>
                      <span className="td-meta">
                        Mutual follow
                        {candidate.isMinor ? " · Guardian included" : ""}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          ) : (
            <p className="td-meta">
              No mutual follows yet. You can still reply inside shared event
              conversations.
            </p>
          )}
        </fieldset>

        <Field label="Conversation name">
          <Input
            maxLength={160}
            name="title"
            onValueChange={(value) => setTitle(String(value ?? ""))}
            placeholder="Beach plans"
            required
            value={title}
          />
        </Field>
        <Field label="First message">
          <Textarea
            maxLength={10_000}
            name="body"
            onChange={(event) => setBody(event.currentTarget.value)}
            placeholder="Write the useful update…"
            required
            rows={6}
            value={body}
          />
        </Field>

        {missing ? (
          <p className="ms-error" role="alert">
            {missing}
          </p>
        ) : null}
        {failed ? (
          <Notice role="alert" title="Not sent" tone="danger">
            {send.error instanceof Error && send.error.message
              ? send.error.message
              : "That didn’t go through. Nothing was sent."}
            {send.reference ? (
              <span className="ms-reference"> Reference: {send.reference}</span>
            ) : null}
          </Notice>
        ) : null}
        {online ? null : (
          <p className="td-meta" role="status">
            You’re offline. Sending is unavailable until you’re back online.
          </p>
        )}
        <div className="ms-form__actions">
          <Button
            disabled={!online}
            iconEnd={<Icon name="send" />}
            loading={send.pending}
            type="submit"
            variant="primary"
          >
            {failed ? "Try again" : "Create and send"}
          </Button>
        </div>
      </form>
      {confirm.dialog}
    </>
  );
}
