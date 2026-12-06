import { formatMoneyMinor, formatVenueDateTime } from "@duna/core";
import { Icon } from "@duna/ui/icons";
import { Amount, MoneyRow, Quiet } from "../money/money-parts";
import type { MoneyContext } from "../money/money-screen";
import { BlockState } from "../money/money-states";
import { PageSection } from "../shell/page-header";
import { loadBalancesOwed } from "./shared-data";
import { balanceSince, balanceWords } from "./shared-model";
import { WaiveBalance } from "./waive-balance";
import "./shared-bookings.css";

/**
 * Money › Balances owed: what booking owners owe the club for unpaid shares
 * an automatic charge could not take (`operator.sharedBookings.balancesOwed`),
 * with the owner, the booking, the amount and since when. "Waive" needs a
 * reason and `payments:write`. A role the server refuses sees no list at
 * all, not an empty one.
 */
export async function BalancesOwed({
  context,
}: {
  readonly context: MoneyContext;
}) {
  const balances = await loadBalancesOwed();
  if (balances.state === "denied" || balances.state === "not-configured") {
    return null;
  }
  return (
    <PageSection flush id="balances-owed" title="Balances owed">
      {balances.state !== "ok" ? (
        <BlockState
          loaded={balances}
          organization={context.organization}
          what="balances owed"
        />
      ) : balances.data.length === 0 ? (
        <Quiet>
          Nobody owes the club for a shared booking. A balance shows here when
          an owner’s charge for unpaid shares cannot be taken.
        </Quiet>
      ) : (
        <ul aria-label="Balances owed" className="money-list">
          {balances.data.map((row) => {
            const words = balanceWords(row.status);
            const amount = formatMoneyMinor(row.amountMinor, row.currency);
            return (
              <MoneyRow
                amount={<Amount>{amount}</Amount>}
                key={row.bookingId}
                meta={`${row.courtName}, ${row.venueName} · ${formatVenueDateTime(new Date(row.bookingStartsAt), row.timeZone)} · ${row.unpaidShares} unpaid ${row.unpaidShares === 1 ? "share" : "shares"} · since ${formatVenueDateTime(new Date(balanceSince(row)), row.timeZone)}`}
                state={
                  <span className="sbk-state" data-tone={words.tone}>
                    <Icon name={words.icon} size="chip" />
                    {words.label}
                  </span>
                }
                title={row.ownerName}
                trailing={
                  context.canWrite && row.status !== "waived" ? (
                    <WaiveBalance
                      amount={amount}
                      bookingId={row.bookingId}
                      ownerName={row.ownerName}
                    />
                  ) : undefined
                }
              />
            );
          })}
        </ul>
      )}
    </PageSection>
  );
}
