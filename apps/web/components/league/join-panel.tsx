"use client";

import type { LeaguePublicSeason } from "@duna/api";
import {
  Button,
  Field,
  Input,
  Notice,
  RadioGroup,
  RadioOption,
  Select,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { joinLeagueAction } from "@/app/(next)/(site)/clubs/[slug]/leagues/[seasonSlug]/actions";
import { priceLine } from "./league-words";

type Mode = "team" | "join-team" | "individual" | "sub";

/**
 * Join a season: enter a team, join one with its code, sign up on your own,
 * or join the sub list. A paid entry goes to the club's checkout; a demo
 * club's payment is simulated and confirmed at once.
 */
export function JoinPanel({ season }: { readonly season: LeaguePublicSeason }) {
  const router = useRouter();
  const modes: { value: Mode; label: string }[] = [
    ...(season.format === "fixed-teams"
      ? [
          { value: "team" as const, label: "Enter a team (I'm the captain)" },
          { value: "join-team" as const, label: "Join a team with its code" },
        ]
      : [
          {
            value: "individual" as const,
            label: "Sign up; the club places me on a team",
          },
        ]),
    { value: "sub" as const, label: "Join the sub list" },
  ];
  const [mode, setMode] = useState<Mode>(modes[0]!.value);
  const [divisionId, setDivisionId] = useState(season.divisions[0]?.id ?? "");
  const [teamName, setTeamName] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [idempotencyKey] = useState(() => crypto.randomUUID());

  const ready =
    divisionId &&
    (mode !== "team" || teamName.trim().length >= 2) &&
    (mode !== "join-team" || joinCode.trim().length >= 4);

  return (
    <form
      className="lgw-join"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!ready || busy) return;
        setBusy(true);
        setError(undefined);
        const result = await joinLeagueAction({
          organizationSlug: season.organization.slug,
          seasonSlug: season.slug,
          seasonId: season.id,
          divisionId,
          mode,
          ...(mode === "team" ? { teamName: teamName.trim() } : {}),
          ...(mode === "join-team" ? { joinCode: joinCode.trim() } : {}),
          idempotencyKey,
        });
        if (!result.ok) {
          setBusy(false);
          setError(result.message);
          return;
        }
        if (result.checkoutUrl) {
          window.location.assign(result.checkoutUrl);
          return;
        }
        router.push(`/app/leagues/${season.id}`);
      }}
    >
      {season.registration.waitlist ? (
        <Notice tone="info">
          Registration has closed: new teams and players go on the waitlist.
        </Notice>
      ) : null}
      {season.divisions.length > 1 ? (
        <Field label="Division">
          <Select
            onValueChange={(value) => setDivisionId(value ?? divisionId)}
            options={season.divisions.map((division) => ({
              value: division.id,
              label: division.name,
            }))}
            value={divisionId}
          />
        </Field>
      ) : null}
      <RadioGroup
        aria-label="How you join"
        onValueChange={(value) => setMode(value as Mode)}
        value={mode}
      >
        {modes.map((option) => (
          <RadioOption
            key={option.value}
            label={option.label}
            value={option.value}
          />
        ))}
      </RadioGroup>
      {mode === "team" ? (
        <Field label="Team name">
          <Input
            onChange={(event) => setTeamName(event.currentTarget.value)}
            value={teamName}
          />
        </Field>
      ) : null}
      {mode === "join-team" ? (
        <Field
          hint="Your captain sees it on their league page"
          label="Team code"
        >
          <Input
            autoCapitalize="characters"
            onChange={(event) => setJoinCode(event.currentTarget.value)}
            value={joinCode}
          />
        </Field>
      ) : null}
      <p className="lgw-quiet">
        {mode === "sub"
          ? "Free. A captain can ask you to fill in for a week."
          : mode === "join-team" && season.priceBasis === "team"
            ? "Your captain has paid for the team."
            : `${priceLine(season)}. Paid by card at checkout.`}
      </p>
      {error ? (
        <Notice role="alert" tone="danger">
          {error}
        </Notice>
      ) : null}
      <Button
        block
        disabled={!ready}
        loading={busy}
        size="lg"
        type="submit"
        variant="primary"
      >
        {mode === "sub"
          ? "Join the sub list"
          : season.registration.waitlist
            ? "Join the waitlist"
            : "Join the league"}
      </Button>
    </form>
  );
}
