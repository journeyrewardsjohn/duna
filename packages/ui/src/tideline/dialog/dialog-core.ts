/**
 * The unsaved-input rule for `Dialog` and `Sheet`, as plain logic.
 *
 * A dialog holds input from the first change to a field inside it until it
 * closes, unless the screen says otherwise with `holdsInput`. While it holds
 * input, a swipe, an outside press, Escape and the back gesture do not close
 * it: its own Close and confirming buttons do.
 */
export interface InputHoldState {
  /** What the caller passed as `dismissible` (default true). */
  readonly dismissible: boolean;
  /** What the caller passed as `holdsInput`; undefined lets the dialog decide. */
  readonly holdsInput: boolean | undefined;
  /** A field inside has changed since the dialog opened. */
  readonly changed: boolean;
}

/** Whether the dialog holds input a person would lose. */
export const holdsUnsavedInput = ({
  holdsInput,
  changed,
}: Pick<InputHoldState, "holdsInput" | "changed">): boolean =>
  holdsInput ?? changed;

/** Whether a swipe, an outside press, Escape or back may close it. */
export const mayDismiss = (state: InputHoldState): boolean =>
  state.dismissible && !holdsUnsavedInput(state);

/**
 * Whether a refused dismissal asks "Close this?". A refusal the caller made
 * itself (an inline confirmation is showing) is the caller's to answer. A
 * swipe is refused without a question: on a phone a sheet that changes
 * height can scroll out of its host by accident, and a question appearing
 * then would move the content again.
 */
export const asksBeforeClosing = (
  state: InputHoldState,
  reason: string,
): boolean =>
  state.dismissible && holdsUnsavedInput(state) && reason !== "swipe";

/** The events that tell a drag from a tap. */
export const DRAG_EVENTS = [
  "touchstart",
  "pointerdown",
  "touchmove",
  "pointermove",
  "wheel",
] as const;

/**
 * Whether the latest press moved. A phone sheet reports a "swipe" whenever it
 * leaves its host, and a sheet whose content grows (an error line appears)
 * can be scrolled out by the browser with nobody dragging it. A press starts
 * clean, so a tap that makes the content grow is not a swipe; the drag is
 * remembered after the finger lifts, while a flicked sheet is still moving.
 */
export function createDragWatch() {
  let dragged = false;
  return {
    see(event: { readonly type: string; readonly buttons?: number }) {
      if (event.type === "touchstart" || event.type === "pointerdown") {
        dragged = false;
      } else if (event.type !== "pointermove" || event.buttons) {
        dragged = true;
      }
    },
    /** Whether a dismissal is a sheet that left on its own. */
    leftByItself: (reason: string) => reason === "swipe" && !dragged,
  };
}
