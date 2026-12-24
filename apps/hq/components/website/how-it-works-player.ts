/**
 * The order and timing of the "how it works" film on Website. Pure, so the
 * order is tested on its own; the screen only draws the beat it is on.
 */
export const STEPS = [
  {
    title: "Say what to change",
    text: "Write it in your own words, and add photos or files.",
  },
  {
    title: "Duna makes it",
    text: "You see each step as it happens. It usually takes a few minutes.",
  },
  {
    title: "Look at the real page",
    text: "It is a private preview of your own site. Ask for more until it is right.",
  },
  {
    title: "Publish it",
    text: "Nothing is live until an owner publishes it, and you can undo it.",
  },
] as const;

/** Each beat: the step it belongs to and how long it stays, in ms. */
export const BEATS = [
  { id: "asking", step: 0, ms: 3400 },
  { id: "sent", step: 0, ms: 1100 },
  { id: "reading", step: 1, ms: 1200 },
  { id: "photo", step: 1, ms: 1500 },
  { id: "section", step: 1, ms: 1500 },
  { id: "checking", step: 1, ms: 1300 },
  { id: "ready", step: 2, ms: 3800 },
  { id: "press", step: 3, ms: 1100 },
  { id: "live", step: 3, ms: 3200 },
] as const;

export type BeatId = (typeof BEATS)[number]["id"];

export const LAST_BEAT = BEATS.length - 1;

/** Whether the film has reached a beat, so later beats keep what it showed. */
export const reached = (beat: number, id: BeatId) =>
  beat >= BEATS.findIndex((entry) => entry.id === id);

/** Where a step starts when a person picks it while the film can play. */
export const firstBeatOf = (step: number) =>
  Math.max(
    0,
    BEATS.findIndex((entry) => entry.step === step),
  );

/** The still that shows a step best, for reduced motion. */
export const stillOf = (step: number) =>
  BEATS.findLastIndex((entry) => entry.step === step);

export const stepMs = (step: number) =>
  BEATS.reduce(
    (total, entry) => (entry.step === step ? total + entry.ms : total),
    0,
  );
