/**
 * Coaches' filters (M-P8, kept from the old screen): Near me or Virtual, a
 * search across name, organisation, market, bio and services, and gender,
 * playing experience and organisation, each offered only when a coach has
 * it. Results sort by distance to the coach's venue when the location is
 * known. Pure and unit-tested (`coach-filters.test.ts`).
 */
import type { DiscoveryCoordinates } from "../../../discovery-search";
import { discoveryDistance } from "../find/discovery-distance";
import { coachSupportsVirtual, type MobileCoach } from "./coach-format";

export type CoachMode = "near" | "virtual";

export interface CoachFilters {
  readonly mode: CoachMode;
  readonly query: string;
  readonly gender: string;
  readonly experience: string;
  readonly organizationId: string;
}

export const NO_FILTERS: CoachFilters = {
  mode: "near",
  query: "",
  gender: "all",
  experience: "all",
  organizationId: "all",
};

export function filtersActive(filters: CoachFilters): boolean {
  return (
    filters.query.trim() !== "" ||
    filters.gender !== "all" ||
    filters.experience !== "all" ||
    filters.organizationId !== "all"
  );
}

/** The values a filter can take, from the coaches listed. Pure. */
export function filterOptions(coaches: readonly MobileCoach[]) {
  return {
    genders: [
      ...new Set(
        coaches.flatMap((coach) =>
          coach.genderCategory ? [coach.genderCategory] : [],
        ),
      ),
    ],
    experiences: [
      ...new Set(
        coaches.flatMap((coach) =>
          coach.playingExperience && coach.playingExperience !== "not-set"
            ? [coach.playingExperience]
            : [],
        ),
      ),
    ],
    organizations: [
      ...new Map(
        coaches.map((coach) => [
          coach.organizationId,
          { id: coach.organizationId, name: coach.organizationName },
        ]),
      ).values(),
    ],
  };
}

export interface Located {
  readonly latitude?: number;
  readonly longitude?: number;
}

/** The coaches that match, nearest first. Pure. */
export function visibleCoaches(
  coaches: readonly MobileCoach[],
  filters: CoachFilters,
  venueOf: (coach: MobileCoach) => Located | undefined,
  origin: DiscoveryCoordinates | undefined,
): MobileCoach[] {
  const query = filters.query.trim().toLowerCase();
  return coaches
    .filter((coach) => {
      if (
        query &&
        ![
          coach.displayName,
          coach.organizationName,
          coach.homeMarket ?? "",
          coach.bio ?? "",
          ...coach.services.map((service) => service.title),
        ]
          .join(" ")
          .toLowerCase()
          .includes(query)
      )
        return false;
      if (filters.mode === "virtual" && !coachSupportsVirtual(coach))
        return false;
      if (filters.gender !== "all" && coach.genderCategory !== filters.gender)
        return false;
      if (
        filters.experience !== "all" &&
        coach.playingExperience !== filters.experience
      )
        return false;
      return (
        filters.organizationId === "all" ||
        coach.organizationId === filters.organizationId
      );
    })
    .sort(
      (left, right) =>
        discoveryDistance(origin, venueOf(left) ?? {}) -
        discoveryDistance(origin, venueOf(right) ?? {}),
    );
}

/** "1.4 mi away", or the coach's market, or null. Pure. */
export function coachWhere(
  coach: MobileCoach,
  mode: CoachMode,
  miles: number,
): string {
  if (mode === "virtual" && coachSupportsVirtual(coach))
    return "Coaches online";
  if (Number.isFinite(miles))
    return miles < 0.1
      ? "Right near you"
      : `${miles.toFixed(miles < 10 ? 1 : 0)} mi away`;
  return coach.homeMarket ?? "Location on their profile";
}
