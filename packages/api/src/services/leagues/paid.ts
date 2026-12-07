/**
 * A paid league order confirms its registration. Called from
 * `fulfillPaidCatalogOrder` (catalog-checkout.ts) for an order bought through
 * a season's hidden offer, whichever way it was paid (card through the
 * webhook, or a demo club's simulated payment). Replays are no-ops.
 */
import { getDatabase, leagueRegistrations, leagueTeams } from "@duna/db";
import { and, eq } from "drizzle-orm";

export async function confirmPaidLeagueRegistration(input: {
  readonly registrationId: string;
  readonly orderId: string;
  readonly now: Date;
}): Promise<void> {
  const database = getDatabase();
  const [registration] = await database
    .update(leagueRegistrations)
    .set({ status: "confirmed", orderId: input.orderId, updatedAt: input.now })
    .where(
      and(
        eq(leagueRegistrations.id, input.registrationId),
        eq(leagueRegistrations.status, "pending-payment"),
      ),
    )
    .returning();
  if (!registration?.teamId || registration.role !== "captain") return;
  await database
    .update(leagueTeams)
    .set({ status: "registered", updatedAt: input.now })
    .where(
      and(
        eq(leagueTeams.id, registration.teamId),
        eq(leagueTeams.status, "pending-payment"),
      ),
    );
}
