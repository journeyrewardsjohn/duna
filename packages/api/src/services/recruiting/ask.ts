/** Ask Duna's answer about recruiting rules: the engine's, never a guess. */
import {
  type GoverningBody,
  type NcaaDivision,
  RECRUITING_ACTIONS,
  type RecruitingProgram,
} from "@duna/core";
import { searchColleges } from "./colleges";
import { rulesView } from "./rulebooks";

export async function askRecruitingRules(
  question: {
    readonly college: string | null;
    readonly program: RecruitingProgram;
    readonly body: GoverningBody | null;
    readonly division: NcaaDivision | null;
    readonly graduationYear: number | null;
    readonly on: string | null;
  },
  now: Date,
) {
  const found = question.college
    ? (await searchColleges({ q: question.college, limit: 1 })).colleges[0]
    : undefined;
  const program = found?.programs.find(
    (item) => item.program === question.program,
  );
  const body = program?.body ?? question.body;
  if (!body) {
    return {
      known: false,
      ...(found ? { college: found.name } : {}),
      say: "Duna doesn't know which association this program plays in. Ask for it, or for the college's name.",
    };
  }
  const division = program ? program.division : question.division;
  const view = await rulesView({
    program: question.program,
    body,
    ...(division ? { division } : {}),
    ...(question.graduationYear ? { gradYear: question.graduationYear } : {}),
    ...(question.on ? { on: question.on } : {}),
    now,
  });
  return {
    known: Boolean(view.rulebook),
    ...(found
      ? { college: { name: found.name, standing: program?.standing } }
      : {}),
    association: { body, ...(division ? { division } : {}) },
    on: view.on,
    schoolYear: view.schoolYear,
    actions: view.actions.map((item) => ({
      ...item,
      label: RECRUITING_ACTIONS.find((action) => action.value === item.action)
        ?.label,
    })),
    period: view.period,
    next: view.next,
    calendar: view.rulebook?.calendar,
    notes: view.rulebook?.notes,
    sources: view.rulebook?.sources,
    lastChecked: view.checkedAt,
    changePending: view.changePending,
    say: "Give the dates and name the source with its link. `unknown` and `check` mean nobody at Duna can confirm it: say so. End by saying a college's compliance office has the last word.",
  };
}
