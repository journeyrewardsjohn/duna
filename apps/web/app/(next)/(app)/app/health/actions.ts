"use server";

/**
 * Saving today's check-in (`saveHealthCheckIn`, the mutation the old page
 * made). Two doors to the same save: the page's script calls
 * `saveCheckInAction` and shows the answer in place; without script the form
 * posts to `saveCheckInFormAction`, which answers with a redirect carrying
 * only the outcome (never an answer, a note or any Health value).
 *
 * Nothing here logs what was answered: `runAction` records the event name
 * and the outcome only.
 */
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionResult } from "@/components/player/action-result";
import {
  CHECK_IN_QUESTIONS,
  checkInInput,
  type CheckInDraft,
  type CheckInScale,
} from "@/components/player/health/health-model";
import { runAction } from "@/components/player/server-action";
import { getServerCaller } from "@/lib/api";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const INCOMPLETE = "Answer all four questions, then save.";

type Values = Readonly<Record<string, string | undefined>>;

function whole(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

/** The form's text values as a draft: a 1 to 5 answer or nothing. */
function draftFrom(values: Values): CheckInDraft {
  const scale = (value: string | undefined) => {
    const number = whole(value);
    return number !== undefined &&
      Number.isInteger(number) &&
      number >= 1 &&
      number <= 5
      ? number
      : undefined;
  };
  const answers: Partial<Record<CheckInScale, number>> = {};
  for (const question of CHECK_IN_QUESTIONS) {
    const answer = scale(values[question.key]);
    if (answer !== undefined) answers[question.key] = answer;
  }
  const practiceRpe = whole(values.practiceRpe);
  const practiceMinutes = whole(values.practiceMinutes);
  const note = values.note?.trim();
  return {
    ...answers,
    ...(practiceRpe === undefined ? {} : { practiceRpe }),
    ...(practiceMinutes === undefined ? {} : { practiceMinutes }),
    ...(note ? { note } : {}),
  };
}

async function save(
  values: Values,
  idempotencyKey: string,
): Promise<ActionResult<{ readonly saved: true }>> {
  const date = values.date ?? "";
  const input = DAY.test(date) ? checkInInput(draftFrom(values), date) : null;
  if (!input) return { ok: false, message: INCOMPLETE };
  const result = await runAction("web.health.check_in_failed", async () => {
    const caller = await getServerCaller();
    return caller.player.saveHealthCheckIn({
      checkIn: input,
      idempotencyKey: UUID.test(idempotencyKey) ? idempotencyKey : randomUUID(),
    });
  });
  if (result.ok) revalidatePath("/app/health");
  return result;
}

/** With script: the answer comes back to the form. */
export async function saveCheckInAction(input: {
  readonly values: Readonly<Record<string, string>>;
  readonly idempotencyKey: string;
}): Promise<ActionResult<{ readonly saved: true }>> {
  return save(input.values, input.idempotencyKey);
}

/** Without script: the form posts here and the page says what happened. */
export async function saveCheckInFormAction(formData: FormData): Promise<void> {
  const values: Record<string, string> = {};
  for (const [name, value] of formData.entries())
    if (typeof value === "string" && !(name in values)) values[name] = value;
  const result = await save(values, values.idempotencyKey ?? "");
  const outcome = result.ok
    ? "saved"
    : result.reference
      ? `failed&ref=${encodeURIComponent(result.reference)}`
      : result.busy
        ? "busy"
        : result.message === INCOMPLETE
          ? "incomplete"
          : "refused";
  redirect(`/app/health?checkin=${outcome}#check-in`);
}
