/**
 * My teams (TEAMS-APP), in People (Students for a coach): the published
 * program teams the coach is on (`operator.trainingTeams.myTeams`), each
 * with its colour, the coach's role, the next practice, the coaches and the
 * roster in full names. A player on the club's roster opens their page.
 * Preview builds read the demo club (`@duna/core/demo/training-teams`).
 * Drafts never show here: they are HQ's.
 */
import type { TrainingTeamsMyTeams } from "@duna/api";
import { trainingTeamsDemo } from "@duna/core/demo/training-teams";
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import {
  EmptyState,
  Icon,
  LoadingState,
  Text,
  useTheme,
} from "@duna/ui/native";
import { teamColour } from "@duna/ui/native/identity";
import { usePane } from "@duna/ui/native/layout";
import { useProRuntime } from "../../../runtime";
import { useShell } from "../../app/ShellContext";
import { Card, Row, StatusChip } from "../../app/ui";
import { Avatar } from "../../shared/Avatar";
import { FailureView, PaneScroll } from "../availability/parts";
import { classifyFailure, type Failure } from "../session/failure";
import { useRoster } from "../people/use-roster";

type MyTeam = TrainingTeamsMyTeams["items"][number];

function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return (
    (words[0]?.[0] ?? "?") + (words.length > 1 ? words.at(-1)![0]! : "")
  ).toUpperCase();
}

/** "Mon, Dec 7 · 4:30 PM", in the practice's own timezone. */
export function practiceWhen(practice: {
  readonly startsAt: string;
  readonly timezone: string;
}): string {
  const at = new Date(practice.startsAt);
  const format = (options: Intl.DateTimeFormatOptions) => {
    try {
      return new Intl.DateTimeFormat("en-US", {
        ...options,
        timeZone: practice.timezone,
      }).format(at);
    } catch {
      return new Intl.DateTimeFormat("en-US", options).format(at);
    }
  };
  return `${format({ weekday: "short", month: "short", day: "numeric" })} · ${format({ hour: "numeric", minute: "2-digit" })}`;
}

export function roleWords(role: MyTeam["role"]): string {
  return role === "head" ? "Head coach" : "Assistant coach";
}

function useMyTeams() {
  const runtime = useProRuntime();
  const preview = runtime.mode === "preview" || !runtime.client;
  const [teams, setTeams] = useState<readonly MyTeam[] | undefined>(
    preview ? trainingTeamsDemo.myTeams.items : undefined,
  );
  const [failure, setFailure] = useState<Failure>();
  const load = useCallback(async () => {
    if (preview || !runtime.client) {
      setTeams(trainingTeamsDemo.myTeams.items);
      return;
    }
    setFailure(undefined);
    try {
      const next = await runtime.client.operator.trainingTeams.myTeams.query();
      setTeams(next.items);
    } catch (error) {
      setFailure(classifyFailure(error, "pro.teams.load_failed"));
    }
  }, [preview, runtime.client]);
  useEffect(() => {
    void load();
  }, [load]);
  return { teams, failure, reload: load };
}

