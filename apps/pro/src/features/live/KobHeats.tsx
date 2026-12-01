/**
 * King / Queen of the Beach heats inside Courts: the controls the old
 * tournament desk had, on the new parts. A heat's points are stepped per
 * team (`adjustKobHeatScore`), a round is locked and its top teams advanced
 * (`completeKobHeat`), and a rotating-partner division builds its next round
 * from each player's points (`advanceIndividualKobStage`). The procedures and
 * what they record are unchanged.
 */
import * as Crypto from "expo-crypto";
import { useCallback, useEffect, useState } from "react";
import { View } from "react-native";
import {
  ScoreStepper,
  StatusChip,
  Text,
  useHaptics,
  useTheme,
} from "@duna/ui/native";
import { useProRuntime } from "../../../runtime";
import { ConfirmSheet } from "../session/ConfirmSheet";
import { classifyFailure, type Failure } from "../session/failure";
import { ActionButton, Notice } from "../session/parts";
import type { Competition, CompetitionMatch, DivisionDetail } from "./types";

type Division = Competition["divisions"][number];

export function isKob(division: Division): boolean {
  return (
    division.format.startsWith("kob-") ||
    division.matches.some((match) => Boolean(match.heat))
  );
}

/** The event's competition snapshot, re-read when the desk's version moves. */
export function useCompetition(
  sessionId: string | undefined,
  version: string | undefined,
  enabled: boolean,
) {
  const { client } = useProRuntime();
  const [competition, setCompetition] = useState<Competition>();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!client || !sessionId || !enabled) {
      setCompetition(undefined);
      return;
    }
    let active = true;
    void client.operator.tournamentCompetition
      .query({ sessionId })
      .then((answer) => active && setCompetition(answer))
      // A role that cannot read the draw simply has no heats to run.
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [client, enabled, sessionId, version, tick]);
  return {
    competition,
    reload: useCallback(() => setTick((value) => value + 1), []),
  };
}

function Heat({
  match,
  live,
  canScore,
  onChanged,
}: {
  readonly match: CompetitionMatch;
  readonly live: boolean;
  readonly canScore: boolean;
  readonly onChanged: () => void;
}) {
  const { client } = useProRuntime();
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure>();
  const [locking, setLocking] = useState(false);
  const heat = match.heat!;
  const complete = match.status === "complete";
  const adjust = (teamId: string, delta: 1 | -1) => {
    if (!client || busy) return;
    setBusy(true);
    setFailure(undefined);
    void client.operator.adjustKobHeatScore
      .mutate({
        matchId: match.id,
        teamId,
        delta,
        idempotencyKey: Crypto.randomUUID(),
      })
      .then(onChanged)
      .catch((error: unknown) => {
        haptics.refused();
        setFailure(classifyFailure(error, "pro.live.heat-score.failed"));
      })
      .finally(() => setBusy(false));
  };
  return (
    <View
      style={{
        gap: tokens.space["3"],
        padding: tokens.space["4"],
        borderRadius: tokens.radius["2xl"],
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.line,
      }}
      testID={`heat-${match.id}`}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Text style={{ flex: 1 }} variant="phone-heading">
          {match.label}
        </Text>
        <StatusChip
          tone={match.status === "live" ? "live" : complete ? "ok" : "neutral"}
        >
          {match.status === "live"
            ? "Live"
            : complete
              ? "Final"
              : "Not started"}
        </StatusChip>
      </View>
      <Text tone="text-2" variant="phone-meta">
        {`${heat.durationMinutes} minute round. The top ${heat.advanceCount} advance.${match.courtName ? ` ${match.courtName}.` : ""}`}
      </Text>
      {heat.participants.length === 0 ? (
        <Text tone="text-2" variant="phone-body">
          Qualifiers appear when the round before closes.
        </Text>
      ) : (
        heat.participants.map((participant) => (
          <View key={participant.team.id} style={{ gap: tokens.space["1"] }}>
            <Text tone="text-2" variant="micro" weight={600}>
              {`${participant.rank}. ${participant.advances ? "On the advancing line" : "Chasing"}`}
            </Text>
            <ScoreStepper
              disabled={!canScore || !live || complete || busy}
              min={0}
              onChange={(_next, delta) => adjust(participant.team.id, delta)}
              team={participant.team.name}
              value={participant.points}
            />
          </View>
        ))
      )}
      {failure ? (
        <Notice
          text={
            failure.kind === "offline"
              ? "No connection. The point was not saved."
              : (failure.message ??
                `Reference ${failure.reference ?? "unknown"}`)
          }
          title="That point did not save"
          tone="danger"
        />
      ) : null}
      {canScore && live && !complete && heat.participants.length > 1 ? (
        <ActionButton
          icon="trophy"
          label="Lock results and advance"
          onPress={() => setLocking(true)}
          testID={`heat-lock-${match.id}`}
        />
      ) : null}
      <ConfirmSheet
        description={`The top ${heat.advanceCount} teams advance. This freezes the round and opens the next one.`}
        event="pro.live.heat-complete.failed"
        onClose={() => setLocking(false)}
        onDone={onChanged}
        perform={async (idempotencyKey) => {
          await client!.operator.completeKobHeat.mutate({
            matchId: match.id,
            reason: "KOB round closed by the courtside operator.",
            confirmed: true,
            idempotencyKey,
          });
        }}
        tier={2}
        title={`Close ${match.label}?`}
        verb="Close round"
        cancelLabel="Keep scoring"
        visible={locking}
      />
    </View>
  );
}

