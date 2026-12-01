/**
 * The system tab bar's icons as the Tideline glyphs (P-LOOK): Pro's five
 * tabs, rendered from the glyph paths as template images (black on clear,
 * 26 pt with @2x and @3x) so the bar tints them like its own symbols. The
 * SF Symbol in `router.ts` stays as the fallback where the bar shows no
 * image.
 */
import inbox from "../../assets/tabs/inbox.png";
import money from "../../assets/tabs/money.png";
import people from "../../assets/tabs/people.png";
import schedule from "../../assets/tabs/schedule.png";
import today from "../../assets/tabs/today.png";
import type { TabKey } from "./router";

export const TAB_IMAGES: Readonly<Record<TabKey, number>> = {
  today,
  schedule,
  people,
  inbox,
  money,
};
