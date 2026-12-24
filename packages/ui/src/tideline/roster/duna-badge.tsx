import { cx } from "../base/cx";
import { CrestMark } from "../motion/crest";

/**
 * The small Duna mark beside a person whose address belongs to a verified
 * Duna account. Says so in words to screen readers.
 */
export function DunaBadge({
  label = "Already on Duna",
  className,
}: {
  label?: string;
  className?: string;
}) {
  return (
    <span className={cx("td-dunabadge", className)} title={label}>
      <CrestMark micro />
      <span className="td-sr">{label}</span>
    </span>
  );
}
