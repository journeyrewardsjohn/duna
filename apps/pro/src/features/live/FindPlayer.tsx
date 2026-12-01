/**
 * Find a player, for the people running the day (`operator.live.
 * eventPlayers`): the same search as the player's, with full names, whether
 * they are checked in, whether they opened their court call, and "Call to
 * court". Debounced, a newer search abandons the older request, and the
 * previous results stay while the next ones load (`useLiveSearch`).
 *
 * A scorer's search answers only for their own court (the server's rule).
 * Check-in is by the player's pass: "Check in" opens the pass scanner.
 */
import { useEffect, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import {
  EmptyState,
  ErrorState,
  Icon,
  PermissionDeniedState,
  Rise,
  StatusChip,
  Text,
  UpdatingLine,
  useLiveSearch,
  useTheme,
} from "@duna/ui/native";
import { useProRuntime } from "../../../runtime";
import { Avatar } from "../../shared/Avatar";
import { peekDevParam } from "../dev/dev-params";
import { ConfirmSheet } from "../session/ConfirmSheet";
import { DunaTextInput } from "../session/duna-text";
import { classifyFailure } from "../session/failure";
import { ActionButton, Notice } from "../session/parts";
import { canCallPlayer, staffFacts, staffStatus } from "./find-player-model";
import { previewStaffSearch } from "./preview-desk";
import type { LiveDesk, StaffPlayer } from "./types";

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return (
    (words[0]?.[0] ?? "") + (words.length > 1 ? (words.at(-1)?.[0] ?? "") : "")
  ).toUpperCase();
}

