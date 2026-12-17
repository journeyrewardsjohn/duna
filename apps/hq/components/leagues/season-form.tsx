"use client";

import type { LeagueSeasonDetail } from "@duna/api";
import { hqHref } from "@duna/core/hq-routes";
import {
  Button,
  Field,
  Input,
  Notice,
  Segmented,
  Select,
  Switch,
  Textarea,
  useAction,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import {
  createSeasonAction,
  updateSeasonAction,
} from "@/app/(next)/(hq)/events/leagues/actions";
import { unwrap } from "../money/money-action-result";
import { PageSection } from "../shell/page-header";

/**
 * A league season's shape: format, weeks and nights, courts, price, rosters
 * and subs, tiebreakers and playoffs. Creating saves a draft; editing a
 * published season locks what shapes its schedule and, once anyone has
 * signed up, its format and price (the server refuses those either way).
 */
const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

interface FormState {
  name: string;
  summary: string;
  format: "fixed-teams" | "individual";
  teamSize: string;
  weeks: string;
  startsOn: string;
  weekday: string;
  startsAt: string;
  endsAt: string;
  courts: string;
  matchMinutes: string;
  roundsPerWeek: string;
  sets: "1" | "3";
  pointsTo: string;
  price: string;
  priceBasis: "team" | "player";
  rosterMin: string;
  rosterMax: string;
  subsAllowed: boolean;
  subApprovalRequired: boolean;
  playoffTeams: string;
  thirdPlace: boolean;
  divisions: string;
  /** Wall time at the venue, `YYYY-MM-DDTHH:MM`, or empty for none. */
  registrationClosesAt: string;
}

function zoneOffsetMinutes(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(at);
  const get = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value ?? 0);
  const wall = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
  );
  return Math.round((wall - at.getTime()) / 60_000);
}

/** The venue's wall time (`YYYY-MM-DDTHH:MM`) as an ISO instant. */
export function venueWallToIso(local: string, timeZone: string): string {
  const [date, time = "00:00"] = local.split("T");
  const [year, month, day] = date!.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  const wall = Date.UTC(year!, month! - 1, day!, hour!, minute!);
  let guess = wall - zoneOffsetMinutes(new Date(wall), timeZone) * 60_000;
  guess = wall - zoneOffsetMinutes(new Date(guess), timeZone) * 60_000;
  return new Date(guess).toISOString();
}

/** An ISO instant as the venue's wall time for a `datetime-local` input. */
export function isoToVenueWall(iso: string, timeZone: string): string {
  const at = new Date(iso);
  return new Date(at.getTime() + zoneOffsetMinutes(at, timeZone) * 60_000)
    .toISOString()
    .slice(0, 16);
}

function nextWeekday(weekday: number): string {
  const date = new Date();
  date.setDate(date.getDate() + ((weekday - date.getDay() + 7) % 7 || 7) + 14);
  return date.toISOString().slice(0, 10);
}

function initialState(
  season?: LeagueSeasonDetail,
  starter?: { readonly name?: string; readonly summary?: string },
): FormState {
  const settings = season?.settings;
  const night = settings?.nights[0];
  return {
    name: settings?.name ?? starter?.name ?? "",
    summary: settings?.summary ?? starter?.summary ?? "",
    format: settings?.format ?? "fixed-teams",
    teamSize: String(settings?.teamSize ?? 2),
    weeks: String(settings?.weeks ?? 8),
    startsOn: settings?.startsOn ?? nextWeekday(2),
    weekday: String(night?.weekday ?? 2),
    startsAt: night?.startsAt ?? "18:00",
    endsAt: night?.endsAt ?? "21:00",
    courts:
      settings?.courts.map((court) => court.label).join(", ") ??
      "Court 1, Court 2",
    matchMinutes: String(settings?.matchMinutes ?? 45),
    roundsPerWeek: String(settings?.roundsPerWeek ?? 1),
    sets: String(settings?.matchFormat.sets ?? 1) as "1" | "3",
    pointsTo: String(settings?.matchFormat.pointsTo ?? 21),
    price: settings ? (settings.priceMinor / 100).toFixed(2) : "0.00",
    priceBasis: settings?.priceBasis ?? "team",
    rosterMin: String(settings?.rosterMin ?? 2),
    rosterMax: String(settings?.rosterMax ?? 3),
    subsAllowed: settings?.subsAllowed ?? true,
    subApprovalRequired: settings?.subApprovalRequired ?? true,
    playoffTeams: String(settings?.playoff?.teams ?? 4),
    thirdPlace: settings?.playoff?.thirdPlace ?? false,
    divisions:
      season?.divisions.map((division) => division.name).join(", ") ?? "Open",
    registrationClosesAt: settings?.registrationClosesAt
      ? isoToVenueWall(settings.registrationClosesAt, settings.timezone)
      : "",
  };
}

