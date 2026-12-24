"use client";

import {
  RECRUITING_POSITIONS,
  RECRUITING_PROGRAMS,
  RECRUITING_STATES,
} from "@duna/core/recruiting";
import { Button, Field, Select } from "@duna/ui/tideline";
import { useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";

const any = "any";

/** Filters kept in the address, so a list can be sent to someone. */
export function PlayerFilters({
  gradYears,
  gradYear,
  program,
  position,
  state,
}: {
  readonly gradYears: readonly number[];
  readonly gradYear?: number;
  readonly program?: string;
  readonly position?: string;
  readonly state?: string;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const set = (name: string, value: string | null) => {
    const next = new URLSearchParams(params);
    next.delete("page");
    if (!value || value === any) next.delete(name);
    else next.set(name, value);
    const text = next.toString();
    start(() =>
      router.replace(`/recruiting/players${text ? `?${text}` : ""}`, {
        scroll: false,
      }),
    );
  };
  const filters = [
    {
      name: "class",
      label: "Class",
      value: gradYear ? String(gradYear) : any,
      options: [
        { value: any, label: "Any class" },
        ...gradYears.map((year) => ({
          value: String(year),
          label: `Class of ${year}`,
        })),
      ],
    },
    {
      name: "program",
      label: "Program",
      value: program ?? any,
      options: [
        { value: any, label: "Any program" },
        ...pick(RECRUITING_PROGRAMS),
      ],
    },
    {
      name: "position",
      label: "Position",
      value: position ?? any,
      options: [
        { value: any, label: "Any position" },
        ...pick(RECRUITING_POSITIONS),
      ],
    },
    {
      name: "state",
      label: "State",
      value: state ?? any,
      options: [{ value: any, label: "Any state" }, ...RECRUITING_STATES],
    },
  ];
  return (
    <form
      aria-busy={pending || undefined}
      aria-label="Filter players"
      className="site-recruit-filters"
      onSubmit={(event) => event.preventDefault()}
    >
      {filters.map((filter) => (
        <Field confirm={false} key={filter.name} label={filter.label}>
          <Select
            onValueChange={(value) => set(filter.name, value)}
            options={filter.options}
            value={filter.value}
          />
        </Field>
      ))}
      {gradYear || program || position || state ? (
        <Button
          onClick={() =>
            start(() =>
              router.replace("/recruiting/players", { scroll: false }),
            )
          }
          variant="ghost"
        >
          Clear
        </Button>
      ) : null}
    </form>
  );
}

function pick(
  list: readonly { readonly value: string; readonly label: string }[],
) {
  return list.map(({ value, label }) => ({ value, label }));
}
