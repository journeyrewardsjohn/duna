"use client";

import { Icon } from "@duna/ui/icons";
import {
  Avatar,
  SearchField,
  StatusChip,
  useAsyncSearch,
} from "@duna/ui/tideline";
import { useEffect, useState } from "react";
import Link from "@/components/site/site-link";
import { hitStatus, subjectHref, type LivePlayerHit } from "./live-model";

/** The board's search timing: 200 ms of quiet before a request. */
export const PLAYER_SEARCH_DEBOUNCE_MS = 200;

class SearchRefused extends Error {}

async function searchPlayers(
  slug: string,
  query: string,
  signal: AbortSignal,
): Promise<LivePlayerHit[]> {
  const response = await fetch(
    `/api/live/${encodeURIComponent(slug)}/players?q=${encodeURIComponent(query)}`,
    { signal, headers: { accept: "application/json" }, cache: "no-store" },
  );
  if (!response.ok) throw new SearchRefused(String(response.status));
  const body = (await response.json()) as { results: LivePlayerHit[] };
  return body.results;
}

/**
 * One result: the name, photo (only when the server sent one), team,
 * division, and where they are right now. Everything is shown as returned:
 * a junior is "First L." with no photo because that is what arrives.
 */
export function PlayerHit({
  slug,
  hit,
  timeZone,
}: {
  readonly slug: string;
  readonly hit: LivePlayerHit;
  readonly timeZone: string;
}) {
  const status = hitStatus(hit, timeZone);
  return (
    <li>
      <Link className="live-hit" href={subjectHref(slug, hit)} prefetch={false}>
        <Avatar
          decorative
          kind={hit.kind === "team" ? "club" : "person"}
          name={hit.name}
          src={hit.avatarUrl}
        />
        <span className="live-hit__who">
          <span className="live-hit__name">{hit.name}</span>
          <span className="live-hit__team">
            {hit.kind === "team"
              ? `Team, ${hit.division.name}`
              : `${hit.team.name}, ${hit.division.name}`}
          </span>
        </span>
        <StatusChip tone={status.tone}>{status.words}</StatusChip>
        <Icon name="chevron-right" size="inline" />
      </Link>
    </li>
  );
}

/**
 * Find a player or a team in the event. Typing waits 200 ms, the request
 * for an earlier query is aborted, and the previous results stay on screen
 * (dimmed) while the next ones load. Two letters start a search; the server
 * decides who can be found.
 */
export function PlayerSearch({
  slug,
  timeZone,
  initialQuery = "",
  initialResults = [],
}: {
  readonly slug: string;
  readonly timeZone: string;
  /** `?q=` at request time: the server already rendered its results. */
  readonly initialQuery?: string;
  readonly initialResults?: readonly LivePlayerHit[];
}) {
  const search = useAsyncSearch<LivePlayerHit>({
    search: (query, signal) => searchPlayers(slug, query, signal),
    debounceMs: PLAYER_SEARCH_DEBOUNCE_MS,
    minLength: 2,
  });
  const [touched, setTouched] = useState(false);
  const query = touched ? search.query : initialQuery;
  const untouched = !touched;

  // Keep the address in step, so a search can be shared or reloaded.
  useEffect(() => {
    if (!touched || search.status === "loading") return;
    const url = new URL(window.location.href);
    const value = search.query.trim();
    if (value.length >= 2) url.searchParams.set("q", value);
    else url.searchParams.delete("q");
    window.history.replaceState(window.history.state, "", url);
  }, [touched, search.query, search.status]);

  const results = untouched ? initialResults : search.results;
  return (
    <div className="live-search" data-hydrated="">
      <SearchField
        label="Find a player or a team"
        messages={{
          idle: "Type two letters of a first name, a last name or a team.",
          empty: (value) =>
            `Nobody in this event matches “${value}”. Try a first name or a team name.`,
          error: "The search didn't finish. Your connection may have dropped.",
        }}
        onRetry={search.submit}
        onSubmit={search.submit}
        onValueChange={(value) => {
          setTouched(true);
          search.setQuery(value);
        }}
        placeholder="Mara, Lewis or a team name"
        resultCount={search.results.length}
        stale={search.stale}
        status={untouched ? "idle" : search.status}
        value={query}
      >
        {!untouched && search.results.length ? (
          <ul aria-label="Players and teams" className="live-hits">
            {search.results.map((hit) => (
              <PlayerHit
                hit={hit}
                key={`${hit.kind}:${hit.playerKey ?? hit.team.id}`}
                slug={slug}
                timeZone={timeZone}
              />
            ))}
          </ul>
        ) : null}
      </SearchField>
      {untouched && results.length ? (
        <ul aria-label="Players and teams" className="live-hits">
          {results.map((hit) => (
            <PlayerHit
              hit={hit}
              key={`${hit.kind}:${hit.playerKey ?? hit.team.id}`}
              slug={slug}
              timeZone={timeZone}
            />
          ))}
        </ul>
      ) : null}
    </div>
  );
}
