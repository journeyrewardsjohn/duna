import { handleTokenRequest } from "@/components/connect/token-http";

/** Duna Connect token endpoint (docs/product/connect.md). POST only. */
export const dynamic = "force-dynamic";

export function POST(request: Request) {
  return handleTokenRequest(request);
}
