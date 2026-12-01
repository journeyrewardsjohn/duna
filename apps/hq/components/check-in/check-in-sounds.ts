/**
 * The three sounds of the scan station, made in the page (no audio files):
 * checked in, needs attention, not found. The desk hears the answer without
 * looking up. A mute switch is remembered on this device.
 */
import type { Cue } from "./check-in-model";

const MUTE_KEY = "duna.check-in.muted";

/** Each cue as notes: frequency in Hz, start and length in seconds. */
const NOTES: Record<Cue, readonly (readonly [number, number, number])[]> = {
  // Two rising notes.
  success: [
    [659, 0, 0.11],
    [988, 0.11, 0.2],
  ],
  // The same note twice.
  attention: [
    [440, 0, 0.13],
    [440, 0.2, 0.13],
  ],
  // One low falling note.
  "not-found": [
    [233, 0, 0.16],
    [175, 0.16, 0.28],
  ],
};

export function readMuted(): boolean {
  try {
    return window.localStorage.getItem(MUTE_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeMuted(muted: boolean): void {
  try {
    if (muted) window.localStorage.setItem(MUTE_KEY, "1");
    else window.localStorage.removeItem(MUTE_KEY);
  } catch {
    // A browser that keeps nothing: the switch still works for this visit.
  }
}

let context: AudioContext | undefined;

/** Plays a cue unless muted. Never throws: a silent desk still works. */
export function playCue(cue: Cue, muted: boolean): void {
  if (muted || typeof window === "undefined") return;
  try {
    const Audio =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Audio) return;
    context ??= new Audio();
    if (context.state === "suspended") void context.resume();
    const start = context.currentTime + 0.01;
    for (const [frequency, at, length] of NOTES[cue]) {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, start + at);
      gain.gain.exponentialRampToValueAtTime(0.18, start + at + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + at + length);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(start + at);
      oscillator.stop(start + at + length + 0.02);
    }
  } catch {
    // No sound on this device.
  }
}
