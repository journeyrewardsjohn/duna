"use client";

import type { ClubTeamsList } from "@duna/api";
import { hqHref } from "@duna/core/hq-routes";
import { Icon } from "@duna/ui/icons";
import {
  Button,
  DunaBadge,
  EmptyFirstUse,
  EmptyResults,
  FilterChip,
  Input,
  rallyStyle,
  riseClassName,
} from "@duna/ui/tideline";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { TeamForm } from "./team-form";
import {
  kindWords,
  matchesTeam,
  plural,
  type TeamFilter,
  teamLine,
} from "./team-model";

/** Adding a team by hand, and the way in for a club with files. */
export function TeamListActions({
  programs,
  empty,
}: {
  readonly programs: ClubTeamsList["programs"];
  readonly empty: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)} variant="secondary">
        Add a team
      </Button>
      {empty ? null : (
        <Button href={hqHref("clubTeamsImport")} variant="primary">
          Import rosters
        </Button>
      )}
      <TeamForm
        onClose={() => setOpen(false)}
        onSaved={(detail) => {
          setOpen(false);
          router.push(hqHref("clubTeam", { teamId: detail.team.id }));
        }}
        open={open}
        programs={programs}
      />
    </>
  );
}

export function TeamsFirstUse({ canWrite }: { readonly canWrite: boolean }) {
  return (
    <EmptyFirstUse
      action={
        canWrite ? (
          <Button href={hqHref("clubTeamsImport")} variant="primary">
            Import rosters
          </Button>
        ) : undefined
      }
      description="Send a spreadsheet, a PDF, a photo or your website. Duna finds your teams and players, and you check them before anything is saved."
      icon="users"
      title="Bring your teams in"
    />
  );
}

/** Every team of the club, with or without a program. */
export function TeamList({
  teams,
}: {
  readonly teams: ClubTeamsList["teams"];
}) {
  const [filter, setFilter] = useState<TeamFilter>("current");
  const [query, setQuery] = useState("");
  const kinds = [
    ...new Set(
      teams.filter((team) => team.status === "active").map((team) => team.kind),
    ),
  ];
  const filters: { readonly id: TeamFilter; readonly label: string }[] = [
    { id: "current", label: "Current" },
    ...(kinds.length > 1
      ? kinds.map((kind) => ({ id: kind, label: kindWords[kind] }))
      : []),
    ...(teams.some((team) => team.status === "archived")
      ? [{ id: "archived" as const, label: "Archived" }]
      : []),
  ];
  const shown = teams.filter((team) => matchesTeam(team, filter, query));
  return (
    <>
      {filters.length > 1 || teams.length > 8 ? (
        <div className="ct-tools">
          {teams.length > 8 ? (
            <Input
              aria-label="Find a team"
              autoComplete="off"
              className="ct-tools__find"
              onChange={(event) => setQuery(event.currentTarget.value)}
              placeholder="Find a team or coach"
              type="search"
              value={query}
            />
          ) : null}
          {filters.length > 1 ? (
            <div aria-label="Show teams" className="tr-filters" role="group">
              {filters.map((item) => (
                <FilterChip
                  key={item.id}
                  onPressedChange={() => setFilter(item.id)}
                  pressed={filter === item.id}
                >
                  {item.label}
                  <span className="tr-filters__count">
                    {
                      teams.filter((team) => matchesTeam(team, item.id, query))
                        .length
                    }
                  </span>
                </FilterChip>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
      {shown.length === 0 ? (
        <EmptyResults
          onClear={() => {
            setFilter("current");
            setQuery("");
          }}
        />
      ) : (
        <ul aria-label="Teams" className="tr-rows">
          {shown.map((team, index) => (
            <li
              className={`tr-row ${riseClassName()}`}
              key={team.id}
              style={rallyStyle(index)}
            >
              <div className="tr-row__main">
                <Link
                  className="tr-row__name"
                  href={hqHref("clubTeam", { teamId: team.id })}
                >
                  {team.name}
                </Link>
                <span className="tr-quiet">
                  {[teamLine(team), team.program?.name]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                {team.coaches.length ? (
                  <span className="tr-quiet">
                    <Icon name="coach" size="chip" /> {team.coaches.join(", ")}
                  </span>
                ) : null}
              </div>
              <div className="tr-row__side">
                <span className="ct-count">
                  {plural(team.players, "player")}
                </span>
                {team.players ? (
                  <span className="tr-quiet ct-onduna">
                    <DunaBadge /> {team.onDuna} on Duna
                  </span>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
