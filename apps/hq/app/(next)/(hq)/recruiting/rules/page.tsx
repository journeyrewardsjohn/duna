import type { Metadata } from "next";
import { getServerCaller } from "@/lib/api";
import { settle } from "@/components/people/people-data";
import { PeopleBlockState } from "@/components/people/people-screen";
import { recruitingClasses } from "@/components/recruiting/recruiting-model";
import { RecruitingScreen } from "@/components/recruiting/recruiting-screen";
import { RulesPanel } from "@/components/recruiting/rules-panel";

export const metadata: Metadata = { title: "Contact dates" };

/** What a college may do with a class today, and the season's calendar. */
export default async function RecruitingRulesPage() {
  return (
    <RecruitingScreen
      askStarters={[
        "Explain the beach calendar for this season",
        "What changes on June 15 after sophomore year?",
        "Do Division III coaches have contact dates?",
      ]}
      description={() =>
        "When a college may write, call, watch and visit, checked twice a week"
      }
      tab="rules"
      title={() => "Contact dates"}
    >
      {async (account) => {
        const classes = recruitingClasses(new Date());
        const own = account.college?.programs.find(
          (row) => row.body && account.programs.includes(row.program),
        );
        const question = {
          program: own?.program ?? ("womens-indoor" as const),
          body: own?.body ?? ("ncaa" as const),
          division: own ? own.division : ("I" as const),
          gradYear: classes[1]!,
        };
        const caller = await getServerCaller();
        const answer = await settle(
          () => caller.public.recruiting.rules(question),
          "recruiting-rules",
        );
        return answer.state === "ok" ? (
          <section aria-label="Contact dates" className="recruit-card">
            <RulesPanel
              answer={answer.data}
              gradYears={classes}
              question={question}
            />
          </section>
        ) : (
          <PeopleBlockState
            loaded={answer}
            organization={account.organization.name}
            what="contact dates"
          />
        );
      }}
    </RecruitingScreen>
  );
}
