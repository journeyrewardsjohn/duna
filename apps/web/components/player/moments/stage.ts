import { useSyncExternalStore } from "react";

/**
 * Whether a full-screen moment is over the page. A ring holds its level-up
 * until it is gone, so a celebration is never spent behind another one.
 */
let open = false;
const listeners = new Set<() => void>();

export function setMomentOpen(value: boolean) {
  if (open === value) return;
  open = value;
  for (const listener of listeners) listener();
}

export function useMomentOpen(): boolean {
  return useSyncExternalStore(
    (notify) => {
      listeners.add(notify);
      return () => listeners.delete(notify);
    },
    () => open,
    () => false,
  );
}
