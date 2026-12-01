/**
 * Contracts: lessons (PAY-FOLLOW). Choosing the coach, day and time of a
 * lesson that was bought without one. Times are the club's coaches' open
 * times as the server computes them; no amount of money appears here (the
 * lesson is already paid).
 */
import { z } from "zod";

export const lessonCoachSchema = z.object({
  personId: z.string().uuid(),
  displayName: z.string(),
});

export const lessonTimeSchema = z.object({
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  /** The club's own calendar date and wall time. */
  localDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  localTime: z.string().regex(/^\d{2}:\d{2}$/),
  /** The coaches free then; empty when the club assigns the coach. */
  coachPersonIds: z.array(z.string().uuid()).readonly(),
});

export const lessonBookingSchema = z.object({
  occurrenceId: z.string().uuid(),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  localDate: z.string(),
  localTime: z.string(),
  timezone: z.string(),
  coachNames: z.array(z.string()).readonly(),
});

export const lessonToScheduleSchema = z.object({
  orderId: z.string().uuid(),
  catalogItemId: z.string().uuid(),
  title: z.string(),
  organizationId: z.string().uuid(),
  organizationSlug: z.string(),
  organizationName: z.string(),
  durationMinutes: z.number().int().positive(),
  timezone: z.string(),
  /**
   * `pick`: choose from `times`. `club-arranges`: this club confirms lesson
   * times itself; nothing can be picked here. `scheduled`: already booked,
   * see `booking`.
   */
  mode: z.enum(["pick", "club-arranges", "scheduled"]),
  /** Whether the club lets players choose their coach. */
  chooseCoach: z.boolean(),
  coaches: z.array(lessonCoachSchema).readonly(),
  times: z.array(lessonTimeSchema).readonly(),
  booking: lessonBookingSchema.optional(),
});

export const lessonToScheduleInputSchema = z.object({
  orderId: z.string().uuid(),
});

export const scheduleLessonInputSchema = z.object({
  orderId: z.string().uuid(),
  startsAt: z.iso.datetime(),
  /** Absent: the club assigns one of the coaches free at that time. */
  coachPersonId: z.string().uuid().optional(),
});

export const unscheduledLessonSchema = z.object({
  orderId: z.string().uuid(),
  catalogItemId: z.string().uuid(),
  title: z.string(),
  organizationId: z.string().uuid(),
  organizationSlug: z.string(),
  organizationName: z.string(),
});

export const unscheduledLessonsInputSchema = z
  .object({ organizationId: z.string().uuid().optional() })
  .optional();

export type LessonToSchedule = z.infer<typeof lessonToScheduleSchema>;
export type LessonBooking = z.infer<typeof lessonBookingSchema>;
export type UnscheduledLesson = z.infer<typeof unscheduledLessonSchema>;
