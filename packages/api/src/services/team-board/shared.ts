import type { ApiActor } from "../../context";

export type TeamBoardErrorCode =
  "NOT_FOUND" | "CONFLICT" | "BAD_REQUEST" | "PRECONDITION_FAILED";

/** A refusal in words the organizer reads. */
export class TeamBoardError extends Error {
  constructor(
    readonly code: TeamBoardErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "TeamBoardError";
  }
}

export interface TeamBoardContext {
  readonly actor: ApiActor;
  readonly organizationId: string;
  readonly now: Date;
  readonly requestId: string;
  readonly ipAddress?: string;
}
