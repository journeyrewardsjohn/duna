/**
 * Answering a place on a team, at the end of the reveal: accept it (asked
 * once more, because only the club can change it after), or say why not.
 * When the reason is cost or travel and the club named a lower team with
 * room, that team is offered in the same sheet, and taking it turns the
 * first place down at the same moment.
 */
import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import {
  AdaptiveSheet,
  Icon,
  LoadingState,
  Text,
  useHaptics,
  useTheme,
} from "@duna/ui/native";
import { usePlayerRuntime } from "../../../runtime";
import { useShell } from "../../app/ShellContext";
import { CloseControl } from "../../shared/BackControl";
import { Choice } from "../clubs/page/parts";
import { Button } from "../messages/parts";
import { DunaTextInput } from "../score/duna-text";
import {
  answerByLine,
  DECLINE_REASONS,
  type DeclineReason,
  type Invitation,
  mayStepDown,
  offeringPrice,
  placesText,
  type Reveal,
  type StepDownOffer,
} from "./teams-model";
import { failureOf, refusalOf, useTeams } from "./use-teams";

type Made = Extract<Reveal, { outcome: "made" }>;

/** Sends one answer: busy while it goes, and why not when it didn't. */
export function useAnswer<Answer>(
  onAnswered: (answer: Answer) => void,
  missing = "This place isn't available any more. Your club can tell you more.",
) {
  const haptics = useHaptics();
  const { isOffline } = usePlayerRuntime();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const run = async (answer: () => Promise<Answer>) => {
    if (busy) return;
    setBusy(true);
    setProblem(undefined);
    try {
      const next = await answer();
      haptics.confirmed(2);
      onAnswered(next);
    } catch (error) {
      haptics.refused();
      const refusal = refusalOf(error);
      if (refusal) return setProblem(refusal);
      const failure = failureOf(error, "player.teams.answer_failed", isOffline);
      setProblem(
        failure.kind === "offline"
          ? "You're offline. The club has no answer yet; try again when you're back."
          : failure.kind === "missing"
            ? missing
            : `Your answer didn't go through. Try again. Reference ${failure.reference}.`,
      );
    } finally {
      setBusy(false);
    }
  };
  return { busy, problem, setProblem, run };
}

export function InvitationAnswer({
  reveal,
  invitation,
  timezone = "UTC",
  actingFor,
  junior,
  onAnswered,
}: {
  readonly reveal: Made;
  readonly invitation: Invitation;
  readonly timezone?: string;
  /** The junior a guardian answers for. */
  readonly actingFor?: string;
  readonly junior: boolean;
  readonly onAnswered: (reveal: Reveal) => void;
}) {
  const { colors, tokens } = useTheme();
  const shell = useShell();
  const [sheet, setSheet] = useState<"accept" | "decline">();
  const name =
    reveal.person.displayName.trim().split(/\s+/)[0] ??
    reveal.person.displayName;
  const place = actingFor ? `${name}'s place` : "your place";
  const { offering, steppedTo } = invitation;
  const answered = (next: Reveal) => {
    setSheet(undefined);
    onAnswered(next);
  };
  const line = (text: string, icon?: "check" | "clock") => (
    <View style={[styles.line, { gap: tokens.space["2"] }]}>
      {icon ? <Icon color={colors["on-sf"]} name={icon} size="inline" /> : null}
      <Text
        accessibilityLiveRegion="polite"
        style={[styles.shrink, { color: colors["on-sf"] }]}
        tabular
        variant="phone-body"
        weight={600}
      >
        {text}
      </Text>
    </View>
  );

  let body;
  if (invitation.answer === "accepted")
    body = (
      <>
        {line(`You accepted ${place}.`, "check")}
        {offering ? (
          <Button
            label={[offering.title, offeringPrice(offering)]
              .filter(Boolean)
              .join(" · ")}
            onPress={() => shell.openPath(offering.href)}
            testID="team-offering"
          />
        ) : null}
      </>
    );
  else if (invitation.answer === "declined")
    body = steppedTo ? (
      <>
        {line(
          `${actingFor ? `${name} is` : "You're"} on ${steppedTo.name} instead.`,
          "check",
        )}
        <Button
          label={`Meet ${steppedTo.name}`}
          onPress={() =>
            shell.open("team", {
              targetId: steppedTo.teamId,
              ...(actingFor ? { personId: actingFor } : {}),
            })
          }
          testID="team-stepped-to"
        />
      </>
    ) : (
      line("The club knows. If things change, message them about a place.")
    );
  else if (invitation.closed)
    body = line(
      `The time to answer has passed. Ask ${reveal.team.organizationName} about ${place}.`,
    );
  else {
    const by = invitation.answerBy
      ? answerByLine(invitation.answerBy, timezone)
      : undefined;
    body = junior ? (
      <>
        {line("Your parent or guardian answers this for you.")}
        {by ? line(by, "clock") : null}
      </>
    ) : (
      <>
        {by ? line(by, "clock") : null}
        <Button
          label={`Accept ${place}`}
          onPress={() => setSheet("accept")}
          testID="team-accept"
        />
        <Button
          kind="quiet"
          label={actingFor ? `${name} can't join` : "I can't join"}
          onPress={() => setSheet("decline")}
          testID="team-decline"
        />
      </>
    );
  }
  return (
    <View style={{ gap: tokens.space["3"] }} testID="team-invitation">
      {body}
      <AcceptSheet
        invitation={invitation}
        onAnswered={answered}
        onClose={() => setSheet(undefined)}
        place={place}
        reveal={reveal}
        visible={sheet === "accept"}
      />
      <DeclineSheet
        onAnswered={answered}
        onClose={() => setSheet(undefined)}
        reveal={reveal}
        visible={sheet === "decline"}
        who={actingFor ? name : "you"}
      />
    </View>
  );
}

