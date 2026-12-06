/**
 * A court booking's split in Duna Pro (SPLIT), on the booking's detail in
 * the schedule: each player's share as the server sent it (a coach gets
 * names only; an amount that was not sent is never shown as zero), the
 * deadline in the venue's time, what happens next in the server's words,
 * and "Record a share paid at the desk" beside an unpaid share. When the
 * desk sheet opens it asks the server for the one amount to collect
 * (`deskShareQuote`) and shows it in the confirmation ("Record $20.00 from
 * Jonah Kim"); a coach who may collect sees that figure there and nowhere
 * else. Recording asks to confirm first, sends a fresh idempotency key, ends
 * on a haptic, and a refusal shows the server's words.
 */
import { Pressable, StyleSheet, View } from "react-native";
import { demoOperatorSharedBooking } from "@duna/core/demo/shared-bookings";
import { report } from "@duna/observability";
import {
  Icon,
  LoadingState,
  Rise,
  Text,
  useHaptics,
  useTheme,
} from "@duna/ui/native";
import { useCallback, useEffect, useState } from "react";
import { useProRuntime } from "../../../runtime";
import { Card, SectionHead } from "../../app/ui";
import { ConfirmSheet } from "../session/ConfirmSheet";
import { ActionButton, Notice } from "../session/parts";
import {
  DESK_METHODS,
  deskConfirm,
  isShared,
  refusalWords,
  refusedForRole,
  splitFacts,
  splitRows,
  type DeskMethod,
  type DeskQuoteState,
  type OperatorSplit,
  type SplitRow,
} from "./shared-split-model";

