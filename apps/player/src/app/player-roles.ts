/**
 * The Player has no tide blue (owner, 30 November 2026: "I don't like the
 * bright blue colors"). The shared tokens still carry it for the web and HQ,
 * so the Player reads each blue role as the ink / Dune role Duna Live uses:
 * a link and a focus ring are the action colour (ink in light, Dune in
 * dark), a selected row is the soft action fill, and an informative notice is
 * quiet text on the sunken fill. Applied once, at `ThemeProvider`, so every
 * library part (search chips, the day strip, map pins) follows.
 */
import type { RoleAliases } from "@duna/ui/native";

export const PLAYER_ROLE_ALIASES: RoleAliases = {
  link: "action",
  focus: "action",
  selected: "action-soft",
  "on-selected": "on-action-soft",
  "selected-ring": "action",
  info: "text-2",
  "info-wash": "surface-sunken",
};
