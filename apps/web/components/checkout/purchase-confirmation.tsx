"use client";

/**
 * A confirmed purchase on the web (PAY-FOLLOW, Tideline 5): what was
 * bought, in one headline on Night court, then where it is used. Words and
 * the next step come from `purchaseConfirmation` (shared with the app); a
 * credit balance that changed rolls from the old number to the server's new
 * one. There is always one primary action; it is never "Done".
 */
import { FinishFlow } from "@/components/player/flow/finish-flow-links";
import {
  buttonClassName,
  Icon,
  NumberRoll,
  SectionHeadline,
  Surface,
} from "@duna/ui/tideline";
import type { Confirmation } from "@duna/tideline-core/purchase-confirmation";
import { useEffect, useRef, useState } from "react";

export interface ConfirmationCredits {
  readonly clubName: string;
  readonly before: number;
  readonly after: number;
  /** "+10 credits"; absent when the balance did not go up. */
  readonly added?: string;
}

/** The balance, starting on the old number and rolling to the new one. */
function CreditRoll({ credits }: { readonly credits: ConfirmationCredits }) {
  const [value, setValue] = useState(credits.before);
  useEffect(() => {
    const timer = window.setTimeout(() => setValue(credits.after), 350);
    return () => window.clearTimeout(timer);
  }, [credits.after]);
  return (
    <p className="ck-confirm__credits" data-testid="credit-roll">
      <span className="ck-confirm__label">{credits.clubName} credits</span>
      <span className="ck-confirm__balance">
        <NumberRoll
          announce
          className="ck-confirm__count"
          label="Credits"
          value={value}
        />
        {credits.added ? (
          <span className="ck-confirm__added">{credits.added}</span>
        ) : null}
      </span>
    </p>
  );
}

export function PurchaseConfirmation({
  confirmation,
  nextHref,
  nextDownload,
  credits,
  secondary = [],
  children,
}: {
  readonly confirmation: Confirmation;
  /** Where the one primary action leads. */
  readonly nextHref: string;
  /** Set for a calendar file: the primary action saves it under this name. */
  readonly nextDownload?: string;
  readonly credits?: ConfirmationCredits;
  readonly secondary?: readonly {
    readonly label: string;
    readonly href: string;
    readonly external?: boolean;
  }[];
  /** What must still be done here, such as a waiver. */
  readonly children?: React.ReactNode;
}) {
  const heading = useRef<HTMLDivElement>(null);
  // The confirmation replaces the form: bring it into view and to the
  // screen reader once.
  useEffect(() => {
    heading.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    heading.current?.focus({ preventScroll: true });
  }, []);
  return (
    <Surface
      as="section"
      aria-labelledby="ck-confirm-title"
      className="ck-confirm td-rise"
      data-testid="purchase-confirmation"
      variant="night-court"
    >
      <div className="ck-confirm__head" ref={heading} tabIndex={-1}>
        <span className="ck-confirm__state">
          <Icon name="check" size="inline" />
          Confirmed
        </span>
        {/\d/.test(confirmation.heading) ? (
          <h2 className="ck-confirm__plain" id="ck-confirm-title">
            {confirmation.heading}
          </h2>
        ) : (
          <SectionHeadline id="ck-confirm-title" level={2}>
            {confirmation.heading}
          </SectionHeadline>
        )}
      </div>
      {credits ? <CreditRoll credits={credits} /> : null}
      {confirmation.lines.length ? (
        <ul className="ck-confirm__lines">
          {confirmation.lines.map((line) => (
            <li key={line}>
              <Icon name="check" size="inline" />
              <span>{line}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {children}
      <FinishFlow>
        <div className="ck-confirm__actions">
          <a
            className={buttonClassName({ size: "lg", variant: "light" })}
            data-testid="confirmation-next"
            download={nextDownload}
            href={nextHref}
          >
            <span className="td-btn__label">{confirmation.next.label}</span>
          </a>
          {secondary.map((link) => (
            <a
              className="ck-confirm__link"
              href={link.href}
              key={link.href}
              {...(link.external
                ? { target: "_blank", rel: "noopener noreferrer" }
                : {})}
            >
              {link.label}
            </a>
          ))}
        </div>
      </FinishFlow>
    </Surface>
  );
}
