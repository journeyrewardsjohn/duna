"use client";

/**
 * Two actions around a conversation: opening Duna Support (the conversation
 * is created the first time), and stopping future messages from the other
 * person or club, after a confirmation. Both work as posted forms too.
 */
import { report } from "@duna/observability";
import {
  Button,
  errorToast,
  Icon,
  useAction,
  useConfirm,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import {
  blockPrincipalAction,
  blockPrincipalForm,
  openSupportAction,
  openSupportForm,
} from "@/app/(next)/(app)/app/messages/actions";
import { unwrap } from "../action-result";

export function SupportButton() {
  const router = useRouter();
  const open = useAction(async () => unwrap(await openSupportAction()), {
    onSuccess: (result) =>
      router.push(
        `/app/messages?thread=${encodeURIComponent(result.conversationId)}`,
      ),
    onError: (error) =>
      errorToast(
        error instanceof Error && error.message
          ? error.message
          : "Duna Support didn’t open. Try again.",
        { reference: (error as { reference?: string } | null)?.reference },
      ),
    report: (error) => report(error, { event: "web.messages.support_failed" }),
  });
  return (
    <form
      action={openSupportForm}
      onSubmit={(event) => {
        event.preventDefault();
        void open.run();
      }}
    >
      <Button
        block
        icon={<Icon name="message" />}
        loading={open.pending}
        type="submit"
        variant="secondary"
      >
        Ask Duna Support
      </Button>
    </form>
  );
}

export function BlockButton({
  conversationId,
  principalType,
  principalId,
  displayName,
}: {
  readonly conversationId: string;
  readonly principalType: "user" | "organization";
  readonly principalId: string;
  readonly displayName: string;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const block = () =>
    void confirm
      .run({
        tier: "confirm",
        destructive: true,
        title: `Stop messages from ${displayName}?`,
        description: `Future messages from ${displayName} to you on Duna are stopped.`,
        verb: `Stop messages from ${displayName}`,
        cancelLabel: "Keep receiving",
        agentConfirm: `Stops future Duna messages from ${displayName}`,
        perform: async () =>
          unwrap(await blockPrincipalAction({ principalType, principalId })),
        success: `Messages from ${displayName} are stopped`,
        report: (error) =>
          report(error, { event: "web.messages.block_failed" }),
      })
      .then((outcome) => {
        if (outcome.status === "done") router.push("/app/messages");
      });
  return (
    <>
      <form
        action={blockPrincipalForm}
        onSubmit={(event) => {
          event.preventDefault();
          block();
        }}
      >
        <input name="conversationId" type="hidden" value={conversationId} />
        <input name="principalType" type="hidden" value={principalType} />
        <input name="principalId" type="hidden" value={principalId} />
        <Button size="sm" type="submit" variant="danger">
          Stop messages from {displayName}
        </Button>
      </form>
      {confirm.dialog}
    </>
  );
}
