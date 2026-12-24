/**
 * The scheduled work (twice a week, apps/web/app/api/cron/recruiting-rules):
 * look for changes to every rulebook, and look up the association of
 * colleges that have an account. Safe to run again.
 */
import { checkStaleAffiliations } from "./affiliation-check";
import { hasResearchCredential } from "./ai";
import { runRecruitingRuleChecks } from "./rules-check";

export async function runRecruitingJobs(input: { readonly now: Date }) {
  if (!hasResearchCredential()) {
    // Nothing is recorded: Duna Admin shows the rules as overdue instead.
    return { configured: false as const };
  }
  const [rules, colleges] = await Promise.all([
    runRecruitingRuleChecks(input),
    checkStaleAffiliations(input.now),
  ]);
  return { ...rules, colleges };
}
