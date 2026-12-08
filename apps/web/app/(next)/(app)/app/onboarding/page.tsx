import "@/components/player/player.css";

import type { Metadata } from "next";
import { getServerCaller } from "@/lib/api";
import { OnboardingFlow } from "@/components/player/onboarding/onboarding-flow";
import { ReadFailed } from "@/components/player/states";

export const metadata: Metadata = { title: "Your starting Duna Rating" };

/**
 * Duna Rating onboarding (`/app/onboarding`): the few questions that set a
 * new player's starting Duna Rating. Opens by itself after sign-up (Home
 * sends a player here while it is not started); every question and the
 * whole flow can be skipped. `?claimProfile=handle` starts a claim of an
 * existing unclaimed profile.
 */
export default async function OnboardingPage({
  searchParams,
}: {
  readonly searchParams: Promise<{ readonly claimProfile?: string }>;
}) {
  const { claimProfile } = await searchParams;
  const caller = await getServerCaller();
  const state = await caller.player.ratingOnboarding
    .state()
    .then((value) => ({ ok: true as const, value }))
    .catch(() => ({ ok: false as const }));
  if (!state.ok || state.value.subjects.length === 0) {
    return (
      <div className="pp pp--narrow">
        <ReadFailed
          busy={false}
          reference="duna-rating-onboarding"
          what="Your Duna Rating setup"
        />
      </div>
    );
  }
  let claimHandle: string | undefined;
  if (claimProfile) {
    const candidate = await caller.public
      .playerProfile({ handle: claimProfile })
      .catch(() => undefined);
    if (
      candidate &&
      (candidate.profileClaimStatus === "unclaimed" ||
        candidate.profileClaimStatus === "claim-pending")
    ) {
      claimHandle = candidate.handle;
    }
  }
  return (
    <div className="pp pp--narrow">
      <OnboardingFlow
        {...(claimHandle ? { claimHandle } : {})}
        subjects={state.value.subjects}
        voiceConfigured={Boolean(
          process.env.LIVEKIT_URL &&
          process.env.LIVEKIT_API_KEY &&
          process.env.LIVEKIT_API_SECRET,
        )}
      />
    </div>
  );
}
