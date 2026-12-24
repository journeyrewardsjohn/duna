import {
  ActionError,
  type ActionResult,
} from "@/components/player/action-result";

/**
 * The value of a server action, or an error whose words the design system
 * shows as they are (`userMessage`): they were written for people.
 */
export function take<T>(result: ActionResult<T>): T {
  if (result.ok) return result.value;
  throw Object.assign(
    new ActionError(result.message, {
      ...(result.reference ? { reference: result.reference } : {}),
      ...(result.fieldErrors ? { fieldErrors: result.fieldErrors } : {}),
    }),
    { userMessage: result.message },
  );
}

export const wordsOf = (error: unknown, fallback: string): string =>
  error instanceof ActionError ? error.message : fallback;
