/** Test servers only: shows the club terms screen without a database. */
export const DEMO_CLUB_TERMS_COOKIE = "duna-demo-club-terms";

/**
 * Where the club terms screen never stands in the way: events and check-in,
 * so play and a front desk aren't held up; and Settings and the account, so
 * an owner who doesn't agree can still see the plan, get their data or leave.
 */
const OPEN_PATHS = [
  "/events",
  "/schedule/check-in",
  "/settings",
  "/account",
] as const;

export function clubTermsApply(pathname: string): boolean {
  return !OPEN_PATHS.some(
    (path) => pathname === path || pathname.startsWith(`${path}/`),
  );
}
