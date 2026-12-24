/**
 * Recruiting: the words shared by the API, Duna HQ, the website and the
 * apps. Rules: docs/product/recruiting.md.
 */
export const RECRUITING_PROGRAMS = [
  { value: "womens-indoor", label: "Women's volleyball", short: "Women's" },
  { value: "mens-indoor", label: "Men's volleyball", short: "Men's" },
  { value: "womens-beach", label: "Beach volleyball", short: "Beach" },
] as const;
export type RecruitingProgram = (typeof RECRUITING_PROGRAMS)[number]["value"];

export const GOVERNING_BODIES = [
  { value: "ncaa", label: "NCAA" },
  { value: "naia", label: "NAIA" },
  { value: "njcaa", label: "NJCAA" },
  { value: "other", label: "Other" },
] as const;
export type GoverningBody = (typeof GOVERNING_BODIES)[number]["value"];
export const NCAA_DIVISIONS = ["I", "II", "III"] as const;
export type NcaaDivision = (typeof NCAA_DIVISIONS)[number];

/** How strongly a college marked a player, lowest first. */
export const COLLEGE_INTEREST = [
  { value: "watching", label: "Watching" },
  { value: "interested", label: "Interested" },
  { value: "priority", label: "Top of our list" },
  { value: "offer", label: "Offer made" },
] as const;
export type CollegeInterest = (typeof COLLEGE_INTEREST)[number]["value"];

/** The same mark as the player, the family and the club read it. */
export const collegeInterestSeenLabel = (interest: CollegeInterest): string =>
  interest === "priority"
    ? "Top of their list"
    : collegeInterestLabel(interest);

/** Where a player says they are with a college. */
export const PLAYER_COLLEGE_STAGES = [
  { value: "interested", label: "Interested" },
  { value: "talking", label: "In touch" },
  { value: "visited", label: "Visited" },
  { value: "offer", label: "Has an offer" },
] as const;
export type PlayerCollegeStage =
  (typeof PLAYER_COLLEGE_STAGES)[number]["value"];

export const INDOOR_POSITIONS = [
  { value: "outside", label: "Outside hitter" },
  { value: "opposite", label: "Opposite" },
  { value: "middle", label: "Middle blocker" },
  { value: "setter", label: "Setter" },
  { value: "libero", label: "Libero" },
  { value: "defensive", label: "Defensive specialist" },
] as const;
export const BEACH_POSITIONS = [
  { value: "blocker", label: "Blocker" },
  { value: "defender", label: "Defender" },
  { value: "split", label: "Split blocker" },
] as const;
export const RECRUITING_POSITIONS = [
  ...INDOOR_POSITIONS,
  ...BEACH_POSITIONS,
] as const;
export type RecruitingPosition = (typeof RECRUITING_POSITIONS)[number]["value"];

function labelIn<T extends string>(
  list: readonly { readonly value: T; readonly label: string }[],
  value: string,
): string {
  return list.find((item) => item.value === value)?.label ?? value;
}
export const recruitingProgramLabel = (value: string) =>
  labelIn(RECRUITING_PROGRAMS, value);
export const recruitingPositionLabel = (value: string) =>
  labelIn(RECRUITING_POSITIONS, value);
export const collegeInterestLabel = (value: string) =>
  labelIn(COLLEGE_INTEREST, value);
export const playerCollegeStageLabel = (value: string) =>
  labelIn(PLAYER_COLLEGE_STAGES, value);

/** "NCAA Division I", "NAIA"; undefined when nobody has checked yet. */
export function affiliationLabel(
  body: GoverningBody | undefined,
  division?: NcaaDivision,
): string | undefined {
  if (!body) return undefined;
  if (body === "ncaa") return division ? `NCAA Division ${division}` : "NCAA";
  if (body === "other") return "Not NCAA or NAIA";
  return body.toUpperCase();
}

/** Higher is stronger; a missing mark is 0. */
export function interestRank(value: CollegeInterest | undefined): number {
  return COLLEGE_INTEREST.findIndex((item) => item.value === value) + 1;
}

/**
 * The high-school year of a class on a date: "9th grade" to "12th grade",
 * "Graduated", or "Before 9th grade". The school year turns on August 1, the
 * day NCAA rules count a new grade from.
 */
export function schoolYearOf(gradYear: number, on: Date): string {
  const year = on.getUTCFullYear();
  const seniorSpring = on.getUTCMonth() >= 7 ? year + 1 : year;
  const grade = 12 - (gradYear - seniorSpring);
  if (grade > 12) return "Graduated";
  if (grade < 9) return "Before 9th grade";
  return `${grade}th grade`;
}

/** Where a player lives, as pages store it: "CA". */
export const RECRUITING_STATES = [
  { value: "AL", label: "Alabama" },
  { value: "AK", label: "Alaska" },
  { value: "AZ", label: "Arizona" },
  { value: "AR", label: "Arkansas" },
  { value: "CA", label: "California" },
  { value: "CO", label: "Colorado" },
  { value: "CT", label: "Connecticut" },
  { value: "DE", label: "Delaware" },
  { value: "DC", label: "District of Columbia" },
  { value: "FL", label: "Florida" },
  { value: "GA", label: "Georgia" },
  { value: "HI", label: "Hawaii" },
  { value: "ID", label: "Idaho" },
  { value: "IL", label: "Illinois" },
  { value: "IN", label: "Indiana" },
  { value: "IA", label: "Iowa" },
  { value: "KS", label: "Kansas" },
  { value: "KY", label: "Kentucky" },
  { value: "LA", label: "Louisiana" },
  { value: "ME", label: "Maine" },
  { value: "MD", label: "Maryland" },
  { value: "MA", label: "Massachusetts" },
  { value: "MI", label: "Michigan" },
  { value: "MN", label: "Minnesota" },
  { value: "MS", label: "Mississippi" },
  { value: "MO", label: "Missouri" },
  { value: "MT", label: "Montana" },
  { value: "NE", label: "Nebraska" },
  { value: "NV", label: "Nevada" },
  { value: "NH", label: "New Hampshire" },
  { value: "NJ", label: "New Jersey" },
  { value: "NM", label: "New Mexico" },
  { value: "NY", label: "New York" },
  { value: "NC", label: "North Carolina" },
  { value: "ND", label: "North Dakota" },
  { value: "OH", label: "Ohio" },
  { value: "OK", label: "Oklahoma" },
  { value: "OR", label: "Oregon" },
  { value: "PA", label: "Pennsylvania" },
  { value: "PR", label: "Puerto Rico" },
  { value: "RI", label: "Rhode Island" },
  { value: "SC", label: "South Carolina" },
  { value: "SD", label: "South Dakota" },
  { value: "TN", label: "Tennessee" },
  { value: "TX", label: "Texas" },
  { value: "UT", label: "Utah" },
  { value: "VT", label: "Vermont" },
  { value: "VA", label: "Virginia" },
  { value: "WA", label: "Washington" },
  { value: "WV", label: "West Virginia" },
  { value: "WI", label: "Wisconsin" },
  { value: "WY", label: "Wyoming" },
] as const;
export const recruitingStateLabel = (value: string) =>
  labelIn(RECRUITING_STATES, value);
