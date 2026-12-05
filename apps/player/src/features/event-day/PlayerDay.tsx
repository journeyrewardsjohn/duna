/**
 * A player's or a team's day in an event (`public.live.eventPlayerDay`):
 * where they are now on a Night court surface, then today in order, what the
 * format fixes next (no odds), and results, newest first. Privacy is exactly
 * what the server returns: a junior is "First L." with no photo, and a
 * hidden player has no page at all.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { report } from "@duna/observability";
import { useCallback, useContext, useEffect, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import {
  ErrorState,
  Glass,
  LoadingState,
  PathBranch,
  Rise,
  StatusChip,
  Surface,
  SyncStatus,
  Text,
  TimelineRow,
  Title,
  useHaptics,
  useLivePoll,
  useTheme,
} from "@duna/ui/native";
import { usePlayerRuntime } from "../../../runtime";
import { Button } from "../messages/parts";
import { clockText, eventDayView } from "./day-model";
import { RouteFocusContext, useShell } from "../../app/ShellContext";
import { MatchLink, Section, SurfaceTopRow, TeamAvatars } from "./parts";
import { previewSubjectDay } from "./preview-event-day";
import { subjectKey, type DaySubject } from "./PlayerDay.subject";

export { parseSubject, subjectKey, type DaySubject } from "./PlayerDay.subject";
import type { PublicPlayerDay } from "./types";

const pinKey = (slug: string) => `duna.live.pins.v1:${slug}`;

/** Following a team: stored for a signed-in person, so its notices arrive. */
function useFollow(sessionId: string | undefined, teamId: string | undefined) {
  const runtime = usePlayerRuntime();
  const haptics = useHaptics();
  const client = runtime.client;
  const [following, setFollowing] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  useEffect(() => {
    if (!sessionId || !teamId) return;
    let active = true;
    if (!client) {
      // Preview builds have no account: the pin stays on this phone.
      void AsyncStorage.getItem(pinKey(sessionId))
        .then((raw) => {
          if (active)
            setFollowing(
              (JSON.parse(raw ?? "[]") as string[]).includes(teamId),
            );
        })
        .catch(() => active && setFollowing(false));
      return () => {
        active = false;
      };
    }
    void client.player.live.follows
      .query({ sessionId })
      .then((answer) => active && setFollowing(answer.teamIds.includes(teamId)))
      .catch(() => active && setFollowing(false));
    return () => {
      active = false;
    };
  }, [client, sessionId, teamId]);
  const toggle = useCallback(() => {
    if (!sessionId || !teamId || following === null) return;
    const next = !following;
    setBusy(true);
    setProblem(undefined);
    const done = client
      ? (next
          ? client.player.live.followTeam.mutate({ sessionId, teamId })
          : client.player.live.unfollowTeam.mutate({ sessionId, teamId })
        ).then((answer) => answer.teamIds.includes(teamId))
      : AsyncStorage.getItem(pinKey(sessionId)).then(async (raw) => {
          const pins = new Set(JSON.parse(raw ?? "[]") as string[]);
          if (next) pins.add(teamId);
          else pins.delete(teamId);
          await AsyncStorage.setItem(
            pinKey(sessionId),
            JSON.stringify([...pins]),
          );
          return next;
        });
    void done
      .then((value) => {
        setFollowing(value);
        haptics.confirmed(1);
      })
      .catch((reason: unknown) => {
        haptics.refused();
        setProblem(
          `That did not save. Try again. Reference ${report(reason, {
            event: "player.live.follow.failed",
          })}`,
        );
      })
      .finally(() => setBusy(false));
  }, [client, following, haptics, sessionId, teamId]);
  return { following, busy, problem, toggle };
}

