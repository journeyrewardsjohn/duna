"use client";

import {
  ChoiceTiles,
  type DraftSpan,
  emptySpan,
  FindBar,
  isoDateOf,
  marksFor,
  RangeCalendar,
  rankMatches,
  spanLabel,
  SuggestList,
  SuggestMark,
  type Suggestion,
  type SuggestionGroup,
  useSuggest,
  weekdayOf,
  whenPresets,
} from "@duna/ui/tideline";
import { useMemo, useState } from "react";

/* Example supply for the gallery only: a club, a court and two places. */
const CLUBS = [
  {
    id: "beach-house",
    name: "Beach House",
    area: "Springville, UT",
    kind: "4 sand courts",
    games: 11,
    live: true,
  },
  {
    id: "sandbar",
    name: "Sandbar Volleyball Club",
    area: "Lehi, UT",
    kind: "6 sand courts",
    games: 18,
    live: false,
  },
];
const COURTS = [
  {
    id: "rec",
    name: "Springville Rec Center",
    area: "Springville, UT",
    kind: "Indoor · 2 courts",
    games: 4,
  },
];
const PLACES = [
  { id: "springville", name: "Springville", area: "Utah", games: 15 },
  { id: "provo", name: "Provo", area: "Utah", games: 29 },
];

const KINDS = [
  { id: "open", label: "Open games", icon: "ball" as const },
  { id: "clinic", label: "Clinics and training", icon: "clinic" as const },
  { id: "league", label: "Leagues", icon: "league" as const },
  { id: "tournament", label: "Tournaments", icon: "tournament" as const },
  { id: "court", label: "Court time", icon: "court" as const },
  { id: "coach", label: "Coaches", icon: "coach" as const },
];

/** The reference Find: the gallery's version of the homepage search. */
export function FindDemo() {
  const today = isoDateOf(new Date());
  const [open, setOpen] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [where, setWhere] = useState<string>("");
  const [span, setSpan] = useState<DraftSpan>(emptySpan);
  const [preset, setPreset] = useState<string | null>(null);
  const [kinds, setKinds] = useState<string[]>([]);

  const groups = useMemo<SuggestionGroup[]>(() => {
    const club = (c: (typeof CLUBS)[number]): Suggestion => ({
      id: c.id,
      title: c.name,
      detail: `${c.area} · ${c.kind}`,
      meta: `${c.games} this week`,
      live: c.live ? "Playing now" : undefined,
      mark: (
        <SuggestMark
          monogram={c.name
            .split(" ")
            .map((w) => w[0])
            .join("")}
        />
      ),
    });
    const near: Suggestion = {
      id: "near",
      title: "Near me",
      detail: "Asks for your location once, only now",
      mark: <SuggestMark icon="locate" />,
    };
    if (!query.trim()) {
      return [
        {
          id: "start",
          options: [
            near,
            {
              id: "anywhere",
              title: "Anywhere",
              detail: "Every club and court on Duna",
              mark: <SuggestMark icon="map" />,
            },
          ],
        },
        { id: "popular", label: "Popular on Duna", options: CLUBS.map(club) },
      ];
    }
    return [
      {
        id: "duna",
        label: "On Duna",
        options: [
          ...rankMatches(CLUBS, query, (c) => ({
            name: c.name,
            area: c.area,
            weight: c.games,
          })).map(club),
          ...rankMatches(COURTS, query, (c) => ({
            name: c.name,
            area: c.area,
            weight: c.games,
          })).map((c) => ({
            id: c.id,
            title: c.name,
            detail: `${c.area} · ${c.kind}`,
            meta: `${c.games} this week`,
            mark: <SuggestMark icon="venue" />,
          })),
        ],
      },
      {
        id: "places",
        label: "Places",
        options: rankMatches(PLACES, query, (p) => ({
          name: p.name,
          area: p.area,
          weight: p.games,
        })).map((p) => ({
          id: p.id,
          title: p.name,
          detail: p.area,
          meta: `${p.games} this week`,
          mark: <SuggestMark icon="pin" />,
        })),
      },
      { id: "near", options: [near] },
    ];
  }, [query]);

  const options = groups.flatMap((group) => group.options);
  const pick = (option: Suggestion) => {
    setWhere(option.id === "anywhere" ? "" : option.title);
    setQuery("");
    setOpen("when");
  };
  const suggest = useSuggest("find-demo-where", options, pick);
  const presets = whenPresets(today);
  const busy = (day: string) =>
    marksFor([1, 0, 2, 1, 2, 1, 3][weekdayOf(day)] ?? 0, 3);

  return (
    <FindBar
      count={Math.max(
        1,
        Math.round((where ? 11 : 186) * (kinds.length ? kinds.length / 6 : 1)),
      )}
      fields={[
        {
          id: "where",
          label: "Where",
          placeholder: "City, club or court",
          value: where,
          panelWidth: 520,
          input: {
            value: query,
            onChange: (value) => {
              setQuery(value);
              setWhere("");
            },
            props: suggest.inputProps,
          },
          panel: (
            <SuggestList
              activeId={suggest.activeId}
              empty={
                <p>
                  Nothing on Duna for “{query}” yet. Played somewhere we don’t
                  know? Add the court and your score.
                </p>
              }
              groups={groups}
              id="find-demo-where"
              label="Places, clubs and courts"
              onPick={pick}
              onPoint={suggest.setActiveId}
              query={query}
            />
          ),
        },
        {
          id: "when",
          label: "When",
          placeholder: "Any time",
          value: preset
            ? (presets.find((p) => p.id === preset)?.label ?? "")
            : span.start
              ? spanLabel({ start: span.start, end: span.end ?? span.start })
              : "",
          panelWidth: 760,
          panel: (
            <div style={{ display: "grid", gap: 16, padding: 20 }}>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {presets.map((p) => (
                  <button
                    aria-pressed={preset === p.id}
                    className="td-btn td-btn--secondary td-btn--sm"
                    key={p.id}
                    onClick={() => {
                      setPreset(p.id);
                      setSpan(
                        p.span
                          ? { start: p.span.start, end: p.span.end }
                          : emptySpan,
                      );
                    }}
                    type="button"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <RangeCalendar
                marks={busy}
                marksLabel="Busier days near you (example)"
                onChange={(next) => {
                  setPreset(null);
                  setSpan(next);
                }}
                today={today}
                value={span}
              />
            </div>
          ),
        },
        {
          id: "what",
          label: "What",
          placeholder: "All volleyball",
          value: kinds
            .map((k) => KINDS.find((x) => x.id === k)?.label)
            .join(" + "),
          panelWidth: 600,
          panel: (
            <div style={{ padding: 20 }}>
              <ChoiceTiles
                label="What to play"
                onChange={setKinds}
                tiles={KINDS.map((k) => ({ ...k, meta: "Example" }))}
                value={kinds}
              />
            </div>
          ),
        },
      ]}
      label="Find volleyball"
      onOpenChange={setOpen}
      onSearch={() => undefined}
      open={open}
    />
  );
}
