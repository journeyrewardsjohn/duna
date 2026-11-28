/**
 * Reports service (H-REPORTS): who may see what, then the facts, then the
 * answer. The money decision is PRIV-2's (`moneyVisibilityFor`); the people
 * decision follows People: members readers see names, a coach without a
 * managing role sees only the people they coach.
 */
import { demoVenues } from "@duna/core/demo";
import { reportsDemoFacts } from "@duna/core/demo/reports";
import type { ApiActor } from "../../context";
import type {
  ReportsOverview,
  ReportsPeriodKey,
} from "../../contracts/reports";
import { redactMoney, moneyVisibilityFor } from "../../money-visibility";
import { getRepository } from "../../repository";
import { usesDemoData } from "../data-source";
import { coachedPersonIds, coachOnly } from "../people/shared";
import { composeReports, type ReportsAudience } from "./compose";
import { loadReportsFacts } from "./database";
import { reportPeriod } from "./period";

function holds(actor: ApiActor, scope: string): boolean {
  return actor.scopes.includes("*") || actor.scopes.includes(scope);
}

export async function loadReportsOverview(input: {
  readonly actor: ApiActor;
  readonly organizationId: string;
  readonly period: ReportsPeriodKey;
  readonly now: Date;
}): Promise<ReportsOverview> {
  const { actor, organizationId, now } = input;
  const organization =
    await getRepository().operator.organization(organizationId);
  const period = reportPeriod(input.period, now, organization.timezone);
  const money = moneyVisibilityFor(actor).amounts;
  const readsPeople = holds(actor, "members:read");
  const coach = readsPeople && coachOnly(actor);
  const demo = usesDemoData();

  const facts = demo
    ? {
        ...reportsDemoFacts(now),
        club: {
          members: organization.memberCount,
          courts: demoVenues.reduce(
            (total, venue) => total + venue.courtCount,
            0,
          ),
          paymentsReady: organization.stripeStatus === "connected",
          currency: "USD" as const,
        },
      }
    : await loadReportsFacts({
        organizationId,
        period,
        now,
        members: organization.memberCount,
        paymentsReady: organization.stripeStatus === "connected",
        includeMoney: money,
      });
  if (!money) delete (facts as { sales?: unknown }).sales;

  let people: ReportsAudience["people"] = readsPeople ? "club" : "none";
  if (coach) {
    const named = [
      ...facts.joined.map((row) => row.personId),
      ...facts.plays.map((row) => row.personId),
    ];
    // Demo: the demo coach leads every demo session.
    people = demo
      ? new Set(facts.plays.map((row) => row.personId))
      : await coachedPersonIds(organizationId, actor.personId, named);
  }

  return redactMoney(
    "reports",
    composeReports({ period, now, facts, audience: { money, people } }),
    actor,
  );
}
