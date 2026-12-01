/**
 * What the phone says that decides whether a card's video loop may play
 * (docs/product/club-brand.md, "On the card"): the app is in front, and
 * whether it is on mobile data, where a loop over 1.5 MB shows its poster
 * instead. Reduce Motion is read by the identity library itself.
 *
 * Low Power Mode is not read here: the app has no module that reports it
 * yet, so `lowPower` is always false on native today.
 */
import * as Network from "expo-network";
import { useEffect, useState } from "react";
import { AppState } from "react-native";

export interface CardMotionSignals {
  readonly cellular: boolean;
  readonly visible: boolean;
}

/** Mobile data, from an expo-network state. Unknown counts as mobile data. */
export function isCellular(
  state: { readonly type?: string | null } | undefined,
): boolean {
  const type = String(state?.type ?? "UNKNOWN").toUpperCase();
  return type === "CELLULAR" || type === "UNKNOWN";
}

export function useCardMotion(): CardMotionSignals {
  // Until the network is known the loop waits (the poster shows meanwhile).
  const [cellular, setCellular] = useState(true);
  const [visible, setVisible] = useState(AppState.currentState === "active");
  useEffect(() => {
    let live = true;
    void Network.getNetworkStateAsync()
      .then((state) => {
        if (live) setCellular(isCellular(state));
      })
      .catch(() => undefined);
    const network = Network.addNetworkStateListener((state) =>
      setCellular(isCellular(state)),
    );
    const app = AppState.addEventListener("change", (next) =>
      setVisible(next === "active"),
    );
    return () => {
      live = false;
      network.remove();
      app.remove();
    };
  }, []);
  return { cellular, visible };
}
