"use client";

/**
 * Settings → Find my playing history: the onboarding's history step on the
 * same full-bleed Night Court stage, for a player who skipped it or wants
 * to look again.
 */
import type {
  PlayingHistoryCandidate,
  RatingOnboardingSubject,
} from "@duna/api";
import { Button } from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Pane, Stage } from "./onboarding-flow";
import { PlayingHistoryStep } from "./playing-history";

export function FindPlayingHistory({
  candidates,
  subject,
}: {
  readonly candidates: readonly PlayingHistoryCandidate[];
  readonly subject: RatingOnboardingSubject;
}) {
  const router = useRouter();
  const [sent, setSent] = useState<readonly string[]>([]);
  const done = () => router.push("/app/settings");
  return (
    <Stage direction="forward" onBack={done} transitionKey="history">
      {candidates.length > 0 ? (
        <PlayingHistoryStep
          candidates={candidates}
          finishLabel="Back to Settings"
          onFinish={done}
          onSent={(handles) => setSent((current) => [...current, ...handles])}
          identity={{
            displayName: subject.displayName,
            legalGivenName: subject.legalGivenName,
            legalFamilyName: subject.legalFamilyName,
            birthDate: subject.birthDate,
          }}
          sent={sent}
        />
      ) : (
        <Pane
          actions={
            <Button onClick={done} size="lg" variant="light">
              Back to Settings
            </Button>
          }
          lead="Nothing under your name yet. Check back as events come in."
          question="Find my playing history"
        />
      )}
    </Stage>
  );
}
