import { report } from "@duna/observability";

/** What a Website server action answers: the data, or what went wrong in words. */
export type WebsiteActionResult<T> =
  | { readonly ok: true; readonly data: T }
  | {
      readonly ok: false;
      readonly code:
        | "denied"
        | "not-configured"
        | "invalid"
        | "conflict"
        | "unconfirmed"
        | "failed";
      readonly message: string;
      /** The request id the failure was logged under. */
      readonly reference?: string;
    };

/** An action's failure as an error the interaction kit can show. */
export class WebsiteActionError extends Error {
  readonly reference?: string;
  readonly code: string;
  /** Read by the kit (`errorMessage`): this message is written for people. */
  readonly userMessage: string;
  constructor(message: string, code: string, reference?: string) {
    super(message);
    this.name = "WebsiteActionError";
    this.userMessage = message;
    this.code = code;
    this.reference = reference;
  }
}

export function unwrap<T>(result: WebsiteActionResult<T>): T {
  if (result.ok) return result.data;
  throw new WebsiteActionError(result.message, result.code, result.reference);
}

/** Reports only real failures (a refusal is explained, not an incident). */
export function reportFailure(event: string) {
  return (error: unknown) => {
    if (error instanceof WebsiteActionError && error.code !== "failed") return;
    report(error, { event });
  };
}

/** The message to show for a failed action. */
export function messageOf(error: unknown, fallback: string): string {
  return (
    (error as { userMessage?: string } | undefined)?.userMessage ?? fallback
  );
}
