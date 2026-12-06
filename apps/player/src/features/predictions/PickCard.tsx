/**
 * A pick, next to its match (M-TOUR; the approved board's "Pro Tour, with
 * picks"). One question, two answers. Tap an answer, then "Pick": two taps.
 * The bar shows where people who picked lean, out of 100, once someone has.
 * A pick costs free-play credits and says what a right answer returns.
 *
 * It is drawn only where the caller was told picks are allowed
 * (`picksShown`); it has no state for a junior match because it is never
 * mounted on one. A voided match, a settled pick and a result corrected
 * after settling each say what happened to the pick in a sentence.
 */
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import {
  Icon,
  NumberRoll,
  Rise,
  StatusChip,
  Text,
  useHaptics,
  useTheme,
  type StatusTone,
} from "@duna/ui/native";
import { usePane } from "@duna/ui/native/layout";
import { Card } from "../../app/ui";
import { useLargeText } from "../messages/parts";
import { EverydayPuff } from "../moments/EverydayPuff";
import {
  DEFAULT_PICK_STAKE,
  PICK_STAKES,
  creditsText,
  crowdSplit,
  pickOutcomeText,
  pickPhase,
  pickPromptText,
  pickQuote,
  settledOnEarlierResult,
  viewerPicks,
  waitingCredits,
  type PickMarket,
  type PickSide,
} from "./pick-model";

const PRESSED = { opacity: 0.72 } as const;

export type PickResult =
  | { readonly ok: true; readonly waiting: boolean }
  | { readonly ok: false; readonly message: string };

export interface PickCardProps {
  readonly market: PickMarket;
  /** "Semifinal · Stadium court": what the question is about. */
  readonly line?: string;
  /** The match's own state ("Live", "4:30 PM"), shown beside the line. */
  readonly status?: { readonly tone: StatusTone; readonly text: string };
  /** Credits the person can pick with; undefined while it is not known. */
  readonly balance?: number;
  /** False in the preview and for someone signed out: no pick is saved. */
  readonly canPick: boolean;
  /** Why not, in words, when `canPick` is false. */
  readonly cannotPickText?: string;
  /** The side the match shows as its winner now (a corrected result). */
  readonly winner?: PickSide;
  readonly onPick: (
    side: PickSide,
    credits: number,
    limitPriceBps: number,
  ) => Promise<PickResult>;
  /** The whole card opens the match (lists); absent on the match itself. */
  readonly onOpen?: () => void;
  readonly testID?: string;
}

