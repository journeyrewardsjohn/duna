"use client";

/**
 * One answer on a card inside a message: "Got it" on a schedule change, a
 * quick reply, or a poll option. Pressing it is the answer (it can be
 * changed while the poll is open); a refusal says why in a toast with its
 * reference. Without script the form posts and returns to the conversation.
 */
import { report } from "@duna/observability";
import { Button, errorToast, useAction } from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import {
  recordMessageAction,
  recordMessageActionForm,
} from "@/app/(next)/(app)/app/messages/actions";
import { unwrap } from "../action-result";

export function CardAction({
  conversationId,
  messageId,
  actionId,
  actionType,
  children,
  icon,
  disabled = false,
  pressed,
  className,
}: {
  readonly conversationId: string;
  readonly messageId: string;
  readonly actionId: string;
  readonly actionType: "acknowledge" | "quick-action" | "poll-vote";
  readonly children: ReactNode;
  readonly icon?: ReactNode;
  readonly disabled?: boolean;
  /** A poll option the person has chosen. */
  readonly pressed?: boolean;
  readonly className?: string;
}) {
  const router = useRouter();
  const act = useAction(
    async () =>
      unwrap(await recordMessageAction({ messageId, actionId, actionType })),
    {
      onSuccess: () => router.refresh(),
      onError: (error) =>
        errorToast(
          error instanceof Error && error.message
            ? error.message
            : "That answer wasn’t saved. Try again.",
          {
            reference: (error as { reference?: string } | null)?.reference,
          },
        ),
      report: (error) =>
        report(error, { event: "web.messages.card_action_failed" }),
    },
  );
  return (
    <form
      action={recordMessageActionForm}
      className={className}
      onSubmit={(event) => {
        event.preventDefault();
        if (!disabled) void act.run();
      }}
    >
      <input name="conversationId" type="hidden" value={conversationId} />
      <input name="messageId" type="hidden" value={messageId} />
      <input name="actionId" type="hidden" value={actionId} />
      <input name="actionType" type="hidden" value={actionType} />
      <Button
        aria-pressed={pressed}
        block={actionType === "poll-vote"}
        disabled={disabled}
        icon={icon}
        loading={act.pending}
        size="sm"
        type="submit"
        variant="secondary"
      >
        {children}
      </Button>
    </form>
  );
}
