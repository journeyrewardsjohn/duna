/** Demo only (`demoSwitchesAllowed`): shows the terms screen without a database. */
export const DEMO_TERMS_COOKIE = "duna-demo-terms";

/**
 * Where the terms screen never stands in the way: Settings, so a player who
 * doesn't agree can still download their data, close the account or sign
 * out; and scoring, so a match in play isn't held up.
 */
const OPEN_PATHS = ["/app/settings", "/app/score"] as const;

export function termsScreenApplies(pathname: string): boolean {
  return !OPEN_PATHS.some(
    (path) => pathname === path || pathname.startsWith(`${path}/`),
  );
}
