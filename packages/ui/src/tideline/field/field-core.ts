/**
 * Field rules with no React in them (tested in `field-core.test.ts`): when a
 * field counts as complete, so it can show its green check.
 */

/** The parts of a form control the rule reads. */
export interface ControlLike {
  type?: string;
  value?: string;
  checked?: boolean;
  disabled?: boolean;
  checkValidity?: () => boolean;
}

const IGNORED = new Set(["hidden", "button", "submit", "reset", "image"]);

/**
 * A field is complete when it holds an answer and that answer passes its own
 * rules: every enabled control is valid, and at least one has a value (a
 * typed value, or a ticked box or option). An empty optional field is not
 * complete, so the check never praises a field that was skipped. An error
 * your code decided, like one from the server, always wins.
 */
export function isFieldComplete(
  controls: ArrayLike<ControlLike>,
  { error = false }: { error?: boolean } = {},
): boolean {
  if (error) return false;
  let answered = false;
  let any = false;
  for (const control of Array.from(controls)) {
    const type = control.type ?? "text";
    if (IGNORED.has(type) || control.disabled) continue;
    any = true;
    if (control.checkValidity && !control.checkValidity()) return false;
    const filled =
      type === "checkbox" || type === "radio"
        ? Boolean(control.checked)
        : (control.value ?? "").trim() !== "";
    if (filled) answered = true;
  }
  return any && answered;
}
