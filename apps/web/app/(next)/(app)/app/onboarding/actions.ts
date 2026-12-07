"use server";

import { revalidatePath } from "next/cache";
import { getServerCaller } from "@/lib/api";

/**
 * Duna Rating onboarding (`player.ratingOnboarding`). Each action answers
 * `{ ok, result }` or `{ ok: false, error }` in plain words.
 */
function failed(error: unknown, fallback: string) {
  return {
    ok: false as const,
    error: error instanceof Error ? error.message : fallback,
  };
}

export async function searchUniversitiesAction(query: string) {
  try {
    const caller = await getServerCaller();
    const result = await caller.player.ratingOnboarding.universities({
      query,
    });
    return { ok: true as const, result };
  } catch (error) {
    return failed(error, "College search isn’t available just now.");
  }
}

export async function lookupInstagramAction(handle: string) {
  try {
    const caller = await getServerCaller();
    const result = await caller.player.ratingOnboarding.instagramLookup({
      handle,
    });
    return { ok: true as const, result };
  } catch (error) {
    return failed(error, "We couldn’t look up that handle.");
  }
}

export async function proMatchesAction(input: {
  readonly name?: string;
  readonly tourIds?: readonly string[];
}) {
  try {
    const caller = await getServerCaller();
    const result = await caller.player.ratingOnboarding.proMatches({
      ...(input.name ? { name: input.name } : {}),
      ...(input.tourIds ? { tourIds: [...input.tourIds] } : {}),
    });
    return { ok: true as const, result };
  } catch (error) {
    return failed(error, "Duna couldn’t look for your pro profile.");
  }
}

export async function claimProProfileAction(input: {
  readonly targetHandle: string;
  readonly legalGivenName?: string;
  readonly legalFamilyName?: string;
  readonly birthDate?: string;
}) {
  try {
    const caller = await getServerCaller();
    const result = await caller.player.ratingOnboarding.claimProProfile({
      ...input,
      idempotencyKey: crypto.randomUUID(),
    });
    revalidatePath(`/players/${result.targetHandle}`);
    return { ok: true as const, result };
  } catch (error) {
    return failed(error, "The profile claim couldn’t be sent for review.");
  }
}

export async function saveDunaRatingAction(input: {
  readonly subjectPersonId?: string;
  readonly level:
    "professional" | "collegiate" | "local-tournaments" | "pickup" | null;
  readonly yearsPlaying: number | null;
  readonly collegeId: string | null;
  readonly proTours: readonly { readonly tourId: string }[];
  readonly instagramHandle: string | null;
  readonly instagramConfirmed: boolean;
  readonly experienceSummary: string | null;
}) {
  try {
    const caller = await getServerCaller();
    const result = await caller.player.ratingOnboarding.save({
      ...input,
      proTours: [...input.proTours],
      idempotencyKey: crypto.randomUUID(),
    });
    revalidatePath("/app", "layout");
    return { ok: true as const, result };
  } catch (error) {
    return failed(error, "Your answers couldn’t be saved.");
  }
}

export async function skipDunaRatingAction(subjectPersonId?: string) {
  try {
    const caller = await getServerCaller();
    const result = await caller.player.ratingOnboarding.skip(
      subjectPersonId ? { subjectPersonId } : {},
    );
    revalidatePath("/app", "layout");
    return { ok: true as const, result };
  } catch (error) {
    return failed(error, "That didn’t go through.");
  }
}
