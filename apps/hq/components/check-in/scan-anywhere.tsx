"use client";

import { Sheet, SheetContent } from "@duna/ui/tideline";
import { useCallback, useState } from "react";
import { useSheetSide } from "../schedule/schedule-parts";
import { CheckInCard } from "./check-in-card";
import type { Cue } from "./check-in-model";
import { playCue, readMuted } from "./check-in-sounds";
import { useCheckIn } from "./use-check-in";
import { useScanCapture } from "./use-scan-capture";

/**
 * A scan anywhere in HQ (CHECKIN): with HQ open on any screen, a scanner
 * that types a pass code pops this sheet with the same result card as the
 * scan station. It never captures ordinary typing: only a Duna pass code
 * arriving at scanner speed while no field has focus (`useScanCapture`).
 */
export function ScanAnywhere({
  enabled,
  clubName,
  timeZone,
}: {
  /** Staff who may check people in, and not on the station itself. */
  readonly enabled: boolean;
  readonly clubName: string;
  readonly timeZone: string;
}) {
  const [open, setOpen] = useState(false);
  const side = useSheetSide();
  const onCue = useCallback((cue: Cue) => playCue(cue, readMuted()), []);
  const { view, scan, confirm, retry, reset } = useCheckIn({ onCue });

  useScanCapture(
    useCallback(
      (found) => {
        setOpen(true);
        void scan({ code: found.code, method: "scanner" });
      },
      [scan],
    ),
    enabled,
  );

  const close = () => {
    setOpen(false);
    reset();
  };

  if (!enabled) return null;
  return (
    <Sheet
      onOpenChange={(next: boolean) => {
        if (!next) close();
      }}
      open={open}
      side={side}
    >
      {open ? (
        <SheetContent
          className="ci-sheet"
          description="A pass was scanned. Check them in here, or close this and carry on."
          title="Check-in"
        >
          <CheckInCard
            clubName={clubName}
            idle={<p className="ci-quiet">Scan a pass to check someone in.</p>}
            onConfirm={(match, reason) => void confirm(match, reason)}
            onReset={close}
            onRetry={retry}
            timeZone={timeZone}
            view={view}
          />
        </SheetContent>
      ) : null}
    </Sheet>
  );
}