function SideButton({
  label,
  price,
  selected,
  held,
  winner,
  disabled,
  stacked,
  onPress,
  testID,
}: {
  readonly label: string;
  readonly price: number | null;
  readonly selected: boolean;
  readonly held: boolean;
  readonly winner: boolean;
  readonly disabled: boolean;
  readonly stacked: boolean;
  readonly onPress: () => void;
  readonly testID?: string;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  return (
    <Pressable
      accessibilityHint={disabled ? undefined : "Chooses this answer"}
      accessibilityLabel={[
        label,
        price === null ? null : `${price} out of 100 lean this way`,
        held ? "your pick" : null,
        winner ? "won" : null,
      ]
        .filter(Boolean)
        .join(", ")}
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={() => {
        haptics.selection();
        onPress();
      }}
      style={({ pressed }) => [
        styles.side,
        stacked ? null : styles.sideHalf,
        {
          borderRadius: tokens.radius.field,
          borderColor: selected || held ? colors.action : colors.line,
          borderWidth: selected || held ? 1.5 : 1,
          backgroundColor: selected ? colors["surface-sunken"] : colors.surface,
          padding: tokens.space["3"],
          gap: tokens.space["1"],
        },
        pressed ? PRESSED : null,
      ]}
      testID={testID}
    >
      <View style={styles.sideTop}>
        <Text
          numberOfLines={2}
          style={styles.flex}
          variant="phone-meta"
          weight={held || winner ? 600 : 500}
        >
          {label}
        </Text>
        {winner ? <Icon name="check" size="inline" tone="positive" /> : null}
      </View>
      {price === null ? null : <NumberRoll value={price} variant="figure" />}
    </Pressable>
  );
}

export function PickCard({
  market,
  line,
  status,
  balance,
  canPick,
  cannotPickText,
  winner,
  onPick,
  onOpen,
  testID,
}: PickCardProps) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  // The two answers sit side by side unless the text is very large or the
  // pane is too narrow for two names (a slim split-view column).
  const pane = usePane();
  const large = useLargeText() || pane.width < 340;
  const [side, setSide] = useState<PickSide | null>(null);
  const [stake, setStake] = useState<number>(DEFAULT_PICK_STAKE);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{
    readonly kind: "done" | "problem";
    readonly text: string;
  } | null>(null);
  const alive = useRef(true);
  useEffect(
    () => () => {
      alive.current = false;
    },
    [],
  );

  const phase = pickPhase(market);
  const split = crowdSplit(market);
  const picks = viewerPicks(market);
  const waiting = waitingCredits(market);
  const open = phase === "open";
  const corrected = settledOnEarlierResult({ market, winner });
  const settledLabel =
    market.resolvedSide === "yes"
      ? market.yesLabel
      : market.resolvedSide === "no"
        ? market.noLabel
        : undefined;
  const chosenLabel =
    side === "yes" ? market.yesLabel : side === "no" ? market.noLabel : null;
  const quote = side ? pickQuote(market, side, stake) : null;
  const short = balance !== undefined && stake > Math.floor(balance);

  // A market that closes while an answer is chosen drops the choice.
  useEffect(() => {
    if (!open) setSide(null);
  }, [open]);

  const confirm = async () => {
    if (!side || !quote || busy || short || !canPick) return;
    haptics.confirmed(0);
    setBusy(true);
    setMessage(null);
    const result = await onPick(side, stake, quote.limitPriceBps);
    if (!alive.current) return;
    setBusy(false);
    if (result.ok) {
      setSide(null);
      setMessage({
        kind: "done",
        text: result.waiting
          ? "Pick made. Part of it is waiting for someone to take the other side; unused credits come back when play begins."
          : "Pick made.",
      });
    } else {
      haptics.refused();
      setMessage({ kind: "problem", text: result.message });
    }
  };

  const head =
    line || status ? (
      <View style={[styles.head, { gap: tokens.space["2"] }]}>
        {line ? (
          <Text
            numberOfLines={2}
            style={styles.flex}
            tone="text-2"
            variant="phone-meta"
          >
            {line}
          </Text>
        ) : (
          <View style={styles.flex} />
        )}
        {status ? (
          <StatusChip size="sm" tone={status.tone}>
            {status.text}
          </StatusChip>
        ) : null}
      </View>
    ) : null;

  return (
    <Card style={{ gap: tokens.space["3"] }} testID={testID}>
      {onOpen && head ? (
        <Pressable
          accessibilityHint="Opens the match"
          accessibilityLabel={[line, status?.text].filter(Boolean).join(". ")}
          accessibilityRole="button"
          onPress={() => {
            haptics.selection();
            onOpen();
          }}
          style={({ pressed }) => (pressed ? PRESSED : null)}
        >
          {head}
        </Pressable>
      ) : (
        head
      )}

      <View
        style={[
          large ? styles.sidesStacked : styles.sides,
          { gap: tokens.space["2"] },
        ]}
      >
        {(["yes", "no"] as const).map((option) => (
          <SideButton
            disabled={!open || busy}
            held={picks.some((pick) => pick.side === option)}
            key={option}
            label={option === "yes" ? market.yesLabel : market.noLabel}
            onPress={() => {
              setMessage(null);
              setSide((current) => (current === option ? null : option));
            }}
            price={split ? split[option] : null}
            selected={side === option}
            stacked={large}
            testID={testID ? `${testID}-${option}` : undefined}
            winner={market.resolvedSide === option}
          />
        ))}
      </View>

      {split ? (
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[styles.lean, { backgroundColor: colors["surface-sunken"] }]}
        >
          <View style={{ flex: split.yes, backgroundColor: colors.action }} />
          <View style={{ flex: split.no }} />
        </View>
      ) : null}

      {picks.length ? (
        <View style={{ gap: tokens.space["1"] }}>
          {/* A pick that came in: one puff, once. Not on a corrected
              result (it stays as settled) and never on a void or a loss. */}
          {!corrected && picks.some((pick) => pick.status === "won") ? (
            <EverydayPuff id={market.id} kind="pick-won" />
          ) : null}
          {picks.map((pick) => (
            <Text
              key={pick.side}
              tone={pick.status === "open" ? "text" : "text-2"}
              variant="phone-meta"
              weight={pick.status === "open" ? 500 : 400}
            >
              {pickOutcomeText(pick, {
                corrected,
                settledOn: settledLabel,
              })}
            </Text>
          ))}
          {waiting > 0 ? (
            <Text tone="text-2" variant="phone-meta">
              {`${creditsText(waiting)} more credits are waiting for someone to take the other side. They come back if nobody does.`}
            </Text>
          ) : null}
        </View>
      ) : (
        <Text tone="text-2" variant="phone-meta">
          {pickPromptText(market, phase)}
        </Text>
      )}

      {open && side && quote && chosenLabel ? (
        <Rise trigger={side}>
          <View style={{ gap: tokens.space["3"] }}>
            <View
              accessibilityLabel="Credits to pick with"
              accessibilityRole="radiogroup"
              style={[styles.stakes, { gap: tokens.space["2"] }]}
            >
              {PICK_STAKES.map((amount) => {
                const selected = stake === amount;
                return (
                  <Pressable
                    accessibilityLabel={`${amount} credits`}
                    accessibilityRole="radio"
                    accessibilityState={{ selected, disabled: busy }}
                    disabled={busy}
                    key={amount}
                    onPress={() => {
                      if (!selected) haptics.selection();
                      setStake(amount);
                    }}
                    style={[
                      styles.stake,
                      {
                        borderRadius: tokens.radius.pill,
                        borderColor: selected ? colors.action : colors.line,
                        borderWidth: selected ? 1.5 : 1,
                        backgroundColor: selected
                          ? colors.surface
                          : "transparent",
                      },
                    ]}
                  >
                    <Text tabular variant="phone-meta" weight={600}>
                      {String(amount)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Text variant="phone-meta">
              {`${stake} credits on ${chosenLabel}. Right returns about ${creditsText(quote.returnsCredits)}. A pick cannot be changed once made.`}
            </Text>
            {short ? (
              <Text tone="danger" variant="phone-meta">
                {`You have ${creditsText(Math.floor(balance ?? 0))} credits. Choose a smaller pick.`}
              </Text>
            ) : null}
            {canPick ? (
              <Pressable
                accessibilityLabel={`Pick ${chosenLabel} with ${stake} credits`}
                accessibilityRole="button"
                accessibilityState={{ disabled: busy || short, busy }}
                disabled={busy || short}
                onPress={() => void confirm()}
                style={({ pressed }) => [
                  styles.confirm,
                  {
                    borderRadius: tokens.radius.lg,
                    backgroundColor: colors.action,
                    opacity: short ? 0.45 : busy ? 0.7 : 1,
                  },
                  pressed ? PRESSED : null,
                ]}
                testID={testID ? `${testID}-confirm` : undefined}
              >
                <Text
                  maxFontSizeMultiplier={1.6}
                  numberOfLines={2}
                  style={{ color: colors["on-action"] }}
                  variant="phone-body"
                  weight={600}
                >
                  {busy ? "Making your pick…" : `Pick ${chosenLabel}`}
                </Text>
              </Pressable>
            ) : (
              <Text tone="text-2" variant="phone-meta">
                {cannotPickText ?? "Picks are for signed-in players."}
              </Text>
            )}
          </View>
        </Rise>
      ) : null}

      {message ? (
        <Rise trigger={message.text}>
          <View
            accessibilityLiveRegion="polite"
            style={[styles.message, { gap: tokens.space["2"] }]}
          >
            <Icon
              name={message.kind === "done" ? "check" : "alert"}
              size="inline"
              tone={message.kind === "done" ? "positive" : "danger"}
            />
            <Text
              style={styles.flex}
              tone={message.kind === "done" ? "text" : "danger"}
              variant="phone-meta"
            >
              {message.text}
            </Text>
          </View>
        </Rise>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  head: { flexDirection: "row", alignItems: "center", minHeight: 28 },
  sides: { flexDirection: "row" },
  sidesStacked: { flexDirection: "column" },
  side: { minHeight: 64, justifyContent: "space-between" },
  sideHalf: { flex: 1, minWidth: 0 },
  sideTop: { flexDirection: "row", alignItems: "flex-start", gap: 6 },
  lean: {
    height: 6,
    borderRadius: 3,
    flexDirection: "row",
    overflow: "hidden",
  },
  stakes: { flexDirection: "row", flexWrap: "wrap" },
  stake: {
    minHeight: 48,
    minWidth: 64,
    paddingHorizontal: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  confirm: {
    minHeight: 56,
    paddingHorizontal: 18,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  message: { flexDirection: "row", alignItems: "flex-start" },
});
