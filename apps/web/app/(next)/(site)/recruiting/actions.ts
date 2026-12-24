"use server";

import type { RecruitingRulesView } from "@duna/api";
import { report } from "@duna/observability";
import type { RulesQuestion } from "@duna/ui/tideline";
import { headers } from "next/headers";
import { createPublicCaller } from "@/lib/public-api";

/** Contact dates for another program, level or class. Null when it fails. */
export async function readPublicRulesAction(
  question: RulesQuestion,
): Promise<RecruitingRulesView | null> {
  const requestHeaders = await headers();
  try {
    return await createPublicCaller({
      requestId: requestHeaders.get("x-request-id") ?? undefined,
      ipAddress: requestHeaders.get("x-forwarded-for")?.split(",")[0]?.trim(),
      userAgent: requestHeaders.get("user-agent") ?? undefined,
    }).public.recruiting.rules({
      program: question.program,
      body: question.body,
      division: question.division,
      gradYear: question.gradYear,
    });
  } catch (error) {
    report(error, { event: "site.recruiting.rules_failed" });
    return null;
  }
}
