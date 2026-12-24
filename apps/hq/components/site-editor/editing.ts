/**
 * The editing token, for this tab and this site only. A browser that blocks
 * storage in frames still edits; it asks to sign in again after a reload.
 */
const key = (address: string) => `duna-site-edit:${address}`;

export function keptEditing(address: string): string | undefined {
  try {
    return sessionStorage.getItem(key(address)) ?? undefined;
  } catch {
    return undefined;
  }
}
export function keepEditing(address: string, token: string) {
  try {
    sessionStorage.setItem(key(address), token);
  } catch {
    // Kept in memory by the page.
  }
}
export function forgetEditing(address: string) {
  try {
    sessionStorage.removeItem(key(address));
  } catch {
    // Nothing was kept.
  }
}
export const editorNote = (why: "ended") =>
  ({ ended: "Your editing ended. Sign in to go on." })[why];
