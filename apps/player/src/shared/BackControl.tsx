/**
 * The one way back in the Player app (M-NAV). The controls live in
 * `@duna/ui/native` since P-LOOK, so Pro draws the same ones; this file
 * keeps the Player's import path. `backLabel` stays a pure file here
 * (`back-label.ts`) because the shell's unit tests read it without React
 * Native.
 */
export {
  BackControl,
  CloseControl,
  SheetTopRow,
  type NavTone,
} from "@duna/ui/native";
export { backLabel } from "./back-label";
