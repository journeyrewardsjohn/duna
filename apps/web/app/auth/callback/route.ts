import {
  recordSignUpAcceptanceSafely,
  SIGN_UP_TERMS_SHOWN,
} from "@duna/api/legal-acceptance";
import { handleAuth } from "@workos-inc/authkit-nextjs";
import type { NextRequest } from "next/server";
import { clientDetails } from "@/lib/client-details";

export const GET = (request: NextRequest) =>
  handleAuth({
    returnPathname: "/app",
    onSuccess: async ({ state, user }) => {
      if (state !== SIGN_UP_TERMS_SHOWN) return;
      await recordSignUpAcceptanceSafely({
        user,
        surface: "web-sign-up",
        ...clientDetails(request),
      });
    },
  })(request);
