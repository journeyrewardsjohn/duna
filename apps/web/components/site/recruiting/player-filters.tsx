"use client";

import {
  RECRUITING_COUNTRIES,
  RECRUITING_POSITIONS,
  RECRUITING_PROGRAMS,
  RECRUITING_STATES,
} from "@duna/core/recruiting";
import { FilterBar } from "@duna/ui/tideline";
import { useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";

/** Filters kept in the address, so a list can be sent to someone. */
export function PlayerFilters({
  gradYears,
  gradYear,
  program,
  position,
  country,
  state,
  total,
}: {
  readonly gradYears: readonly number[];
  readonly gradYear?: number;
  readonly program?: string;
  readonly position?: string;
  readonly country?: string;
  readonly state?: string;
  /** How many players the filters leave. */
  readonly total?: number;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const set = (name: string, value: string | null) => {
    const next = new URLSearchParams(params);
    next.delete("page");
    if (value) next.set(name, value);
    else next.delete(name);
    // A state belongs to its country.
    if (name === "country" && value !== "US") next.delete("state");
    const text = next.toString();
    start(() =>
      router.replace(`/recruiting/players${text ? `?${text}` : ""}`, {
        scroll: false,
      }),
    );
  };
  const filter = (
    id: string,
    label: string,
    anyLabel: string,
    value: string | undefined,
    options: readonly { readonly value: string; readonly label: string }[],
  ) => ({
    kind: "select" as const,
    id,
    label,
    anyLabel,
    options,
    value: value ?? null,
    onValueChange: (next: string | null) => set(id, next),
  });
  return (
    <FilterBar
      filters={[
        filter(
          "class",
          "Class",
          "Any class",
          gradYear ? String(gradYear) : undefined,
          gradYears.map((year) => ({
            value: String(year),
            label: `Class of ${year}`,
          })),
        ),
        filter(
          "program",
          "Program",
          "Any program",
          program,
          pick(RECRUITING_PROGRAMS),
        ),
        filter(
          "position",
          "Position",
          "Any position",
          position,
          pick(RECRUITING_POSITIONS),
        ),
        filter(
          "country",
          "Home country",
          "Any country",
          country,
          RECRUITING_COUNTRIES,
        ),
        ...(!country || country === "US"
          ? [filter("state", "State", "Any state", state, RECRUITING_STATES)]
          : []),
      ]}
      label="Filter players"
      onClear={() =>
        start(() => router.replace("/recruiting/players", { scroll: false }))
      }
      result={
        pending
          ? "Looking…"
          : total === undefined
            ? undefined
            : `${total} ${total === 1 ? "player" : "players"}`
      }
    />
  );
}

function pick(
  list: readonly { readonly value: string; readonly label: string }[],
) {
  return list.map(({ value, label }) => ({ value, label }));
}
