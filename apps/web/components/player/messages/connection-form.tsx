"use client";

/**
 * Connect a phone to one club conversation: choose the conversation, get the
 * one-use code and the instructions (kept word for word), check the
 * connection, or disconnect. The form posts to the server and reads its
 * answer back as state, so it also works without script; with script,
 * disconnecting asks first. The select is native for the same reason.
 */
import { report } from "@duna/observability";
import { Button, Notice, useConfirm, useOnline } from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useActionState, useState } from "react";
import {
  connectPhone,
  disconnectPhoneAction,
  type ChannelLinkState,
} from "@/app/(next)/(app)/app/messages/connect/actions";
import { unwrap } from "../action-result";

export function ConnectionForm({
  conversations,
  connected,
}: {
  readonly conversations: readonly { id: string; title: string }[];
  /** A phone is connected now (so there is something to disconnect). */
  readonly connected: boolean;
}) {
  const router = useRouter();
  const online = useOnline();
  const confirm = useConfirm();
  const [state, action, pending] = useActionState<ChannelLinkState, FormData>(
    connectPhone,
    {},
  );
  const [disconnected, setDisconnected] = useState(false);

  const disconnect = () =>
    void confirm
      .run({
        tier: "confirm",
        destructive: true,
        title: "Disconnect your phone?",
        description:
          "Every phone connection and unused code is disconnected. Your Duna conversations remain available.",
        verb: "Disconnect my phone connections",
        cancelLabel: "Keep connected",
        agentConfirm: "Disconnects every phone connection from Duna messages",
        perform: async () => unwrap(await disconnectPhoneAction()),
        report: (error) =>
          report(error, { event: "web.messages.connect.disconnect_failed" }),
      })
      .then((outcome) => {
        if (outcome.status !== "done") return;
        setDisconnected(true);
        router.refresh();
      });

  return (
    <>
      <form
        action={action}
        aria-busy={pending || undefined}
        className="ms-form"
      >
        <div className="ms-nativefield">
          <label className="ms-label" htmlFor="ms-conversation">
            Send phone messages to this club conversation
          </label>
          <select
            className="ms-select"
            id="ms-conversation"
            name="conversationId"
            required
          >
            <option value="">Choose a conversation</option>
            {conversations.map((conversation) => (
              <option key={conversation.id} value={conversation.id}>
                {conversation.title}
              </option>
            ))}
          </select>
        </div>
        <div className="ms-form__actions ms-form__actions--start">
          <Button
            disabled={!conversations.length || !online}
            loading={pending}
            name="intent"
            type="submit"
            value="connect"
            variant="primary"
          >
            Get connection code
          </Button>
        </div>
        {online ? null : (
          <p className="td-meta" role="status">
            You’re offline. Connecting is unavailable until you’re back online.
          </p>
        )}
        {state.error ? (
          <Notice role="alert" title="Not connected" tone="danger">
            {state.error}
            {state.reference ? (
              <span className="ms-reference">
                {" "}
                Reference: {state.reference}
              </span>
            ) : null}
          </Notice>
        ) : null}
        {state.link ? (
          <div className="ms-instructions" role="status">
            <p className="ms-instructions__title">
              Connect to {state.link.clubName}
            </p>
            <p>
              From your own phone, send this exact message to{" "}
              <b>{state.link.endpoint}</b> within 10 minutes:
            </p>
            <code className="ms-code">{state.link.command}</code>
            <div>
              <Button
                onClick={() => router.refresh()}
                size="sm"
                variant="secondary"
              >
                Check connection status
              </Button>
            </div>
            <p>
              This connects text messages to the selected conversation. Eligible
              one-to-one club replies can also reach your phone. Family groups
              and attachments remain securely in Duna. Only one conversation is
              active per phone and Duna number.
            </p>
            <p>
              To change clubs, generate and send a new code. Never share this
              code with another person.
            </p>
          </div>
        ) : null}
        {state.disconnected || disconnected ? (
          <Notice role="status" tone="positive">
            Phone connections and unused codes have been disconnected. Your Duna
            conversations remain available.
          </Notice>
        ) : null}
        <div className="ms-form__actions ms-form__actions--start">
          <Button
            disabled={pending || !online}
            formNoValidate
            name="intent"
            onClick={(event) => {
              event.preventDefault();
              disconnect();
            }}
            size="sm"
            type="submit"
            value="disconnect"
            variant="ghost"
          >
            Disconnect my phone connections
          </Button>
          {connected ? null : (
            <span className="td-meta">No phone is connected right now.</span>
          )}
        </div>
      </form>
      {confirm.dialog}
    </>
  );
}
