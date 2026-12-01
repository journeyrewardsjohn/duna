/**
 * Pro has no tide blue (owner, 30 November 2026: "I don't like the bright
 * blue colors"). The shared tokens still carry it for the web and HQ, so Pro
 * reads each blue role as the ink / Dune role Duna Live uses, exactly as the
 * Player does (`apps/player/src/app/player-roles.ts`): a link and a focus
 * ring are the action colour (ink in light, Dune in dark), a selected row is
 * the soft action fill, and an informative notice is quiet text on the
 * sunken fill. Applied once, at `ThemeProvider`, so every library part
 * (pickers, the conditions sheet, the event-day parts) follows.
 */
import type { RoleAliases } from "@duna/ui/native";

export const PRO_ROLE_ALIASES: RoleAliases = {
  link: "action",
  focus: "action",
  selected: "action-soft",
  "on-selected": "on-action-soft",
  "selected-ring": "action",
  info: "text-2",
  "info-wash": "surface-sunken",
};
