/**
 * Tryouts and teams on Training (TEAMS-APP), where the player's programs
 * already show: tryout results (sealed until opened), quiet team news
 * (moved team, coach changed), and the tryouts open to the player and to
 * any junior they are the verified guardian of, each with Sign up or
 * Withdraw per person. `TeamNoticesHome` puts the unread notices on Home.
 */
import * as WebBrowser from "expo-web-browser";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import {
  EmptyState,
  Icon,
  LoadingState,
  Text,
  useHaptics,
  useTheme,
} from "@duna/ui/native";
import { dunaWebUrl } from "../../../mobile-api";
import { usePlayerRuntime } from "../../../runtime";
import { useShell } from "../../app/ShellContext";
import { Card, Row, SectionHead, StatusChip } from "../../app/ui";
import { Button } from "../messages/parts";
import { ComingSessions } from "./ComingSessions";
import { FailureState } from "./parts";
import {
  actorInput,
  answerByLine,
  needsAnswer,
  nextToAnswer,
  noticeTarget,
  orderedNotices,
  placeLine,
  registerPath,
  sessionWhen,
  signUpRows,
  termsLine,
  type OpenTryout,
  type ResultCard,
  type SignUpRow,
  type TeamNotice,
} from "./teams-model";
import { failureOf, useTeams, type Failure, type TeamsData } from "./use-teams";

/** Opens a notice where it belongs and marks it read. */
function useOpenNotice(teams: TeamsData) {
  const shell = useShell();
  const { dashboard } = usePlayerRuntime();
  return (notice: TeamNotice) => {
    teams.readNotice(notice);
    const target = noticeTarget(notice, dashboard?.player.id);
    if (!target) return;
    shell.open(target.route, {
      targetId: target.targetId,
      ...("personId" in target && target.personId
        ? { personId: target.personId }
        : {}),
    });
  };
}

function resultRow(card: ResultCard): {
  readonly title: string;
  readonly summary: string;
} {
  const who = card.actingAsGuardian ? `${card.person.displayName} · ` : "";
  if (card.state === "sealed")
    return {
      title: "Tryout results are in",
      summary: `${who}${card.programTitle} · Open it when you're ready`,
    };
  if (needsAnswer(card))
    return {
      title: "Answer the club",
      summary: `${who}${card.programTitle}${
        card.answerBy && card.timezone
          ? ` · ${answerByLine(card.answerBy, card.timezone)}`
          : ""
      }`,
    };
  if (card.state === "opened" && card.answer === "declined")
    return {
      title: "You turned this place down",
      summary: `${who}${card.programTitle}`,
    };
  if (card.state === "opened")
    return { title: "Your team", summary: `${who}${card.programTitle}` };
  return {
    title: "Tryout results",
    summary: `${who}${card.programTitle}`,
  };
}

function PersonSignUp({
  tryout,
  row,
}: {
  readonly tryout: OpenTryout;
  readonly row: SignUpRow;
}) {
  const teams = useTeams();
  const haptics = useHaptics();
  const { isOffline } = usePlayerRuntime();
  const { tokens } = useTheme();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure>();
  const act = async () => {
    setBusy(true);
    setFailure(undefined);
    try {
      if (row.action === "register" || row.action === "finish-paying") {
        // The waiver and the fee are signed and paid on Duna's own page;
        // whatever happened there, read it again on the way back.
        await WebBrowser.openBrowserAsync(
          `${dunaWebUrl}${registerPath(tryout, row.personId)}`,
        );
        await teams.refresh();
        return;
      }
      const who = actorInput(row, tryout).personId;
      if (row.action === "withdraw") await teams.withdraw(tryout, who);
      else await teams.signUp(tryout, who);
    } catch (error) {
      haptics.refused();
      setFailure(failureOf(error, "player.teams.signup_failed", isOffline));
    } finally {
      setBusy(false);
    }
  };
  return (
    <View
      style={{ gap: tokens.space["2"] }}
      testID={`tryout-person-${row.personId}`}
    >
      <View style={styles.row}>
        <View style={styles.flex}>
          <Text variant="phone-body" weight={600}>
            {row.label}
          </Text>
          <Text tone="text-2" variant="phone-meta">
            {row.state}
          </Text>
        </View>
        {row.signedUp ? (
          <StatusChip icon="check" label="Signed up" tone="positive" />
        ) : null}
      </View>
      {row.action ? (
        <Button
          busy={busy}
          kind={row.action === "withdraw" ? "quiet" : "primary"}
          label={
            row.action === "finish-paying"
              ? "Finish paying"
              : row.action === "register"
                ? row.label === "You"
                  ? "Register"
                  : `Register ${row.label}`
                : row.action === "withdraw"
                  ? busy
                    ? "Withdrawing…"
                    : row.label === "You"
                      ? "Withdraw"
                      : `Withdraw ${row.label}`
                  : busy
                    ? "Signing up…"
                    : row.label === "You"
                      ? "Sign up"
                      : `Sign up ${row.label}`
          }
          onPress={() => void act()}
          testID={`tryout-${row.action}-${row.personId}`}
        />
      ) : null}
      {failure ? (
        <Text
          accessibilityLiveRegion="polite"
          tone="danger"
          variant="phone-meta"
        >
          {failure.kind === "offline"
            ? "You're offline. Nothing changed; try again when you're back."
            : failure.kind === "missing"
              ? "This tryout isn't open to you any more."
              : `That didn't go through. Nothing changed. Reference ${failure.reference}.`}
        </Text>
      ) : null}
    </View>
  );
}

