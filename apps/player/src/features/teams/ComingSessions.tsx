/**
 * Practices and matches coming up, each with "I'm in" and "Can't make it"
 * for the player and for the juniors they look after. "I'm in" goes at once
 * and can be changed until the start; "Can't make it" asks why in a sheet,
 * for the coaches only. A session that moved asks again; a cancelled one
 * says so and asks nothing.
 */
import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import {
  SESSION_OUT_REASONS,
  sessionAnswerWords,
  sessionOutReasonLabel,
  type SessionOutReason,
} from "@duna/core";
import { AdaptiveSheet, Text, useTheme } from "@duna/ui/native";
import { Card, StatusChip } from "../../app/ui";
import { Choice } from "../clubs/page/parts";
import { Button } from "../messages/parts";
import { DunaTextInput } from "../score/duna-text";
import { Problem, SheetHead, useAnswer } from "./InvitationAnswer";
import {
  firstName,
  sessionWhen,
  type ComingPerson,
  type ComingSession,
} from "./teams-model";
import { useTeams } from "./use-teams";

/** Shown before "Show all". */
const FIRST = 4;
const GONE =
  "This one isn't on your calendar any more. Your club can tell you.";

export function ComingSessions({
  sessions,
}: {
  readonly sessions: readonly ComingSession[];
}) {
  const { tokens } = useTheme();
  const [all, setAll] = useState(false);
  const shown = all ? sessions : sessions.slice(0, FIRST);
  return (
    <View style={{ gap: tokens.space["3"] }}>
      {shown.map((session) => (
        <SessionCard key={session.id} session={session} />
      ))}
      {sessions.length > shown.length ? (
        <Button
          kind="quiet"
          label={`Show all ${sessions.length}`}
          onPress={() => setAll(true)}
          testID="coming-show-all"
        />
      ) : null}
    </View>
  );
}

function SessionCard({ session }: { readonly session: ComingSession }) {
  const { tokens } = useTheme();
  const place = [session.venueName, session.courtName, session.programTitle]
    .filter(Boolean)
    .join(" · ");
  return (
    <Card style={{ gap: tokens.space["3"] }} testID={`coming-${session.id}`}>
      <View style={{ gap: tokens.space["1"] }}>
        <Text variant="phone-heading">{session.title}</Text>
        <Text tabular variant="phone-body" weight={600}>
          {sessionWhen(session)}
        </Text>
        <Text tone="text-2" variant="phone-meta">
          {place}
        </Text>
      </View>
      {session.cancelledReason ? (
        <Text variant="phone-body">
          {`Cancelled: ${session.cancelledReason}`}
        </Text>
      ) : (
        session.people.map((person) => (
          <PersonAnswer
            key={person.personId}
            person={person}
            session={session}
          />
        ))
      )}
    </Card>
  );
}

function PersonAnswer({
  session,
  person,
}: {
  readonly session: ComingSession;
  readonly person: ComingPerson;
}) {
  const { tokens } = useTheme();
  const teams = useTeams();
  const [asking, setAsking] = useState(false);
  const answer = useAnswer<ComingSession>(() => undefined, GONE);
  const name = firstName(person.displayName);
  const { state } = person;
  const why =
    state === "out" && person.reason
      ? [sessionOutReasonLabel(person.reason), person.note]
          .filter(Boolean)
          .join(" · ")
      : undefined;
  return (
    <View
      style={{ gap: tokens.space["2"] }}
      testID={`coming-person-${session.id}-${person.personId}`}
    >
      <View style={[styles.row, { gap: tokens.space["2"] }]}>
        {person.self ? null : (
          <Text variant="phone-body" weight={600}>
            {person.displayName}
          </Text>
        )}
        <StatusChip
          {...(state === "in"
            ? { icon: "check" as const, tone: "positive" as const }
            : state === "ask-again"
              ? { icon: "clock" as const, tone: "text" as const }
              : {})}
          label={sessionAnswerWords(person)}
        />
      </View>
      {why ? (
        <Text tone="text-2" variant="phone-meta">
          {why}
        </Text>
      ) : null}
      <View style={[styles.row, { gap: tokens.space["2"] }]}>
        {state === "in" ? null : (
          <View style={styles.fill}>
            <Button
              busy={answer.busy}
              label={person.self ? "I'm in" : `${name} is in`}
              onPress={() =>
                void answer.run(() =>
                  teams.answerSession(session, person.personId, {
                    answer: "in",
                  }),
                )
              }
              testID={`coming-in-${session.id}-${person.personId}`}
            />
          </View>
        )}
        <View style={styles.fill}>
          <Button
            disabled={answer.busy}
            kind="quiet"
            label={
              state === "out"
                ? "Change the reason"
                : person.self
                  ? "Can't make it"
                  : `${name} can't`
            }
            onPress={() => setAsking(true)}
            testID={`coming-out-${session.id}-${person.personId}`}
          />
        </View>
      </View>
      <Problem text={answer.problem} />
      <OutSheet
        name={person.self ? undefined : name}
        onClose={() => setAsking(false)}
        person={person}
        session={session}
        visible={asking}
      />
    </View>
  );
}