export function FindPlayer({
  desk,
  onCheckIn,
  onChanged,
  applyPreview,
}: {
  readonly desk: LiveDesk;
  readonly onCheckIn: () => void;
  readonly onChanged: () => void;
  readonly applyPreview: (change: string) => void;
}) {
  const { client, mode } = useProRuntime();
  const { colors, tokens } = useTheme();
  const preview = mode === "preview";
  const [calling, setCalling] = useState<StaffPlayer | null>(null);
  const [note, setNote] = useState<string>();
  const search = useLiveSearch<StaffPlayer>(async (query, signal) => {
    if (preview) return previewStaffSearch(query, desk);
    if (!client) return [];
    const answer = await client.operator.live.eventPlayers.query(
      { sessionId: desk.event.id, query },
      { signal },
    );
    return answer.results;
  });
  const seed = preview ? peekDevParam("q") : undefined;
  const setQuery = search.setQuery;
  useEffect(() => {
    if (seed) setQuery(seed);
  }, [seed, setQuery]);
  const failure = useMemo(
    () =>
      search.status === "failed"
        ? classifyFailure(search.error, "pro.live.search.failed")
        : undefined,
    [search.status, search.error],
  );
  const timezone = desk.event.timezone;
  return (
    <View style={{ gap: tokens.space["3"] }} testID="pro-find-player">
      <View
        style={[
          styles.field,
          {
            gap: tokens.space["2"],
            paddingHorizontal: tokens.space["4"],
            borderRadius: tokens.radius.pill,
            borderColor: colors.line,
            backgroundColor: colors.surface,
          },
        ]}
      >
        <Icon name="search" size="control" tone="text-2" />
        <DunaTextInput
          accessibilityLabel="Search players and teams"
          autoCapitalize="words"
          autoCorrect={false}
          autoFocus={!seed}
          clearButtonMode="while-editing"
          onChangeText={search.setQuery}
          placeholder="A first name, a last name or a team"
          returnKeyType="search"
          style={styles.input}
          testID="pro-search-input"
          value={search.query}
        />
      </View>
      <UpdatingLine active={search.status === "loading"} label="Searching" />
      {note ? <Notice title={note} tone="positive" /> : null}
      {failure ? (
        failure.kind === "denied" ? (
          <PermissionDeniedState
            what="this event's player search"
            who="a director at your club"
          />
        ) : (
          <ErrorState
            compact
            onRetry={search.retry}
            reference={failure.reference}
            text={
              failure.kind === "offline"
                ? "No connection. Earlier results are still below."
                : "We couldn't search the event. Earlier results are still below."
            }
            title="Search did not go through"
          />
        )
      ) : null}
      {search.status === "short" ? (
        <EmptyState
          compact
          text={
            desk.scope === "assigned"
              ? "Type two letters. You see the players on your court."
              : "Type two letters. Each result shows the court, check-in and whether they opened their court call."
          }
          title="Who are you looking for?"
        />
      ) : search.results.length ? (
        <Rise trigger={search.answered}>
          <View style={{ gap: tokens.space["2"] }}>
            {search.results.map((player) => {
              const words = staffStatus(player, timezone);
              return (
                <View
                  key={player.personId}
                  style={{
                    gap: tokens.space["3"],
                    padding: tokens.space["3"],
                    borderRadius: tokens.radius.xl,
                    borderWidth: 1,
                    borderColor: colors.line,
                    backgroundColor: colors.surface,
                  }}
                  testID={`pro-player-${player.personId}`}
                >
                  <View style={[styles.row, { gap: tokens.space["3"] }]}>
                    <Avatar
                      id={player.personId}
                      initials={initials(player.name)}
                    />
                    <View style={styles.flex}>
                      <Text variant="phone-body" weight={600}>
                        {player.name}
                      </Text>
                      <Text tone="text-2" variant="phone-meta">
                        {`${player.team.name}, ${player.division.name}${player.junior ? ". Junior" : ""}`}
                      </Text>
                    </View>
                    <StatusChip tone={words.tone}>{words.text}</StatusChip>
                  </View>
                  <View style={[styles.row, { gap: tokens.space["2"] }]}>
                    <Icon
                      name={player.checkedInAt ? "check" : "clock"}
                      size="inline"
                      tone={player.checkedInAt ? "positive" : "text-2"}
                    />
                    <Text
                      style={styles.flex}
                      tone="text-2"
                      variant="phone-meta"
                    >
                      {staffFacts(player, timezone)}
                    </Text>
                  </View>
                  {desk.scope === "all" ? (
                    <View style={[styles.row, { gap: tokens.space["2"] }]}>
                      {canCallPlayer(player, desk) ? (
                        <ActionButton
                          icon="phone-bubble"
                          kind="primary"
                          label={
                            player.status.kind === "called"
                              ? "Call again"
                              : "Call to court"
                          }
                          onPress={() => setCalling(player)}
                          style={styles.flex}
                          testID={`pro-call-${player.personId}`}
                        />
                      ) : null}
                      {player.checkedInAt ? null : (
                        <ActionButton
                          icon="pass"
                          label="Check in"
                          hint="Opens the pass scanner"
                          onPress={onCheckIn}
                          style={styles.flex}
                          testID={`pro-checkin-${player.personId}`}
                        />
                      )}
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        </Rise>
      ) : search.status === "ready" ? (
        <EmptyState
          compact
          text="Search matches the start of a first name, a last name or a team."
          title={`No one found for "${search.answered ?? search.query.trim()}"`}
        />
      ) : null}
      {calling ? (
        <ConfirmSheet
          description={`${calling.team.name}'s match on ${calling.status.court?.name ?? "their court"}. Both teams (and the guardian of a junior) get "Go to ${calling.status.court?.name ?? "the court"} now".`}
          event="pro.live.call.failed"
          onClose={() => setCalling(null)}
          onDone={onChanged}
          perform={async (idempotencyKey) => {
            if (preview) {
              applyPreview(`call:${calling.matchId}`);
              setNote("Called. This is a preview, so nothing was sent.");
              return;
            }
            const answer = await client!.operator.live.callTeamsToCourt.mutate({
              matchId: calling.matchId!,
              confirmed: true,
              idempotencyKey,
            });
            setNote(
              `Called ${answer.called} ${answer.called === 1 ? "person" : "people"} to ${answer.court.name}: ${answer.notices.sent} sent${
                answer.notices.notConfigured
                  ? `, ${answer.notices.notConfigured} not sent (notices are not set up yet)`
                  : ""
              }.`,
            );
          }}
          testID="pro-call-sheet"
          tier={1}
          title={`Call ${calling.name}'s match`}
          verb="Call teams"
          visible
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
  flex: { flex: 1, minWidth: 0 },
  field: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 52,
    borderWidth: 1,
  },
  input: {
    flex: 1,
    minHeight: 48,
    borderWidth: 0,
    backgroundColor: "transparent",
  },
});
