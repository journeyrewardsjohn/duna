/**
 * The picks of a pro event (M-TOUR): the questions the server offers on its
 * matches and on who wins it, the person's balance, and making a pick.
 *
 * A match has a pick card only when the server answered with a question for
 * it. Nothing is assumed: a read that fails leaves the event without picks
 * rather than with made-up ones. In the preview the example's picks are
 * used and a pick changes only what is on screen.
 */
import { report } from "@duna/observability";
import * as Crypto from "expo-crypto";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePlayerRuntime } from "../../../runtime";
import {
  PREVIEW_CREDITS,
  previewTourMarkets,
  previewWalletPicks,
  previewWinnerMarkets,
} from "../pro-tour/preview-pro-tour";
import type { TourEvent } from "../pro-tour/tour-model";
import type { PickResult } from "./PickCard";
import {
  pickQuote,
  type PickMarket,
  type PickSide,
  type WalletPick,
} from "./pick-model";

/** The server takes at most this many matches in one read. */
export const PICKS_BATCH = 40;

export interface WinnerPick {
  readonly externalTeamId: string;
  readonly market: PickMarket;
}

export interface TourPicks {
  /** By match id: only matches the server offered a question on. */
  readonly markets: Readonly<Record<string, PickMarket>>;
  /** "Who wins it": one question a team still in the draw. */
  readonly winner: readonly WinnerPick[];
  readonly balance?: number;
  readonly canPick: boolean;
  readonly cannotPickText?: string;
  /** The person's picks on this event, open and settled. */
  readonly mine: readonly WalletPick[];
  readonly pickMatch: (
    matchId: string,
    side: PickSide,
    credits: number,
    limitPriceBps: number,
  ) => Promise<PickResult>;
  readonly pickWinner: (
    externalTeamId: string,
    side: PickSide,
    credits: number,
    limitPriceBps: number,
  ) => Promise<PickResult>;
  readonly refresh: () => void;
}

/** A refusal in the person's words; the server's own for anything else. */
export function pickProblemText(reason: unknown): string {
  const code = (reason as { data?: { code?: string } } | null)?.data?.code;
  const message = reason instanceof Error ? reason.message : "";
  if (/enough prediction credits/i.test(message))
    return "You do not have enough credits for this pick.";
  if (/no longer accepting|closed when/i.test(message))
    return "Picks closed when play began.";
  if (/not available for prediction/i.test(message))
    return "Picks are not offered on this match.";
  if (
    code === "FORBIDDEN" ||
    code === "UNAUTHORIZED" ||
    code === "PRECONDITION_FAILED"
  )
    return "Picks are for adult players who are signed in.";
  if (code === "TOO_MANY_REQUESTS")
    return "That was a lot of picks at once. Try again in a minute.";
  return `The pick was not made. Reference ${report(reason, { event: "player.picks.place_failed" })}.`;
}

/** The balance a pick leaves and the position it adds, on screen only. */
function withPreviewPick(
  market: PickMarket,
  side: PickSide,
  credits: number,
): PickMarket {
  const returns = pickQuote(market, side, credits).returnsCredits;
  const existing = market.viewer.positions.find(
    (position) => position.side === side && position.status === "open",
  );
  return {
    ...market,
    participantCount: market.participantCount + (existing ? 0 : 1),
    viewer: {
      ...market.viewer,
      positions: existing
        ? market.viewer.positions.map((position) =>
            position === existing
              ? {
                  ...position,
                  shares: position.shares + returns,
                  costCredits: position.costCredits + credits,
                }
              : position,
          )
        : [
            ...market.viewer.positions,
            {
              side,
              shares: returns,
              costCredits: credits,
              payoutCredits: 0,
              status: "open",
            },
          ],
    },
  };
}

