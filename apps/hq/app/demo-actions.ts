"use server";

import {
  DUNA_ORGANIZATION_CONTEXT_COOKIE,
  processWorkflowJobById,
} from "@duna/api";
import { log } from "@duna/observability";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { getServerCaller } from "@/lib/api";

/**
 * The demo club (docs/design/decisions.md, "Demo clubs"). A demo club has no
 * identity-provider organization, so HQ selects it with the club-context
 * cookie, which the API honours when the person is an active member there;
 * opening makes the person its Owner. Switching to a real club clears the
 * cookie again (`switchWorkspaceAction`).
 */
async function selectClub(organizationId: string | undefined) {
  const jar = await cookies();
  if (!organizationId) {
    jar.delete(DUNA_ORGANIZATION_CONTEXT_COOKIE);
    return;
  }
  jar.set(DUNA_ORGANIZATION_CONTEXT_COOKIE, organizationId, {
    httpOnly: true,
    maxAge: 60 * 60 * 24 * 30,
    path: "/",
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });
}

/** Builds the club now, after the response; the workflows cron is the backstop. */
function buildSoon(jobId: string | undefined) {
  if (!jobId) return;
  after(async () => {
    try {
      await processWorkflowJobById(jobId);
    } catch (error) {
      // The job records the failure and the cron retries it.
      log.warn("hq.demo.build_failed", {
        jobId,
        error: error instanceof Error ? error.message : "unknown",
      });
    }
  });
}

export async function openDemoClubAction() {
  const caller = await getServerCaller();
  const opened = await caller.demo.open();
  await selectClub(opened.club.organizationId);
  buildSoon(opened.jobId);
  redirect("/");
}

export async function resetDemoClubAction() {
  const caller = await getServerCaller();
  const reset = await caller.demo.reset({ confirmed: true });
  await selectClub(reset.club.organizationId);
  buildSoon(reset.jobId);
  redirect("/");
}

export async function leaveDemoClubAction() {
  await selectClub(undefined);
  redirect("/");
}
