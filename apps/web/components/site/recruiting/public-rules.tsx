"use client";

import {
  RulesExplorer,
  type RulesAnswer,
  type RulesQuestion,
} from "@duna/ui/tideline";
import { readPublicRulesAction } from "@/app/(next)/(site)/recruiting/actions";

/** The shared contact-dates explorer, asking without an account. */
export function PublicRules(props: {
  readonly question: RulesQuestion;
  readonly answer: RulesAnswer;
  readonly gradYears: readonly number[];
}) {
  return (
    <RulesExplorer
      {...props}
      ask={async (question) => {
        const answer = await readPublicRulesAction(question);
        if (!answer) throw new Error("No answer");
        return answer;
      }}
    />
  );
}
