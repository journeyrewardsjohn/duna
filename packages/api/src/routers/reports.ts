/**
 * Router seam: Reports (owner: H-REPORTS). Mounted once in ../router.ts as
 * `operator.reports`. Shapes: ../contracts/reports.ts. Service:
 * ../services/reports/.
 *
 * Scope "reports:read" (owner, manager, director, accountant, coach).
 * Money: `earnings` only for `payments:read` / `payments:write` actors,
 * absent otherwise (PRIV-2, docs/product/money-visibility.md). Names: only
 * for `members:read` actors; a coach's are the people they coach. Read-only;
 * demo mode answers from @duna/core/demo/reports.
 */
import { reportsOverviewOutput } from "../router-outputs";
import { log } from "@duna/observability";
import { organizationProcedure, router } from "../auth";
import { reportsOverviewInputSchema } from "../contracts/reports";
import { loadReportsOverview } from "../services/reports";

export const reportsOperatorRouter = router({
  overview: organizationProcedure("reports:read")
    .input(reportsOverviewInputSchema)
    .output(reportsOverviewOutput)
    .query(async ({ input, ctx }) => {
      const answer = await loadReportsOverview({
        actor: ctx.actor,
        organizationId: ctx.organizationId,
        period: input.period,
        now: ctx.now,
      });
      // Counts and flags only: no names, no amounts.
      log.info("api.reports.overview", {
        period: input.period,
        money: answer.access.money,
        people: answer.access.people,
        sessions: answer.activity.sessions,
      });
      return answer;
    }),
});
