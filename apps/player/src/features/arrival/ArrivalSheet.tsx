/**
 * "It looks like you've arrived. Check in now?" The one sheet for checking
 * in from the phone, opened by an arrival or from a booking's "Check in".
 *
 * One tap asks the server (`player.checkIn.self`) with the phone's position
 * as evidence. The server decides; if something is in the way the same
 * sheet walks through it in the server's order: **pay** (the native payment
 * sheet, for the server's quote), then **sign** (the club's own signing
 * page), then check in. Every step can be left and picked up again: the
 * sheet asks the server afresh each time it opens.
 *
 * Arrival: a Rise, and a success haptic when the check-in lands. Nothing
 * here stores a position.
 */
import { ScrollView, StyleSheet, View } from "react-native";
import type {
  ArrivalCommitment,
  CheckInSelf,
  CheckInSelfTodo,
  CheckInTarget,
} from "@duna/api";
import { report } from "@duna/observability";
import {
  AdaptiveSheet,
  ErrorState,
  Icon,
  Rise,
  Spinner,
  Surface,
  Text,
  Title,
  useHaptics,
  useTheme,
} from "@duna/ui/native";
import * as Crypto from "expo-crypto";
import * as WebBrowser from "expo-web-browser";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePlayerRuntime } from "../../../runtime";
import { useShell } from "../../app/ShellContext";
import { CloseControl } from "../../shared/BackControl";
import { Button } from "../messages/parts";
import { usePaymentRunner } from "../payments/use-payments";
import { takeArrivalEvidence } from "./arrival-device";
import { EverydayPuff } from "../moments/EverydayPuff";
import {
  clockTime,
  commitmentLine,
  formatOwed,
  sheetProgress,
  sheetStep,
  type LocationPermission,
  type SheetStep,
} from "./arrival-model";

function Ladder({
  step,
  seen,
}: {
  readonly step: SheetStep;
  readonly seen: readonly ("pay" | "sign")[];
}) {
  const { colors, tokens } = useTheme();
  const progress = sheetProgress({ step, seen });
  if (progress.length === 0) return null;
  return (
    <View
      accessibilityLabel={`Steps: ${progress
        .map(
          (entry) =>
            `${entry.label}, ${entry.state === "done" ? "done" : entry.state === "now" ? "now" : "next"}`,
        )
        .join("; ")}`}
      accessible
      style={[styles.ladder, { gap: tokens.space["2"] }]}
      testID="arrival-ladder"
    >
      {progress.map((entry) => (
        <View
          key={entry.label}
          style={[
            styles.rung,
            {
              gap: tokens.space["1"],
              paddingVertical: tokens.space["1"],
              paddingHorizontal: tokens.space["3"],
              borderRadius: tokens.radius.pill,
              borderColor:
                entry.state === "next" ? colors.line : colors["line-strong"],
              backgroundColor:
                entry.state === "now" ? colors["action-soft"] : "transparent",
            },
          ]}
        >
          {entry.state === "done" ? (
            <Icon name="check" size="chip" tone="positive" />
          ) : null}
          <Text
            tone={entry.state === "next" ? "text-3" : "text"}
            variant="phone-meta"
            weight={entry.state === "now" ? 600 : 400}
          >
            {entry.label}
          </Text>
        </View>
      ))}
    </View>
  );
}

