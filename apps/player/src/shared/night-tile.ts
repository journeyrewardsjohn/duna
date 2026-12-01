import { useTheme } from "@duna/ui/native";

/**
 * The fill of a small dark tile (a date, an initials mark) on the reading
 * ground: Night Court in light; in dark, where a Night Court tile would
 * vanish into the ground, the lifted court tone. Salt reads on both.
 */
export function useNightTile(): string {
  const { colors, scheme, tokens } = useTheme();
  return scheme === "dark"
    ? colors["mesh-night-court-b"]
    : tokens.brand["night-court"];
}
