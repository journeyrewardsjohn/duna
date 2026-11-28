import { Icon } from "@duna/ui/icons";
import { Chip } from "@duna/ui/tideline";
import Link from "next/link";
import type { ReactNode } from "react";

export interface SettingsRow {
  readonly id: string;
  readonly label: string;
  /** What the setting is for, in one plain line. */
  readonly description: string;
  /** The current value, shown before anyone edits. */
  readonly value: ReactNode;
  readonly href: string;
  /** "Change", "Open", "Review". */
  readonly action: string;
  /** Needs the person's attention: a word in a chip, never colour alone. */
  readonly attention?: string;
  /** Lives in another part of HQ: the link says where. */
  readonly elsewhere?: string;
}

/**
 * A scannable list of settings: each row names one job, says what it is
 * for, shows its value now, and links to where it changes.
 */
export function SettingsRows({
  label,
  rows,
}: {
  readonly label: string;
  readonly rows: readonly SettingsRow[];
}) {
  return (
    <ul aria-label={label} className="st-rows">
      {rows.map((row) => (
        <li className="st-row" key={row.id}>
          <div className="st-row__text">
            <p className="st-row__label">
              {row.label}
              {row.attention ? (
                <Chip tone="warning">{row.attention}</Chip>
              ) : null}
            </p>
            <p className="st-row__description">{row.description}</p>
          </div>
          <p className="st-row__value">{row.value}</p>
          <Link
            aria-label={`${row.action}: ${row.label}${row.elsewhere ? ` (in ${row.elsewhere})` : ""}`}
            className="st-row__link"
            href={row.href}
          >
            <span>
              {row.action}
              {row.elsewhere ? (
                <span className="st-row__where"> in {row.elsewhere}</span>
              ) : null}
            </span>
            <Icon name="chevron-right" size="inline" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
