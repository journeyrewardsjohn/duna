import type { RecruitingSearch } from "@duna/api";
import { cache } from "react";
import { getServerCaller } from "@/lib/api";
import { settle } from "../people/people-data";
import { demoCollegeRequested } from "../today/today-data";

/**
 * Recruiting's reads. The API decides who may be named to whom; nothing here
 * filters people, so a screen can't show what the API held back.
 */
export const loadRecruitingAccount = cache(async () => {
  const demoCollege = await demoCollegeRequested();
  const caller = await getServerCaller();
  return settle(
    () => caller.operator.recruiting.account({ demoCollege }),
    "recruiting-account",
  );
});

export const loadRecruitingBoard = cache(async () => {
  const caller = await getServerCaller();
  return settle(() => caller.operator.recruiting.board(), "recruiting-board");
});

export async function loadRecruits(input: Partial<RecruitingSearch>) {
  const caller = await getServerCaller();
  return settle(
    () => caller.operator.recruiting.search(input),
    "recruiting-search",
  );
}

export async function loadRecruit(personId: string) {
  const caller = await getServerCaller();
  return settle(
    () => caller.operator.recruiting.player({ personId }),
    "recruiting-player",
  );
}

export async function loadRecruitingTrips(listId?: string) {
  const caller = await getServerCaller();
  return settle(
    () => caller.operator.recruiting.tournaments({ listId }),
    "recruiting-trips",
  );
}

/** The college a link arrived with, or nothing when Duna doesn't know it. */
export async function loadCollegeChoice(universityId: string) {
  const caller = await getServerCaller();
  const found = await settle(
    () => caller.operator.recruiting.collegeAccounts({ universityId }),
    "recruiting-college-choice",
  );
  return found.state === "ok" && found.data.college.programs.length
    ? found.data.college
    : undefined;
}