function toSettings(state: FormState, timeZone: string, currency: string) {
  const playoffTeams = Number(state.playoffTeams);
  return {
    name: state.name.trim(),
    ...(state.summary.trim() ? { summary: state.summary.trim() } : {}),
    format: state.format,
    teamSize: Number(state.teamSize),
    weeks: Number(state.weeks),
    startsOn: state.startsOn,
    timezone: timeZone,
    nights: [
      {
        weekday: Number(state.weekday),
        startsAt: state.startsAt,
        endsAt: state.endsAt,
      },
    ],
    courts: state.courts
      .split(",")
      .map((label) => label.trim())
      .filter(Boolean)
      .map((label) => ({ label })),
    matchMinutes: Number(state.matchMinutes),
    roundsPerWeek: Number(state.roundsPerWeek),
    matchFormat: {
      sets: Number(state.sets) as 1 | 3,
      pointsTo: Number(state.pointsTo),
    },
    priceMinor: Math.round(Number(state.price || "0") * 100),
    currency,
    priceBasis: state.priceBasis,
    rosterMin: Number(state.rosterMin),
    rosterMax: Number(state.rosterMax),
    subsAllowed: state.subsAllowed,
    subApprovalRequired: state.subApprovalRequired,
    tiebreakers: [],
    playoff:
      playoffTeams >= 2
        ? { teams: playoffTeams, thirdPlace: state.thirdPlace }
        : null,
    registrationClosesAt: state.registrationClosesAt
      ? venueWallToIso(state.registrationClosesAt, timeZone)
      : null,
  };
}

