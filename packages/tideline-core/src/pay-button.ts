/**
 * What still stands between a buyer and the pay button, in words. The
 * button is never silently off: while something is required it stays
 * tappable, reads what is missing, and a tap takes the buyer to the first
 * missing requirement. Pure; what is required and the consent wording are
 * the caller's, unchanged.
 */
export type RequirementState = "to-read" | "read" | "agreed" | "to-do" | "done";

export interface CheckoutRequirement {
  readonly id: string;
  /** "the membership terms", "the weather policy". */
  readonly name: string;
  /** An agreement is counted in "1 of 2 agreements left"; a choice is not. */
  readonly kind: "agreement" | "choice";
  /** Must be opened and read before it can be agreed. */
  readonly mustRead?: boolean;
  readonly read?: boolean;
  readonly satisfied: boolean;
  /** For a choice: the button's words, e.g. "Choose a session to continue". */
  readonly prompt?: string;
}

export function requirementState(
  requirement: CheckoutRequirement,
): RequirementState {
  if (requirement.kind === "choice") {
    return requirement.satisfied ? "done" : "to-do";
  }
  if (requirement.satisfied) return "agreed";
  if (requirement.mustRead && !requirement.read) return "to-read";
  return "read";
}

/** The short line a required row carries: "Required · to read". */
export function requirementRowLabel(requirement: CheckoutRequirement): string {
  const state = requirementState(requirement);
  if (requirement.kind === "choice") {
    return state === "done" ? "Required · done" : "Required";
  }
  return state === "agreed"
    ? "Required · agreed"
    : state === "to-read"
      ? "Required · to read"
      : requirement.mustRead
        ? "Required · read"
        : "Required · to agree";
}

/** The hint on a row that must be opened first. */
export function requirementRowHint(
  requirement: CheckoutRequirement,
): string | undefined {
  return requirementState(requirement) === "to-read"
    ? "Open to read, then agree"
    : undefined;
}

export interface PayButton {
  /** What the button reads. */
  readonly label: string;
  /** True when a tap pays; false when it leads to `target`. */
  readonly ready: boolean;
  /** The first missing requirement: scroll to it, open it, outline it. */
  readonly target?: string;
  /** Whether the target must be opened (to be read) by the tap. */
  readonly openTarget: boolean;
  /** "1 of 2 agreements left", above the button; absent when none remain. */
  readonly remaining?: string;
}

export function payButton(input: {
  readonly requirements: readonly CheckoutRequirement[];
  /** The action and total once everything is satisfied. */
  readonly readyLabel: string;
}): PayButton {
  const first = input.requirements.find((entry) => !entry.satisfied);
  const agreements = input.requirements.filter(
    (entry) => entry.kind === "agreement",
  );
  const left = agreements.filter((entry) => !entry.satisfied).length;
  const remaining =
    left > 0
      ? `${left} of ${agreements.length} agreement${agreements.length === 1 ? "" : "s"} left`
      : undefined;
  if (!first) {
    return { label: input.readyLabel, ready: true, openTarget: false };
  }
  const state = requirementState(first);
  return {
    label:
      first.kind === "choice"
        ? (first.prompt ?? `Choose ${first.name} to continue`)
        : state === "to-read"
          ? `Read ${first.name} to continue`
          : `Agree to ${first.name} to continue`,
    ready: false,
    target: first.id,
    openTarget: state === "to-read",
    remaining,
  };
}
