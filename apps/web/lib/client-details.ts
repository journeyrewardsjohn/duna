import { publicSiteOrigin } from "./pro-seo";

/** Where a request came from, for a record of what a person agreed to. */
export function clientDetails(request: Request): {
  readonly siteUrl: string;
  readonly ipAddress?: string;
  readonly userAgent?: string;
} {
  return {
    siteUrl: publicSiteOrigin(),
    ipAddress:
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      undefined,
    userAgent: request.headers.get("user-agent") ?? undefined,
  };
}
