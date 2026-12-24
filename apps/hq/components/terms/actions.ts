"use server";

/** The one-time club terms screen: `operator.legal.acceptTerms` as the owner. */
import { report } from "@duna/observability";
import { cookies } from "next/headers";
import { getServerCaller } from "@/lib/api";
import { DEMO_CLUB_TERMS_COOKIE } from "./terms-paths";

export type AcceptClubTermsResult =
  { readonly ok: true } | { readonly ok: false; readonly message: string };

export async function acceptClubTermsAction(
  version: string,
): Promise<AcceptClubTermsResult> {
  try {
    const caller = await getServerCaller();
    await caller.operator.legal.acceptTerms({ version, authority: true });
    const jar = await cookies();
    if (jar.has(DEMO_CLUB_TERMS_COOKIE)) jar.delete(DEMO_CLUB_TERMS_COOKIE);
    return { ok: true };
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    if (code === "CONFLICT" || code === "FORBIDDEN") {
      return { ok: false, message: (error as Error).message };
    }
    report(error, { event: "hq.legal.accept_terms_failed" });
    return { ok: false, message: "Your answer wasn’t saved. Try again." };
  }
}
