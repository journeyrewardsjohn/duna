/**
 * Moved to `src/features/checkin` (`CheckInScreen`). This shim only keeps
 * `src/app/screens.tsx` compiling until it imports the new screen: delete
 * this file with that change.
 */
import { CheckInScreen } from "./src/features/checkin";

export function TicketScannerScreen({
  onClose,
}: {
  readonly onClose: () => void;
  /** Ignored: the screen reads the theme. */
  readonly palette?: unknown;
}) {
  return <CheckInScreen onClose={onClose} />;
}
