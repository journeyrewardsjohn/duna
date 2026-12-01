import { handleRevokeRequest } from "@/components/connect/token-http";

/** Duna Connect sign-out: revokes a site session by its refresh token. */
export const dynamic = "force-dynamic";

export function POST(request: Request) {
  return handleRevokeRequest(request);
}
