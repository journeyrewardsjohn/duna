/**
 * A court's scorekeeper (M-LIVE-2): who is keeping score and in what
 * capacity, the last points of the log, and the club's actions: Take over
 * scoring, Remove scorekeeper, Lock to staff, Override score. Each asks once
 * in plain words that say what the other person will see, takes a reason and
 * is kept in the audit log. Only people who record results see the actions.
 */
import { Icon, StatusChip, Text, useLivePoll, useTheme } from "@duna/ui/native";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useProRuntime } from "../../../runtime";
import { loadDeviceId } from "../courtside/device-id";
import { peekDevParam } from "../dev/dev-params";
import { ConfirmSheet } from "../session/ConfirmSheet";
import { DunaTextInput } from "../session/duna-text";
import { ActionButton } from "../session/parts";
import { ReasonField } from "./parts";
import {
  KEEPER_LABELS,
  keeperActions,
  keeperConfirm,
  keeperView,
  parseSetScore,
  pointLogWords,
  type KeeperAction,
} from "./scorekeeper-model";
import type { LiveDesk, LiveMatchCard } from "./types";

const ICONS = {
  "take-over": "whistle",
  remove: "block",
  lock: "policy",
  unlock: "policy",
  override: "score",
} as const;
const DONE: Record<KeeperAction, string> = {
  "take-over": "You are keeping score of this match now.",
  remove: "The scorekeeper's turn ended. Nobody is keeping score.",
  lock: "Locked: only club staff keep this match's score.",
  unlock: "Unlocked: the event's rule applies again.",
  override: "The score was set. It is in the log in your name.",
};
const PREVIEW_ACTIONS: readonly string[] = [
  "take-over",
  "remove",
  "lock",
  "unlock",
  "override",
];

