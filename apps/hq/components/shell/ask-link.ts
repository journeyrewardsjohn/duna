import type { AskRequest } from "./ask-duna-panel";
import type { ShellSession } from "./session-types";

/**
 * Ask Duna's addresses (H-LAST). Ask Duna has no page of its own on the new
 * shell: it is the docked panel. `/ask`, `/ask/history` and
 * `/ask/<conversation>` (bookmarks, the older pages' floating surface,
 * links in conversations) redirect to Today with the panel open on the
 * same thing. Pure, so `ask-link.test.ts` pins the addresses.
 */

const conversationPattern = /^[0-9a-f-]{36}$/i;

/** The parts of an `/ask/[[...conversation]]` address; undefined when it is not one. */
export type AskAddress =
  | { readonly kind: "new" }
  | { readonly kind: "history" }
  | { readonly kind: "conversation"; readonly id: string };

export function parseAskAddress(
  parts: readonly string[],
): AskAddress | undefined {
  if (parts.length === 0) return { kind: "new" };
  if (parts.length > 1) return undefined;
  const [part] = parts;
  if (part === "history") return { kind: "history" };
  if (part && conversationPattern.test(part))
    return { kind: "conversation", id: part.toLowerCase() };
  return undefined;
}

/** Where an Ask Duna address opens: Today, with the panel on it. */
export function askPanelHref(address: AskAddress): string {
  const query = new URLSearchParams({ duna: "ask" });
  if (address.kind === "history") query.set("ask", "history");
  if (address.kind === "conversation") query.set("conversation", address.id);
  return `/?${query.toString()}`;
}

/** A task an older page handed over before it opened Ask Duna. */
export interface AskHandoff {
  readonly prompt: string;
  readonly submit: boolean;
}

/** The key the older pages' action centre writes its task under. */
export function askHandoffKey(session: ShellSession): string | undefined {
  if (!session.person || !session.organization) return undefined;
  return `ask-duna:draft:${session.person.id}:${session.organization.id}`;
}

/** Reads (and removes) the handed-over task, if any. */
export function askHandoff(session: ShellSession): AskHandoff | undefined {
  const key = askHandoffKey(session);
  if (!key || typeof window === "undefined") return undefined;
  try {
    const saved = window.sessionStorage.getItem(key);
    if (!saved) return undefined;
    window.sessionStorage.removeItem(key);
    const parsed = JSON.parse(saved) as { prompt?: unknown; submit?: unknown };
    if (typeof parsed.prompt !== "string" || !parsed.prompt.trim())
      return undefined;
    return { prompt: parsed.prompt, submit: parsed.submit === true };
  } catch {
    return undefined;
  }
}

/** What a `?duna=ask` address asks of the panel; undefined without one. */
export function askRequestFromLocation(
  search: string,
  readHandoff: () => AskHandoff | undefined = () => undefined,
): Omit<AskRequest, "id"> | undefined {
  const query = new URLSearchParams(search);
  if (query.get("duna") !== "ask") return undefined;
  const conversation = query.get("conversation");
  if (conversation && conversationPattern.test(conversation))
    return { conversationId: conversation.toLowerCase() };
  if (query.get("ask") === "history") return { view: "history" };
  const handoff = readHandoff();
  if (handoff) return { prompt: handoff.prompt, submit: handoff.submit };
  return {};
}
