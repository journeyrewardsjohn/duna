"use client";

/**
 * Setting up a match to score point by point (`/app/score/live`): what the
 * game means, who is on each side, where, the scoring system, the serving
 * order and who serves first, and that everyone agreed to it being recorded.
 * Then one action opens the score sheet. A finished match is added at
 * `/app/score` instead.
 */
import type { PersonSummary, VenueSummary } from "@duna/core";
import { report } from "@duna/observability";
import {
  Button,
  Checkbox,
  Notice,
  RadioGroup,
  RadioOption,
  Segmented,
  useAction,
} from "@duna/ui/tideline";
import { useEffect, useId, useMemo, useState } from "react";
import { startMatchAction } from "@/app/(next)/(app)/app/score/live/actions";
import { OfflineNotice } from "@/components/player/states";

type TeamSide = "A" | "B";
type TeamSize = 1 | 2 | 3 | 4 | 6;
const TEAM_SIZES: readonly TeamSize[] = [1, 2, 3, 4, 6];

function scoringDeviceId(): string {
  const key = "duna-scoring-device-id";
  try {
    const existing = window.localStorage.getItem(key);
    if (existing) return existing;
    const created = `duna-web-${crypto.randomUUID()}`;
    window.localStorage.setItem(key, created);
    return created;
  } catch {
    return `duna-web-${crypto.randomUUID()}`;
  }
}

