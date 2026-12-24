"use client";

import type {
  RecruitingPlayerCard,
  RecruitingSearch,
  RecruitingSearchResults,
} from "@duna/api";
import { hqHref } from "@duna/core/hq-routes";
import {
  BEACH_POSITIONS,
  INDOOR_POSITIONS,
  RECRUITING_COUNTRIES,
  RECRUITING_STATES,
  recruitingPositionLabel,
  recruitingProgramLabel,
  type RecruitingProgram,
} from "@duna/core/recruiting";
import {
  Avatar,
  Button,
  Chip,
  type DataColumn,
  DataTable,
  EmptyResults,
  EmptyState,
  feetInches,
  type Filter,
  FilterBar,
  Icon,
  useDebouncedValue,
} from "@duna/ui/tideline";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useOptimistic, useState, useTransition } from "react";
import { ListManager } from "./list-manager";
import { MarkMenu } from "./mark-menu";
import { clubLine, playerLine, plural } from "./recruiting-model";

const heights = [66, 68, 70, 72, 74, 76, 78];
const all = "all";

const columns: DataColumn<RecruitingPlayerCard>[] = [
  {
    id: "player",
    header: "Player",
    cell: (player) => (
      <span className="recruit-who">
        <Avatar
          decorative
          name={player.person.displayName}
          src={player.person.avatarUrl}
        />
        <span className="recruit-who__text">
          <Link
            className="recruit-who__name"
            href={hqHref("recruitingPlayer", {
              personId: player.person.personId,
            })}
          >
            {player.person.displayName}
          </Link>
          <span className="recruit-soft recruit-who__wide">
            {player.positions.map(recruitingPositionLabel).join(", ") ||
              "Position not given"}
          </span>
          <span className="recruit-soft recruit-who__phone">
            {[player.gradYear, playerLine(player)].filter(Boolean).join(" · ")}
          </span>
          {player.interestedInYou || player.commitment ? (
            <span className="recruit-who__chips">
              {player.interestedInYou ? (
                <Chip tone="positive">Interested in you</Chip>
              ) : null}
              {player.commitment ? (
                <Chip>{`Committed: ${player.commitment.collegeName}`}</Chip>
              ) : null}
            </span>
          ) : null}
        </span>
      </span>
    ),
  },
  {
    id: "class",
    header: "Class",
    hideOnPhone: true,
    cell: (player) => figure(player.gradYear),
  },
  {
    id: "height",
    header: "Height",
    align: "end",
    hideOnPhone: true,
    cell: (player) => figure(player.heightMm && feetInches(player.heightMm)),
  },
  {
    id: "touch",
    header: "Touch",
    align: "end",
    hideOnPhone: true,
    cell: (player) =>
      figure(player.attackTouchMm && feetInches(player.attackTouchMm)),
  },
  {
    id: "gpa",
    header: "GPA",
    align: "end",
    hideOnPhone: true,
    cell: (player) => figure(player.gpa?.toFixed(1)),
  },
  {
    id: "club",
    header: "Club and home",
    hideOnPhone: true,
    cell: (player) => (
      <span className="recruit-soft">{clubLine(player) || "Not given"}</span>
    ),
  },
  {
    id: "ahead",
    header: "Ahead",
    hideOnPhone: true,
    cell: (player) => (
      <span className="recruit-soft recruit-ahead">
        {player.tournamentsAhead
          ? plural(player.tournamentsAhead, "tournament")
          : "None shared"}
        {player.hasFilm ? (
          <span className="recruit-ahead__film">
            <Icon name="film" size="chip" />
            Film
          </span>
        ) : null}
      </span>
    ),
  },
  {
    id: "mark",
    header: <span className="td-sr">Favorite</span>,
    align: "end",
    cell: (player) => <MarkMenu player={player} />,
  },
];

function figure(value: string | number | undefined) {
  return value ? (
    <b className="recruit-figure">{value}</b>
  ) : (
    <span className="recruit-soft">
      <span aria-hidden="true">–</span>
      <span className="td-sr">Not given</span>
    </span>
  );
}

