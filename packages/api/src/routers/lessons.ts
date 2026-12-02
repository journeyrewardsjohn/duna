/**
 * Router seam: lessons (PAY-FOLLOW). A lesson bought without a time: the
 * coaches and open times to choose from, and booking one. Shapes are in
 * ../contracts/lessons.ts; the rules are in ../services/lessons/scheduling.ts.
 *
 * Mounted once in ../router.ts as `player.lessons` (the signed-in player;
 * only the buyer or the person the lesson is for can read or book it). No
 * money moves here: the lesson is already paid.
 */
import { lessonBookingOutput } from "../router-outputs";
import {
  demoLessonBooking,
  demoLessonToSchedule,
} from "@duna/core/demo/lessons";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, rateLimitMiddleware, router } from "../auth";
import {
  lessonToScheduleInputSchema,
  lessonToScheduleSchema,
  scheduleLessonInputSchema,
  unscheduledLessonSchema,
  unscheduledLessonsInputSchema,
} from "../contracts/lessons";
import { usesDemoData } from "../services/data-source";
import {
  LessonSchedulingError,
  loadLessonToSchedule,
  loadUnscheduledLessons,
  scheduleLesson,
} from "../services/lessons/scheduling";

function asTrpc(error: unknown): never {
  if (error instanceof LessonSchedulingError) {
    throw new TRPCError({
      code:
        error.code === "NOT_FOUND"
          ? "NOT_FOUND"
          : error.code === "TIME_TAKEN"
            ? "CONFLICT"
            : "PRECONDITION_FAILED",
      message: error.message,
    });
  }
  throw error;
}

export const lessonsPlayerRouter = router({
  /** A paid lesson with the coaches and times it can be booked at. */
  toSchedule: protectedProcedure
    .input(lessonToScheduleInputSchema)
    .output(lessonToScheduleSchema)
    .query(async ({ ctx, input }) => {
      if (usesDemoData()) {
        return demoLessonToSchedule({ orderId: input.orderId, now: ctx.now });
      }
      try {
        return await loadLessonToSchedule({
          actor: ctx.actor,
          orderId: input.orderId,
          now: ctx.now,
        });
      } catch (error) {
        return asTrpc(error);
      }
    }),

  /** Books the lesson at an open time; the person confirmed it on screen. */
  schedule: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "lesson-schedule",
        capacity: 10,
        refillPerMinute: 6,
      }),
    )
    .input(scheduleLessonInputSchema)
    .output(lessonBookingOutput)
    .mutation(async ({ ctx, input }) => {
      if (usesDemoData()) return demoLessonBooking(input);
      try {
        return await scheduleLesson({
          actor: ctx.actor,
          orderId: input.orderId,
          startsAt: input.startsAt,
          coachPersonId: input.coachPersonId,
          requestId: ctx.requestId,
          now: ctx.now,
        });
      } catch (error) {
        return asTrpc(error);
      }
    }),

  /** Paid lessons still waiting for a time. */
  unscheduled: protectedProcedure
    .input(unscheduledLessonsInputSchema)
    .output(z.array(unscheduledLessonSchema).readonly())
    .query(({ ctx, input }) => {
      if (usesDemoData()) return [];
      return loadUnscheduledLessons({
        actor: ctx.actor,
        organizationId: input?.organizationId,
      });
    }),
});
