/**
 * The pick on a match of a Duna event (M-TOUR; owner: picks "on any Duna
 * event labelled competitive; never on junior matches").
 *
 * The server decides (`public.matchPicks`): it answers "allowed" only for a
 * match of a competition whose teams have no junior on them, and it never
 * says why not, so this screen cannot tell which rule refused. Until it has
 * said yes, and whenever it has not, nothing is drawn: no card, no heading,
 * no mention of picks.
 */
import { report } from "@duna/observability";
import * as Crypto from "expo-crypto";
import { useCallback, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { Rise, useTheme } from "@duna/ui/native";
import { usePlayerRuntime } from "../../../runtime";
import { Section } from "../event-day/parts";
import { CreditsNote } from "./CreditsNote";
import { PickCard, type PickResult } from "./PickCard";
import {
  picksShown,
  type PickMarket,
  type PickSide,
  type PicksPolicy,
} from "./pick-model";
import { pickProblemText } from "./use-picks";

export function EventMatchPicks({
  matchId,
  junior = false,
  winnerSide,
}: {
  readonly matchId: string;
  /** The screen knows a junior is in this match: never a pick, whatever else. */
  readonly junior?: boolean;
  /** The side the match shows as its winner now. */
  readonly winnerSide?: PickSide;
}) {
  const runtime = usePlayerRuntime();
  const { tokens } = useTheme();
  const client = runtime.client;
  const reader = client ?? runtime.publicClient;
  const live = runtime.mode === "live";
  const [policy, setPolicy] = useState<PicksPolicy>();
  const [market, setMarket] = useState<PickMarket>();
  const [balance, setBalance] = useState<number>();
  const [reload, setReload] = useState(0);
  const key = useRef<
    { readonly of: string; readonly value: string } | undefined
  >(undefined);
  const shown = picksShown({ junior, policy });

  useEffect(() => {
    setPolicy(undefined);
    setMarket(undefined);
    if (!live || !reader || junior) return;
    let active = true;
    void reader.public.matchPicks
      .query({ matchId })
      .then((answer) => {
        if (active) setPolicy(answer);
      })
      .catch(() => {
        // No answer is "no": the match shows without picks.
        if (active) setPolicy({ allowed: false });
      });
    return () => {
      active = false;
    };
  }, [junior, live, matchId, reader]);

  useEffect(() => {
    if (!shown || !reader) return;
    let active = true;
    void reader.public.matchPredictionMarket
      .query({ matchId })
      .then((answer) => {
        if (active) setMarket(answer);
      })
      .catch((reason) => {
        report(reason, { event: "player.picks.match_market_failed" });
      });
    return () => {
      active = false;
    };
  }, [matchId, reader, reload, shown]);

  useEffect(() => {
    setBalance(undefined);
  }, [runtime.predictionWallet?.availableCredits]);

  const refreshRuntime = runtime.refresh;
  const onPick = useCallback(
    async (
      side: PickSide,
      credits: number,
      limitPriceBps: number,
    ): Promise<PickResult> => {
      if (!client) return { ok: false, message: "Sign in to make a pick." };
      const of = `${matchId}:${side}:${credits}`;
      if (key.current?.of !== of)
        key.current = { of, value: Crypto.randomUUID() };
      try {
        const result = await client.player.placeMatchPredictionOrder.mutate({
          matchId,
          side: side === "yes" ? "A" : "B",
          credits,
          limitPriceBps,
          idempotencyKey: key.current.value,
        });
        key.current = undefined;
        setBalance(result.availableCredits);
        setReload((value) => value + 1);
        void refreshRuntime?.();
        return { ok: true, waiting: result.status !== "filled" };
      } catch (reason) {
        if ((reason as { data?: unknown } | null)?.data)
          key.current = undefined;
        return { ok: false, message: pickProblemText(reason) };
      }
    },
    [client, matchId, refreshRuntime],
  );

  if (!shown || !market) return null;
  return (
    <Rise>
      <Section testID="event-match-pick" title="Your pick">
        <View style={{ gap: tokens.space["3"] }}>
          <PickCard
            balance={balance ?? runtime.predictionWallet?.availableCredits}
            canPick={Boolean(client)}
            cannotPickText="Sign in to make a pick."
            market={market}
            onPick={onPick}
            testID="event-match-pick-card"
            winner={winnerSide}
          />
          <CreditsNote
            balance={balance ?? runtime.predictionWallet?.availableCredits}
          />
        </View>
      </Section>
    </Rise>
  );
}
