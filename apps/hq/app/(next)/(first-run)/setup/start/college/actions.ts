"use server";

import {
  checkCollegeSoon,
  provisionWorkOSOrganization,
  type RecruitingCollegeAccounts,
  startCollegeForOwner,
} from "@duna/api";
import { isWorkOSAuthKitConfigured } from "@duna/api/workos-environment";
import { hqHref } from "@duna/core/hq-routes";
import {
  RECRUITING_PROGRAMS,
  type RecruitingProgram,
} from "@duna/core/recruiting";
import { log, report } from "@duna/observability";
import {
  getWorkOS,
  switchToOrganization,
  withAuth,
} from "@workos-inc/authkit-nextjs";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { getServerCaller, getServerContext } from "@/lib/api";
import type { PeopleActionResult } from "@/components/people/people-result";

const publicWebUrl = () =>
  process.env.NEXT_PUBLIC_WEB_URL?.replace(/\/$/, "") ??
  process.env.NEXT_PUBLIC_DUNA_WEB_URL?.replace(/\/$/, "") ??
  "https://duna.coach";

/** The accounts a school already has on Duna; nothing until one is confirmed. */
export async function collegeAccountsAction(
  universityId: string,
): Promise<RecruitingCollegeAccounts["accounts"]> {
  try {
    const caller = await getServerCaller();
    return (await caller.operator.recruiting.collegeAccounts({ universityId }))
      .accounts;
  } catch (error) {
    // The sign-up works without it, so a miss is reported and never blocks.
    report(error, { event: "hq.college.accounts_failed" });
    return [];
  }
}

/** Asks an existing account's owners and managers to let this person in. */
export async function askToJoinCollegeAction(input: {
  readonly organizationId: string;
  readonly message: string;
  readonly idempotencyKey: string;
}): Promise<PeopleActionResult<{ readonly ok: boolean }>> {
  const { requestId } = await getServerContext();
  try {
    const caller = await getServerCaller();
    await caller.operator.recruiting.askToJoin(input);
    log.info("hq.college.join_asked");
    return { ok: true, data: { ok: true } };
  } catch (error) {
    const code = String((error as { code?: unknown })?.code ?? "unknown");
    log.warn("hq.college.join_failed", { code });
    const said = ["BAD_REQUEST", "CONFLICT", "NOT_FOUND"].includes(code);
    return {
      ok: false,
      code: said ? "invalid" : "failed",
      message:
        said && error instanceof Error
          ? error.message
          : "Something went wrong on our side. Nothing was sent; try again.",
      reference: requestId,
    };
  }
}

export interface CreateCollegeState {
  readonly error?: string;
}

/**
 * Creates the college's account for the signed-in coach, makes them its
 * owner, ties it to the school and opens Recruiting. The school's level is
 * looked up after the answer is sent, so nobody waits for it.
 */
export async function createCollegeAction(
  _: CreateCollegeState,
  form: FormData,
): Promise<CreateCollegeState> {
  if (!isWorkOSAuthKitConfigured()) {
    return { error: "Signing in isn't switched on here yet." };
  }
  const { user } = await withAuth();
  if (!user) redirect(`/sign-in?returnTo=${hqHref("setupStartCollege")}`);
  const text = (name: string, most: number) =>
    String(form.get(name) ?? "")
      .trim()
      .slice(0, most);
  const universityId = text("universityId", 40);
  const name = text("name", 100);
  const roleTitle = text("roleTitle", 80);
  const page = text("staffPageUrl", 300);
  const chosen = new Set(form.getAll("programs").map(String));
  const programs = RECRUITING_PROGRAMS.map((item) => item.value).filter(
    (value) => chosen.has(value),
  );
  if (!universityId) return { error: "Choose your college first." };
  if (!programs.length) {
    return { error: "Choose at least one program you recruit for." };
  }
  if (name.length < 2) return { error: "Name the account." };
  if (roleTitle.length < 2) return { error: "Add your role at the college." };
  if (form.get("termsAccepted") !== "on") {
    return { error: "Accept the Duna HQ Terms and Privacy Policy to go on." };
  }
  const staffPageUrl =
    page && !/^https?:\/\//i.test(page) ? `https://${page}` : page;
  if (staffPageUrl && !isWebAddress(staffPageUrl)) {
    return { error: "That staff page address doesn't look right." };
  }

  const { requestId } = await getServerContext();
  const now = new Date();
  let workosOrganizationId: string;
  try {
    // Known before anything is made: a wrong id must not leave an account.
    await (
      await getServerCaller()
    ).operator.recruiting.collegeAccounts({ universityId });
    const workos = getWorkOS();
    const organization = await workos.organizations.createOrganization({
      name,
    });
    workosOrganizationId = organization.id;
    const requestHeaders = await headers();
    const created = await provisionWorkOSOrganization({
      user,
      workosOrganizationId,
      organizationName: organization.name,
      plan: "coach",
      volleyballTypes: volleyballTypes(programs),
      termsAccepted: true,
      termsUrl: `${publicWebUrl()}/legal/hq-terms`,
      privacyUrl: `${publicWebUrl()}/legal/privacy`,
      ipAddress: requestHeaders.get("x-forwarded-for")?.split(",")[0]?.trim(),
      userAgent: requestHeaders.get("user-agent") ?? undefined,
      now,
    });
    await workos.userManagement.createOrganizationMembership({
      organizationId: workosOrganizationId,
      roleSlug: "admin",
      userId: user.id,
    });
    await startCollegeForOwner({
      organizationId: created.id,
      personId: created.personId,
      universityId,
      programs,
      roleTitle,
      staffPageUrl,
      requestId,
      now,
    });
    log.info("hq.college.created", { programs: programs.length });
  } catch (error) {
    report(error, { event: "hq.college.create_failed" });
    return {
      error: `Something went wrong on our side and your account may not be ready. Write to Duna with reference ${requestId} before trying again.`,
    };
  }
  after(async () => {
    try {
      await checkCollegeSoon(universityId, new Date());
    } catch (error) {
      report(error, { event: "hq.college.check_failed" });
    }
  });
  await switchToOrganization(workosOrganizationId, {
    returnTo: hqHref("recruiting"),
  });
  return {};
}

function isWebAddress(value: string): boolean {
  try {
    return new URL(value).hostname.includes(".");
  } catch {
    return false;
  }
}

function volleyballTypes(programs: readonly RecruitingProgram[]) {
  const beach = programs.some((program) => program.includes("beach"));
  const indoor = programs.some((program) => !program.includes("beach"));
  return beach && indoor
    ? (["beach", "indoor"] as const)
    : beach
      ? (["beach"] as const)
      : (["indoor"] as const);
}
