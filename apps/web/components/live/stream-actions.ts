"use server";

import { runAction } from "@/components/player/server-action";
import { getServerCaller } from "@/lib/api";
import type { StreamReportReason } from "./stream-model";

/**
 * A viewer's stream writes (`player.live.streams.*`). The server decides
 * who may add and as what; a refusal comes back in its own words.
 */
export async function streamOptionsAction(matchId: string) {
  return runAction("web.live.streams.options", async () => {
    const caller = await getServerCaller();
    return caller.player.live.streams.options({ matchId });
  });
}

export async function checkStreamLinkAction(input: {
  readonly matchId: string;
  readonly url: string;
}) {
  return runAction("web.live.streams.check", async () => {
    const caller = await getServerCaller();
    return caller.player.live.streams.checkLink(input);
  });
}

export async function addStreamAction(input: {
  readonly matchId: string;
  readonly url: string;
  readonly label?: string;
  readonly idempotencyKey: string;
}) {
  return runAction("web.live.streams.add", async () => {
    const caller = await getServerCaller();
    return caller.player.live.streams.add({
      matchId: input.matchId,
      source: { kind: "link", url: input.url },
      ...(input.label ? { label: input.label } : {}),
      confirmed: true,
      idempotencyKey: input.idempotencyKey,
    });
  });
}

export async function endStreamAction(input: {
  readonly streamId: string;
  readonly idempotencyKey: string;
}) {
  return runAction("web.live.streams.end", async () => {
    const caller = await getServerCaller();
    return caller.player.live.streams.end(input);
  });
}

export async function removeStreamAction(input: {
  readonly streamId: string;
  readonly idempotencyKey: string;
}) {
  return runAction("web.live.streams.remove", async () => {
    const caller = await getServerCaller();
    return caller.player.live.streams.remove(input);
  });
}

export async function reportStreamAction(input: {
  readonly streamId: string;
  readonly reason: StreamReportReason;
  readonly idempotencyKey: string;
}) {
  return runAction("web.live.streams.report", async () => {
    const caller = await getServerCaller();
    return caller.player.live.streams.report(input);
  });
}
