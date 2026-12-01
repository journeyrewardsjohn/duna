import { setupSentence, type SetupFixer } from "@/components/shell/setup-words";

/**
 * What a server action says when what it needs is not set up, to the person
 * who pressed the button: staff read who at their club can fix it; the
 * owner or an admin reads what it needs.
 */
export async function notSetUpMessage({
  feature = "This",
  needs,
  fixer,
  nothing = "Nothing was changed.",
}: {
  readonly feature?: string;
  readonly needs?: string;
  readonly fixer?: SetupFixer;
  readonly nothing?: string;
} = {}): Promise<string> {
  // Loaded when asked: the session reads the request, and an action that
  // cannot read it (or a unit test) gets the plain sentence for staff.
  const session = await import("@/components/shell/hq-session")
    .then(({ getHqSession }) => getHqSession())
    .catch(() => undefined);
  return setupSentence(
    {
      feature,
      needs,
      fixer,
      roles: session?.roles ?? [],
      organization: session?.organization?.name,
    },
    nothing,
  );
}