export function ScorekeeperPanel({
  desk,
  match,
  onChanged,
  onScore,
}: {
  readonly desk: LiveDesk;
  readonly match: LiveMatchCard;
  readonly onChanged: (note: string) => void;
  /** Opens the score sheet (after a takeover). */
  readonly onScore: (matchId: string) => void;
}) {
  const { client, mode } = useProRuntime();
  const { colors, tokens } = useTheme();
  const preview = mode === "preview";
  const timezone = desk.event.timezone;
  const keeper = keeperView(match, timezone);
  const actions = keeperActions(match, desk.can, desk.event.phase);
  const [action, setAction] = useState<KeeperAction | null>(null);
  const [reason, setReason] = useState("");
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [log, setLog] = useState<string | null>(null);
  const version = useRef<string | undefined>(undefined);
  const live = match.state === "live";
  const names = {
    a: match.sideA.team?.name ?? "Team A",
    b: match.sideB.team?.name ?? "Team B",
  };

  // Preview links can open a confirmation (screenshots without touch).
  useEffect(() => {
    if (!preview) return;
    const asked = peekDevParam("keeper");
    if (
      asked &&
      PREVIEW_ACTIONS.includes(asked) &&
      actions.includes(asked as KeeperAction)
    )
      setAction(asked as KeeperAction);
    setLog(
      live
        ? pointLogWords(
            (["A", "B", "A", "A", "B", "A"] as const).map((winner) => ({
              winner,
            })),
            names,
          )
        : null,
    );
    // Once, for the match shown.
  }, [preview, match.id]);

  // The point log, while the match is in play (one cheap query unchanged).
  useLivePoll(
    async (signal) => {
      if (!client) return;
      const answer = await client.public.live.matchScoring.query(
        {
          matchId: match.id,
          ...(version.current ? { version: version.current } : {}),
        },
        { signal },
      );
      if (signal.aborted || !answer.changed) return;
      version.current = answer.version;
      setLog(pointLogWords(answer.points, names));
    },
    { enabled: !preview && live && Boolean(client), resetKey: match.id },
  );

  useEffect(() => {
    if (!action) return;
    setReason("");
    const set = match.score?.sets.at(-1);
    setA(set ? String(set[0]) : "");
    setB(set ? String(set[1]) : "");
  }, [action]);

  if (!keeper && !actions.length && !live) return null;
  const confirm = action ? keeperConfirm(action, match, timezone) : null;
  const score = parseSetScore(a, b);
  const reasonOk = reason.trim().length >= 3 && reason.trim().length <= 280;
  const ready =
    Boolean(confirm) &&
    (reasonOk || (!confirm!.reasonRequired && reason.trim().length === 0)) &&
    (action !== "override" || score !== null);
  const field = {
    borderRadius: tokens.radius.lg,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  };

  return (
    <View style={{ gap: tokens.space["3"] }} testID="court-scorekeeper">
      <View style={{ gap: tokens.space["1"] }}>
        <View style={styles.row}>
          <Icon name="whistle" size="inline" tone="text-2" />
          <Text style={styles.flex} variant="phone-body" weight={600}>
            {keeper
              ? `${keeper.who} is keeping score`
              : live
                ? "Nobody is keeping score"
                : "No scorekeeper yet"}
          </Text>
        </View>
        {keeper ? (
          <Text tone="text-2" variant="phone-meta">
            {[`In the capacity of ${keeper.capacity}.`, keeper.detail]
              .filter(Boolean)
              .join(" ")}
          </Text>
        ) : null}
        {match.scoringLockedToStaff ? (
          <StatusChip tone="neutral">Locked to club staff</StatusChip>
        ) : null}
        {log ? (
          <Text
            accessibilityLabel={`Point log. ${log}`}
            testID="court-point-log"
            tone="text-2"
            variant="phone-meta"
          >
            {log}
          </Text>
        ) : null}
      </View>
      {actions.length ? (
        <View style={{ gap: tokens.space["2"] }}>
          {actions.map((item) => (
            <ActionButton
              icon={ICONS[item]}
              key={item}
              label={KEEPER_LABELS[item]}
              onPress={() => setAction(item)}
              testID={`keeper-${item}`}
            />
          ))}
        </View>
      ) : null}
      {confirm && action ? (
        <ConfirmSheet
          description={`${names.a} v ${names.b}. ${confirm.description}`}
          event={`pro.live.keeper.${action}.failed`}
          notReadyHint={
            action === "override" && !score
              ? "Enter both teams' points and say why"
              : "Say why in a few words"
          }
          onClose={() => setAction(null)}
          onDone={() => {
            onChanged(preview ? "Preview: nothing is sent." : DONE[action]);
            if (action === "take-over" && !preview) onScore(match.id);
          }}
          perform={async (idempotencyKey) => {
            if (preview || !client) return;
            const live = client.operator.live;
            const why = reason.trim();
            if (action === "take-over")
              await live.takeOverScoring.mutate({
                matchId: match.id,
                deviceId: await loadDeviceId(),
                surface: "pro",
                ...(why ? { reason: why } : {}),
                confirmed: true,
                idempotencyKey,
              });
            else if (action === "remove")
              await live.removeScorekeeper.mutate({
                matchId: match.id,
                reason: why,
                confirmed: true,
                idempotencyKey,
              });
            else if (action === "lock" || action === "unlock")
              await live.lockScoringToStaff.mutate({
                matchId: match.id,
                locked: action === "lock",
                reason: why,
                confirmed: true,
                idempotencyKey,
              });
            else
              await live.overrideScore.mutate({
                matchId: match.id,
                target: { kind: "current-set", a: score!.a, b: score!.b },
                reason: why,
                confirmed: true,
                idempotencyKey,
              });
          }}
          ready={ready}
          testID={`keeper-sheet-${action}`}
          tier={2}
          title={confirm.title}
          verb={confirm.verb}
          visible
        >
          <View style={{ gap: tokens.space["3"] }}>
            {action === "override" ? (
              <View style={[styles.row, { gap: tokens.space["2"] }]}>
                {(
                  [
                    [names.a, a, setA],
                    [names.b, b, setB],
                  ] as const
                ).map(([name, value, set], index) => (
                  <View key={index} style={styles.flex}>
                    <Text numberOfLines={2} variant="phone-meta" weight={600}>
                      {name}
                    </Text>
                    <DunaTextInput
                      accessibilityLabel={`Points for ${name} in the set in play`}
                      keyboardType="number-pad"
                      maxLength={2}
                      onChangeText={(text) => set(text.replace(/\D/g, ""))}
                      style={[styles.input, field]}
                      testID={`keeper-override-${index}`}
                      value={value}
                    />
                  </View>
                ))}
              </View>
            ) : null}
            <ReasonField
              onChange={setReason}
              suggestions={confirm.reasons}
              value={reason}
            />
          </View>
        </ConfirmSheet>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  input: {
    minHeight: 48,
    borderWidth: 1,
    paddingHorizontal: 12,
    textAlign: "center",
    marginTop: 4,
  },
});
