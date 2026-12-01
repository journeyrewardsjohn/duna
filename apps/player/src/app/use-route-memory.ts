import { useCallback, useContext, useState } from "react";
import { routeMemory } from "./route-memory";
import { RouteEntryContext } from "./ShellContext";

/**
 * State a route keeps across being unmounted and shown again (see
 * `route-memory.ts`): like `useState`, but it starts from what this open of
 * the route last held.
 */
export function useRouteMemory<T>(
  slot: string,
  initial: T,
): readonly [T, (value: T) => void] {
  const nonce = useContext(RouteEntryContext)?.nonce;
  const [value, setValue] = useState<T>(() => {
    if (nonce === undefined) return initial;
    const held = routeMemory.read<T>(nonce, slot);
    return held === undefined ? initial : held;
  });
  const set = useCallback(
    (next: T) => {
      setValue(next);
      if (nonce !== undefined) routeMemory.write(nonce, slot, next);
    },
    [nonce, slot],
  );
  return [value, set];
}
