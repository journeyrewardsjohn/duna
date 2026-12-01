import { Icon } from "@duna/ui/icons";
import { LinkButton } from "@/components/site/link-button";
import type { ScoreOffer } from "./scoring-data";

/**
 * "Keep score", when the server says this person may; otherwise why not, in
 * its words. A link, so it works before any script runs.
 */
export function KeepScoreOffer({
  offer,
  variant = "secondary",
}: {
  readonly offer: ScoreOffer | undefined;
  /** `primary` only where it is the view's one dark button. */
  readonly variant?: "primary" | "secondary";
}) {
  if (!offer) return null;
  if (offer.kind === "refused") {
    return (
      <p className="live-keep live-keep--refused" data-keep-score="refused">
        <Icon name="info" size="inline" />
        <span>{offer.words}</span>
      </p>
    );
  }
  return (
    <p className="live-keep" data-keep-score={offer.kind}>
      <LinkButton
        href={offer.href}
        icon={<Icon name="score" />}
        size="lg"
        variant={variant}
      >
        {offer.kind === "continue" ? "Continue scoring" : "Keep score"}
      </LinkButton>
      <span className="live-meta">
        {offer.kind === "continue"
          ? "You are this match's scorekeeper."
          : "Call each point as it is won. One person keeps score at a time."}
      </span>
    </p>
  );
}
