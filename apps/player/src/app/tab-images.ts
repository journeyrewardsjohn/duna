/**
 * The system tab bar's icons as the Tideline glyphs (M-LOOK): the four verbs
 * and the plus, rendered from the glyph paths as template images (black on
 * clear, 26 pt with @2x and @3x) so the bar tints them like its own symbols.
 * The SF Symbol in `router.ts` stays as the fallback where the bar shows no
 * image.
 */
import connect from "../../assets/tabs/connect.png";
import find from "../../assets/tabs/find.png";
import improve from "../../assets/tabs/improve.png";
import add from "../../assets/tabs/new.png";
import play from "../../assets/tabs/play.png";
import type { TabKey } from "./router";

export const TAB_IMAGES: Readonly<Record<TabKey, number>> = {
  find,
  play,
  improve,
  connect,
};

export const NEW_IMAGE: number = add;