/** A rotating-partner division: build the next round from the points. */
function Progression({
  division,
  onChanged,
}: {
  readonly division: Division;
  readonly onChanged: () => void;
}) {
  const { client } = useProRuntime();
  const { tokens } = useTheme();
  const [detail, setDetail] = useState<DivisionDetail>();
  const [building, setBuilding] = useState(false);
  useEffect(() => {
    if (!client) return;
    let active = true;
    void client.operator.divisionDetail
      .query({ divisionId: division.id })
      .then((answer) => active && setDetail(answer))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [client, division.id, division.matches.length]);
  if (detail?.division.kobConfig?.entryMode !== "individual" || !detail.bracket)
    return null;
  const built =
    (detail.bracket.structure as { generatedStageCount?: number } | undefined)
      ?.generatedStageCount ?? 0;
  const configured = detail.division.kobConfig.stages.length;
  return (
    <View style={{ gap: tokens.space["2"] }}>
      <Text variant="phone-body" weight={600}>
        Rotating-partner progression
      </Text>
      <Text tone="text-2" variant="phone-meta">
        {`${built} of ${configured} rounds built. Finish the current matches, then seed the next round from each player's rally-point total.`}
      </Text>
      {built < configured ? (
        <ActionButton
          label="Build next round"
          onPress={() => setBuilding(true)}
          testID="kob-build-next"
        />
      ) : (
        <StatusChip tone="ok">All rounds built</StatusChip>
      )}
      <ConfirmSheet
        description="Seeds the next round from each player's points so far. The finished round's results are final."
        event="pro.live.kob-advance.failed"
        onClose={() => setBuilding(false)}
        onDone={onChanged}
        perform={async (idempotencyKey) => {
          await client!.operator.advanceIndividualKobStage.mutate({
            divisionId: division.id,
            reason: "Completed KOB round advanced by the courtside operator.",
            confirmed: true,
            idempotencyKey,
          });
        }}
        tier={2}
        title="Build the next round?"
        verb="Build next round"
        visible={building}
      />
    </View>
  );
}

export function KobHeats({
  competition,
  canScore,
  onChanged,
}: {
  readonly competition: Competition | undefined;
  readonly canScore: boolean;
  readonly onChanged: () => void;
}) {
  const { tokens } = useTheme();
  const divisions = (competition?.divisions ?? []).filter(isKob);
  if (!competition || divisions.length === 0) return null;
  const live = competition.session.status === "live";
  return (
    <View style={{ gap: tokens.space["4"] }} testID="kob-heats">
      {divisions.map((division) => {
        const standings = division.kobStandings?.at(-1);
        return (
          <View key={division.id} style={{ gap: tokens.space["3"] }}>
            <Text accessibilityRole="header" variant="phone-heading">
              {`${division.name}: heats`}
            </Text>
            {canScore ? (
              <Progression division={division} onChanged={onChanged} />
            ) : null}
            {standings ? (
              <View style={{ gap: tokens.space["1"] }}>
                <Text tone="text-2" variant="phone-meta" weight={600}>
                  {`${standings.name}: individual points${standings.complete ? ", final" : ""}`}
                </Text>
                {standings.players.slice(0, 8).map((player) => (
                  <View
                    key={player.personId}
                    style={{ flexDirection: "row", gap: tokens.space["2"] }}
                  >
                    <Text
                      style={{ width: 24 }}
                      tabular
                      tone="text-2"
                      variant="phone-meta"
                    >
                      {String(player.rank)}
                    </Text>
                    <Text style={{ flex: 1 }} variant="phone-body">
                      {player.name}
                    </Text>
                    <Text tone="text-2" variant="phone-meta">
                      {`${player.wins} wins`}
                    </Text>
                    <Text
                      family="mono"
                      tabular
                      variant="phone-body"
                      weight={600}
                    >
                      {String(player.points)}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}
            {division.matches
              .filter((match) => match.heat)
              .map((match) => (
                <Heat
                  canScore={canScore}
                  key={match.id}
                  live={live}
                  match={match}
                  onChanged={onChanged}
                />
              ))}
          </View>
        );
      })}
    </View>
  );
}
