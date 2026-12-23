/**
 * This browser's record of the moments it has shown. The server's ledger
 * (`player.moments.markSeen`, `moment_views`) is what keeps a moment from
 * coming back anywhere; this only stops a replay before that lands.
 */
const SHOWN_KEY = "duna.moments.shown";

export function readShown(): Set<string> {
  try {
    return new Set(
      JSON.parse(window.localStorage.getItem(SHOWN_KEY) ?? "[]") as string[],
    );
  } catch {
    return new Set();
  }
}

export function rememberShown(...keys: readonly string[]) {
  try {
    const shown = [...readShown(), ...keys].slice(-60);
    window.localStorage.setItem(SHOWN_KEY, JSON.stringify(shown));
  } catch {
    // Private mode: the server's record is enough.
  }
}
