"use server";

import { report } from "@duna/observability";
import { getServerCaller } from "@/lib/api";

/** The lesson's open times again (after a time was taken). */
export async function lessonTimesAction(orderId: string) {
  try {
    const caller = await getServerCaller();
    return {
      ok: true as const,
      lesson: await caller.player.lessons.toSchedule({ orderId }),
    };
  } catch (error) {
    return {
      ok: false as const,
      reference: report(error, { event: "web.lessons.times_failed" }),
    };
  }
}

/** Books the paid lesson at the time the person confirmed on the page. */
export async function scheduleLessonAction(input: {
  readonly orderId: string;
  readonly startsAt: string;
  readonly coachPersonId?: string;
}) {
  try {
    const caller = await getServerCaller();
    return {
      ok: true as const,
      booking: await caller.player.lessons.schedule(input),
    };
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    if (code === "CONFLICT" || code === "PRECONDITION_FAILED") {
      // The server's own words: the time was just taken, or it has a time.
      return {
        ok: false as const,
        taken: code === "CONFLICT",
        message: error instanceof Error ? error.message : "",
      };
    }
    return {
      ok: false as const,
      taken: false,
      reference: report(error, { event: "web.lessons.schedule_failed" }),
    };
  }
}
