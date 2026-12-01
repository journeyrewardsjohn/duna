import type { PersonRole } from "@duna/core";

/**
 * Words for a feature that is on but not set up, by who is reading.
 *
 * The rule (owner, 1 December 2026): staff who cannot fix it get one plain
 * sentence and who at their club can. Only the club's owner or an admin
 * sees what has to be set up. Nobody is told to "ask the Duna team", shown
 * a provider's name or a key, or told about an "environment".
 */

/** Who does the setting up: the club itself, or Duna for the club. */
export type SetupFixer = "club" | "duna";

/** The roles that are told what a feature needs. */
export const seesSetupDetail = (roles: readonly PersonRole[]): boolean =>
  roles.some(
    (role) => role === "owner" || role === "admin" || role === "super-admin",
  );

export interface SetupWordsInput {
  /** The feature, as a subject: "Online payments", "This". */
  readonly feature: string;
  /** What it needs, in product words, for the owner: "Duna Pay". */
  readonly needs?: string;
  readonly fixer?: SetupFixer;
  readonly roles: readonly PersonRole[];
  /** The club's name, when known. */
  readonly organization?: string;
  /** The owner's view, whatever the roles say (the screen checked a scope). */
  readonly canSetUp?: boolean;
}

export interface SetupWords {
  readonly title: string;
  readonly body: string;
  /** The reader is told what to set up (and may be given the setup link). */
  readonly detail: boolean;
}

export function setupWords({
  feature,
  needs,
  fixer = "duna",
  roles,
  organization,
  canSetUp,
}: SetupWordsInput): SetupWords {
  const detail = canSetUp ?? seesSetupDetail(roles);
  if (!detail) {
    const club = organization ?? "your club";
    return {
      detail,
      title: `${feature} isn't available yet`,
      body:
        fixer === "club"
          ? `An owner or admin of ${club} can set it up.`
          : `An owner or admin of ${club} can get it set up.`,
    };
  }
  const what = needs ? `It needs ${needs}. ` : "";
  return {
    detail,
    title: `${feature} isn't set up yet`,
    body:
      fixer === "club"
        ? `${what}Nothing is sent or charged until it is set up.`
        : `${what}Duna support sets this up for your club.`,
  };
}

/** The same, as one line for a toast or a form message. */
export const setupSentence = (
  input: SetupWordsInput,
  /** What did not happen: "Nothing was changed." */
  nothing?: string,
): string => {
  const words = setupWords(input);
  return [`${words.title}.`, words.body, nothing].filter(Boolean).join(" ");
};
