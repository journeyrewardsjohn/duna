/**
 * A team's page (TEAMS-APP, route `team`): "Meet your team" from the reveal,
 * a moved or coach-changed notice, and Training's team row. The team's name
 * on its own colour with the mark at rest, the coaches, the teammates (a
 * junior as first name and last initial, exactly as `teamPage` returns
 * them), the next practices, and "Replay the reveal". A guardian sees their
 * junior's team (`personId` on the route).
 */
import { useContext } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import {
  EmptyState,
  Glass,
  LoadingState,
  OutcomeMoment,
  Text,
  useTheme,
} from "@duna/ui/native";
import { teamColour } from "@duna/ui/native/identity";
import { usePlayerRuntime } from "../../../runtime";
import { RouteEntryContext, useShell } from "../../app/ShellContext";
import { Card, usePaneEdges } from "../../app/ui";
import { PersonAvatar } from "../../shared/PersonAvatar";
import { SurfaceTopRow } from "../event-day/parts";
import { useReadableInset } from "../score/parts";
import {
  Block,
  CoachLine,
  FailureState,
  PracticeRow,
  TeamTitle,
  coachLines,
} from "./parts";
import { ComingSessions } from "./ComingSessions";
import { rosterLine, teamSessions } from "./teams-model";
import { useTeamPage, useTeams } from "./use-teams";

export function TeamPageScreen() {
  const entry = useContext(RouteEntryContext);
  const shell = useShell();
  const edges = usePaneEdges();
  const inset = useReadableInset(20);
  const { colors, tokens } = useTheme();
  const teamId = entry?.targetId;
  const personId = entry?.personId;
  const { page, loading, failure, reload } = useTeamPage(teamId, personId);
  const { coming } = useTeams();
  const { dashboard } = usePlayerRuntime();
  const sessions = page
    ? teamSessions(coming, page.programId, personId ?? dashboard?.player.id)
    : [];
  // The result that put this person on the team, named by `teamPage`.
  const resultId = page?.resultId;
  const side = {
    paddingLeft: edges.left + inset,
    paddingRight: edges.right + inset,
  };

  const band = (
    <OutcomeMoment
      crossTo={page ? teamColour(page.colourKey, tokens).ground : undefined}
      kind="done"
      play={false}
      size="band"
      style={{
        paddingTop: edges.top + tokens.space["2"],
        paddingBottom: tokens.space["5"],
        ...side,
      }}
      testID="team-band"
      top={
        <SurfaceTopRow
          action={
            resultId
              ? {
                  label: "Replay the reveal",
                  icon: "media-play",
                  onPress: () =>
                    shell.open("teamResult", {
                      targetId: resultId,
                      subject: "replay",
                    }),
                  testID: "team-replay",
                }
              : undefined
          }
        />
      }
    >
      <View
        style={{
          gap: tokens.space["3"],
          paddingTop: tokens.space["3"],
          alignItems: "center",
        }}
      >
        {page ? (
          <>
            <TeamTitle name={page.name} text={page.name} />
            <Text
              style={[styles.centred, { color: colors["on-sf-muted"] }]}
              variant="phone-body"
            >
              {`${page.programTitle} · ${page.organizationName}`}
            </Text>
            {coachLines(page).length ? (
              <Glass
                style={{
                  alignSelf: "stretch",
                  gap: tokens.space["3"],
                  padding: tokens.space["4"],
                }}
                testID="team-coaches"
              >
                {coachLines(page).map((coach, index) => (
                  <CoachLine
                    key={`${coach.name}-${index}`}
                    name={coach.name}
                    role={coach.role}
                    size={index === 0 ? 44 : 36}
                  />
                ))}
              </Glass>
            ) : null}
          </>
        ) : null}
      </View>
    </OutcomeMoment>
  );

  let body;
  if (page) {
    body = (
      <>
        <Block title="Teammates" testID="team-roster">
          <Text tone="text-2" variant="phone-meta">
            {rosterLine(page.players.length)}
          </Text>
          <Card style={{ gap: 0 }}>
            {page.players.map((player, index) => (
              <View
                accessibilityLabel={player.displayName}
                accessible
                key={player.personId}
                style={[
                  styles.row,
                  {
                    minHeight: 56,
                    borderTopColor: colors.line,
                    borderTopWidth: index === 0 ? 0 : StyleSheet.hairlineWidth,
                  },
                ]}
              >
                <PersonAvatar
                  name={player.displayName}
                  photoUrl={player.avatarUrl}
                  size={36}
                />
                <Text style={styles.shrink} variant="phone-body">
                  {player.displayName}
                </Text>
              </View>
            ))}
          </Card>
        </Block>
        <Block
          title={sessions.length ? "Coming up" : "Next practices"}
          testID="team-practices"
        >
          {sessions.length ? (
            <ComingSessions sessions={sessions} />
          ) : page.nextPractices.length ? (
            <Card style={{ gap: 0 }}>
              {page.nextPractices.map((practice) => (
                <PracticeRow key={practice.id} practice={practice} />
              ))}
            </Card>
          ) : (
            <EmptyState
              compact
              text="The club hasn't put a practice on the calendar yet. It shows here when it does."
              title="No practices yet"
            />
          )}
        </Block>
      </>
    );
  } else if (failure) {
    body = (
      <FailureState
        failure={failure}
        missing={{
          title: "This team isn't here",
          text: "You're not on this team, or the club changed it. Your club can tell you more.",
        }}
        onRetry={reload}
        what="the team"
      />
    );
  } else {
    body = (
      <LoadingState
        count={4}
        label="Loading the team"
        loading={loading}
        skeleton="row"
      />
    );
  }

  return (
    <ScrollView
      contentContainerStyle={{
        paddingBottom: edges.bottom + tokens.space["8"],
      }}
      style={{ backgroundColor: colors.ground }}
      testID="team-page"
    >
      {band}
      <View
        style={{
          paddingTop: tokens.space["5"],
          gap: tokens.space["6"],
          ...side,
        }}
      >
        {body}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  centred: { textAlign: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  shrink: { flex: 1, minWidth: 0 },
});
