import { isWorkOSAuthKitConfigured } from "@duna/api/workos-environment";
import { getSignInUrl } from "@workos-inc/authkit-nextjs";
import { type NextRequest, NextResponse } from "next/server";
import { safeReturnTo } from "@/lib/safe-return-to";

export async function GET(request: NextRequest) {
  if (!isWorkOSAuthKitConfigured()) {
    return NextResponse.json(
      { message: "Duna sign-in is being configured." },
      { status: 503 },
    );
  }
  const returnTo = safeReturnTo(request.nextUrl.searchParams.get("returnTo"));
  return NextResponse.redirect(
    await getSignInUrl({
      redirectUri: new URL("/auth/callback", request.url).toString(),
      returnTo,
    }),
  );
}
