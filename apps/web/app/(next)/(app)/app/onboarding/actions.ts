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

export async function playingHistoryAction(input: {
  readonly name?: string;
  readonly handle?: string;
  readonly level?:
    "professional" | "collegiate" | "local-tournaments" | "pickup" | null;
  readonly yearsPlaying?: number | null;
  readonly tourIds?: readonly string[];
  readonly collegeName?: string | null;
}) {
  try {
    const caller = await getServerCaller();
    const { tourIds, ...rest } = input;
    const result = await caller.player.ratingOnboarding.playingHistory({
      ...rest,
      ...(tourIds ? { tourIds: [...tourIds] } : {}),
    });
    return { ok: true as const, result };
  } catch (error) {
    return failed(error, "Duna couldn’t look for your playing history.");
  }
}

export async function claimPlayingHistoryAction(input: {
  readonly targetHandles: readonly string[];
  readonly legalGivenName?: string;
  readonly legalFamilyName?: string;
  readonly birthDate?: string;
}) {
  try {
    const caller = await getServerCaller();
    const result = await caller.player.ratingOnboarding.claimPlayingHistory({
      ...input,
      targetHandles: [...input.targetHandles],
      idempotencyKey: crypto.randomUUID(),
    });
    for (const handle of result.targetHandles) {
      revalidatePath(`/players/${handle}`);
    }
    return { ok: true as const, result };
  } catch (error) {
    return failed(error, "Your request couldn’t be sent for review.");
  }
}

export async function saveIdentityAction(input: {
  readonly legalGivenName: string;
  readonly legalFamilyName: string;
  readonly birthDate?: string;
}) {
  try {
    const caller = await getServerCaller();
    const result = await caller.player.ratingOnboarding.saveIdentity(input);
    revalidatePath("/app", "layout");
    return { ok: true as const, result };
  } catch (error) {
    return failed(error, "Your details couldn’t be saved.");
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
