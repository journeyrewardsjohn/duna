"use client";

import {
  RulesExplorer,
  type RulesAnswer,
  type RulesQuestion,
} from "@duna/ui/tideline";
import { readRulesAction } from "@/app/(next)/(hq)/recruiting/actions";
import { unwrap } from "../people/people-result";

/** Contact dates in HQ: the shared explorer, asking through the server. */
export function RulesPanel(props: {
  readonly question: RulesQuestion;
  readonly answer: RulesAnswer;
  readonly gradYears: readonly number[];
}) {
  return (
    <RulesExplorer
      {...props}
      ask={async (question) => unwrap(await readRulesAction(question))}
    />
  );
}
