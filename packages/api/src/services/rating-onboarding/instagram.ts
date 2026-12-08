/**
 * Instagram profile lookup for the onboarding's "That's me" card, ported from
 * Journey.com's onboarding (src/lib/onboarding/instagram-profile.ts).
 * Server-only: SerpAPI's `instagram_profile` engine with `SERP_API_KEY`, which
 * never reaches a browser or app. Public profile fields only, cached for ten
 * minutes in memory. Without the key, or when the provider fails, the player
 * can still save the handle: the result says so plainly and has no photo.
 */
import { z } from "zod";

export interface InstagramProfile {
  readonly handle: string;
  readonly name: string | null;
  readonly avatarUrl: string | null;
  /** Posts on the profile, for the onboarding's profile card. */
  readonly posts: number | null;
  readonly followers: number | null;
  readonly following: number | null;
}

export type InstagramLookup =
  | { readonly status: "found"; readonly profile: InstagramProfile }
  | {
      readonly status: "not-found" | "unavailable" | "not-configured";
      readonly handle: string;
      readonly message: string;
    };

/** `@Some.Name` → `some.name`; URLs and impossible handles → null. */
export function normalizeInstagramHandle(value: string): string | null {
  const handle = value.trim().replace(/^@/, "").toLowerCase();
  return /^(?!\.)(?!.*\.\.)(?!.*\.$)[a-z0-9._]{1,30}$/.test(handle)
    ? handle
    : null;
}

/** Only HTTPS images from SerpAPI's image cache or Instagram's own CDNs. */
export function safeInstagramPhotoUrl(value?: string): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    const allowed =
      (url.hostname === "serpapi.com" && url.pathname.startsWith("/images/")) ||
      url.hostname.endsWith(".cdninstagram.com") ||
      url.hostname.endsWith(".fbcdn.net");
    return url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port &&
      allowed
      ? url.href
      : null;
  } catch {
    return null;
  }
}

const profileSchema = z.object({
  username: z.string(),
  full_name: z.string().optional(),
  serpapi_profile_pic_url: z.string().optional(),
  profile_pic_url: z.string().optional(),
  posts: z.number().nonnegative().optional(),
  followers: z.number().nonnegative().optional(),
  following: z.number().nonnegative().optional(),
});

const cache = new Map<string, { profile: InstagramProfile; expires: number }>();
const CACHE_MS = 10 * 60_000;

const UNAVAILABLE =
  "We couldn’t look up your Instagram just now. You can still save your handle.";

export async function lookupInstagramProfile(
  value: string,
  now = Date.now(),
): Promise<InstagramLookup | { readonly status: "invalid" }> {
  const handle = normalizeInstagramHandle(value);
  if (!handle) return { status: "invalid" };
  const cached = cache.get(handle);
  if (cached && cached.expires > now) {
    return { status: "found", profile: cached.profile };
  }
  const key = process.env.SERP_API_KEY?.trim();
  if (!key) {
    return {
      status: "not-configured",
      handle,
      message:
        "Instagram photo lookup isn’t switched on yet. Your handle still saves.",
    };
  }
  const url = new URL("https://serpapi.com/search.json");
  url.search = new URLSearchParams({
    engine: "instagram_profile",
    profile_id: handle,
    api_key: key,
  }).toString();
  let data: unknown;
  try {
    const response = await fetch(url, {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error("Provider unavailable");
    data = await response.json();
  } catch {
    return { status: "unavailable", handle, message: UNAVAILABLE };
  }
  const parsed = z
    .object({
      profile_results: profileSchema.optional(),
      error: z.string().optional(),
    })
    .safeParse(data);
  if (!parsed.success || parsed.data.error) {
    return { status: "unavailable", handle, message: UNAVAILABLE };
  }
  const found = parsed.data.profile_results;
  if (!found || found.username.toLowerCase() !== handle) {
    return {
      status: "not-found",
      handle,
      message:
        "We couldn’t find that profile. Check the handle, or save it without a photo.",
    };
  }
  const profile: InstagramProfile = {
    handle,
    name: found.full_name?.trim() || null,
    avatarUrl:
      safeInstagramPhotoUrl(found.serpapi_profile_pic_url) ??
      safeInstagramPhotoUrl(found.profile_pic_url),
    posts: found.posts ?? null,
    followers: found.followers ?? null,
    following: found.following ?? null,
  };
  if (cache.size >= 200) cache.delete(cache.keys().next().value!);
  cache.set(handle, { profile, expires: now + CACHE_MS });
  return { status: "found", profile };
}

/** A cached lookup, so saving reuses what the player confirmed. */
export function cachedInstagramProfile(
  handle: string,
  now = Date.now(),
): InstagramProfile | undefined {
  const cached = cache.get(handle);
  return cached && cached.expires > now ? cached.profile : undefined;
}
