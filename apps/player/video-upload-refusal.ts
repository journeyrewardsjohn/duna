/**
 * Whether a failed upload step was the server saying no, rather than the
 * network dropping. A refusal does not fix itself on the next connection, so
 * the queue tells the person why and moves on to the next saved video instead
 * of showing "Duna will retry automatically" over the real reason and holding
 * every other video behind it. The local original is kept either way.
 */
const REFUSAL_CODES = new Set([
  "BAD_REQUEST",
  "NOT_FOUND",
  "FORBIDDEN",
  "PRECONDITION_FAILED",
  "UNPROCESSABLE_CONTENT",
]);

export function isUploadRefusal(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const data = (error as { readonly data?: unknown }).data;
  if (typeof data !== "object" || data === null) return false;
  const code = (data as { readonly code?: unknown }).code;
  return typeof code === "string" && REFUSAL_CODES.has(code);
}