function TryoutCard({ tryout }: { readonly tryout: OpenTryout }) {
  const { colors, tokens } = useTheme();
  const place = placeLine(tryout);
  return (
    <Card style={{ gap: tokens.space["3"] }} testID={`tryout-${tryout.id}`}>
      <View style={{ gap: tokens.space["1"] }}>
        <Text variant="phone-heading">{tryout.title}</Text>
        <Text tone="text-2" variant="phone-meta">
          {`${tryout.programTitle} · ${tryout.organizationName}`}
        </Text>
      </View>
      <View style={[styles.row, { gap: tokens.space["2"] }]}>
        <Icon name="schedule" size="inline" tone="text-2" />
        <Text style={styles.flex} variant="phone-meta" weight={600}>
          {sessionWhen(tryout)}
        </Text>
      </View>
      {place ? (
        <View style={[styles.row, { gap: tokens.space["2"] }]}>
          <Icon name="pin" size="inline" tone="text-2" />
          <Text style={styles.flex} tone="text-2" variant="phone-meta">
            {place}
          </Text>
        </View>
      ) : null}
      {termsLine(tryout) ? (
        <View style={[styles.row, { gap: tokens.space["2"] }]}>
          <Icon name="info" size="inline" tone="text-2" />
          <Text style={styles.flex} tabular variant="phone-meta">
            {termsLine(tryout)}
          </Text>
        </View>
      ) : null}
      {tryout.note ? (
        <Text tone="text-2" variant="phone-meta">
          {tryout.note}
        </Text>
      ) : null}
      <View
        style={{
          gap: tokens.space["3"],
          paddingTop: tokens.space["3"],
          borderTopColor: colors.line,
          borderTopWidth: StyleSheet.hairlineWidth,
        }}
      >
        {signUpRows(tryout).map((row) => (
          <PersonSignUp key={row.personId} row={row} tryout={tryout} />
        ))}
      </View>
    </Card>
  );
}