export function PlayerDay({
  slug,
  subject,
  embedded = false,
  topInset = 0,
}: {
  readonly slug: string;
  readonly subject: DaySubject;
  /** Beside the search results (wide): no Back row, a rounded surface. */
  readonly embedded?: boolean;
  readonly topInset?: number;
}) {
  const runtime = usePlayerRuntime();
  const shell = useShell();
  const focused = useContext(RouteFocusContext);
  const { colors, tokens } = useTheme();
  const reader = runtime.publicClient ?? runtime.client;
  const preview = runtime.mode === "preview";
  const [day, setDay] = useState<PublicPlayerDay>();
  const [failure, setFailure] = useState<{
    readonly reference: string;
    readonly gone: boolean;
    readonly offline: boolean;
  }>();
  // When the day on screen was last good, and whether the last read failed.
  const [goodAt, setGoodAt] = useState<string>();
  const key = subjectKey(subject);

  useEffect(() => {
    setDay(undefined);
    setFailure(undefined);
    setGoodAt(undefined);
    if (!preview) return;
    setDay(previewSubjectDay(subject, Date.now()));
  }, [key, preview, slug]);

  const { refresh } = useLivePoll(
    async (signal) => {
      if (!reader) return;
      try {
        const answer = await reader.public.live.eventPlayerDay.query(
          { slug, subject },
          { signal },
        );
        if (signal.aborted) return;
        setDay(answer);
        setFailure(undefined);
        setGoodAt(new Date().toISOString());
      } catch (reason) {
        if (signal.aborted) return;
        const code = (reason as { data?: { code?: string } }).data?.code;
        const gone = code === "NOT_FOUND" || code === "FORBIDDEN";
        setFailure({
          gone,
          // No code at all is a dropped connection.
          offline: !code,
          reference:
            gone || !code
              ? ""
              : report(reason, { event: "player.live.player-day.failed" }),
        });
        throw reason;
      }
    },
    {
      // Covered by a pushed screen, it keeps what it shows and reads again
      // when the person comes back to it.
      enabled: !preview && focused && Boolean(reader),
      baseMs: 10_000,
      resetKey: key,
    },
  );

  const view = useMemo(
    () => (day ? eventDayView({ day, self: false }) : null),
    [day],
  );
  const entry = day?.entries[0];
  const follow = useFollow(day?.event.id, entry?.team?.id);
  const results = view?.rows.filter((row) => row.state === "done").reverse();
  const today = view?.rows.filter((row) => row.state !== "done");
  const name = day?.person.name ?? "";
  const answer = view?.answer;

  return (
    <View style={{ gap: tokens.space["5"] }} testID="player-day">
      <Surface
        radius={embedded ? "panel" : "none"}
        style={{
          paddingTop: topInset + tokens.space["2"],
          paddingHorizontal: tokens.space["4"],
          paddingBottom: tokens.space["5"],
          gap: tokens.space["4"],
        }}
        variant="night-court"
      >
        {embedded ? null : <SurfaceTopRow />}
        {day && view ? (
          <Rise>
            <View style={{ gap: tokens.space["4"] }}>
              <View style={[styles.who, { gap: tokens.space["3"] }]}>
                <TeamAvatars
                  ground={tokens.brand["night-court"]}
                  name={name}
                  size={48}
                />
                <View style={styles.fill}>
                  {embedded ? (
                    <Text
                      accessibilityRole="header"
                      style={{ color: colors["on-sf"] }}
                      variant="phone-heading"
                    >
                      {name}
                    </Text>
                  ) : /\d/.test(name) ? (
                    <Text
                      accessibilityRole="header"
                      style={{ color: colors["on-sf"] }}
                      variant="heading-24"
                    >
                      {name}
                    </Text>
                  ) : (
                    <Title size={30} style={{ color: colors["on-sf"] }}>
                      {name}
                    </Title>
                  )}
                  <Text
                    style={{ color: colors["on-sf-muted"] }}
                    variant="phone-meta"
                  >
                    {[
                      subject.kind === "player" ? entry?.team?.name : undefined,
                      entry?.division.name,
                      day.event.title,
                    ]
                      .filter(Boolean)
                      .join(", ")}
                  </Text>
                </View>
              </View>
              <Glass>
                <View style={{ gap: tokens.space["1"] }}>
                  <Text
                    style={{ color: colors["on-sf-muted"] }}
                    variant="micro"
                    weight={600}
                  >
                    {view.before ? "First match" : "Right now"}
                  </Text>
                  <Text
                    style={{ color: colors["on-sf"] }}
                    testID="player-now"
                    variant="heading-20"
                  >
                    {answer?.kind === "court"
                      ? `${answer.courtName}, ${
                          answer.state === "live"
                            ? "playing now"
                            : answer.state === "called"
                              ? "called"
                              : view.before
                                ? "first match"
                                : "up next"
                        }`
                      : answer?.kind === "no-court"
                        ? "Waiting for a court"
                        : answer?.kind === "done"
                          ? answer.headline
                          : "No match yet"}
                  </Text>
                  <Text
                    style={{ color: colors["on-sf-muted"] }}
                    variant="phone-meta"
                  >
                    {answer?.kind === "court" || answer?.kind === "no-court"
                      ? [
                          answer.time,
                          `against ${answer.opponent}`,
                          answer.delayed,
                        ]
                          .filter(Boolean)
                          .join(", ")
                      : answer?.kind === "done"
                        ? answer.line
                        : ""}
                  </Text>
                  {view.published ? (
                    <Text
                      style={{ color: colors["on-sf-muted"] }}
                      testID="player-published"
                      variant="phone-meta"
                    >
                      {view.published}
                    </Text>
                  ) : null}
                  {view.courtsHidden ? (
                    <Text
                      style={{ color: colors["on-sf-muted"] }}
                      testID="player-courts-hidden"
                      variant="phone-meta"
                    >
                      The club shows court numbers to players in the event only.
                    </Text>
                  ) : null}
                </View>
              </Glass>
              {failure && !failure.gone && goodAt ? (
                // The last read failed: what shows is the last good answer.
                <View style={styles.sync} testID="player-day-stale">
                  <SyncStatus
                    asOf={clockText(goodAt, day.event.timezone)}
                    failedText={`We couldn't refresh this. Showing ${clockText(goodAt, day.event.timezone)}.`}
                    reference={failure.reference || undefined}
                    state={failure.offline ? "offline" : "failed"}
                  />
                </View>
              ) : null}
            </View>
          </Rise>
        ) : failure ? (
          <Text
            accessibilityRole="header"
            style={{ color: colors["on-sf"] }}
            variant="phone-heading"
          >
            {failure.gone ? "No player page" : "Could not load"}
          </Text>
        ) : (
          <View style={{ minHeight: 150, justifyContent: "center" }}>
            <LoadingState label="Finding their day" loading skeleton="row" />
          </View>
        )}
      </Surface>
      <View
        style={{ paddingHorizontal: tokens.space["4"], gap: tokens.space["6"] }}
      >
        {failure && !day ? (
          failure.gone ? (
            <Text tone="text-2" variant="phone-body">
              This player is not shown in event search. Their matches still
              appear under their team's name.
            </Text>
          ) : (
            <ErrorState
              compact
              onRetry={refresh}
              reference={failure.reference || undefined}
              text={
                failure.offline
                  ? "No connection. This page opens once the phone is back online."
                  : "We couldn't reach the schedule."
              }
              title="Could not load this player"
            />
          )
        ) : null}
        {entry?.team && follow.following !== null ? (
          <View style={{ gap: tokens.space["2"] }}>
            <Button
              busy={follow.busy}
              icon={follow.following ? "check" : "plus"}
              kind={follow.following ? "quiet" : "primary"}
              label={
                follow.following
                  ? `Following ${entry.team.name}`
                  : `Follow ${entry.team.name}`
              }
              onPress={follow.toggle}
              testID="player-follow"
            />
            <Text tone="text-2" variant="phone-meta">
              {follow.problem ??
                (preview
                  ? "Pinned on this phone. Signed in, following also brings this team's court, time and result notices."
                  : follow.following
                    ? "You get this team's court, time and result notices. Tap to stop."
                    : "Get this team's court, time and result notices.")}
            </Text>
          </View>
        ) : null}
        {today?.length ? (
          <Section title="Today">
            <View>
              {today.map((row, index) => (
                <MatchLink
                  key={row.id}
                  label={`${row.time}. ${row.title}. ${row.detail}. ${row.status.text}.`}
                  onOpen={() => shell.openEventMatch(slug, row.id)}
                  testID={`player-match-${row.id}`}
                >
                  <TimelineRow
                    detail={row.detail}
                    last={index === today.length - 1}
                    state={row.state}
                    status={
                      <StatusChip size="sm" tone={row.status.tone}>
                        {row.status.text}
                      </StatusChip>
                    }
                    time={row.time}
                    title={row.title}
                  />
                </MatchLink>
              ))}
            </View>
          </Section>
        ) : null}
        {view?.entries[0]?.next ? (
          <Section
            note={
              view.entries[0].next.summary ??
              "Only what the format fixes. No odds and no predictions."
            }
            title="What happens next"
          >
            <View style={{ gap: tokens.space["2"] }}>
              {view.entries[0].next.branches.map((branch) => (
                <PathBranch
                  condition={branch.condition}
                  detail={branch.detail}
                  key={branch.id}
                  lead={branch.lead}
                  outcome={branch.outcome}
                  then={branch.then}
                />
              ))}
            </View>
          </Section>
        ) : null}
        {results?.length ? (
          <Section title="Results">
            <View>
              {results.map((row, index) => (
                <MatchLink
                  key={row.id}
                  label={`${row.time}. ${row.title}. ${row.detail}. ${row.status.text}.`}
                  onOpen={() => shell.openEventMatch(slug, row.id)}
                  testID={`player-result-${row.id}`}
                >
                  <TimelineRow
                    detail={row.detail}
                    last={index === results.length - 1}
                    state="done"
                    status={
                      <StatusChip size="sm" tone={row.status.tone}>
                        {row.status.text}
                      </StatusChip>
                    }
                    time={row.time}
                    title={row.title}
                  />
                </MatchLink>
              ))}
            </View>
          </Section>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  who: { flexDirection: "row", alignItems: "center" },
  sync: { flexDirection: "row" },
  fill: { flex: 1, minWidth: 0 },
});
