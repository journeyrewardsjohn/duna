/**
 * Low Power Mode, followed live (`expo-battery`). A celebration is a still
 * while it is on. The module is read defensively: a build without it (an
 * update on an older binary) reports "off" and nothing else changes.
 */
import { useEffect, useState } from "react";

interface BatteryModule {
  isLowPowerModeEnabledAsync(): Promise<boolean>;
  addLowPowerModeListener(
    listener: (event: { lowPowerMode: boolean }) => void,
  ): { remove(): void };
}

let cached: BatteryModule | null | undefined;
function battery(): BatteryModule | null {
  if (cached !== undefined) return cached;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cached = require("expo-battery") as BatteryModule;
  } catch {
    cached = null;
  }
  return cached;
}

export function useLowPowerMode(): boolean {
  const [lowPower, setLowPower] = useState(false);
  useEffect(() => {
    const module = battery();
    if (!module) return;
    let live = true;
    let subscription: { remove(): void } | undefined;
    try {
      void module
        .isLowPowerModeEnabledAsync()
        .then((value) => {
          if (live) setLowPower(value);
        })
        .catch(() => undefined);
      subscription = module.addLowPowerModeListener((event) =>
        setLowPower(event.lowPowerMode),
      );
    } catch {
      // No battery module in this build: motion follows Reduce Motion only.
    }
    return () => {
      live = false;
      subscription?.remove();
    };
  }, []);
  return lowPower;
}