/** Search, filters and lists. Every choice is in the address, so it can be shared. */
export function CollegePlayers({
  results,
  search,
  programs,
  classes,
}: {
  readonly results: RecruitingSearchResults;
  readonly search: Partial<RecruitingSearch>;
  readonly programs: readonly RecruitingProgram[];
  readonly classes: readonly number[];
}) {
  const router = useRouter();
  const path = usePathname();
  const current = useSearchParams().toString();
  const [pending, start] = useTransition();
  const [shown, show] = useOptimistic(current);
  const params = new URLSearchParams(shown);
  const [text, setText] = useState(search.q ?? "");
  const query = useDebouncedValue(text, 300);

  const go = (change: (next: URLSearchParams) => void) => {
    const next = new URLSearchParams(shown);
    change(next);
    next.delete("page");
    start(() => {
      show(next.toString());
      router.replace(next.size ? `${path}?${next}` : path, { scroll: false });
    });
  };
  const set = (name: string, value: string | null) =>
    go((next) => {
      if (value) next.set(name, value);
      else next.delete(name);
    });
  const many = (name: string) =>
    (params.get(name) ?? "").split(",").filter(Boolean);
  const clear = () => {
    setText("");
    go((next) => {
      for (const key of [...next.keys()]) if (key !== "show") next.delete(key);
    });
  };

  useEffect(() => {
    if (query.trim() === (new URLSearchParams(current).get("q") ?? "")) return;
    set("q", query.trim() || null);
    // Only what is typed starts a search; the address follows it.
  }, [query]);

  const program = params.get("program");
  const positions = [
    ...(program === "womens-beach" ||
    !programs.some((p) => p !== "womens-beach")
      ? []
      : INDOOR_POSITIONS),
    ...((program && program !== "womens-beach") ||
    !programs.includes("womens-beach")
      ? []
      : BEACH_POSITIONS),
  ];
  const countries = many("country");
  const one = (
    id: string,
    label: string,
    options: readonly { readonly value: string; readonly label: string }[],
    anyLabel: string,
  ): Filter => ({
    kind: "select",
    id,
    label,
    options,
    anyLabel,
    value: params.get(id),
    onValueChange: (value) => set(id, value),
  });
  const several = (
    id: string,
    label: string,
    options: readonly { readonly value: string; readonly label: string }[],
  ): Filter => ({
    kind: "multi",
    id,
    label,
    options,
    value: many(id),
    onValueChange: (value) => set(id, value.join(",")),
  });
  const toggle = (id: string, label: string): Filter => ({
    kind: "toggle",
    id,
    label,
    value: params.get(id) === "1",
    onValueChange: (on) => set(id, on ? "1" : null),
  });
  const filters: Filter[] = [
    ...(programs.length > 1
      ? [
          one(
            "program",
            "Program",
            programs.map((value) => ({
              value,
              label: recruitingProgramLabel(value),
            })),
            "Every program",
          ),
        ]
      : []),
    several(
      "class",
      "Class",
      classes.map((year) => ({ value: String(year), label: String(year) })),
    ),
    several(
      "position",
      "Position",
      positions.map(({ value, label }) => ({ value, label })),
    ),
    several("country", "Home country", RECRUITING_COUNTRIES),
    // States are the United States' own.
    ...(!countries.length || countries.includes("US")
      ? [several("state", "State", RECRUITING_STATES)]
      : []),
    one(
      "height",
      "Height",
      heights.map((inches) => ({
        value: String(Math.round(inches * 25.4)),
        label: `${Math.floor(inches / 12)}'${inches % 12}" or taller`,
      })),
      "Any height",
    ),
    one(
      "gpa",
      "Grades",
      ["2.5", "3.0", "3.5", "3.8"].map((value) => ({
        value,
        label: `${value} GPA or higher`,
      })),
      "Any grades",
    ),
    toggle("likes", "Interested in us"),
    toggle("uncommitted", "Not committed"),
    toggle("film", "Has film"),
    ...(params.get("event")
      ? [
          {
            kind: "toggle" as const,
            id: "event",
            label: "In the tournament you chose",
            value: true,
            onValueChange: () => set("event", null),
          },
        ]
      : []),
    {
      kind: "select",
      id: "sort",
      label: "Order",
      always: true,
      options: [
        { value: "recent", label: "Newest first" },
        { value: "class", label: "Oldest class first" },
        { value: "height", label: "Tallest first" },
        { value: "name", label: "By name" },
      ],
      value: params.get("sort") ?? "recent",
      onValueChange: (value) => set("sort", value === "recent" ? null : value),
    },
  ];
  const showing = params.get("show") ?? all;
  const filtered = [...params.keys()].some(
    (key) => key !== "show" && key !== "sort",
  );
  const list = results.lists.find((item) => item.id === showing);
  const pages = Math.ceil(results.total / results.pageSize);
  const page = search.page ?? 0;
  const turn = (to: number) => {
    const next = new URLSearchParams(shown);
    if (to) next.set("page", String(to));
    else next.delete("page");
    start(() => {
      show(next.toString());
      router.push(`${path}?${next}`);
    });
  };

  return (
    <div className="recruit-find">
      <FilterBar
        actions={
          <ListManager
            list={list}
            onDeleted={() => set("show", null)}
            onSaved={(id) => set("show", id)}
          />
        }
        filters={filters}
        label="Find players"
        onClear={clear}
        result={pending ? "Looking…" : plural(results.total, "player")}
        search={{
          label: "Search players, clubs and teams",
          placeholder: "Player, club or team",
          value: text,
          onValueChange: setText,
          status: pending && text.trim() ? "loading" : "idle",
        }}
        views={{
          label: "Lists",
          value: showing,
          onValueChange: (id) => set("show", id === all ? null : id),
          options: [
            { value: all, label: "Every player" },
            { value: "favorites", label: "Favorites" },
            ...results.lists.map((item) => ({
              value: item.id,
              label: item.name,
              count: item.players,
            })),
          ],
        }}
      />
      <div data-pending={pending || undefined} className="recruit-results">
        {results.players.length ? (
          <DataTable
            className="recruit-table"
            columns={columns}
            label="Players"
            rowId={(player) => player.person.personId}
            rows={results.players}
          />
        ) : filtered ? (
          <EmptyResults clearLabel="Clear filters" onClear={clear} />
        ) : (
          <EmptyState
            description={
              showing === all
                ? "Players put their own pages up, with a parent or guardian if they are under 18. New ones show here first."
                : "Mark a player as a favorite, or open one and add them to this list."
            }
            icon="users"
            title={
              showing === all
                ? "No players for your programs yet"
                : "Nobody here yet"
            }
          />
        )}
      </div>
      {pages > 1 ? (
        <nav aria-label="Pages" className="recruit-pages">
          <Button
            disabled={page === 0}
            onClick={() => turn(page - 1)}
            size="sm"
            variant="secondary"
          >
            Back
          </Button>
          <span className="recruit-soft">{`Page ${page + 1} of ${pages}`}</span>
          <Button
            disabled={page + 1 >= pages}
            onClick={() => turn(page + 1)}
            size="sm"
            variant="secondary"
          >
            Next
          </Button>
        </nav>
      ) : null}
    </div>
  );
}