function OutSheet({
  visible,
  session,
  person,
  name,
  onClose,
}: {
  readonly visible: boolean;
  readonly session: ComingSession;
  readonly person: ComingPerson;
  /** The junior it is about; undefined for the player. */
  readonly name?: string;
  readonly onClose: () => void;
}) {
  const { colors, tokens } = useTheme();
  const teams = useTeams();
  const answer = useAnswer<ComingSession>(onClose, GONE);
  const { setProblem } = answer;
  const [reason, setReason] = useState<SessionOutReason>();
  const [note, setNote] = useState("");
  const given = person.state === "out" ? person : undefined;

  // Opens on what was said last time, if anything.
  useEffect(() => {
    if (!visible) return;
    setReason(given?.reason);
    setNote(given?.note ?? "");
    setProblem(undefined);
    // Only when it opens: an answer arriving must not clear what is typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const title = name ? `${name} can't make it?` : "Can't make it?";
  return (
    <AdaptiveSheet
      accessibilityLabel={title}
      kind="dialog"
      onClose={onClose}
      visible={visible}
    >
      <ScrollView
        contentContainerStyle={{
          padding: tokens.space["5"],
          gap: tokens.space["4"],
        }}
        keyboardShouldPersistTaps="handled"
        testID="coming-out-sheet"
      >
        <SheetHead onClose={onClose} title={title} />
        <Text tabular tone="text-2" variant="phone-body">
          {`${session.title}, ${sessionWhen(session)}. Only the coaches see why.`}
        </Text>
        <View accessibilityRole="radiogroup" style={{ gap: tokens.space["2"] }}>
          {SESSION_OUT_REASONS.map((item) => (
            <Choice
              checked={reason === item.value}
              key={item.value}
              onPress={() => {
                setReason(item.value);
                setProblem(undefined);
              }}
              testID={`coming-reason-${item.value}`}
              title={item.label}
            />
          ))}
        </View>
        <DunaTextInput
          accessibilityLabel="Anything the coach should know? Optional"
          editable={!answer.busy}
          maxLength={300}
          multiline
          onChangeText={setNote}
          placeholder="Anything the coach should know? Optional"
          style={[
            styles.input,
            {
              backgroundColor: colors["surface-sunken"],
              borderRadius: tokens.radius.card,
              padding: tokens.space["4"],
            },
          ]}
          testID="coming-note"
          value={note}
        />
        <Problem text={answer.problem} />
        <Button
          busy={answer.busy}
          label={answer.busy ? "Telling the coaches…" : "Tell the coaches"}
          onPress={() => {
            if (!reason) return setProblem("Choose a reason to continue.");
            void answer.run(() =>
              teams.answerSession(session, person.personId, {
                answer: "out",
                reason,
                ...(note.trim() ? { note: note.trim() } : {}),
              }),
            );
          }}
          testID="coming-out-confirm"
        />
      </ScrollView>
    </AdaptiveSheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", flexWrap: "wrap" },
  fill: { flexGrow: 1, flexBasis: 120 },
  input: { minHeight: 80, textAlignVertical: "top" },
});
