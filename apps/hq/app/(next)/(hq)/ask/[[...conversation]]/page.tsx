import { notFound, redirect } from "next/navigation";
import { askPanelHref, parseAskAddress } from "@/components/shell/ask-link";

export const metadata = { title: "Ask Duna" };

/**
 * Ask Duna has no page of its own on the new shell: it is the docked panel.
 * `/ask`, `/ask/history` and `/ask/<conversation>` open Today with the panel
 * on the same thing (a new conversation, every conversation, or that one).
 * Who may use Ask Duna is decided by the panel's session and the API.
 */
export default async function AskDunaPage({
  params,
}: {
  readonly params: Promise<{ conversation?: string[] }>;
}) {
  const address = parseAskAddress((await params).conversation ?? []);
  if (!address) notFound();
  redirect(askPanelHref(address));
}
