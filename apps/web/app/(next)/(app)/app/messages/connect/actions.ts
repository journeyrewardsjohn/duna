"use server";

/**
 * Connecting a phone to one club conversation (`/app/messages/connect`):
 * ask for the one-use connection code, or disconnect every phone
 * connection. Both answer with an `ActionResult` and never throw to the
 * client; the code is shown once and is never logged.
 */
import type { ActionResult } from "@/components/player/action-result";
import { runAction } from "@/components/player/server-action";
import { getServerCaller } from "@/lib/api";

export interface ChannelLink {
  readonly command: string;
  readonly endpoint: string;
  readonly clubName: string;
  readonly expiresAt: string;
}

export async function beginPhoneLinkAction(input: {
  readonly conversationId: string;
}): Promise<ActionResult<ChannelLink>> {
  return runAction("web.messages.connect.begin_failed", async () => {
    const caller = await getServerCaller();
    const link = await caller.messaging.beginChannelLink({
      conversationId: input.conversationId,
    });
    return {
      command: link.command,
      endpoint: link.endpoint,
      clubName: link.clubName,
      expiresAt: link.expiresAt,
    };
  });
}

export async function disconnectPhoneAction(): Promise<
  ActionResult<{ readonly disconnected: true }>
> {
  return runAction("web.messages.connect.disconnect_failed", async () => {
    const caller = await getServerCaller();
    await caller.messaging.revokeChannelLinks();
    return { disconnected: true as const };
  });
}

export interface ChannelLinkState {
  readonly error?: string;
  readonly reference?: string;
  readonly link?: ChannelLink;
  readonly disconnected?: boolean;
}

/**
 * The same two actions for the form itself (`useActionState`), so it also
 * works posted without script: the answer comes back as the form's state.
 */
export async function connectPhone(
  _previous: ChannelLinkState,
  form: FormData,
): Promise<ChannelLinkState> {
  if (form.get("intent") === "disconnect") {
    const result = await disconnectPhoneAction();
    return result.ok
      ? { disconnected: true }
      : {
          error: result.message,
          ...(result.reference ? { reference: result.reference } : {}),
        };
  }
  const result = await beginPhoneLinkAction({
    conversationId: String(form.get("conversationId") ?? ""),
  });
  return result.ok
    ? { link: result.value }
    : {
        error: result.message,
        ...(result.reference ? { reference: result.reference } : {}),
      };
}