function TeamCard({ team }: { readonly team: MyTeam }) {
  const shell = useShell();
  const roster = useRoster();
  const { colors, tokens } = useTheme();
  const colour = teamColour(team.colourKey, tokens);
  const next = team.nextPractices[0];
  const coaches = [
    ...(team.headCoach ? [{ ...team.headCoach, role: "Head coach" }] : []),
    ...team.assistants.map((person) => ({
      ...person,
      role: "Assistant coach",
    })),
  ];
  return (
    <Card style={{ gap: tokens.space["3"] }} testID={`my-team-${team.teamId}`}>
      <View style={styles.row}>
        <View
          accessibilityLabel={`Team colour ${colour.name}`}
          accessible
          style={[styles.swatch, { backgroundColor: colour.swatch }]}
        />
        <View style={styles.flex}>
          <Text accessibilityRole="header" variant="phone-heading">
            {team.name}
          </Text>
          <Text tone="text-2" variant="phone-meta">
            {`${team.programTitle} · ${team.organizationName}`}
          </Text>
        </View>
        <StatusChip label={roleWords(team.role)} tone="text-2" />
      </View>
      <View style={[styles.row, { gap: tokens.space["2"] }]}>
        <Icon name="schedule" size="inline" tone="text-2" />
        <Text style={styles.flex} variant="phone-meta" weight={600}>
          {next
            ? `Next practice ${practiceWhen(next)}${next.venueName ? ` · ${next.venueName}` : ""}`
            : "No practice on the calendar yet"}
        </Text>
      </View>
      <View style={{ gap: tokens.space["1"] }}>
        <Text tone="text-2" variant="phone-meta" weight={600}>
          Coaches
        </Text>
        {coaches.length ? (
          coaches.map((coach) => (
            <View
              accessibilityLabel={`${coach.displayName}, ${coach.role}`}
              accessible
              key={coach.personId}
              style={[styles.row, { minHeight: 44 }]}
            >
              <Avatar
                id={coach.personId}
                initials={coach.initials ?? initialsOf(coach.displayName)}
                size={32}
                url={coach.avatarUrl}
              />
              <Text style={styles.flex} variant="phone-body">
                {coach.displayName}
              </Text>
              <Text tone="text-2" variant="phone-meta">
                {coach.role}
              </Text>
            </View>
          ))
        ) : (
          <Text tone="text-2" variant="phone-meta">
            No coaches set yet.
          </Text>
        )}
      </View>
      <View
        style={{
          gap: tokens.space["1"],
          paddingTop: tokens.space["2"],
          borderTopColor: colors.line,
          borderTopWidth: StyleSheet.hairlineWidth,
        }}
      >
        <Text tone="text-2" variant="phone-meta" weight={600}>
          {`Roster · ${team.players.length} ${team.players.length === 1 ? "player" : "players"}`}
        </Text>
        {team.players.map((player) => {
          const onRoster = Boolean(roster.member(player.personId));
          const avatar = (
            <Avatar
              id={player.personId}
              initials={player.initials ?? initialsOf(player.displayName)}
              size={32}
              url={player.avatarUrl}
            />
          );
          return onRoster ? (
            // The row's own padding sits outside the card's edge, so the
            // avatar lines up with the rows that do not open a page.
            <View
              key={player.personId}
              style={{ marginHorizontal: -tokens.space["4"] }}
            >
              <Row
                leading={avatar}
                onPress={() =>
                  shell.open("people", { personId: player.personId })
                }
                title={player.displayName}
              />
            </View>
          ) : (
            <View
              accessibilityLabel={player.displayName}
              accessible
              key={player.personId}
              style={[styles.row, { minHeight: 44 }]}
            >
              {avatar}
              <Text style={styles.flex} variant="phone-body">
                {player.displayName}
              </Text>
            </View>
          );
        })}
      </View>
    </Card>
  );
}

export function MyTeamsScreen() {
  const { teams, failure, reload } = useMyTeams();
  const pane = usePane();
  const wide = pane.width >= 720;
  let body;
  if (teams?.length)
    body = (
      <View style={wide ? styles.columns : styles.stack}>
        {teams.map((team) => (
          <View key={team.teamId} style={wide ? styles.half : null}>
            <TeamCard team={team} />
          </View>
        ))}
      </View>
    );
  else if (teams)
    body = (
      <EmptyState
        text="When a program's teams are published and you coach one, it shows here with its roster and next practice."
        title="No teams yet"
      />
    );
  else if (failure)
    body = (
      <FailureView
        failure={failure}
        onRetry={() => void reload()}
        what="your teams"
      />
    );
  else
    body = (
      <LoadingState
        count={3}
        label="Loading your teams"
        loading
        skeleton="card"
      />
    );
  return <PaneScroll testID="my-teams">{body}</PaneScroll>;
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  swatch: { width: 14, height: 14, borderRadius: 7 },
  stack: { gap: 16 },
  columns: { flexDirection: "row", flexWrap: "wrap", gap: 16 },
  half: { flexBasis: "48%", flexGrow: 1 },
});