export function SeasonForm({
  mode,
  timeZone,
  season,
  onSaved,
  initialName,
  initialSummary,
}: {
  /** From the public site's event starter. */
  readonly initialName?: string;
  readonly initialSummary?: string;
  readonly mode: "create" | "edit";
  readonly timeZone: string;
  readonly season?: LeagueSeasonDetail;
  readonly onSaved?: () => void;
}) {
  const router = useRouter();
  const [state, setState] = useState<FormState>(() =>
    initialState(season, { name: initialName, summary: initialSummary }),
  );
  const set = <Key extends keyof FormState>(key: Key, value: FormState[Key]) =>
    setState((current) => ({ ...current, [key]: value }));
  const scheduleLocked = Boolean(
    season &&
    !["draft", "registration-open", "registration-closed"].includes(
      season.status,
    ),
  );
  const entryLocked = Boolean(
    season &&
    (season.teams.length > 0 ||
      season.unplaced.length > 0 ||
      season.subPool.length > 0),
  );
  const currency = season?.settings.currency ?? "USD";
  const problem = useMemo(() => {
    if (state.name.trim().length < 2) return "Name the season.";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(state.startsOn))
      return "Choose the first week.";
    if (state.endsAt <= state.startsAt)
      return "A league night ends after it starts.";
    if (!state.courts.trim()) return "Add at least one court.";
    if (Number(state.rosterMax) < Number(state.teamSize)) {
      return "The roster limit must hold a full team.";
    }
    if (
      state.registrationClosesAt &&
      state.registrationClosesAt.slice(0, 10) > state.startsOn
    ) {
      return "Registration has to close before the first week.";
    }
    return undefined;
  }, [state]);

  const save = useAction(
    async () => {
      const settings = toSettings(
        state,
        season?.settings.timezone ?? timeZone,
        currency,
      );
      const divisions = state.divisions
        .split(",")
        .map((name) => name.trim())
        .filter(Boolean);
      if (mode === "create" || !season) {
        const created = unwrap(
          await createSeasonAction({
            ...settings,
            divisions: divisions.map((name) => ({ name })),
          }),
        );
        router.push(hqHref("league", { seasonId: created.seasonId }));
        return created;
      }
      const {
        format,
        teamSize,
        priceMinor,
        priceBasis,
        currency: _currency,
        ...rest
      } = settings;
      void _currency;
      const {
        weeks,
        startsOn,
        timezone,
        nights,
        courts,
        matchMinutes,
        roundsPerWeek,
        ...always
      } = rest;
      const saved = unwrap(
        await updateSeasonAction({
          seasonId: season.id,
          version: season.version,
          settings: {
            ...always,
            ...(scheduleLocked
              ? {}
              : {
                  weeks,
                  startsOn,
                  timezone,
                  nights,
                  courts,
                  matchMinutes,
                  roundsPerWeek,
                }),
            ...(entryLocked
              ? {}
              : { format, teamSize, priceMinor, priceBasis }),
          },
          ...(scheduleLocked
            ? {}
            : {
                divisions: divisions.map((name) => {
                  const existing = season.divisions.find(
                    (division) => division.name === name,
                  );
                  return existing ? { id: existing.id, name } : { name };
                }),
              }),
        }),
      );
      router.refresh();
      onSaved?.();
      return saved;
    },
    {
      messages: {
        success: mode === "create" ? "Season saved as a draft" : "Season saved",
      },
    },
  );

  return (
    <form
      className="lg-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (!problem) void save.run();
      }}
    >
      <PageSection id="season-basics" title="The season">
        <div className="lg-grid">
          <Field label="Name">
            <Input
              onChange={(event) => set("name", event.currentTarget.value)}
              placeholder="Tuesday Night Coed League"
              required
              value={state.name}
            />
          </Field>
          <Field
            label="Divisions"
            hint="Separate with commas: Open, Coed, Women's"
          >
            <Input
              disabled={scheduleLocked}
              onChange={(event) => set("divisions", event.currentTarget.value)}
              value={state.divisions}
            />
          </Field>
        </div>
        <Field label="What players should know" optional>
          <Textarea
            onChange={(event) => set("summary", event.currentTarget.value)}
            rows={2}
            value={state.summary}
          />
        </Field>
        <Field label="How teams form">
          <Segmented
            aria-label="How teams form"
            disabled={entryLocked}
            onValueChange={(value) =>
              set("format", value as FormState["format"])
            }
            options={[
              { value: "fixed-teams", label: "Players enter as a team" },
              { value: "individual", label: "Club forms teams" },
            ]}
            value={state.format}
          />
        </Field>
      </PageSection>

      <PageSection id="season-schedule" title="Weeks, nights and courts">
        {scheduleLocked ? (
          <Notice tone="info">
            The schedule is published. Move a week or a match from the Schedule
            tab instead.
          </Notice>
        ) : null}
        <div className="lg-grid">
          <Field label="First week starts">
            <Input
              disabled={scheduleLocked}
              onChange={(event) => set("startsOn", event.currentTarget.value)}
              type="date"
              value={state.startsOn}
            />
          </Field>
          <Field label="Weeks">
            <Input
              disabled={scheduleLocked}
              inputMode="numeric"
              max={52}
              min={1}
              onChange={(event) => set("weeks", event.currentTarget.value)}
              type="number"
              value={state.weeks}
            />
          </Field>
          <Field label="League night">
            <Select
              disabled={scheduleLocked}
              onValueChange={(value) => set("weekday", value ?? "2")}
              options={WEEKDAYS.map((label, index) => ({
                value: String(index),
                label,
              }))}
              value={state.weekday}
            />
          </Field>
          <Field label="From">
            <Input
              disabled={scheduleLocked}
              onChange={(event) => set("startsAt", event.currentTarget.value)}
              type="time"
              value={state.startsAt}
            />
          </Field>
          <Field label="Until">
            <Input
              disabled={scheduleLocked}
              onChange={(event) => set("endsAt", event.currentTarget.value)}
              type="time"
              value={state.endsAt}
            />
          </Field>
          <Field label="Minutes per match">
            <Input
              disabled={scheduleLocked}
              inputMode="numeric"
              max={240}
              min={10}
              onChange={(event) =>
                set("matchMinutes", event.currentTarget.value)
              }
              type="number"
              value={state.matchMinutes}
            />
          </Field>
          <Field label="Matches per team each week">
            <Input
              disabled={scheduleLocked}
              inputMode="numeric"
              max={4}
              min={1}
              onChange={(event) =>
                set("roundsPerWeek", event.currentTarget.value)
              }
              type="number"
              value={state.roundsPerWeek}
            />
          </Field>
          <Field label="Courts" hint="Separate with commas">
            <Input
              disabled={scheduleLocked}
              onChange={(event) => set("courts", event.currentTarget.value)}
              value={state.courts}
            />
          </Field>
        </div>
      </PageSection>

      <PageSection id="season-teams" title="Teams, price and matches">
        <Field
          hint="Shown as a countdown on the season page. After it, new teams and players join the waitlist."
          label="Registration closes"
          optional
        >
          <Input
            onChange={(event) =>
              set("registrationClosesAt", event.currentTarget.value)
            }
            type="datetime-local"
            value={state.registrationClosesAt}
          />
        </Field>
        <div className="lg-grid">
          <Field label="Players on court">
            <Input
              disabled={entryLocked}
              inputMode="numeric"
              max={8}
              min={1}
              onChange={(event) => set("teamSize", event.currentTarget.value)}
              type="number"
              value={state.teamSize}
            />
          </Field>
          <Field label="Roster limit" hint="Players on a team, subs included">
            <Input
              inputMode="numeric"
              max={16}
              min={1}
              onChange={(event) => set("rosterMax", event.currentTarget.value)}
              type="number"
              value={state.rosterMax}
            />
          </Field>
          <Field label={`Price (${currency})`}>
            <Input
              disabled={entryLocked}
              inputMode="decimal"
              min={0}
              onChange={(event) => set("price", event.currentTarget.value)}
              step="0.01"
              type="number"
              value={state.price}
            />
          </Field>
          <Field label="Charged">
            <Select
              disabled={entryLocked}
              onValueChange={(value) =>
                set("priceBasis", (value ?? "team") as FormState["priceBasis"])
              }
              options={[
                { value: "team", label: "Per team (the captain pays)" },
                { value: "player", label: "Per player" },
              ]}
              value={state.priceBasis}
            />
          </Field>
          <Field label="Sets per match">
            <Select
              onValueChange={(value) =>
                set("sets", (value ?? "1") as FormState["sets"])
              }
              options={[
                { value: "1", label: "One set" },
                { value: "3", label: "Best of three" },
              ]}
              value={state.sets}
            />
          </Field>
          <Field label="Sets to">
            <Input
              inputMode="numeric"
              max={31}
              min={7}
              onChange={(event) => set("pointsTo", event.currentTarget.value)}
              type="number"
              value={state.pointsTo}
            />
          </Field>
        </div>
        <Switch
          checked={state.subsAllowed}
          description="Players can sign up as subs; captains ask for one for a week."
          label="Subs allowed"
          onCheckedChange={(checked) => set("subsAllowed", checked)}
        />
        {state.subsAllowed ? (
          <Switch
            checked={state.subApprovalRequired}
            label="Staff approve each sub"
            onCheckedChange={(checked) => set("subApprovalRequired", checked)}
          />
        ) : null}
      </PageSection>

      <PageSection id="season-playoffs" title="Playoffs">
        <div className="lg-grid">
          <Field
            label="Teams in the playoffs"
            hint="0 for no playoffs: the table decides"
          >
            <Input
              disabled={season?.status === "playoffs"}
              inputMode="numeric"
              max={32}
              min={0}
              onChange={(event) =>
                set("playoffTeams", event.currentTarget.value)
              }
              type="number"
              value={state.playoffTeams}
            />
          </Field>
        </div>
        {Number(state.playoffTeams) >= 4 ? (
          <Switch
            checked={state.thirdPlace}
            label="Play for third place"
            onCheckedChange={(checked) => set("thirdPlace", checked)}
          />
        ) : null}
        <p className="ev-quiet">
          Ties in the table are broken by head-to-head among the tied teams,
          then set ratio, point ratio, fewest forfeits and a recorded coin flip.
        </p>
      </PageSection>

      <div className="lg-form__actions">
        {problem ? <p className="ev-quiet">{problem}</p> : null}
        <Button
          disabled={Boolean(problem)}
          loading={save.pending}
          type="submit"
          variant="primary"
        >
          {mode === "create" ? "Save draft" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}