export function SheetHead({
  title,
  onClose,
}: {
  readonly title: string;
  readonly onClose: () => void;
}) {
  const { tokens } = useTheme();
  return (
    <View style={[styles.row, { gap: tokens.space["3"] }]}>
      <Text
        accessibilityRole="header"
        style={styles.fill}
        variant="phone-heading"
      >
        {title}
      </Text>
      <CloseControl onPress={onClose} />
    </View>
  );
}

export function Problem({ text }: { readonly text?: string }) {
  return text ? (
    <Text accessibilityLiveRegion="polite" tone="danger" variant="phone-meta">
      {text}
    </Text>
  ) : null;
}

function AcceptSheet({
  visible,
  reveal,
  invitation,
  place,
  onClose,
  onAnswered,
}: {
  readonly visible: boolean;
  readonly reveal: Made;
  readonly invitation: Invitation;
  readonly place: string;
  readonly onClose: () => void;
  readonly onAnswered: (reveal: Reveal) => void;
}) {
  const { tokens } = useTheme();
  const teams = useTeams();
  const answer = useAnswer(onAnswered);
  const title = `Accept ${place} on ${reveal.team.name}?`;
  const price = invitation.offering
    ? offeringPrice(invitation.offering)
    : undefined;
  return (
    <AdaptiveSheet
      accessibilityLabel={title}
      kind="dialog"
      onClose={onClose}
      visible={visible}
    >
      <View
        style={{ padding: tokens.space["5"], gap: tokens.space["4"] }}
        testID="team-accept-sheet"
      >
        <SheetHead onClose={onClose} title={title} />
        <Text tone="text-2" variant="phone-body">
          {`${reveal.team.organizationName} is told right away. After this, only the club can change the answer.`}
        </Text>
        {price ? (
          <Text tabular variant="phone-body">
            {`Joining costs extra. ${price}, paid separately.`}
          </Text>
        ) : null}
        <Problem text={answer.problem} />
        <Button
          busy={answer.busy}
          label={answer.busy ? "Accepting…" : `Accept ${place}`}
          onPress={() => void answer.run(() => teams.accept(reveal.resultId))}
          testID="team-accept-confirm"
        />
      </View>
    </AdaptiveSheet>
  );
}