export function useTourPicks(
  event: TourEvent | undefined,
  /** The matches to ask about, the most wanted first. */
  matchIds: readonly string[],
  options: { readonly preview: boolean; readonly winner?: boolean },
): TourPicks {
  const runtime = usePlayerRuntime();
  const client = runtime.client;
  const reader = client ?? runtime.publicClient;
  const [markets, setMarkets] = useState<Readonly<Record<string, PickMarket>>>(
    {},
  );
  const [winner, setWinner] = useState<readonly WinnerPick[]>([]);
  const [balance, setBalance] = useState<number>();
  const [reload, setReload] = useState(0);
  const keys = useRef(new Map<string, string>());
  const slug = event?.slug;
  const eventId = event?.id;
  const wanted = useMemo(
    () => [...new Set(matchIds)].slice(0, PICKS_BATCH),
    [matchIds],
  );
  const wantedKey = wanted.join(",");
  const wantWinner = options.winner ?? false;

  // The server's balance replaces the one a pick just returned.
  useEffect(() => {
    setBalance(undefined);
  }, [runtime.predictionWallet?.availableCredits]);

  useEffect(() => {
    if (!event || !options.preview) return;
    setMarkets(previewTourMarkets(event));
    setWinner(wantWinner ? previewWinnerMarkets(event) : []);
    setBalance(PREVIEW_CREDITS);
    // The example is built once for the event on screen.
  }, [eventId, options.preview, wantWinner]);

  useEffect(() => {
    if (options.preview || !reader || !slug) return;
    let active = true;
    const ids = wantedKey ? wantedKey.split(",") : [];
    if (ids.length) {
      void reader.public.proMatchPredictionMarkets
        .query({
          matches: ids.map((matchId) => ({ eventSlug: slug, matchId })),
        })
        .then((answer) => {
          if (active) setMarkets((current) => ({ ...current, ...answer }));
        })
        .catch((reason) => {
          report(reason, { event: "player.picks.markets_failed" });
        });
    }
    if (wantWinner && eventId) {
      void reader.public.proEventPredictionMarkets
        .query({ eventSlug: slug })
        .then((answer) => {
          if (!active) return;
          setWinner(
            answer.flatMap((market) => {
              const externalTeamId = market.subjectId.startsWith(`${eventId}:`)
                ? market.subjectId.slice(eventId.length + 1)
                : undefined;
              return externalTeamId ? [{ externalTeamId, market }] : [];
            }),
          );
        })
        .catch((reason) => {
          report(reason, { event: "player.picks.winner_failed" });
        });
    }
    return () => {
      active = false;
    };
  }, [eventId, options.preview, reader, reload, slug, wantWinner, wantedKey]);

  const refreshRuntime = runtime.refresh;
  const place = useCallback(
    async (
      target: string,
      run: (idempotencyKey: string) => Promise<{
        readonly status: string;
        readonly availableCredits: number;
      }>,
    ): Promise<PickResult> => {
      const key = keys.current.get(target) ?? Crypto.randomUUID();
      keys.current.set(target, key);
      try {
        const result = await run(key);
        keys.current.delete(target);
        setBalance(result.availableCredits);
        setReload((value) => value + 1);
        void refreshRuntime?.();
        return { ok: true, waiting: result.status !== "filled" };
      } catch (reason) {
        // A refusal is final: the next try is a new pick. A lost connection
        // keeps the key, so trying again cannot make the pick twice.
        if ((reason as { data?: unknown } | null)?.data)
          keys.current.delete(target);
        return { ok: false, message: pickProblemText(reason) };
      }
    },
    [refreshRuntime],
  );

  const pickMatch = useCallback<TourPicks["pickMatch"]>(
    async (matchId, side, credits, limitPriceBps) => {
      if (options.preview) {
        setMarkets((current) =>
          current[matchId]
            ? {
                ...current,
                [matchId]: withPreviewPick(current[matchId], side, credits),
              }
            : current,
        );
        setBalance((current) => (current ?? PREVIEW_CREDITS) - credits);
        return { ok: true, waiting: false };
      }
      if (!client || !slug)
        return { ok: false, message: "Picks are for signed-in players." };
      return place(`${matchId}:${side}:${credits}`, (idempotencyKey) =>
        client.player.placeProMatchPredictionOrder.mutate({
          eventSlug: slug,
          matchId,
          side: side === "yes" ? "A" : "B",
          credits,
          limitPriceBps,
          idempotencyKey,
        }),
      );
    },
    [client, options.preview, place, slug],
  );

  const pickWinner = useCallback<TourPicks["pickWinner"]>(
    async (externalTeamId, side, credits, limitPriceBps) => {
      if (options.preview) {
        setWinner((current) =>
          current.map((entry) =>
            entry.externalTeamId === externalTeamId
              ? {
                  ...entry,
                  market: withPreviewPick(entry.market, side, credits),
                }
              : entry,
          ),
        );
        setBalance((current) => (current ?? PREVIEW_CREDITS) - credits);
        return { ok: true, waiting: false };
      }
      if (!client || !slug)
        return { ok: false, message: "Picks are for signed-in players." };
      return place(`${externalTeamId}:${side}:${credits}`, (idempotencyKey) =>
        client.player.placeProEventTeamPredictionOrder.mutate({
          eventSlug: slug,
          externalTeamId,
          side,
          credits,
          limitPriceBps,
          idempotencyKey,
        }),
      );
    },
    [client, options.preview, place, slug],
  );

  const positions = runtime.predictionWallet?.positions;
  const mine = useMemo<readonly WalletPick[]>(() => {
    if (!event) return [];
    if (options.preview) return previewWalletPicks(event, Date.now());
    const prefix = `/events/${event.slug}`;
    return (positions ?? []).filter(
      (pick) =>
        pick.marketPath === prefix ||
        pick.marketPath.startsWith(`${prefix}/`) ||
        pick.marketPath.startsWith(`${prefix}#`),
    );
    // The example's picks are built once for the event on screen.
  }, [eventId, options.preview, positions]);

  return {
    markets,
    winner,
    balance: balance ?? runtime.predictionWallet?.availableCredits,
    // The preview has no account: a pick there changes the screen only.
    canPick: options.preview || Boolean(client),
    ...(options.preview || client
      ? {}
      : { cannotPickText: "Sign in to make a pick." }),
    mine,
    pickMatch,
    pickWinner,
    refresh: useCallback(() => setReload((value) => value + 1), []),
  };
}
