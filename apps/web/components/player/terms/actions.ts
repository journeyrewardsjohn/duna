"use server";

/** The one-time terms screen: `player.legal.acceptTerms` as the signed-in player. */
import { cookies } from "next/headers";
import { getServerCaller } from "@/lib/api";
import type { ActionResult } from "../action-result";
import { runAction } from "../server-action";
import { DEMO_TERMS_COOKIE } from "./terms-paths";

export async function acceptTermsAction(
  version: string,
): Promise<ActionResult<{ accepted: boolean }>> {
  return runAction("web.legal.accept_terms_failed", async () => {
    const caller = await getServerCaller();
    const { accepted } = await caller.player.legal.acceptTerms({
      version,
      surface: "web-settings",
    });
    const jar = await cookies();
    if (jar.has(DEMO_TERMS_COOKIE)) jar.delete(DEMO_TERMS_COOKIE);
    return { accepted };
  });
}
