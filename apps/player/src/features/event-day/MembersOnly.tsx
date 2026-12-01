/**
 * "Members only" on an event entry (M-LIVE-2): which memberships qualify,
 * by name, and where to join (`public.live.entryAccess`); whether this
 * person may enter, in the server's words (`player.live.entryAccess`); and
 * who on the team still needs a membership, for the people the server
 * answers for (the person and the juniors they are a guardian of). Never a
 * price: the server sends none, and none is shown.
 */
import { report } from "@duna/observability";
import { useEffect, useState } from "react";
import { Linking, Pressable, StyleSheet, View } from "react-native";
import {
  Icon,
  LoadingState,
  Rise,
  StatusChip,
  Text,
  useHaptics,
  useTheme,
} from "@duna/ui/native";
import { usePlayerRuntime } from "../../../runtime";
import {
  membersOnlyView,
  myEntryRefusal,
  stillNeedMembership,
  type TeamMemberCheck,
} from "./live-2-model";
import { previewEntryRules } from "./preview-event-day";
import type { EntryRules, MyEntryAccess } from "./types";

export interface MembersOnlyPerson {
  /** Absent for the signed-in person. */
  readonly personId?: string;
  readonly name: string;
}

export function MembersOnly({
  slug,
  sessionId,
  divisionId,
  people,
  webUrl,
}: {
  readonly slug: string;
  readonly sessionId: string;
  readonly divisionId?: string;
  /** The people entering whom the server answers for (self, own juniors). */
  readonly people: readonly MembersOnlyPerson[];
  /** Duna's web address: the club's page opens there. */
  readonly webUrl: string;
}) {
  const runtime = usePlayerRuntime();
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const preview = runtime.mode === "preview";
  const reader = runtime.publicClient ?? runtime.client;
  const client = runtime.mode === "live" ? runtime.client : undefined;
  const [rules, setRules] = useState<EntryRules>();
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState<string>();
  const [answers, setAnswers] = useState<readonly TeamMemberCheck[]>([]);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (preview) {
      setRules(previewEntryRules());
      setLoading(false);
      return;
    }
    if (!reader || !slug) return;
    let active = true;
    setLoading(true);
    setFailed(undefined);
    void reader.public.live.entryAccess
      .query({ slug })
      .then((answer) => {
        if (active) setRules(answer);
      })
      .catch((reason: unknown) => {
        if (!active) return;
        setFailed(
          report(reason, { event: "player.live.entry_access.load_failed" }),
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [attempt, preview, reader, slug]);

  const view = membersOnlyView(rules, divisionId);
  const key = people.map((person) => person.personId ?? "me").join(",");
  useEffect(() => {
    if (!view) {
      setAnswers([]);
      return;
    }
    if (preview) {
      // Preview: the person qualifies; a junior entered with them does not.
      setAnswers(
        people.map((person, index) => ({
          name: person.name,
          answer: {
            access: "members_only",
            allowed: index === 0,
            teamRule: "every_player",
          } satisfies MyEntryAccess,
        })),
      );
      return;
    }
    if (!client || !sessionId) return;
    let active = true;
    void Promise.all(
      people.map((person) =>
        client.player.live.entryAccess
          .query({
            sessionId,
            ...(divisionId ? { divisionId } : {}),
            ...(person.personId ? { personId: person.personId } : {}),
          })
          .then((answer) => ({ name: person.name, answer }))
          // Not this person's to ask for: say nothing about them.
          .catch(() => ({ name: person.name, answer: undefined })),
      ),
    ).then((next) => {
      if (active) setAnswers(next);
    });
    return () => {
      active = false;
    };
    // `people` is rebuilt each render; its ids are the dependency.
  }, [client, divisionId, key, preview, sessionId, Boolean(view)]);

  if (loading)
    return (
      <LoadingState label="Checking who can enter" loading skeleton="lines" />
    );
  if (failed)
    return (
      <View style={{ gap: tokens.space["1"] }} testID="members-only-failed">
        <Text tone="text-2" variant="phone-meta">
          {`Could not check whether this entry is for members. Reference ${failed}.`}
        </Text>
        <Pressable
          accessibilityRole="button"
          hitSlop={12}
          onPress={() => setAttempt((value) => value + 1)}
          style={styles.link}
        >
          <Text variant="phone-meta" weight={600}>
            Try again
          </Text>
        </Pressable>
      </View>
    );
  if (!view) return null;

  const mine = myEntryRefusal(answers[0]?.answer);
  const missing = stillNeedMembership(answers);
  return (
    <Rise>
      <View
        style={{
          gap: tokens.space["2"],
          padding: tokens.space["4"],
          borderRadius: tokens.radius.card,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: colors.line,
          backgroundColor: colors.surface,
        }}
        testID="members-only"
      >
        <StatusChip tone="neutral">{view.title}</StatusChip>
        <Text variant="phone-body">
          {`This entry is for members of ${view.club}. ${view.memberships}`}
        </Text>
        <Text tone="text-2" variant="phone-meta">
          {view.rule}
        </Text>
        {missing ? (
          <View style={styles.row} testID="members-only-missing">
            <Icon name="alert" size="inline" tone="warning" />
            <Text style={styles.flex} variant="phone-body" weight={600}>
              {missing}
            </Text>
          </View>
        ) : null}
        {mine && !missing ? (
          <Text testID="members-only-refusal" variant="phone-body" weight={600}>
            {mine.text}
          </Text>
        ) : null}
        <Pressable
          accessibilityHint="Opens the club's page, where you can join"
          accessibilityLabel={`Join ${view.club}`}
          accessibilityRole="link"
          onPress={() => {
            haptics.selection();
            void Linking.openURL(`${webUrl}${view.joinPath}`);
          }}
          style={({ pressed }) => [
            styles.link,
            pressed ? styles.pressed : null,
          ]}
          testID="members-only-join"
        >
          <Text variant="phone-body" weight={600}>
            {`Join on ${view.club}'s page`}
          </Text>
          <Icon name="chevron-right" size="inline" />
        </Pressable>
      </View>
    </Rise>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  link: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 48,
  },
  pressed: { opacity: 0.6 },
});
