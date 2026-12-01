"use client";

/**
 * A first message to a club (`/app/messages?club=<slug>`). The wording under
 * "To:" is the consent text and is kept word for word. "Send to <club>" is
 * the person's confirmation; a failure keeps the message in the box with its
 * reference and Try again, under the same key.
 */
import { report } from "@duna/observability";
import {
  Button,
  Field,
  Notice,
  Textarea,
  useAction,
  useOnline,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  contactClubAction,
  contactClubForm,
} from "@/app/(next)/(app)/app/messages/actions";
import { unwrap } from "../action-result";

export function ClubContactForm({
  club,
  name,
  clientMessageId,
}: {
  readonly club: string;
  readonly name: string;
  /** The key a form posted without script uses. */
  readonly clientMessageId: string;
}) {
  const router = useRouter();
  const online = useOnline();
  const [body, setBody] = useState("");
  const send = useAction(
    async ({ idempotencyKey }) =>
      unwrap(
        await contactClubAction({
          club,
          body: body.trim(),
          clientMessageId: idempotencyKey,
        }),
      ),
    {
      onSuccess: (result) =>
        router.push(
          `/app/messages?thread=${encodeURIComponent(result.conversationId)}`,
        ),
      report: (error) =>
        report(error, { event: "web.messages.contact_club_failed" }),
    },
  );
  const failed = send.status === "error";
  return (
    <form
      action={contactClubForm}
      aria-busy={send.pending || undefined}
      className="ms-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (online && body.trim()) void send.run();
      }}
    >
      <input name="club" type="hidden" value={club} />
      <input name="clientMessageId" type="hidden" value={clientMessageId} />
      <div className="ms-trust">
        <div>
          <p className="ms-trust__title">To: {name}</p>
          <p className="ms-trust__text">
            Only this club receives your request. If you are under 18, your
            verified parent or guardian is included and messages are screened.
            This stays in Duna unless you separately connect your phone.
          </p>
        </div>
      </div>
      <Field label="Your message">
        <Textarea
          maxLength={10000}
          name="body"
          onChange={(event) => setBody(event.currentTarget.value)}
          placeholder="Ask about programs, lessons, courts, or joining the club…"
          required
          rows={6}
          value={body}
        />
      </Field>
      {failed ? (
        <Notice role="alert" title="Not sent" tone="danger">
          {send.error instanceof Error && send.error.message
            ? send.error.message
            : "We could not send this message. Please try again."}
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
          loading={send.pending}
          type="submit"
          variant="primary"
        >
          {failed ? "Try again" : `Send to ${name}`}
        </Button>
      </div>
    </form>
  );
}
