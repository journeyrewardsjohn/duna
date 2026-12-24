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
  RECRUITING_STATES,
  recruitingProgramLabel,
  type RecruitingProgram,
} from "@duna/core/recruiting";
import {
  Avatar,
  Button,
  Chip,
  EmptyResults,
  EmptyState,
  FilterChip,
  Icon,
  Input,
  RowList,
  Select,
  useDebouncedValue,
} from "@duna/ui/tideline";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useOptimistic, useState, useTransition } from "react";
import { PageSection } from "../shell/page-header";
import { ListManager } from "./list-manager";
import { MarkMenu } from "./mark-menu";
import { clubLine, playerLine, plural } from "./recruiting-model";

const heights = [66, 68, 70, 72, 74, 76, 78];
const all = "all";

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
  const [more, setMore] = useState(
    Boolean(search.states?.length || search.minHeightMm || search.minGpa),
  );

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
  const has = (name: string, value: string) =>
    (params.get(name) ?? "").split(",").includes(value);
  const toggle = (name: string, value: string, on: boolean) => {
    const values = (params.get(name) ?? "")
      .split(",")
      .filter((item) => item && item !== value);
    set(name, (on ? [...values, value] : values).join(","));
  };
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
      <nav aria-label="Lists" className="recruit-lists">
        {[
          { id: all, name: "Every player" },
          { id: "favorites", name: "Favorites" },
          ...results.lists,
        ].map((item) => (
          <FilterChip
            key={item.id}
            onPressedChange={() =>
              set("show", item.id === all ? null : item.id)
            }
            pressed={showing === item.id}
          >
            {item.name}
            {"players" in item ? (
              <span className="recruit-count">{item.players}</span>
            ) : null}
          </FilterChip>
        ))}
        <ListManager
          list={list}
          onDeleted={() => set("show", null)}
          onSaved={(id) => set("show", id)}
        />
      </nav>

      <div className="recruit-filters recruit-filters--find">
        <Input
          aria-label="Search players, clubs and teams"
          clearable
          clearLabel="Clear search"
          icon={<Icon name="search" />}
          onValueChange={setText}
          placeholder="Player, club or team"
          value={text}
        />
        {programs.length > 1 ? (
          <Select
            aria-label="Program"
            onValueChange={(value) =>
              set("program", value === all ? null : value)
            }
            options={[
              { value: all, label: "Every program" },
              ...programs.map((value) => ({
                value,
                label: recruitingProgramLabel(value),
              })),
            ]}
            value={program ?? all}
          />
        ) : null}
        <Select
          aria-label="Sort"
          onValueChange={(value) =>
            set("sort", value === "recent" ? null : value)
          }
          options={[
            { value: "recent", label: "Newest first" },
            { value: "class", label: "Oldest class first" },
            { value: "height", label: "Tallest first" },
            { value: "name", label: "By name" },
          ]}
          value={params.get("sort") ?? "recent"}
        />
      </div>

      <div aria-label="Filters" className="recruit-chips" role="group">
        {classes.map((year) => (
          <FilterChip
            key={year}
            onPressedChange={(on) => toggle("class", String(year), on)}
            pressed={has("class", String(year))}
          >
            {String(year)}
          </FilterChip>
        ))}
        <span aria-hidden="true" className="recruit-chips__gap" />
        {positions.map((item) => (
          <FilterChip
            key={item.value}
            onPressedChange={(on) => toggle("position", item.value, on)}
            pressed={has("position", item.value)}
          >
            {item.label}
          </FilterChip>
        ))}
      </div>
      <div aria-label="More filters" className="recruit-chips" role="group">
        {params.get("event") ? (
          <FilterChip onPressedChange={() => set("event", null)} pressed>
            In the tournament you chose
          </FilterChip>
        ) : null}
        <FilterChip
          onPressedChange={(on) => set("likes", on ? "1" : null)}
          pressed={params.get("likes") === "1"}
        >
          Interested in us
        </FilterChip>
        <FilterChip
          onPressedChange={(on) => set("uncommitted", on ? "1" : null)}
          pressed={params.get("uncommitted") === "1"}
        >
          Not committed
        </FilterChip>
        <FilterChip
          onPressedChange={(on) => set("film", on ? "1" : null)}
          pressed={params.get("film") === "1"}
        >
          Has film
        </FilterChip>
        <Button
          aria-expanded={more}
          icon={<Icon name="filter" />}
          onClick={() => setMore((open) => !open)}
          size="sm"
          variant="ghost"
        >
          {more ? "Fewer filters" : "State, height, grades"}
        </Button>
      </div>
      {more ? (
        <div className="recruit-filters recruit-filters--more">
          <Select
            aria-label="State"
            onValueChange={(value) =>
              set("state", value === all ? null : value)
            }
            options={[{ value: all, label: "Any state" }, ...RECRUITING_STATES]}
            value={params.get("state") ?? all}
          />
          <Select
            aria-label="Height"
            onValueChange={(value) =>
              set("height", value === all ? null : value)
            }
            options={[
              { value: all, label: "Any height" },
              ...heights.map((inches) => ({
                value: String(Math.round(inches * 25.4)),
                label: `${Math.floor(inches / 12)}'${inches % 12}" or taller`,
              })),
            ]}
            value={params.get("height") ?? all}
          />
          <Select
            aria-label="Grades"
            onValueChange={(value) => set("gpa", value === all ? null : value)}
            options={[
              { value: all, label: "Any grades" },
              ...["2.5", "3.0", "3.5", "3.8"].map((value) => ({
                value,
                label: `${value} GPA or higher`,
              })),
            ]}
            value={params.get("gpa") ?? all}
          />
        </div>
      ) : null}

      <PageSection
        aside={
          <span aria-live="polite" className="recruit-soft">
            {pending ? "Looking…" : plural(results.total, "player")}
          </span>
        }
        flush
        id="recruits"
        title={
          list?.name ?? (showing === "favorites" ? "Favorites" : "Players")
        }
      >
        <div data-pending={pending || undefined} className="recruit-results">
          {results.players.length ? (
            <RowList className="recruit-rows" label="Players">
              {results.players.map((player) => (
                <RecruitRow key={player.person.personId} player={player} />
              ))}
            </RowList>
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
      </PageSection>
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

function RecruitRow({ player }: { readonly player: RecruitingPlayerCard }) {
  return (
    <li className="recruit-row recruit-row--find">
      <Avatar
        decorative
        name={player.person.displayName}
        src={player.person.avatarUrl}
      />
      <div className="recruit-row__who">
        <span className="recruit-row__top">
          <Link
            className="recruit-row__name"
            href={hqHref("recruitingPlayer", {
              personId: player.person.personId,
            })}
          >
            {player.person.displayName}
          </Link>
          {player.gradYear ? (
            <span className="recruit-row__year">{player.gradYear}</span>
          ) : null}
        </span>
        <span className="recruit-row__meta">{playerLine(player)}</span>
        <span className="recruit-row__meta">{clubLine(player)}</span>
      </div>
      <div className="recruit-row__chips">
        {player.interestedInYou ? (
          <Chip tone="positive">Interested in you</Chip>
        ) : null}
        {player.commitment ? (
          <Chip kind="taxonomy">{`Committed: ${player.commitment.collegeName}`}</Chip>
        ) : null}
        {player.hasFilm ? <Chip kind="taxonomy">Film</Chip> : null}
        {player.tournamentsAhead ? (
          <Chip kind="taxonomy">
            {plural(player.tournamentsAhead, "tournament")}
          </Chip>
        ) : null}
      </div>
      <div className="recruit-row__end">
        <MarkMenu player={player} />
      </div>
    </li>
  );
}
