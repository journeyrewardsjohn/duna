/**
 * Router seam: conditions (owner: B11). Hourly weather, sun times and light
 * phases, wind on court. Shapes are frozen in ../contracts/conditions.ts
 * (W3-0). Pages never call the weather provider directly: the service reads
 * `conditions_hourly` / `conditions_sun_times` and refills on expiry.
 *
 * Mounted once in ../router.ts:
 *   operator.conditions  organizationProcedure("sessions:read")
 *   public.conditions    publicProcedure (anonymous, IP rate limited)
 *
 * Every procedure returns its fixture from @duna/core/demo/conditions in
 * demo mode and throws `notImplementedYet` otherwise until B11 lands the
 * service in ../services/conditions/. Read ./README.md first.
 */
import { conditionsVenueDayOutput } from "../router-outputs";
import { conditionsDemo } from "@duna/core/demo/conditions";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
  organizationProcedure,
  publicProcedure,
  rateLimitMiddleware,
  router,
} from "../auth";
import { loadClubWeatherTally } from "../services/weather-tally";
import {
  conditionsCourtWindInputSchema,
  conditionsCourtWindSchema,
  conditionsForecastInputSchema,
  conditionsForecastSchema,
  conditionsSunInputSchema,
  conditionsSunSchema,
  conditionsVenueDayInputSchema,
} from "../contracts/conditions";
import { usesDemoData } from "../services/data-source";
import { notImplementedYet } from "./not-implemented";
import { domainSeamStatus, domainSeamStatusSchema } from "./seam-status";

const DOMAIN = "conditions";
const read = organizationProcedure("sessions:read");

function demoSun(place: { venueId?: string }, date: string) {
  const base = place.venueId ? conditionsDemo.sun : conditionsDemo.sunComputed;
  return { ...base, localDate: date };
}

export const conditionsOperatorRouter = router({
  status: read
    .output(domainSeamStatusSchema)
    .query(() => domainSeamStatus(DOMAIN)),

  /** A venue's day: forecast, sun, wind on each court, strongest alert. */
  venueDay: read
    .input(conditionsVenueDayInputSchema)
    .output(conditionsVenueDayOutput)
    .query(({ input }) => {
      if (usesDemoData()) {
        return { ...conditionsDemo.venueDay, date: input.date };
      }
      return notImplementedYet(DOMAIN, "venueDay");
    }),

  /** Wind relative to one court's orientation for an hour (default: now). */
  courtWind: read
    .input(conditionsCourtWindInputSchema)
    .output(conditionsCourtWindSchema)
    .query(({ input }) => {
      if (usesDemoData()) {
        const court = conditionsDemo.courts.find(
          (candidate) => candidate.courtId === input.courtId,
        );
        if (!court) throw new TRPCError({ code: "NOT_FOUND" });
        return court;
      }
      return notImplementedYet(DOMAIN, "courtWind");
    }),
});

const weatherYearSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ready"),
    year: z.number().int(),
    from: z.string(),
    through: z.string(),
    warmDays: z.number().int().nonnegative(),
    snowDays: z.number().int().nonnegative(),
    warmThresholdF: z.literal(70),
    locality: z.string().optional(),
    provider: z.literal("Tomorrow.io"),
  }),
  z.object({
    status: z.enum(["not-configured", "no-location", "unavailable"]),
  }),
]);

export const conditionsPublicRouter = router({
  status: publicProcedure
    .output(domainSeamStatusSchema)
    .query(() => domainSeamStatus(DOMAIN)),

  /** Hourly forecast for a venue or a point (booking pages, club page). */
  forecast: publicProcedure
    .input(conditionsForecastInputSchema)
    .output(conditionsForecastSchema)
    .query(({ input }) => {
      if (usesDemoData()) {
        const hours = conditionsDemo.forecast.hours.slice(0, input.hours);
        return { ...conditionsDemo.forecast, hours };
      }
      return notImplementedYet(DOMAIN, "forecast");
    }),

  /**
   * A club's weather year so far: days that reached 70°F and days with new
   * snow (club websites' "Sand vs Snow"). Counted from cached monthly
   * tallies; see ../services/weather-tally.ts.
   */
  weatherYear: publicProcedure
    .use(
      rateLimitMiddleware({
        id: "conditions-weather-year",
        capacity: 60,
        refillPerMinute: 30,
        scope: "ip",
      }),
    )
    .input(z.object({ organizationSlug: z.string().trim().min(1).max(64) }))
    .output(weatherYearSchema)
    .query(async ({ ctx, input }) => {
      if (usesDemoData()) return { status: "not-configured" as const };
      const tally = await loadClubWeatherTally({
        organizationSlug: input.organizationSlug,
        now: ctx.now,
      });
      if (!tally) throw new TRPCError({ code: "NOT_FOUND" });
      return tally;
    }),

  /** Sunrise, sunset and light phases for a date. */
  sun: publicProcedure
    .input(conditionsSunInputSchema)
    .output(conditionsSunSchema)
    .query(({ input }) => {
      if (usesDemoData()) {
        return demoSun(input.place as { venueId?: string }, input.date);
      }
      return notImplementedYet(DOMAIN, "sun");
    }),
});
