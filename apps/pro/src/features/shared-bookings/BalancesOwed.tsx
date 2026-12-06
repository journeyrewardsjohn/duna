/**
 * Money, "Balances owed" (SPLIT): what bookers still owe the club after a
 * shared booking's deadline, from `operator.sharedBookings.balancesOwed`.
 * The section is absent when the server refuses the role (payments:read)
 * and when nothing is owed. Waive needs a reason and a confirmation; the
 * server's words show when it refuses.
 */
import { StyleSheet, View } from "react-native";
import { demoBalancesOwed } from "@duna/core/demo/shared-bookings";
import { report } from "@duna/observability";
import { Icon, Numerals, Rise, Text, useTheme } from "@duna/ui/native";
import { useCallback, useEffect, useState } from "react";
import { useProRuntime } from "../../../runtime";
import { SectionHead } from "../../app/ui";
import { ReasonField } from "../live/parts";
import { ConfirmSheet } from "../session/ConfirmSheet";
import { ActionButton, Notice } from "../session/parts";
import {
  balanceRows,
  refusedForRole,
  waiveReasonReady,
  type BalanceOwed,
  type BalanceRow,
} from "./shared-split-model";

const WAIVE_REASONS = ["Club's mistake", "Weather closure", "Goodwill"];

export function BalancesOwed() {
  const runtime = useProRuntime();
  const { colors, tokens } = useTheme();
  const client = runtime.mode === "live" ? runtime.client : undefined;
  const preview = runtime.mode === "preview";
  const [rows, setRows] = useState<readonly BalanceOwed[]>();
  const [failure, setFailure] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [waiving, setWaiving] = useState<BalanceRow>();
  const [reason, setReason] = useState("");
  const [done, setDone] = useState<string>();
  const reload = useCallback(() => setAttempt((count) => count + 1), []);

  useEffect(() => {
    let active = true;
    setFailure(undefined);
    if (preview) {
      setRows(
        demoBalancesOwed(new Date()) as unknown as readonly BalanceOwed[],
      );
      return;
    }
    if (!client) return;
    void client.operator.sharedBookings.balancesOwed
      .query()
      .then((next) => {
        if (active) setRows(next);
      })
      .catch((error: unknown) => {
        if (!active) return;
        // A role without payments:read: the section is simply not there.
        if (refusedForRole(error)) {
          setRows(undefined);
          return;
        }
        setFailure(report(error, { event: "pro.shared.balances_failed" }));
      });
    return () => {
      active = false;
    };
  }, [attempt, client, preview]);

  const list = balanceRows(rows ?? []);
  if (failure)
    return (
      <View style={styles.section}>
        <SectionHead title="Balances owed" />
        <Notice
          action="Try again"
          onAction={reload}
          testID="money-balances-failed"
          text={`What you see elsewhere on this screen is unaffected. Reference ${failure}`}
          title="Balances owed didn't load"
          tone="warning"
        />
      </View>
    );
  if (list.length === 0 && !done) return null;

  return (
    <View style={styles.section} testID="money-balances-owed">
      <SectionHead title="Balances owed" />
      <Text tone="text-2" variant="phone-meta">
        Bookers who shared a court and still owe the club for unpaid shares.
      </Text>
      {done ? (
        <Rise trigger={done}>
          <View
            accessibilityLiveRegion="polite"
            style={[styles.row, { gap: tokens.space["1"] }]}
          >
            <Icon name="success" size="inline" tone="positive" />
            <Text
              style={styles.grow}
              tone="positive"
              variant="phone-meta"
              weight={600}
            >
              {done}
            </Text>
          </View>
        </Rise>
      ) : null}
      {list.map((row) => (
        <View
          key={row.bookingId}
          style={[
            styles.balance,
            {
              gap: tokens.space["2"],
              paddingVertical: tokens.space["3"],
              borderBottomColor: colors.line,
            },
          ]}
          testID={`money-balance-${row.bookingId}`}
        >
          <View
            accessibilityLabel={row.label}
            accessible
            style={[styles.row, { gap: tokens.space["3"] }]}
          >
            <View style={styles.grow}>
              <Text variant="phone-body" weight={600}>
                {row.title}
              </Text>
              <Text tabular tone="text-2" variant="phone-meta">
                {row.meta}
              </Text>
            </View>
            <View style={styles.end}>
              <Numerals family="mono" variant="phone-body" weight={600}>
                {row.amount}
              </Numerals>
              <View style={[styles.row, { gap: tokens.space["1"] }]}>
                <Icon
                  name={row.status.tone === "warning" ? "alert" : "success"}
                  size="chip"
                  tone={row.status.tone}
                />
                <Text tone={row.status.tone} variant="phone-meta" weight={600}>
                  {row.status.word}
                </Text>
              </View>
            </View>
          </View>
          {row.canWaive ? (
            <ActionButton
              hint={`Asks for a reason and a confirmation before ${row.title}'s balance is waived`}
              label="Waive"
              onPress={() => {
                setReason("");
                setWaiving(row);
              }}
              testID={`money-balance-waive-${row.bookingId}`}
            />
          ) : null}
        </View>
      ))}
      <ConfirmSheet
        description="The booker no longer owes this and can share a court again. It is recorded with your name and the reason, and it can't be undone here."
        destructive
        event="pro.shared.waive_failed"
        notReadyHint="Add a reason of at least three characters."
        onClose={() => setWaiving(undefined)}
        onDone={() => {
          setDone(
            `${waiving?.title ?? "The booker"}'s ${waiving?.amount ?? "balance"} was waived.`,
          );
          reload();
        }}
        perform={async (key) => {
          if (!client || !waiving)
            throw Object.assign(
              new Error("Preview builds can't change balances."),
              { data: { code: "PRECONDITION_FAILED" } },
            );
          await client.operator.sharedBookings.waiveBalance.mutate({
            bookingId: waiving.bookingId,
            reason: reason.trim(),
            idempotencyKey: key,
          });
        }}
        ready={waiveReasonReady(reason)}
        rows={[
          { label: "Booker", value: waiving?.title ?? "" },
          { label: "Amount", value: waiving?.amount ?? "" },
        ]}
        testID="sheet-waive-balance"
        tier={2}
        title="Waive this balance?"
        verb={`Waive ${waiving?.amount ?? ""}`.trim()}
        visible={Boolean(waiving)}
      >
        <ReasonField
          onChange={setReason}
          suggestions={WAIVE_REASONS}
          value={reason}
        />
      </ConfirmSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  grow: { flex: 1, minWidth: 0 },
  row: { flexDirection: "row", alignItems: "center" },
  end: { alignItems: "flex-end", gap: 2 },
  balance: { borderBottomWidth: StyleSheet.hairlineWidth },
});