export function ArrivalSheet({
  commitment,
  arrived,
  permission,
  onClose,
}: {
  readonly commitment: ArrivalCommitment | null;
  /** Opened because the phone noticed the arrival (not from a booking). */
  readonly arrived: boolean;
  readonly permission: LocationPermission;
  readonly onClose: () => void;
}) {
  const { client } = usePlayerRuntime();
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const shell = useShell();
  const payments = usePaymentRunner();
  const [step, setStep] = useState<SheetStep>({ kind: "offer" });
  const [result, setResult] = useState<CheckInSelf | null>(null);
  const [seen, setSeen] = useState<readonly ("pay" | "sign")[]>([]);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [target, setTarget] = useState<CheckInTarget | undefined>(undefined);
  const key = commitment
    ? `${commitment.personId}:${commitment.target.id}`
    : null;
  const opened = useRef<string | null>(null);

  const ask = useCallback(
    async (chosen?: CheckInTarget) => {
      if (!commitment) return;
      if (!client) {
        // The preview build: the sheet as it looks, with nothing sent.
        setStep({ kind: "done", already: false });
        haptics.confirmed(2);
        return;
      }
      setBusy(true);
      setFailure(null);
      setNote(null);
      try {
        const evidence =
          permission.whenInUse === "granted" && commitment.arrivalCheckIn
            ? await takeArrivalEvidence()
            : undefined;
        const answer = await client.player.checkIn.self.mutate({
          organizationId: commitment.organizationId,
          target: chosen ?? target ?? commitment.target,
          ...(commitment.forJunior ? { forPersonId: commitment.personId } : {}),
          ...(evidence ? { arrival: evidence } : {}),
          at: new Date().toISOString(),
          // A new key for each press; the server replays only true retries.
          idempotencyKey: Crypto.randomUUID(),
        });
        const next = sheetStep(answer);
        setResult(answer);
        setStep(next);
        if (next.kind === "pay" || next.kind === "sign") {
          const codes = answer.todo.map((todo) => todo.code);
          setSeen((current) => [
            ...new Set([
              ...current,
              ...(codes.includes("PAYMENT_OWED") ? (["pay"] as const) : []),
              ...(codes.includes("WAIVER_NEEDED") ? (["sign"] as const) : []),
            ]),
          ]);
        }
        if (next.kind === "done") haptics.confirmed(2);
        else if (next.kind !== "choose") haptics.selection();
      } catch (error) {
        haptics.refused();
        setFailure(report(error, { event: "player.arrival.check_in_failed" }));
      } finally {
        setBusy(false);
      }
    },
    [client, commitment, haptics, permission.whenInUse, target],
  );

  // A new commitment: start again from the offer. A blocked one opened from
  // a booking asks the server at once, so the person sees what to do.
  useEffect(() => {
    if (key === opened.current) return;
    opened.current = key;
    setStep({ kind: "offer" });
    setResult(null);
    setSeen([]);
    setFailure(null);
    setNote(null);
    setTarget(undefined);
    if (key && arrived) haptics.confirmed(1);
  }, [arrived, haptics, key]);

  if (!commitment) return null;
  const who = commitment.forJunior ? commitment.personName : null;

  const pay = async (todo: CheckInSelfTodo) => {
    if (!client) return;
    const owedTarget = todo.target ?? commitment.target;
    if (owedTarget.kind !== "court-booking") {
      // No in-app payment for this kind from here: the booking has it.
      shell.open("plans");
      onClose();
      return;
    }
    setBusy(true);
    setFailure(null);
    try {
      const checkout = await client.player.resumeCourtBookingCheckout.mutate({
        bookingId: owedTarget.id,
        idempotencyKey: Crypto.randomUUID(),
      });
      if (!checkout.paymentSheet) {
        setNote(
          "This payment can't be taken in the app right now. Pay at the front desk, then check in.",
        );
        return;
      }
      // The sheet opens only for the server's own quote.
      const paid = await payments.pay({
        title: commitment.title,
        sheet: checkout.paymentSheet,
        quote: checkout.charge,
        confirmTax: true,
      });
      if (paid.kind === "not-charged") {
        setNote(
          paid.reason === "declined"
            ? "The payment did not go through. Nothing was charged."
            : "Nothing was charged. You can pay when you are ready.",
        );
        return;
      }
      if (paid.kind === "confirming") {
        setNote(
          "Your payment is being confirmed. You do not need to pay again: try the check-in in a moment.",
        );
        return;
      }
      haptics.confirmed(2);
      await ask();
    } catch (error) {
      haptics.refused();
      setFailure(report(error, { event: "player.arrival.payment_failed" }));
    } finally {
      setBusy(false);
    }
  };

  const sign = async (todo: CheckInSelfTodo) => {
    if (!todo.url) return;
    setBusy(true);
    try {
      // The club's own signing page, in the in-app browser; on return the
      // server is asked again.
      await WebBrowser.openBrowserAsync(todo.url);
    } catch (error) {
      setFailure(report(error, { event: "player.arrival.waiver_open_failed" }));
    } finally {
      setBusy(false);
    }
    await ask();
  };

  const owed = step.kind === "pay" ? formatOwed(step.todo) : undefined;
  const heading =
    step.kind === "done"
      ? step.already
        ? `${who ?? "You"} ${who ? "is" : "are"} already checked in`
        : `${who ?? "You"}${who ? " is" : "'re"} checked in`
      : step.kind === "offer"
        ? arrived
          ? `It looks like ${who ? `${who} has` : "you've"} arrived`
          : `Check ${who ?? "in"}${who ? " in" : ""}`
        : step.kind === "pay"
          ? "First, a payment"
          : step.kind === "sign"
            ? "Next, the club's waiver"
            : step.kind === "choose"
              ? "Which one?"
              : step.kind === "wait"
                ? "A little early"
                : step.kind === "not-here"
                  ? "Not at the club yet"
                  : step.kind === "desk"
                    ? "See the front desk"
                    : "Nothing to check in to";
  const body =
    step.kind === "offer"
      ? arrived
        ? "Check in now?"
        : commitment.arrivalCheckIn && permission.whenInUse === "granted"
          ? "Duna checks that this phone is at the club, then checks you in."
          : commitment.tapCheckIn
            ? "One tap checks you in."
            : "This club checks people in at the front desk, or by arrival with location on."
      : step.kind === "done"
        ? `${commitment.title}${commitment.courtName ? ` · ${commitment.courtName}` : ""}. Have a good one.`
        : step.kind === "pay"
          ? owed
            ? `${owed} is owed for this. Pay now, then check in.`
            : "A payment is owed for this. Pay at the front desk, then check in."
          : step.kind === "wait" && step.todo.opensAt
            ? `Check-in opens at ${clockTime(step.todo.opensAt)}.`
            : step.kind === "choose"
              ? "You have more than one thing on here right now."
              : step.todo.message;
  const canTry =
    step.kind === "offer" &&
    ((commitment.arrivalCheckIn && permission.whenInUse === "granted") ||
      commitment.tapCheckIn);

  return (
    <AdaptiveSheet
      accessibilityLabel={heading}
      kind="dialog"
      onClose={onClose}
      visible
    >
      <ScrollView
        contentContainerStyle={{
          padding: tokens.space["5"],
          gap: tokens.space["4"],
        }}
        testID={`arrival-sheet-${step.kind}`}
      >
        <View style={[styles.head, { gap: tokens.space["3"] }]}>
          <View style={styles.fill}>
            <Ladder seen={seen} step={step} />
          </View>
          <CloseControl onPress={onClose} />
        </View>
        <Rise trigger={step.kind}>
          <Surface
            style={{ padding: tokens.space["4"], gap: tokens.space["2"] }}
            variant="night-court"
          >
            <View style={[styles.row, { gap: tokens.space["2"] }]}>
              {/* A puff the first time this check-in lands; never for
                  "already checked in". */}
              {step.kind === "done" && !step.already ? (
                <EverydayPuff
                  id={`${commitment.personId}:${commitment.target.id}`}
                  kind="checked-in"
                />
              ) : null}
              <Icon
                color={tokens.brand.dune}
                name={
                  step.kind === "done"
                    ? "success"
                    : step.kind === "pay"
                      ? "pay"
                      : step.kind === "sign"
                        ? "waiver"
                        : step.kind === "wait"
                          ? "clock"
                          : "pin"
                }
                size="nav"
              />
              <Text
                style={{ color: tokens.brand.dune }}
                variant="phone-meta"
                weight={600}
              >
                {commitment.organizationName}
              </Text>
            </View>
            <Title style={{ color: colors["on-sf"] }}>{heading}</Title>
            <Text style={{ color: colors["on-sf"] }} variant="phone-body">
              {commitmentLine(commitment)}
            </Text>
          </Surface>
        </Rise>
        <Text accessibilityLiveRegion="polite" variant="phone-body">
          {body}
        </Text>
        {note ? (
          <Text
            accessibilityLiveRegion="polite"
            tone="text-2"
            variant="phone-meta"
          >
            {note}
          </Text>
        ) : null}
        {failure ? (
          <ErrorState
            compact
            onRetry={() => void ask()}
            reference={failure}
            title="That didn't go through"
          />
        ) : null}
        {busy && step.kind === "offer" ? <Spinner label="Checking in" /> : null}
        <View style={{ gap: tokens.space["2"] }}>
          {step.kind === "offer" ? (
            <Button
              busy={busy}
              disabled={!canTry}
              icon="check"
              label={canTry ? "Check in" : "Check in at the front desk"}
              onPress={() => void ask()}
              testID="arrival-check-in"
            />
          ) : null}
          {step.kind === "choose"
            ? (result?.matches ?? []).map((match) => (
                <Button
                  busy={busy}
                  key={match.target.id}
                  label={`${match.title} · ${clockTime(match.startsAt)}`}
                  onPress={() => {
                    setTarget(match.target);
                    void ask(match.target);
                  }}
                  testID={`arrival-choose-${match.target.id}`}
                />
              ))
            : null}
          {step.kind === "pay" ? (
            <Button
              busy={busy}
              disabled={!owed}
              icon="pay"
              label={
                !owed
                  ? "Pay at the front desk"
                  : (step.todo.target ?? commitment.target).kind ===
                      "court-booking"
                    ? `Pay ${owed}`
                    : "Open my plans to pay"
              }
              onPress={() => void pay(step.todo)}
              testID="arrival-pay"
            />
          ) : null}
          {step.kind === "sign" ? (
            <Button
              busy={busy}
              icon="waiver"
              label="Read and sign"
              onPress={() => void sign(step.todo)}
              testID="arrival-sign"
            />
          ) : null}
          {step.kind === "pay" ||
          step.kind === "sign" ||
          step.kind === "wait" ||
          step.kind === "not-here" ? (
            <Button
              busy={busy && step.kind !== "pay" && step.kind !== "sign"}
              kind="quiet"
              label={
                step.kind === "pay"
                  ? "I've paid: check again"
                  : step.kind === "sign"
                    ? "I've signed: check again"
                    : "Try again"
              }
              onPress={() => void ask()}
              testID="arrival-again"
            />
          ) : null}
          <Button
            kind={step.kind === "done" ? "primary" : "quiet"}
            label={
              step.kind === "done"
                ? "Done"
                : step.kind === "offer"
                  ? "Not now"
                  : "Finish later"
            }
            onPress={onClose}
            testID="arrival-close"
          />
        </View>
        {step.kind !== "done" ? (
          <Text tone="text-3" variant="phone-meta">
            {commitment.arrivalCheckIn && permission.whenInUse === "granted"
              ? "Your position is used for this check and not kept. The front desk can always check you in, or undo a check-in."
              : "The front desk can always check you in."}
          </Text>
        ) : null}
      </ScrollView>
    </AdaptiveSheet>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center" },
  fill: { flex: 1 },
  row: { flexDirection: "row", alignItems: "center" },
  ladder: { flexDirection: "row", flexWrap: "wrap" },
  rung: { flexDirection: "row", alignItems: "center", borderWidth: 1 },
});
