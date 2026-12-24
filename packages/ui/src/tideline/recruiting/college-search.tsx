"use client";

import {
  affiliationLabel,
  countryName,
  recruitingProgramLabel,
  type GoverningBody,
  type NcaaDivision,
  type RecruitingProgram,
} from "@duna/core/recruiting";
import type { ReactNode } from "react";
import { Icon } from "../base/icons";
import { useAsyncSearch } from "../interactions/interactions";
import { SearchField } from "../search/search-field";
import { CollegeMark } from "./college-mark";

export interface CollegeOption {
  readonly id: string;
  readonly name: string;
  readonly city?: string;
  readonly state?: string;
  readonly country: string;
  readonly programs: readonly {
    readonly program: RecruitingProgram;
    readonly body?: GoverningBody;
    readonly division?: NcaaDivision;
  }[];
}

/** "Tempe, AZ", or "Toronto, Ontario, Canada". */
export function collegePlace(
  college: Pick<CollegeOption, "city" | "state" | "country">,
): string {
  return [
    college.city,
    college.state,
    college.country === "US" ? undefined : countryName(college.country),
  ]
    .filter(Boolean)
    .join(", ");
}

/** "NCAA Division I · Women's volleyball, Beach volleyball". */
export function collegeLine(college: CollegeOption): string {
  const levels = [
    ...new Set(
      college.programs.flatMap(
        (row) => affiliationLabel(row.body, row.division) ?? [],
      ),
    ),
  ];
  return [
    collegePlace(college),
    levels.join(", "),
    college.programs
      .map((row) => recruitingProgramLabel(row.program))
      .join(", "),
  ]
    .filter(Boolean)
    .join(" · ");
}

export interface CollegeSearchProps<T extends CollegeOption = CollegeOption> {
  label: string;
  placeholder?: string;
  search: (query: string, signal: AbortSignal) => Promise<readonly T[]>;
  onPick: (college: T) => void;
  /** Already chosen: they show a check and can't be picked again. */
  picked?: ReadonlySet<string>;
  /** What the button at the end of a row says. */
  action?: ReactNode;
}

/** Finds a college by name, city or initials, and picks it. */
export function CollegeSearch<T extends CollegeOption>({
  label,
  placeholder = "Search by college or city",
  search,
  onPick,
  picked,
  action = "Add",
}: CollegeSearchProps<T>) {
  const found = useAsyncSearch<T>({
    search: async (query, signal) => [...(await search(query, signal))],
    getKey: (college) => college.id,
    minLength: 2,
  });
  return (
    <SearchField
      className="td-college-search"
      label={label}
      messages={{
        empty: (query) =>
          `No college with volleyball matches “${query}”. Try its full name.`,
      }}
      onRetry={found.submit}
      onSubmit={found.submit}
      onValueChange={found.setQuery}
      placeholder={placeholder}
      resultCount={found.results.length}
      stale={found.stale}
      status={found.status}
      value={found.query}
    >
      {found.results.length ? (
        <ul className="td-college-search__list">
          {found.results.map((college) => {
            const chosen = picked?.has(college.id) ?? false;
            return (
              <li key={college.id}>
                <button
                  className="td-college-search__row"
                  disabled={chosen}
                  onClick={() => {
                    onPick(college);
                    found.setQuery("");
                  }}
                  type="button"
                >
                  <CollegeMark id={college.id} name={college.name} />
                  <span className="td-college-search__text">
                    <span className="td-college-search__name">
                      {college.name}
                    </span>
                    <span className="td-college-search__meta">
                      {collegeLine(college)}
                    </span>
                  </span>
                  <span className="td-college-search__act">
                    {chosen ? <Icon name="check" size="sm" /> : null}
                    {chosen ? "Added" : action}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </SearchField>
  );
}
