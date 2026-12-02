/**
 * What the shell asks the Ask Duna panel to do: start a task from a prompt
 * (or only put it in the box when `submit` is false), open a saved
 * conversation, or show every conversation.
 *
 * Its own small module so the shell can name a request without loading the
 * panel's code (see `ask-duna-dock.tsx`).
 */
export interface AskRequest {
  readonly id: number;
  readonly prompt?: string;
  readonly submit?: boolean;
  readonly conversationId?: string;
  readonly view?: "history";
}

/** Prompts offered on every page when the page names none of its own. */
export const defaultAskStarters = [
  "What needs my attention today?",
  "What is missing from our club setup?",
  "How is the business doing this week?",
] as const;
