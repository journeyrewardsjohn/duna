"use client";

/**
 * The composer under a conversation: the message, and the send control. The
 * person presses send (or Enter; Shift + Enter is a new line): that press is
 * the confirmation, there is no second step for an ordinary message. A send
 * that fails stays in the box with Try again and its reference, under the
 * same key, so a retry can never deliver it twice. Offline, sending is
 * unavailable (nothing is queued). Without script the form posts to the
 * server and comes back to the conversation.
 */
import { report } from "@duna/observability";
import {
  Button,
  Icon,
  IconButton,
  Notice,
  Textarea,
  useAction,
  useOnline,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  sendMessageAction,
  sendMessageForm,
} from "@/app/(next)/(app)/app/messages/actions";
import { unwrap } from "../action-result";

export function Composer({
  conversationId,
  support,
  fallbackMessageId,
  fallbackResponseId,
}: {
  readonly conversationId: string;
  /** Duna Support: the question is answered in the same conversation. */
  readonly support: boolean;
  /** The keys a form posted without script uses. */
  readonly fallbackMessageId: string;
  readonly fallbackResponseId: string;
}) {
  const router = useRouter();
  const online = useOnline();
  const [body, setBody] = useState("");
  const field = useRef<HTMLTextAreaElement | null>(null);
  // Duna Support's answer has its own key, kept for every retry of one send.
  const response = useRef<{ key: string; id: string } | null>(null);

  const send = useAction(
    async ({ idempotencyKey }) => {
      if (response.current?.key !== idempotencyKey) {
        response.current = { key: idempotencyKey, id: crypto.randomUUID() };
      }
      return unwrap(
        await sendMessageAction({
          conversationId,
          body: body.trim(),
          clientMessageId: idempotencyKey,
          responseClientMessageId: response.current.id,
          support,
        }),
      );
    },
    {
      onSuccess: () => {
        setBody("");
        router.refresh();
        field.current?.focus();
      },
      report: (error) => report(error, { event: "web.messages.send_failed" }),
    },
  );

  // A new conversation starts with an empty box and a fresh key.
  const { reset } = send;
  useEffect(() => {
    setBody("");
    reset();
  }, [conversationId, reset]);

  const empty = body.trim().length === 0;
  const failed = send.status === "error";
  const submit = () => {
    if (empty || !online || send.pending) return;
    void send.run();
  };

  return (
    <form
      action={sendMessageForm}
      aria-busy={send.pending || undefined}
      className="ms-composer"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <input name="conversationId" type="hidden" value={conversationId} />
      <input name="clientMessageId" type="hidden" value={fallbackMessageId} />
      <input
        name="responseClientMessageId"
        type="hidden"
        value={fallbackResponseId}
      />
      <input name="support" type="hidden" value={String(support)} />
      {failed ? (
        <Notice
          action={
            <Button
              disabled={!online}
              onClick={submit}
              size="sm"
              variant="secondary"
            >
              Try again
            </Button>
          }
          className="ms-composer__notice"
          role="alert"
          title="Not sent"
          tone="danger"
        >
          {send.error instanceof Error && send.error.message
            ? send.error.message
            : "That didn’t go through. Your message is still here."}
          {send.reference ? (
            <span className="ms-reference"> Reference: {send.reference}</span>
          ) : null}
        </Notice>
      ) : null}
      {online ? null : (
        <p className="ms-composer__offline" role="status">
          You’re offline. Sending is unavailable until you’re back online; what
          you’ve written stays here.
        </p>
      )}
      <div className="ms-composer__row">
        <Textarea
          aria-label="Message"
          className="ms-composer__field"
          maxLength={10_000}
          name="body"
          onChange={(event) => setBody(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (
              event.key === "Enter" &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault();
              if (!event.repeat) submit();
            }
          }}
          placeholder={
            support
              ? "Ask about an event, lesson, rental, or payment…"
              : "Write a message…"
          }
          ref={field}
          required
          rows={1}
          value={body}
        />
        <IconButton
          className="ms-composer__send"
          disabled={!online}
          label={send.pending ? "Sending" : "Send message"}
          loading={send.pending}
          type="submit"
          variant="tonal"
        >
          <Icon name="send" />
        </IconButton>
      </div>
      <p aria-live="polite" className="ms-composer__hint">
        {send.showPending
          ? "Sending…"
          : support
            ? "Duna AI reads only your Duna context and hands off when a person should help."
            : "Enter to send · Shift + Enter for a new line"}
      </p>
    </form>
  );
}
