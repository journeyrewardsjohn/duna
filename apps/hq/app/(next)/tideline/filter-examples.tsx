"use client";

import {
  Avatar,
  Button,
  Chip,
  DateTimePicker,
  EmptyState,
  Field,
  FilterBar,
  type Filter,
  ListRow,
  RowList,
  useDebouncedValue,
} from "@duna/ui/tideline";
import { useState } from "react";

/** Sample people. No real player, school or rating. */
const people = [
  ["Mara Lewis", "Setter", "2027", "United States", true, "offered"],
  ["Alex Chen", "Libero", "2028", "Canada", true, "watching"],
  ["Jordan Cruz", "Outside", "2027", "Brazil", false, "watching"],
  ["Noor Haddad", "Middle", "2029", "France", true, "all"],
  ["Sam Rivera", "Opposite", "2028", "United States", false, "offered"],
  ["Ines Costa", "Setter", "2030", "Portugal", true, "all"],
] as const;

const countries = [
  "Australia",
  "Brazil",
  "Canada",
  "France",
  "Germany",
  "Italy",
  "Japan",
  "Poland",
  "Portugal",
  "United States",
];

export function FilterBarExample() {
  const [view, setView] = useState("all");
  const [query, setQuery] = useState("");
  const [position, setPosition] = useState<string | null>(null);
  const [sort, setSort] = useState<string | null>("Name");
  const [grad, setGrad] = useState<string[]>(["2027", "2028"]);
  const [country, setCountry] = useState<string[]>([]);
  const [film, setFilm] = useState(false);
  const settled = useDebouncedValue(query, 250);

  const filters: Filter[] = [
    {
      kind: "select",
      id: "position",
      label: "Position",
      options: ["Setter", "Libero", "Outside", "Middle", "Opposite"],
      value: position,
      onValueChange: setPosition,
    },
    {
      kind: "multi",
      id: "grad",
      label: "Class",
      options: ["2027", "2028", "2029", "2030"],
      value: grad,
      onValueChange: setGrad,
    },
    {
      kind: "multi",
      id: "country",
      label: "Country",
      options: countries,
      value: country,
      onValueChange: setCountry,
    },
    {
      kind: "toggle",
      id: "film",
      label: "Has film",
      value: film,
      onValueChange: setFilm,
    },
    {
      kind: "select",
      id: "sort",
      label: "Sort",
      options: ["Name", "Class"],
      value: sort,
      onValueChange: setSort,
      always: true,
    },
  ];

  const inView = (list: string) =>
    people.filter((person) => list === "all" || person[5] === list);
  const shown = inView(view)
    .filter(
      ([name, role, year, home, hasFilm]) =>
        name.toLowerCase().includes(settled.trim().toLowerCase()) &&
        (!position || role === position) &&
        (grad.length === 0 || grad.includes(year)) &&
        (country.length === 0 || country.includes(home)) &&
        (!film || hasFilm),
    )
    .toSorted((a, b) =>
      sort === "Class" ? a[2].localeCompare(b[2]) : a[0].localeCompare(b[0]),
    );

  return (
    <div style={{ display: "grid", gap: "var(--td-space-4)" }}>
      <FilterBar
        actions={
          <Button size="sm" variant="secondary">
            Export
          </Button>
        }
        filters={filters}
        label="Filter sample players"
        result={`${shown.length} ${shown.length === 1 ? "player" : "players"}`}
        search={{
          label: "Search players",
          placeholder: "Search players",
          value: query,
          onValueChange: setQuery,
          status: query === settled ? "idle" : "loading",
        }}
        views={{
          label: "Lists",
          value: view,
          onValueChange: setView,
          options: [
            { value: "all", label: "All players", count: people.length },
            {
              value: "watching",
              label: "Watching",
              count: inView("watching").length,
            },
            {
              value: "offered",
              label: "Offered",
              count: inView("offered").length,
            },
          ],
        }}
      />
      {shown.length === 0 ? (
        <EmptyState
          description="Turn off a filter or search for another name."
          icon="search"
          title="No players match"
        />
      ) : (
        <RowList label="Sample players">
          {shown.map(([name, role, year, home, hasFilm]) => (
            <ListRow
              key={name}
              leading={<Avatar decorative name={name} />}
              meta={`${role} · ${year} · ${home}`}
              title={name}
              trailing={hasFilm ? <Chip kind="taxonomy">Film</Chip> : null}
            />
          ))}
        </RowList>
      )}
    </div>
  );
}

export function DateTimePickerExample() {
  const [start, setStart] = useState<string | null>("2027-01-02T09:00");
  const [end, setEnd] = useState<string | null>(null);
  return (
    <div style={{ display: "grid", gap: "var(--td-space-5)", maxWidth: 380 }}>
      <Field label="Clinic starts">
        <DateTimePicker
          onValueChange={setStart}
          required
          timeZoneLabel="Honolulu time"
          value={start}
        />
      </Field>
      <Field
        hint="Type any minute, or pick from the list."
        label="Registration closes"
        optional
      >
        <DateTimePicker onValueChange={setEnd} stepMinutes={15} value={end} />
      </Field>
      <p className="td-muted" data-testid="datetime-value">
        {start ?? "No start"} / {end ?? "No end"}
      </p>
    </div>
  );
}
