"use server";

import { runAction } from "@/components/player/server-action";
import { getServerCaller } from "@/lib/api";
import type { QueuedEntry } from "./score-sheet-model";

/**
 * The web score sheet's writes (`player.live.scoring.*`), all as the web
 * surface. The server decides who may keep score and answers a refusal in
 * its own words; nothing here retries or decides.
 */
const SURFACE = "web" as const;

export async function claimScoringAction(input: {
  readonly matchId: string;
  readonly deviceId: string;
  readonly initialServer?: "A" | "B";
  readonly idempotencyKey: string;
}) {
  return runAction("web.live.scoring.claim", async () => {
    const caller = await getServerCaller();
    return caller.player.live.scoring.claim({ ...input, surface: SURFACE });
  });
}

export async function releaseScoringAction(input: {
  readonly matchId: string;
  readonly idempotencyKey: string;
}) {
  return runAction("web.live.scoring.release", async () => {
    const caller = await getServerCaller();
    return caller.player.live.scoring.release(input);
  });
}

export async function scoringHeartbeatAction(input: {
  readonly matchId: string;
  readonly deviceId: string;
}) {
  return runAction("web.live.scoring.heartbeat", async () => {
    const caller = await getServerCaller();
    return caller.player.live.scoring.heartbeat(input);
  });
}

export async function recordPointsAction(input: {
  readonly matchId: string;
  readonly deviceId: string;
  readonly entries: readonly QueuedEntry[];
  readonly idempotencyKey: string;
}) {
  return runAction("web.live.scoring.record", async () => {
    const caller = await getServerCaller();
    return caller.player.live.scoring.recordPoint({
      matchId: input.matchId,
      deviceId: input.deviceId,
      surface: SURFACE,
      entries: [...input.entries],
      idempotencyKey: input.idempotencyKey,
    });
  });
}

export async function endSetAction(input: {
  readonly matchId: string;
  readonly deviceId: string;
  readonly eventId: string;
  readonly occurredAt: string;
  readonly idempotencyKey: string;
}) {
  return runAction("web.live.scoring.end_set", async () => {
    const caller = await getServerCaller();
    return caller.player.live.scoring.endSet({ ...input, surface: SURFACE });
  });
}

type EndHow =
  | { readonly kind: "set" }
  | { readonly kind: "retirement"; readonly side: "A" | "B" };

export async function endMatchPreviewAction(input: {
  readonly matchId: string;
  readonly how: EndHow | { readonly kind: "point"; readonly winner: "A" | "B" };
}) {
  return runAction("web.live.scoring.end_preview", async () => {
    const caller = await getServerCaller();
    return caller.player.live.scoring.endMatchPreview(input);
  });
}

export async function endMatchAction(input: {
  readonly matchId: string;
  readonly deviceId: string;
  readonly eventId: string;
  readonly occurredAt: string;
  readonly how: EndHow;
  readonly idempotencyKey: string;
}) {
  return runAction("web.live.scoring.end_match", async () => {
    const caller = await getServerCaller();
    return caller.player.live.scoring.endMatch({
      ...input,
      surface: SURFACE,
      confirmed: true,
    });
  });
}
