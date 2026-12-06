export function routeMatches(pathname: string, root: string): boolean {
  return pathname === root || pathname.startsWith(`${root}/`);
}

export function isPublicHqRoute(pathname: string): boolean {
  return (
    routeMatches(pathname, "/sign-in") ||
    routeMatches(pathname, "/sign-up") ||
    routeMatches(pathname, "/auth/callback") ||
    pathname === "/api/cron/sand" ||
    pathname === "/api/cron/websites" ||
    pathname === "/api/cron/workflows" ||
    // Duna Pay jobs. No session; each handler checks CRON_SECRET itself.
    pathname === "/api/cron/money-payouts" ||
    pathname === "/api/cron/money-reconciliation" ||
    pathname === "/api/cron/event-operations" ||
    pathname === "/api/cron/vision-improvement" ||
    // BRAND: the card background job. It has no session; it checks CRON_SECRET itself.
    pathname === "/api/cron/card-backgrounds" ||
    routeMatches(pathname, "/api/health")
  );
}
