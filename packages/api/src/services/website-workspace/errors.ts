/** A refusal written for the person who asked; safe to show as it is. */
import { TRPCError } from "@trpc/server";

export class WebsiteRefusal extends TRPCError {
  constructor(
    readonly reason:
      | "denied"
      | "not-found"
      | "not-configured"
      | "invalid"
      | "conflict"
      | "plan",
    message: string,
  ) {
    super({
      code: (
        {
          denied: "FORBIDDEN",
          "not-found": "NOT_FOUND",
          "not-configured": "PRECONDITION_FAILED",
          invalid: "BAD_REQUEST",
          conflict: "CONFLICT",
          plan: "PRECONDITION_FAILED",
        } as const
      )[reason],
      message,
    });
    this.name = "WebsiteRefusal";
  }
}