export function SharedSplit({ bookingId }: { readonly bookingId: string }) {
  const runtime = useProRuntime();
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const client = runtime.mode === "live" ? runtime.client : undefined;
  const preview = runtime.mode === "preview";
  const [split, setSplit] = useState<OperatorSplit>();
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<{
    readonly message: string;
    readonly reference: string;
  }>();
  const [attempt, setAttempt] = useState(0);
  const [desk, setDesk] = useState<SplitRow>();
  const [method, setMethod] = useState<DeskMethod>("cash");
  const [done, setDone] = useState<string>();
  const [deskQuote, setDeskQuote] = useState<DeskQuoteState>();
  const reload = useCallback(() => setAttempt((count) => count + 1), []);

  // The desk sheet opened: ask the server for the one amount to collect.
  const deskParticipantId = desk?.participantId;
  useEffect(() => {
    if (!deskParticipantId) {
      setDeskQuote(undefined);
      return;
    }
    let active = true;
    setDeskQuote({ kind: "loading" });
    if (!client) {
      // Preview builds: the demo's own share stands in for the quote.
      const share = split?.shares.find(
        (entry) => entry.participantId === deskParticipantId,
      );
      setDeskQuote(
        preview && split && share?.shareMinor !== undefined
          ? {
              kind: "ready",
              quote: {
                participantId: deskParticipantId,
                displayName: share.displayName,
                amountMinor: share.shareMinor,
                currency: split.currency,
                payable: share.state === "unpaid",
              },
            }
          : {
              kind: "refused",
              message: "Sign in to record a payment at the desk.",
            },
      );
      return;
    }
    void client.operator.sharedBookings.deskShareQuote
      .query({ bookingId, participantId: deskParticipantId })
      .then((quote) => {
        if (active) setDeskQuote({ kind: "ready", quote });
      })
      .catch((reason: unknown) => {
        if (!active) return;
        if (!refusedForRole(reason))
          report(reason, { event: "pro.shared.desk_quote_failed" });
        setDeskQuote({
          kind: "refused",
          message: refusalWords(
            reason,
            "Duna couldn't confirm the amount. Nothing was recorded; close this and try again.",
          ),
        });
      });
    return () => {
      active = false;
    };
    // The split is read once, when the sheet opens (preview only).
  }, [bookingId, client, deskParticipantId, preview]);

  useEffect(() => {
    let active = true;
    setFailure(undefined);
    if (preview) {
      setSplit(
        demoOperatorSharedBooking(bookingId, new Date(), {
          amounts: true,
          paidState: true,
        }) as unknown as OperatorSplit,
      );
      setLoading(false);
      return;
    }
    if (!client) {
      setLoading(false);
      return;
    }
    setLoading(true);
    void client.operator.sharedBookings.booking
      .query({ bookingId })
      .then((next) => {
        if (active) setSplit(next);
      })
      .catch((reason: unknown) => {
        if (!active) return;
        setSplit(undefined);
        // Not a shared booking, or not this role's to see: nothing to show.
        const code = (reason as { data?: { code?: string } })?.data?.code;
        if (refusedForRole(reason) || code === "NOT_FOUND") return;
        setFailure({
          message:
            reason instanceof Error && reason.message
              ? reason.message
              : "The split couldn't be loaded.",
          reference: report(reason, { event: "pro.shared.split_failed" }),
        });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [attempt, bookingId, client, preview]);

  if (loading && !split)
    return <LoadingState label="Loading the split" loading skeleton="row" />;
  if (failure)
    return (
      <Notice
        action="Try again"
        onAction={reload}
        testID="shared-split-failed"
        text={`${failure.message} Reference ${failure.reference}`}
        title="Couldn't load who has paid"
        tone="warning"
      />
    );
  if (!split || !isShared(split)) return null;

  const rows = splitRows(split);
  const facts = splitFacts(split);
  const confirm = deskConfirm(deskQuote, desk?.name ?? "");
  return (
    <View style={{ gap: tokens.space["2"] }} testID="shared-split">
      <SectionHead title="Shared payment" />
      <Card>
        {facts.tally || facts.unpaid ? (
          <View style={[styles.wrap, { gap: tokens.space["3"] }]}>
            {facts.tally ? (
              <View style={[styles.row, { gap: tokens.space["1"] }]}>
                <Icon name="users" size="inline" tone="text-2" />
                <Text tabular variant="phone-body" weight={600}>
                  {facts.tally}
                </Text>
              </View>
            ) : null}
            {facts.unpaid ? (
              <View style={[styles.row, { gap: tokens.space["1"] }]}>
                <Icon name="pay" size="inline" tone="warning" />
                <Text tabular tone="warning" variant="phone-body" weight={600}>
                  {facts.unpaid}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}
        {facts.deadline ? (
          <View style={[styles.row, { gap: tokens.space["1"] }]}>
            <Icon name="schedule" size="inline" tone="text-2" />
            <Text
              style={styles.flex}
              tabular
              tone="text-2"
              variant="phone-meta"
            >
              {facts.deadline}
            </Text>
          </View>
        ) : null}
        {rows.map((row) => (
          <View
            key={row.participantId}
            style={[
              styles.share,
              {
                gap: tokens.space["2"],
                borderTopColor: colors.line,
                paddingTop: tokens.space["2"],
              },
            ]}
          >
            <View
              accessibilityLabel={row.label}
              accessible
              style={[styles.row, { gap: tokens.space["2"] }]}
            >
              <View style={styles.flex}>
                <Text variant="phone-body" weight={600}>
                  {row.name}
                </Text>
                {row.state ? (
                  <View style={[styles.row, { gap: tokens.space["1"] }]}>
                    <Icon
                      name={row.state.icon}
                      size="chip"
                      tone={row.state.tone}
                    />
                    <Text
                      tone={row.state.tone}
                      variant="phone-meta"
                      weight={600}
                    >
                      {row.state.word}
                    </Text>
                  </View>
                ) : null}
              </View>
              {row.amount ? (
                <Text tabular variant="phone-body" weight={600}>
                  {row.amount}
                </Text>
              ) : null}
            </View>
            {row.desk ? (
              <ActionButton
                hint={`Asks you to confirm before ${row.name}'s share is marked paid`}
                icon="pay"
                label="Record a share paid at the desk"
                onPress={() => {
                  setMethod("cash");
                  setDesk(row);
                }}
                testID={`shared-split-desk-${row.participantId}`}
              />
            ) : null}
          </View>
        ))}
        {facts.settlement ? (
          <Text tabular tone="text-2" variant="phone-meta">
            {facts.settlement}
          </Text>
        ) : null}
        <Text tone="text-2" variant="phone-meta">
          {split.whatHappensNext}
        </Text>
        {done ? (
          <Rise trigger={done}>
            <View
              accessibilityLiveRegion="polite"
              style={[styles.row, { gap: tokens.space["1"] }]}
            >
              <Icon name="success" size="inline" tone="positive" />
              <Text
                style={styles.flex}
                tone="positive"
                variant="phone-meta"
                weight={600}
              >
                {done}
              </Text>
            </View>
          </Rise>
        ) : null}
      </Card>
      <ConfirmSheet
        description="The share is marked paid and the player is told. Card payments taken on your own terminal are not charged again by Duna."
        event="pro.shared.desk_share_failed"
        onClose={() => setDesk(undefined)}
        notReadyHint={confirm.hint}
        onDone={() => {
          setDone(
            `${confirm.name || "The share"} is recorded as paid at the desk.`,
          );
          reload();
        }}
        perform={async (key) => {
          if (!client || !desk)
            throw new Error(
              "Preview builds can't record payments. Nothing was recorded.",
            );
          try {
            await client.operator.sharedBookings.recordDeskShare.mutate({
              bookingId,
              participantId: desk.participantId,
              method,
              idempotencyKey: key,
            });
          } catch (reason) {
            // A refusal in Duna's own words is shown as said, whatever its
            // code; anything else keeps its own handling (offline, denied).
            const words = refusalWords(reason, "");
            const code = (reason as { data?: { code?: string } })?.data?.code;
            if (words && code !== "FORBIDDEN" && code !== "UNAUTHORIZED")
              throw new Error(words, { cause: reason });
            throw reason;
          }
        }}
        ready={confirm.ready}
        rows={[
          { label: "Player", value: confirm.name },
          ...(confirm.amount
            ? [{ label: "Amount", value: confirm.amount }]
            : []),
          {
            label: "Paid by",
            value:
              DESK_METHODS.find((entry) => entry.value === method)?.label ?? "",
          },
        ]}
        testID="sheet-desk-share"
        tier={2}
        title={confirm.title}
        verb={confirm.verb}
        visible={Boolean(desk)}
      >
        <View
          accessibilityLabel="How it was paid"
          accessibilityRole="radiogroup"
          style={[styles.wrap, { gap: tokens.space["2"] }]}
        >
          {DESK_METHODS.map((entry) => {
            const selected = entry.value === method;
            return (
              <Pressable
                accessibilityLabel={entry.label}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                key={entry.value}
                onPress={() => {
                  haptics.selection();
                  setMethod(entry.value);
                }}
                style={[
                  styles.method,
                  {
                    borderRadius: tokens.radius.pill,
                    paddingHorizontal: tokens.space["4"],
                    borderColor: selected ? colors.action : colors.line,
                    backgroundColor: selected ? colors.action : colors.surface,
                  },
                ]}
                testID={`desk-method-${entry.value}`}
              >
                <Text
                  style={{
                    color: selected ? colors["on-action"] : colors.text,
                  }}
                  variant="phone-body"
                  weight={600}
                >
                  {entry.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </ConfirmSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  row: { flexDirection: "row", alignItems: "center" },
  wrap: { flexDirection: "row", flexWrap: "wrap" },
  share: { borderTopWidth: StyleSheet.hairlineWidth },
  method: {
    minHeight: 48,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});
