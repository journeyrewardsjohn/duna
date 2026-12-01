import "@/components/player/player.css";
import "@/components/player/picks/picks.css";

import { Button } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { getAppSession } from "@/components/app-shell/session";
import {
  PicksView,
  type Loaded,
  type OpenMatchup,
} from "@/components/player/picks/picks-view";
import { NotForThisAccount, ReadFailed } from "@/components/player/states";
import { getServerCaller } from "@/lib/api";
import { settleServerRead } from "@/lib/server-read";

export const metadata: Metadata = {
  title: "My picks",
  description: "Your picks on pro events, made with free-play credits.",
};

/**
 * My picks (`/app/wallet/predictions`): the balance of free-play credits and
 * the picks made with them (`player.predictionWallet`), and matchups still
 * open to pick (`public.predictionDiscovery`), the two reads the old page
 * made. Adults only: a junior account, or a guardian acting for a junior,
 * is told so and nothing is read.
 */
export default async function MyPicksPage() {
  const session = await getAppSession();
  if (session.junior || session.actingFor) {
    return (
      <div className="pp pp--narrow">
        <h1 className="td-display pp-title">My picks</h1>
        <NotForThisAccount
          action={
            <Button href="/app/wallet" variant="secondary">
              Back to Wallet
            </Button>
          }
          area="My picks"
          grantedBy={
            session.actingFor
              ? "your own account: switch back to it first"
              : "an adult account"
          }
        />
      </div>
    );
  }

  const caller = await getServerCaller();
  const [wallet, discovery] = await Promise.all([
    settleServerRead(
      () => caller.player.predictionWallet(),
      "web.picks.read_failed",
    ),
    settleServerRead(
      () => caller.public.predictionDiscovery({ limit: 3 }),
      "web.picks.discovery_failed",
    ),
  ]);
  if (!wallet.ok) {
    return (
      <div className="pp pp--narrow">
        <h1 className="td-display pp-title">My picks</h1>
        <ReadFailed
          busy={wallet.busy}
          reference={wallet.reference}
          what="Your picks"
        />
      </div>
    );
  }
  const matchups: Loaded<readonly OpenMatchup[]> = discovery.ok
    ? {
        state: "ok",
        data: discovery.value.items
          .filter((item) => item.market.status === "open")
          .map((item) => ({
            id: item.market.id,
            title: item.market.title,
            competition: item.competition,
            reason: item.reason,
            scheduledAt: item.scheduledAt,
            marketPath: item.marketPath,
            yesPriceBps: item.market.yesPriceBps,
            participantCount: item.market.participantCount,
          })),
      }
    : { state: "error", reference: discovery.reference };
  return <PicksView matchups={matchups} wallet={wallet.value} />;
}
