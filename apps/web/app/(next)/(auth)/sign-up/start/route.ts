import { SIGN_UP_TERMS_SHOWN } from "@duna/api/legal-acceptance";
import { isWorkOSAuthKitConfigured } from "@duna/api/workos-environment";
import { getSignUpUrl } from "@workos-inc/authkit-nextjs";
import { type NextRequest, NextResponse } from "next/server";
import { safeReturnTo } from "@/lib/safe-return-to";

export async function GET(request: NextRequest) {
  if (!isWorkOSAuthKitConfigured()) {
    return NextResponse.json(
      { message: "Duna account creation is being configured." },
      { status: 503 },
    );
  }
  const returnTo = safeReturnTo(request.nextUrl.searchParams.get("returnTo"));
  return NextResponse.redirect(
    await getSignUpUrl({
      redirectUri: new URL("/auth/callback", request.url).toString(),
      returnTo,
      // The page this comes from says that creating an account agrees to the
      // terms; the callback records it. Sealed, so a visitor can't add it.
      state: SIGN_UP_TERMS_SHOWN,
    }),
  );
}
