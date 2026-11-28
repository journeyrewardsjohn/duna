import { report } from "@duna/observability";

/** What a Reports server action answers: the data, or what went wrong in words. */
export type ReportsActionResult<T> =
  | { readonly ok: true; readonly data: T }
  | {
      readonly ok: false;
      readonly code: "denied" | "not-configured" | "invalid" | "failed";
      readonly message: string;
      /** The request id the failure was logged under. */
      readonly reference?: string;
    };

/** An action's failure as an error the interaction kit can show. */
export class ReportsActionError extends Error {
  readonly reference?: string;
  readonly code: string;
  /** Read by the kit (`errorMessage`): this message is written for people. */
  readonly userMessage: string;
  constructor(message: string, code: string, reference?: string) {
    super(message);
    this.name = "ReportsActionError";
    this.userMessage = message;
    this.code = code;
    this.reference = reference;
  }
}

export function unwrap<T>(result: ReportsActionResult<T>): T {
  if (result.ok) return result.data;
  throw new ReportsActionError(result.message, result.code, result.reference);
}

/** Reports only real failures (a refusal is explained, not an incident). */
export function reportFailure(event: string) {
  return (error: unknown) => {
    if (error instanceof ReportsActionError && error.code !== "failed") return;
    report(error, { event });
  };
}