export function TeamsSection() {
  const teams = useTeams();
  const shell = useShell();
  const { tokens } = useTheme();
  const openNotice = useOpenNotice(teams);
  const news = orderedNotices(
    teams.notices.filter((notice) => notice.kind !== "results"),
  );
  const openResult = (card: ResultCard) => {
    for (const notice of teams.notices)
      if (notice.resultId === card.resultId) teams.readNotice(notice);
    // An unanswered or turned-down place opens the result, not the team.
    if (
      card.state === "opened" &&
      card.teamId &&
      !needsAnswer(card) &&
      card.answer !== "declined"
    )
      shell.open("team", {
        targetId: card.teamId,
        ...(card.actingAsGuardian ? { personId: card.person.personId } : {}),
      });
    else shell.open("teamResult", { targetId: card.resultId });
  };

  if (teams.phase === "idle" || teams.phase === "loading")
    return (
      <View style={{ gap: tokens.space["3"] }} testID="teams-section">
        <SectionHead title="Tryouts and teams" />
        <LoadingState
          count={2}
          label="Loading tryouts and teams"
          loading
          skeleton="row"
        />
      </View>
    );

  return (
    <View style={{ gap: tokens.space["6"] }} testID="teams-section">
      {teams.phase === "failed" && teams.failure ? (
        <View style={{ gap: tokens.space["3"] }}>
          <SectionHead title="Tryouts and teams" />
          <FailureState
            failure={teams.failure}
            missing={{
              title: "Nothing here",
              text: "Tryouts and teams from your clubs show up here.",
            }}
            onRetry={() => void teams.refresh()}
            what="tryouts and teams"
          />
        </View>
      ) : null}
      {teams.results.length ? (
        <View style={{ gap: tokens.space["2"] }} testID="teams-results">
          <SectionHead title="Teams" />
          {teams.results.map((card) => {
            const row = resultRow(card);
            return (
              <Row
                icon={card.state === "opened" ? "users" : "whistle"}
                key={card.resultId}
                onPress={() => openResult(card)}
                summary={row.summary}
                testID={`teams-result-${card.resultId}`}
                title={row.title}
              />
            );
          })}
        </View>
      ) : null}
      {teams.comingFailure ? (
        <View style={{ gap: tokens.space["3"] }}>
          <SectionHead title="Coming up" />
          <FailureState
            failure={teams.comingFailure}
            missing={{
              title: "Nothing coming up",
              text: "Your practices and matches show up here.",
            }}
            onRetry={() => void teams.refresh()}
            what="your practices"
          />
        </View>
      ) : teams.coming.length ? (
        <View style={{ gap: tokens.space["3"] }} testID="teams-coming">
          <SectionHead title="Coming up" />
          <ComingSessions sessions={teams.coming} />
        </View>
      ) : null}
      {news.length ? (
        <View style={{ gap: tokens.space["2"] }} testID="teams-news">
          <SectionHead title="Team news" />
          {news.map((notice) => (
            <Row
              icon="users"
              key={notice.id}
              onPress={() => openNotice(notice)}
              summary={notice.readAt ? notice.body : `New · ${notice.body}`}
              testID={`teams-notice-${notice.id}`}
              title={notice.title}
            />
          ))}
        </View>
      ) : null}
      {teams.phase === "ready" ? (
        <View style={{ gap: tokens.space["3"] }} testID="teams-tryouts">
          <SectionHead title="Tryouts" />
          {teams.tryouts.length ? (
            teams.tryouts.map((tryout) => (
              <TryoutCard key={tryout.id} tryout={tryout} />
            ))
          ) : (
            <EmptyState
              compact
              text="When a club opens a tryout to you, or to a junior you look after, it shows here."
              title="No tryouts open"
            />
          )}
        </View>
      ) : null}
    </View>
  );
}

/** Home: unread team notices, one row each; nothing when there are none. */
export function TeamNoticesHome() {
  const teams = useTeams();
  const { tokens } = useTheme();
  const openNotice = useOpenNotice(teams);
  const unread = orderedNotices(teams.notices).filter(
    (notice) => !notice.readAt,
  );
  if (!unread.length) return null;
  return (
    <View style={{ gap: tokens.space["2"] }} testID="home-team-notices">
      <SectionHead title="From your teams" />
      {unread.map((notice) => (
        <Row
          icon="users"
          key={notice.id}
          onPress={() => openNotice(notice)}
          summary={notice.body}
          testID={`home-team-notice-${notice.id}`}
          title={notice.title}
        />
      ))}
    </View>
  );
}

/** Home: the next practice or match that still waits for an answer. */
export function NextSessionHome() {
  const teams = useTeams();
  const { tokens } = useTheme();
  // Kept while Home is open, so the answer shows where it was given.
  const [asked, setAsked] = useState<string>();
  const next = nextToAnswer(teams.coming);
  const id = asked ?? next?.id;
  const session = teams.coming.find((item) => item.id === id);
  useEffect(() => {
    if (!asked && next) setAsked(next.id);
  }, [asked, next]);
  if (!session) return null;
  return (
    <View style={{ gap: tokens.space["2"] }} testID="home-next-session">
      <SectionHead title="Are you coming?" />
      <ComingSessions sessions={[session]} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
});
