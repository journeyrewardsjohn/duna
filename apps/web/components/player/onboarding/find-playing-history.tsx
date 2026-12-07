"use client";

/**
 * Settings → Find my playing history: the onboarding's history cards on
 * their own page, on the same Night Court surface as the onboarding.
 */
import type {
  PlayingHistoryCandidate,
  RatingOnboardingSubject,
} from "@duna/api";
import { Icon, Surface } from "@duna/ui/tideline";
import { useState } from "react";
import { AppLink } from "@/components/app-shell/navigation";
import { PlayingHistoryCards } from "./playing-history";

export function FindPlayingHistory({
  candidates,
  subject,
}: {
  readonly candidates: readonly PlayingHistoryCandidate[];
  readonly subject: RatingOnboardingSubject;
}) {
  const [sent, setSent] = useState<readonly string[]>([]);
  return (
    <Surface
      aria-labelledby="ro-question"
      as="section"
      className="ro-stage"
      variant="night-court"
    >
      <div className="ro-pane ro-pane--wide">
        <h1 className="ro-question" id="ro-question">
          {candidates.length > 0
            ? "Is this your playing history?"
            : "Find my playing history"}
        </h1>
        <p className="ro-lead">
          {candidates.length > 0
            ? "We found results that may be yours. If they are, they’ll count toward your Duna Rating once we’ve confirmed it’s you."
            : "We haven’t found results under your name yet. As more events come into Duna, check back here."}
        </p>
        {candidates.length > 0 ? (
          <PlayingHistoryCards
            candidates={candidates}
            onSent={(handles) => setSent((current) => [...current, ...handles])}
            sent={sent}
            subject={subject}
          />
        ) : null}
        <div className="ro-actions">
          <AppLink className="td-btn td-btn--ghost" href="/app/settings">
            <Icon name="chevron-left" size="control" />
            Back to Settings
          </AppLink>
        </div>
      </div>
    </Surface>
  );
}