function DeclineSheet({
  visible,
  reveal,
  who,
  onClose,
  onAnswered,
}: {
  readonly visible: boolean;
  readonly reveal: Made;
  readonly who: string;
  readonly onClose: () => void;
  readonly onAnswered: (reveal: Reveal) => void;
}) {
  const { colors, tokens } = useTheme();
  const teams = useTeams();
  const { resultId, team } = reveal;
  const answer = useAnswer(onAnswered);
  const [reason, setReason] = useState<DeclineReason>();
  const [note, setNote] = useState("");
  const [offer, setOffer] = useState<StepDownOffer>();
  const [looking, setLooking] = useState(false);
  const { stepDown } = teams;

  useEffect(() => {
    if (visible) return;
    setReason(undefined);
    setNote("");
  }, [visible]);

  // Cost or travel: ask whether the club has another team with room.
  useEffect(() => {
    setOffer(undefined);
    setLooking(false);
    if (!reason || !mayStepDown(reason)) return;
    let active = true;
    setLooking(true);
    void stepDown(resultId, reason)
      // No offer is the honest answer when it can't be read.
      .catch(() => undefined)
      .then((next) => {
        if (!active) return;
        setOffer(next);
        setLooking(false);
      });
    return () => {
      active = false;
    };
  }, [reason, resultId, stepDown]);

  const send = (takeTeamId?: string) => {
    if (!reason) return answer.setProblem("Choose a reason to continue.");
    void answer.run(() =>
      teams.decline({
        resultId,
        reason,
        ...(note.trim() ? { note: note.trim() } : {}),
        ...(takeTeamId ? { takeTeamId } : {}),
      }),
    );
  };
  const facts = offer
    ? [
        offer.team.programTitle,
        offer.team.headCoach
          ? `Head coach ${offer.team.headCoach.displayName}`
          : undefined,
        offer.offering ? offeringPrice(offer.offering) : undefined,
        offer.placesLeft ? placesText(offer.placesLeft) : undefined,
      ].filter((fact): fact is string => Boolean(fact))
    : [];

  return (
    <AdaptiveSheet
      accessibilityLabel={`Can't join ${team.name}`}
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
        testID="team-decline-sheet"
      >
        <SheetHead onClose={onClose} title={`Can't join ${team.name}?`} />
        <Text tone="text-2" variant="phone-body">
          {`Tell ${team.organizationName} the main reason. Only the club's staff see it.`}
        </Text>
        <View accessibilityRole="radiogroup" style={{ gap: tokens.space["2"] }}>
          {DECLINE_REASONS.map((item) => (
            <Choice
              checked={reason === item.value}
              key={item.value}
              onPress={() => {
                setReason(item.value);
                answer.setProblem(undefined);
              }}
              testID={`team-decline-${item.value}`}
              title={item.label}
            />
          ))}
        </View>
        {looking ? (
          <LoadingState
            label="Looking for another team with room"
            loading
            skeleton="row"
          />
        ) : null}
        {offer ? (
          <View
            accessibilityLiveRegion="polite"
            style={{
              gap: tokens.space["1"],
              padding: tokens.space["4"],
              backgroundColor: colors["surface-sunken"],
              borderRadius: tokens.radius.card,
            }}
            testID="team-step-down"
          >
            <Text tone="text-2" variant="phone-meta">
              {`${offer.team.organizationName} has a place for ${who} on another team.`}
            </Text>
            <Text variant="phone-heading">{offer.team.name}</Text>
            {facts.map((fact) => (
              <Text key={fact} tabular variant="phone-meta">
                {fact}
              </Text>
            ))}
          </View>
        ) : null}
        <DunaTextInput
          accessibilityLabel="Anything to add? Optional"
          editable={!answer.busy}
          maxLength={1000}
          multiline
          onChangeText={setNote}
          placeholder="Anything to add? Optional"
          style={[
            styles.input,
            {
              backgroundColor: colors["surface-sunken"],
              borderRadius: tokens.radius.card,
              padding: tokens.space["4"],
            },
          ]}
          testID="team-decline-note"
          value={note}
        />
        <Problem text={answer.problem} />
        {offer ? (
          <Button
            busy={answer.busy}
            label={`Join ${offer.team.name} instead`}
            onPress={() => send(offer.team.teamId)}
            testID="team-take-offer"
          />
        ) : null}
        <Button
          busy={answer.busy}
          disabled={looking}
          kind={offer ? "quiet" : "primary"}
          label={offer ? "Decline both" : `Decline ${team.name}`}
          onPress={() => send()}
          testID="team-decline-confirm"
        />
      </ScrollView>
    </AdaptiveSheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
  line: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  shrink: { flexShrink: 1, textAlign: "center" },
  fill: { flex: 1 },
  input: { minHeight: 80, textAlignVertical: "top" },
});
