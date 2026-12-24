/**
 * The rules in force. A rulebook approved in Duna Admin replaces the one
 * that ships with the code; a stored one that no longer reads as a rulebook
 * is ignored and reported, never half used.
 */
import {
  type GoverningBody,
  mayNameInterest,
  type NcaaDivision,
  nextPeriodChange,
  openingDate,
  periodOn,
  RECRUITING_PROGRAMS,
  type RecruitingProgram,
  type RecruitingRulebook,
  recruitingStatus,
  rulebookKey,
  schoolYearOf,
  seasonAfter,
  seasonOn,
  STARTING_RULEBOOKS,
} from "@duna/core";
import {
  getDatabase,
  recruitingRulebooks,
  recruitingRuleChecks,
} from "@duna/db";
import { report } from "@duna/observability";
import { desc, eq, inArray } from "drizzle-orm";
import {
  type RecruitingCollege,
  type RecruitingRulesView,
  recruitingRulebookSchema,
} from "../../contracts/recruiting";
import { usesDemoData } from "../data-source";

/** Every season Duna holds for each key, first season first. */
export type Rulebooks = ReadonlyMap<string, readonly RecruitingRulebook[]>;

/** A check older than this is overdue; the job runs twice a week. */
export const RULE_CHECK_OVERDUE_DAYS = 10;

const starting: Rulebooks = new Map(
  STARTING_RULEBOOKS.map((item) => [item.key, [item]]),
);

export function parseRulebook(value: unknown): RecruitingRulebook | undefined {
  const parsed = recruitingRulebookSchema.safeParse(value);
  return parsed.success ? (parsed.data as RecruitingRulebook) : undefined;
}

export async function loadRulebooks(): Promise<Rulebooks> {
  if (usesDemoData()) return starting;
  const rows = await getDatabase()
    .select({
      key: recruitingRulebooks.key,
      content: recruitingRulebooks.content,
    })
    .from(recruitingRulebooks)
    .where(eq(recruitingRulebooks.status, "in-force"));
  const books = new Map(starting);
  for (const row of rows) {
    const book = parseRulebook(row.content);
    if (book) {
      // A stored season replaces the same season and leaves the others alone.
      books.set(
        row.key,
        [
          ...(books.get(row.key) ?? []).filter(
            (item) => item.seasonStart !== book.seasonStart,
          ),
          book,
        ].sort((a, b) => a.seasonStart.localeCompare(b.seasonStart)),
      );
    } else {
      report(
        new Error(`The stored recruiting rulebook ${row.key} can't be read.`),
      );
    }
  }
  return books;
}

/** One program's rules at one school on a day; undefined when nobody knows. */
export function rulebookFor(
  books: Rulebooks,
  college: RecruitingCollege | undefined,
  program: RecruitingProgram,
  on: Date | string,
): RecruitingRulebook | undefined {
  const row = college?.programs.find((item) => item.program === program);
  return row?.body
    ? seasonOn(
        books.get(
          rulebookKey({
            body: row.body,
            ...(row.division ? { division: row.division } : {}),
            program,
          }),
        ),
        on,
      )
    : undefined;
}

/**
 * Whether a college may be named to this player today: one of the programs
 * they share must be allowed to message the player's class. Unknown is no.
 */
export function mayName(
  books: Rulebooks,
  college: RecruitingCollege | undefined,
  programs: readonly RecruitingProgram[],
  gradYear: number | undefined,
  on: Date,
): { readonly named: boolean; readonly opensOn?: string } {
  const opens: string[] = [];
  for (const program of programs) {
    const rulebook = rulebookFor(books, college, program, on);
    if (mayNameInterest({ rulebook, gradYear, on })) return { named: true };
    const rule = rulebook?.rules.find((item) => item.action === "messages");
    const date = rule && gradYear && openingDate(rule.opens, gradYear);
    if (date) opens.push(date);
  }
  const first = opens.sort()[0];
  return { named: false, ...(first ? { opensOn: first } : {}) };
}

