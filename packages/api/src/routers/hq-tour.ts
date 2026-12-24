/**
 * Router seam: the tour of Duna HQ after an accepted invitation. Mounted once
 * in ../router.ts as `operator.hqTour`; every staff role may read and finish
 * its own. Shapes: ../contracts/hq-tour.ts. Rules: docs/product/team.md.
 */
import { z } from "zod";
import { organizationProcedure, router } from "../auth";
import { hqTourSchema } from "../contracts/hq-tour";
import { usesDemoData } from "../services/data-source";
import { finishHqTour, loadHqTour } from "../services/hq-tour";

const staff = organizationProcedure("sessions:read");

export const hqTourRouter = router({
  status: staff.output(hqTourSchema).query(({ ctx }) =>
    usesDemoData()
      ? { due: false, director: false }
      : loadHqTour({
          personId: ctx.actor.personId,
          organizationId: ctx.organizationId,
        }),
  ),
  finish: staff
    .output(z.object({ finished: z.literal(true) }))
    .mutation(async ({ ctx }) => {
      if (!usesDemoData()) {
        await finishHqTour({
          personId: ctx.actor.personId,
          organizationId: ctx.organizationId,
          now: ctx.now,
        });
      }
      return { finished: true as const };
    }),
});
