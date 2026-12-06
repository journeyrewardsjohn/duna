import "server-only";

import { cache } from "react";
import { getServerCaller } from "@/lib/api";
import { settle } from "../money/money-data";

/**
 * Shared bookings' reads in HQ, each an honest result a block can render
 * (the data, "you need access", or a failure with its reference).
 */
export const loadSharedSettings = cache(async () =>
  settle(
    async () => (await getServerCaller()).operator.sharedBookings.settings(),
    "shared-booking-settings",
  ),
);

export const loadBalancesOwed = cache(async () =>
  settle(
    async () =>
      (await getServerCaller()).operator.sharedBookings.balancesOwed({
        includeResolved: false,
      }),
    "balances-owed",
  ),
);
