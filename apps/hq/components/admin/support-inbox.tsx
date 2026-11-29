"use client";

import type { SupportQueueItem } from "@duna/messaging-client";
import { report } from "@duna/observability";
import {
  Button,
  Chip,
  EmptyState,
  Field,
  Notice,
  Textarea,
  useAction,
  useLeaveGuard,
  useOnline,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { unwrap } from "../setup/setup-result";
import { replyAsSupportAction } from "./admin-actions";

const when = new Intl.DateTimeFormat("en", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

/**
 * Duna Support's inbox: members' conversations (Duna AI answers grounded
 * account questions and hands off the rest), the open thread and a reply.
 * The reply is sent only by its own button.
 */
export function SupportInbox({
  queue,
  selectedId,
}: {
  readonly queue: readonly SupportQueueItem[];
  readonly selectedId?: string;
}) {
  if (queue.length === 0) {
    return (
      <EmptyState
        description="New member questions appear here."
        title="No support conversations"
      />
    );
  }
  const selected =
    queue.find((item) => item.conversationId === selectedId) ?? queue[0]!;
  return (
    <div className="adm-support">
      <nav aria-label="Support conversations" className="adm-support__list">
        <ul>
          {queue.map((item) => (
            <li key={item.conversationId}>
              <a
                aria-current={
                  item.conversationId === selected.conversationId
                    ? "page"
                    : undefined
                }
                className="adm-support__item"
                href={`/admin/support?thread=${item.conversationId}`}
              >
                <strong>{item.member.displayName}</strong>
                <span className="td-meta adm-support__preview">
                  {item.messages.at(-1)?.body ?? "Support conversation"}
                </span>
                <Chip
                  kind="status"
                  tone={item.aiStatus === "handoff" ? "attention" : undefined}
                >
                  {item.aiStatus === "handoff" ? "Needs a person" : "Duna AI"}
                </Chip>
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <SupportThread item={selected} key={selected.conversationId} />
    </div>
  );
}

function SupportThread({ item }: { readonly item: SupportQueueItem }) {
  const router = useRouter();
  const online = useOnline();
  const [body, setBody] = useState("");
  const [clientMessageId, setClientMessageId] = useState(() =>
    crypto.randomUUID(),
  );
  useLeaveGuard(body.trim().length > 0);
  const send = useAction(
    async () =>
      unwrap(
        await replyAsSupportAction({
          conversationId: item.conversationId,
          body,
          clientMessageId,
        }),
      ),
    {
      messages: {
        success: `Reply sent to ${item.member.displayName}`,
        error: "The reply wasn't sent. It's still in the box.",
      },
      report: (error) =>
        void report(error, { event: "hq.admin.support_reply_failed" }),
      onSuccess: () => {
        setBody("");
        setClientMessageId(crypto.randomUUID());
        router.refresh();
      },
    },
  );
  return (
    <section
      aria-label={`Conversation with ${item.member.displayName}`}
      className="adm-support__thread"
    >
      <header className="adm-support__head">
        <strong>{item.member.displayName}</strong>
        <span className="td-meta">
          Duna Support · {item.aiStatus.replaceAll("-", " ")}
        </span>
      </header>
      {item.handoffReason ? (
        <Notice title="Handed to a person" tone="attention">
          {item.handoffReason}
        </Notice>
      ) : null}
      <ol aria-label="Messages" className="adm-support__messages">
        {item.messages.map((message) => (
          <li
            className="adm-message"
            data-from={message.sender.type === "agent" ? "support" : "member"}
            key={message.id}
          >
            <span className="td-meta">{message.sender.displayName}</span>
            <p className="td-body">{message.body}</p>
            <time className="td-meta td-num" dateTime={message.createdAt}>
              {when.format(new Date(message.createdAt))}
            </time>
          </li>
        ))}
      </ol>
      <form
        className="adm-support__reply"
        onSubmit={(event) => {
          event.preventDefault();
          if (body.trim()) void send.run();
        }}
      >
        <Field label="Support reply">
          <Textarea
            maxLength={10_000}
            onChange={(event) => setBody(event.currentTarget.value)}
            placeholder="Reply as Duna Support"
            rows={3}
            value={body}
          />
        </Field>
        <div className="adm-actions">
          <span className="td-meta">
            {online
              ? "Refunds, cancellations, charges and account changes stay with a person."
              : "You're offline. Send when you're back online."}
          </span>
          <Button
            data-agent-confirm={`Sends a Duna Support reply to ${item.member.displayName}`}
            disabled={!online || !body.trim()}
            loading={send.pending}
            type="submit"
            variant="primary"
          >
            Send reply
          </Button>
        </div>
      </form>
    </section>
  );
}
