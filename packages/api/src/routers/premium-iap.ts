/**
 * Router seam: Duna Premium through Apple's in-app purchase (owner:
 * PREMIUM-IAP). docs/product/premium-in-app-purchase.md.
 *
 * Mounted in ../router.ts:
 *   player.premium.status   what the person has, who bills it, whether the
 *                           app may offer a purchase, what each plan includes.
 *   player.premium.verify   the app presents a transaction Apple signed (a
 *                           purchase or a restore). An adult account only,
 *                           as on the web. Safe to repeat: the same
 *                           transaction gives the same answer.
 *
 * App Store Server Notifications arrive at
 * apps/web/app/api/apple/app-store/notifications/route.ts, not here.
 */
import {
  adultProcedure,
  protectedProcedure,
  rateLimitMiddleware,
  router,
} from "../auth";
import {
  premiumStatusSchema,
  premiumVerifyInputSchema,
  premiumVerifyResultSchema,
} from "../contracts/premium-iap";
import { usesDemoData } from "../services/data-source";
import { verifyApplePurchase } from "../services/premium-iap";
import { loadPremiumStatus } from "../services/premium-iap/status";

export const premiumIapPlayerRouter = router({
  status: protectedProcedure.output(premiumStatusSchema).query(({ ctx }) =>
    loadPremiumStatus({
      personId: ctx.actor.personId,
      adult: ctx.actor.ageBand === "adult",
      now: ctx.now,
      // The demo has no database to record a purchase in.
      ...(usesDemoData() ? { environment: {} as NodeJS.ProcessEnv } : {}),
    }),
  ),
  verify: adultProcedure
    .use(
      rateLimitMiddleware({
        id: "premium-iap-verify",
        capacity: 12,
        refillPerMinute: 6,
      }),
    )
    .input(premiumVerifyInputSchema)
    .output(premiumVerifyResultSchema)
    .mutation(({ input, ctx }) =>
      verifyApplePurchase({
        personId: ctx.actor.personId,
        signedTransaction: input.signedTransaction,
        now: ctx.now,
        ...(usesDemoData()
          ? { seams: { environment: {} as NodeJS.ProcessEnv } }
          : {}),
      }),
    ),
});
