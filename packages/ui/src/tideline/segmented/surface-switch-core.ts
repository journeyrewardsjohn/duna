/**
 * The keyboard and selection model `SurfaceSwitch` shares on web and native
 * (`packages/ui/src/native/segmented/SurfaceSwitch.tsx`). Pure: no DOM, no
 * React Native.
 *
 * A surface switch is one radio group of two: one tab stop, and the arrow
 * keys, Home and End move the choice (and so select it) the way a native
 * segmented control does. Space and Enter select the focused option.
 */

/** Which side of the net an option sits on. */
export type SurfaceSide = "start" | "end";

/** The index the choice moves to for `key`, or `null` when the key is not ours. */
export function surfaceSwitchKey(
  key: string,
  index: number,
  count = 2,
  direction: "ltr" | "rtl" = "ltr",
): number | null {
  const last = count - 1;
  const forward = direction === "rtl" ? "ArrowLeft" : "ArrowRight";
  const backward = direction === "rtl" ? "ArrowRight" : "ArrowLeft";
  switch (key) {
    case forward:
    case "ArrowDown":
      return index >= last ? 0 : index + 1;
    case backward:
    case "ArrowUp":
      return index <= 0 ? last : index - 1;
    case "Home":
      return 0;
    case "End":
      return last;
    case " ":
    case "Enter":
      return index;
    default:
      return null;
  }
}

/** The side the crest sits on for the chosen index: flat against the net. */
export function surfaceSide(index: number): SurfaceSide {
  return index <= 0 ? "start" : "end";
}
