/** Contracts: the tour of Duna HQ after an accepted invitation. */
import { z } from "zod";

export const hqTourSchema = z.object({
  /** They joined by invitation here and have not finished or skipped it. */
  due: z.boolean(),
  /** A Director holds a manager's role with more access: say the right one. */
  director: z.boolean(),
});
export type HqTour = z.infer<typeof hqTourSchema>;