export function CasualStart({
  currentPlayer,
  players,
  venues,
}: {
  readonly currentPlayer: PersonSummary;
  readonly players: readonly PersonSummary[];
  readonly venues: readonly VenueSummary[];
}) {
  const id = useId();
  const [matchType, setMatchType] = useState<"competitive" | "friendly">(
    "competitive",
  );
  const [teamSize, setTeamSizeValue] = useState<TeamSize>(2);
  const [teamAIds, setTeamAIds] = useState<string[]>([currentPlayer.id, ""]);
  const [teamBIds, setTeamBIds] = useState<string[]>(["", ""]);
  const [venueId, setVenueId] = useState("");
  const [scoringSystem, setScoringSystem] = useState<"rally" | "sideout">(
    "rally",
  );
  const [serviceOrderA, setServiceOrderA] = useState<string[]>([]);
  const [serviceOrderB, setServiceOrderB] = useState<string[]>([]);
  const [initialServerPersonId, setInitialServerPersonId] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [problem, setProblem] = useState<string>();

  const playerById = useMemo(
    () => new Map(players.map((player) => [player.id, player] as const)),
    [players],
  );
  const teamAKey = teamAIds.join("|");
  const teamBKey = teamBIds.join("|");
  useEffect(() => {
    setServiceOrderA(teamAIds.filter(Boolean));
    setServiceOrderB(teamBIds.filter(Boolean));
    // The serving order follows the teams.
  }, [teamAKey, teamBKey]);
  useEffect(() => {
    const choices = [serviceOrderA[0], serviceOrderB[0]].filter(
      (personId): personId is string => Boolean(personId),
    );
    if (!choices.includes(initialServerPersonId)) {
      setInitialServerPersonId(choices[0] ?? "");
    }
  }, [initialServerPersonId, serviceOrderA, serviceOrderB]);

  const setTeamSize = (next: TeamSize) => {
    setTeamSizeValue(next);
    setTeamAIds((current) => [
      currentPlayer.id,
      ...current.slice(1, next),
      ...Array<string>(Math.max(0, next - current.length)).fill(""),
    ]);
    setTeamBIds((current) => [
      ...current.slice(0, next),
      ...Array<string>(Math.max(0, next - current.length)).fill(""),
    ]);
  };
  const teamIds = (side: TeamSide) => (side === "A" ? teamAIds : teamBIds);
  const setTeamIds = (side: TeamSide, next: string[]) =>
    side === "A" ? setTeamAIds(next) : setTeamBIds(next);
  const serviceOrder = (side: TeamSide) =>
    side === "A" ? serviceOrderA : serviceOrderB;
  const setServiceOrder = (side: TeamSide, next: string[]) =>
    side === "A" ? setServiceOrderA(next) : setServiceOrderB(next);

  const teamsComplete =
    teamAIds.length === teamSize &&
    teamBIds.length === teamSize &&
    [...teamAIds, ...teamBIds].every(Boolean) &&
    new Set([...teamAIds, ...teamBIds]).size === teamSize * 2;
  const ratingImpact =
    matchType === "competitive" && teamSize === 2
      ? "This result can move Sand Rating after one player from the other side confirms it."
      : matchType === "friendly"
        ? "This stays in everyone’s match history and does not move Sand Rating."
        : "This competitive result stays in match history. Sand Rating support for this team size is coming.";

  const start = useAction(
    async () => {
      const response = await startMatchAction({
        teamAIds,
        teamBIds,
        venueId: venueId || undefined,
        scoringSystem,
        matchType,
        allPlayersAgreedToRecord: true,
        serviceOrder: { A: serviceOrderA, B: serviceOrderB },
        initialServerPersonId,
        deviceId: scoringDeviceId(),
      });
      if (!response.ok) throw new Error(response.error);
      return response.scoring;
    },
    {
      onSuccess: (scoring) => {
        window.location.assign(
          `/app/score/live?match=${encodeURIComponent(scoring.matchId)}`,
        );
      },
      onError: (error) =>
        setProblem(
          error instanceof Error ? error.message : "The match could not start.",
        ),
      report: (error) =>
        report(error, { event: "web.score.live_start_failed" }),
    },
  );

  const submit = () => {
    setProblem(undefined);
    if (!teamsComplete) {
      setProblem(`Add ${teamSize * 2} different players before continuing.`);
      return;
    }
    if (!agreed) {
      setProblem(
        "Confirm that every player agreed to have this match recorded.",
      );
      return;
    }
    if (
      serviceOrderA.length !== teamSize ||
      serviceOrderB.length !== teamSize ||
      !initialServerPersonId
    ) {
      setProblem("Finish the serving order before opening live scoring.");
      return;
    }
    void start.run();
  };

  const renderTeam = (side: TeamSide) => {
    const ids = teamIds(side);
    const taken = [...teamAIds, ...teamBIds].filter(Boolean);
    return (
      <fieldset className="cs-team">
        <legend>
          Team {side} · {side === "A" ? "your side" : "other side"}
        </legend>
        {ids.map((personId, index) => {
          const locked = side === "A" && index === 0;
          const selectId = `${id}-${side}-${index}`;
          return (
            <div className="td-field" key={selectId}>
              <label className="td-field__label" htmlFor={selectId}>
                {locked ? "You" : `Player ${index + 1}`}
              </label>
              <select
                className="cs-select"
                disabled={locked}
                id={selectId}
                onChange={(event) => {
                  const next = [...ids];
                  next[index] = event.target.value;
                  setTeamIds(side, next);
                }}
                value={personId}
              >
                {locked ? null : <option value="">Choose a Duna player</option>}
                {players
                  .filter(
                    (person) =>
                      person.id === personId || !taken.includes(person.id),
                  )
                  .map((person) => (
                    <option key={person.id} value={person.id}>
                      {person.displayName}
                      {person.homeMarket ? ` · ${person.homeMarket}` : ""}
                    </option>
                  ))}
              </select>
            </div>
          );
        })}
      </fieldset>
    );
  };

  const renderServiceOrder = (side: TeamSide) => {
    const order = serviceOrder(side);
    if (order.length !== teamSize) return null;
    return (
      <fieldset className="cs-team">
        <legend>Team {side} rotation</legend>
        {order.slice(0, Math.max(1, teamSize - 1)).map((personId, index) => {
          const selectId = `${id}-serve-${side}-${index}`;
          return (
            <div className="td-field" key={selectId}>
              <label className="td-field__label" htmlFor={selectId}>
                Serves {index + 1}
              </label>
              <select
                className="cs-select"
                disabled={teamSize === 1}
                id={selectId}
                onChange={(event) => {
                  const next = [...order];
                  const from = next.indexOf(event.target.value);
                  if (from < 0) return;
                  [next[index], next[from]] = [next[from]!, next[index]!];
                  setServiceOrder(side, next);
                }}
                value={personId}
              >
                {order.map((candidate) => (
                  <option key={candidate} value={candidate}>
                    {playerById.get(candidate)?.displayName ?? "Player"}
                  </option>
                ))}
              </select>
            </div>
          );
        })}
        {teamSize > 1 ? (
          <p className="cs-note">
            Serves {teamSize}:{" "}
            {playerById.get(order[teamSize - 1]!)?.displayName ?? "Player"} (the
            one left)
          </p>
        ) : null}
      </fieldset>
    );
  };

  return (
    <div className="cs-form">
      <OfflineNotice />
      <section aria-labelledby={`${id}-match`} className="cs-step">
        <h2 className="pp-h2" id={`${id}-match`}>
          Set the match
        </h2>
        <RadioGroup
          aria-label="What this game means"
          onValueChange={(value) =>
            setMatchType(value === "friendly" ? "friendly" : "competitive")
          }
          value={matchType}
        >
          <RadioOption
            description="Performance counts when the format is rated"
            label="Competitive"
            value="competitive"
          />
          <RadioOption
            description="Save the memory without moving ratings"
            label="Friendly"
            value="friendly"
          />
        </RadioGroup>
        <Segmented
          aria-label="Players per side"
          onValueChange={(value) => setTeamSize(Number(value) as TeamSize)}
          options={TEAM_SIZES.map((size) => ({
            value: String(size),
            label: `${size} v ${size}`,
          }))}
          value={String(teamSize)}
        />
        <p className="cs-note">{ratingImpact}</p>
      </section>

      <section aria-labelledby={`${id}-players`} className="cs-step">
        <h2 className="pp-h2" id={`${id}-players`}>
          Add the players
        </h2>
        <div className="cs-teams">
          {renderTeam("A")}
          {renderTeam("B")}
        </div>
        <p className="cs-note">
          Live scoring is for players with a Duna profile. For someone without
          one, add the finished result instead and enter their name.
        </p>
      </section>

      <section aria-labelledby={`${id}-live`} className="cs-step">
        <h2 className="pp-h2" id={`${id}-live`}>
          Set up live scoring
        </h2>
        <p className="cs-note">
          Duna will keep the score and serving rotation for you.
        </p>
        <div className="td-field">
          <label className="td-field__label" htmlFor={`${id}-venue`}>
            Where
            <span className="td-field__optional">Optional</span>
          </label>
          <select
            className="cs-select"
            id={`${id}-venue`}
            onChange={(event) => setVenueId(event.target.value)}
            value={venueId}
          >
            <option value="">Somewhere else</option>
            {venues.map((venue) => (
              <option key={venue.id} value={venue.id}>
                {venue.name}
              </option>
            ))}
          </select>
        </div>
        <Segmented
          aria-label="Scoring system"
          onValueChange={(value) =>
            setScoringSystem(value === "sideout" ? "sideout" : "rally")
          }
          options={[
            { value: "rally", label: "Rally scoring" },
            { value: "sideout", label: "Sideout" },
          ]}
          value={scoringSystem}
        />
        {teamsComplete ? (
          <>
            <p className="cs-note">
              Serving order: choose{" "}
              {teamSize === 1 ? "the server" : `the first ${teamSize - 1}`}.
              Duna infers the rest of each rotation.
            </p>
            <div className="cs-teams">
              {renderServiceOrder("A")}
              {renderServiceOrder("B")}
            </div>
            <RadioGroup
              aria-label="Who serves first in the match?"
              onValueChange={(value) => setInitialServerPersonId(String(value))}
              value={initialServerPersonId}
            >
              {[serviceOrderA[0], serviceOrderB[0]]
                .filter((personId): personId is string => Boolean(personId))
                .map((personId) => (
                  <RadioOption
                    description={`Serves first · Team ${teamAIds.includes(personId) ? "A" : "B"}`}
                    key={personId}
                    label={playerById.get(personId)?.displayName ?? "Player"}
                    value={personId}
                  />
                ))}
            </RadioGroup>
          </>
        ) : (
          <p className="cs-note">
            The serving order appears once both sides are complete.
          </p>
        )}
      </section>

      <section aria-label="Agreement" className="cs-step">
        <Checkbox
          checked={agreed}
          description="I confirmed the players, score, and permission to add this result to each participant’s history."
          label="Everyone agreed to record this match"
          onCheckedChange={(checked) => setAgreed(checked === true)}
        />
        {problem ? (
          <Notice role="alert" tone="danger">
            {problem}
            {start.reference ? ` Reference: ${start.reference}` : ""}
          </Notice>
        ) : null}
        <p className="cs-note">
          Ready courtside. Scores save to this device if the connection drops.
        </p>
        <div className="pp-submit">
          <Button
            loading={start.pending}
            onClick={submit}
            size="lg"
            variant="primary"
          >
            Open the score sheet
          </Button>
          <Button href="/app/score" size="lg" variant="secondary">
            Add a finished result instead
          </Button>
        </div>
      </section>
    </div>
  );
}
