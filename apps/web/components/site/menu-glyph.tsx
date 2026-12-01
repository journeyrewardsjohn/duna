/**
 * The two-line menu mark from the approved site board, drawn with the icon
 * family's stroke (1.75, square ends) on its 24 unit grid. The icon set has
 * no menu glyph; add this one there if another surface needs it.
 */
export function MenuGlyph() {
  return (
    <svg
      aria-hidden="true"
      fill="none"
      focusable="false"
      height="24"
      stroke="currentColor"
      strokeLinecap="square"
      strokeWidth="1.75"
      viewBox="0 0 24 24"
      width="24"
    >
      <path d="M4 8h16M4 16h16" />
    </svg>
  );
}