export interface RuleFreshness {
  readonly checkedAt?: string;
  readonly changePending: boolean;
  readonly overdue: boolean;
  readonly last?: typeof recruitingRuleChecks.$inferSelect;
}

/** When the rules were last found unchanged, and whether a change waits. */
export async function loadFreshness(
  keys: readonly string[],
  books: Rulebooks,
  now: Date,
): Promise<Map<string, RuleFreshness>> {
  const connected = !usesDemoData() && keys.length > 0;
  const [checks, waiting] = connected
    ? await Promise.all([
        getDatabase()
          .select()
          .from(recruitingRuleChecks)
          .where(inArray(recruitingRuleChecks.key, [...keys]))
          .orderBy(desc(recruitingRuleChecks.checkedAt))
          .limit(keys.length * 12),
        getDatabase()
          .select({ key: recruitingRulebooks.key })
          .from(recruitingRulebooks)
          .where(eq(recruitingRulebooks.status, "proposed")),
      ])
    : [[], []];
  const pending = new Set(waiting.map((row) => row.key));
  return new Map(
    keys.map((key) => {
      const last = checks.find((row) => row.key === key);
      const worked = checks.find(
        (row) => row.key === key && row.result !== "failed",
      );
      const read = books
        .get(key)
        ?.map((book) => book.checkedOn)
        .sort()
        .at(-1);
      const checkedAt = [
        worked?.checkedAt.toISOString(),
        read ? `${read}T00:00:00.000Z` : undefined,
      ]
        .filter((value): value is string => Boolean(value))
        .sort()
        .at(-1);
      const age = checkedAt ? now.getTime() - Date.parse(checkedAt) : Infinity;
      return [
        key,
        {
          ...(checkedAt ? { checkedAt } : {}),
          changePending: pending.has(key),
          overdue: age > RULE_CHECK_OVERDUE_DAYS * 86_400_000,
          ...(last ? { last } : {}),
        },
      ];
    }),
  );
}

export async function rulesView(input: {
  readonly program: RecruitingProgram;
  readonly body: GoverningBody;
  readonly division?: NcaaDivision;
  readonly gradYear?: number;
  readonly on?: string;
  readonly now: Date;
}): Promise<RecruitingRulesView> {
  const on = input.on ?? input.now.toISOString().slice(0, 10);
  const key = rulebookKey(input);
  const books = await loadRulebooks();
  const rulebook = seasonOn(books.get(key), on);
  const upcoming = rulebook && seasonAfter(books.get(key), rulebook);
  const fresh = (await loadFreshness([key], books, input.now)).get(key)!;
  const period = rulebook && periodOn(rulebook, on);
  const next = rulebook && nextPeriodChange(rulebook, on, upcoming);
  return {
    ...(rulebook ? { rulebook } : {}),
    ...(upcoming ? { upcoming } : {}),
    on,
    ...(input.gradYear
      ? {
          gradYear: input.gradYear,
          schoolYear: schoolYearOf(input.gradYear, new Date(`${on}T00:00:00Z`)),
        }
      : {}),
    actions: recruitingStatus({ rulebook, gradYear: input.gradYear, on }),
    ...(period ? { period } : {}),
    ...(next ? { next } : {}),
    ...(fresh.checkedAt ? { checkedAt: fresh.checkedAt } : {}),
    changePending: fresh.changePending,
    overdue: Boolean(rulebook) && fresh.overdue,
  };
}

/** "NCAA Division I · Women's volleyball" for a rulebook's key. */
export function rulebookLabel(book: RecruitingRulebook): string {
  const program = RECRUITING_PROGRAMS.find(
    (item) => item.value === book.program,
  )?.label;
  const body =
    book.body === "other"
      ? "Other"
      : `${book.body.toUpperCase()}${book.division ? ` Division ${book.division}` : ""}`;
  return `${body}, ${program?.toLowerCase()}`;
}
