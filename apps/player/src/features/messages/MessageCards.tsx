/**
 * The cards a club, coach or group sends inside a message (M-P6), each a
 * designed object with one action: a schedule change (Acknowledge), an event
 * update, a payment request (Review and pay), a form, a score, a shared plan
 * or session, quick replies and a poll. A card the player has answered shows
 * that it is done. Pressing the action is the player's explicit choice; a
 * payment or a form opens its own page, which asks again before anything is
 * paid or submitted.
 */
import type { MessageWidget } from "@duna/messaging-client";
import { Pressable, StyleSheet, View } from "react-native";
import {
  Icon,
  Numerals,
  Text,
  useHaptics,
  useTheme,
  type GlyphName,
} from "@duna/ui/native";
import { Chip } from "./parts";

function longWhen(iso: string): string {
  return new Date(iso).toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function money(minor: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
    }).format(minor / 100);
  } catch {
    return `${(minor / 100).toFixed(2)} ${currency}`;
  }
}

function Eyebrow({
  icon,
  label,
}: {
  readonly icon: GlyphName;
  readonly label: string;
}) {
  const { tokens } = useTheme();
  return (
    <View style={[styles.eyebrow, { gap: tokens.space["1"] }]}>
      <Icon name={icon} size="chip" tone="text-2" />
      <Text family="mono" tone="text-2" variant="micro">
        {label.toUpperCase()}
      </Text>
    </View>
  );
}

function CardAction({
  label,
  onPress,
  kind = "primary",
  icon,
  testID,
}: {
  readonly label: string;
  readonly onPress: () => void;
  readonly kind?: "primary" | "quiet";
  readonly icon?: GlyphName;
  readonly testID?: string;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const ink = kind === "primary" ? colors["on-action"] : colors.text;
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      onPress={() => {
        haptics.confirmed(kind === "primary" ? 1 : 0);
        onPress();
      }}
      style={({ pressed }) => [
        styles.action,
        {
          backgroundColor:
            kind === "primary" ? colors.action : colors["surface-sunken"],
          borderRadius: tokens.radius.lg,
          opacity: pressed ? 0.78 : 1,
          gap: tokens.space["2"],
        },
      ]}
      testID={testID}
    >
      {icon ? <Icon color={ink} name={icon} size="control" /> : null}
      <Text
        maxFontSizeMultiplier={2}
        style={{ color: ink }}
        variant="phone-body"
        weight={600}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function Done({ label }: { readonly label: string }) {
  return (
    <Chip icon="check" label={label} tone="positive" wash="positive-wash" />
  );
}

export interface CardHandlers {
  /** Record the player's response (acknowledge, a vote, a quick reply). */
  readonly onAct: (
    actionId: string,
    actionType: "acknowledge" | "quick-action" | "poll-vote",
  ) => void;
  /** Open a Duna page (a payment, a form, a match, a plan). */
  readonly onOpen: (href: string) => void;
  /** Put a quick reply's words in the composer (never sent by itself). */
  readonly onPrefill: (text: string) => void;
  /** Whether this action was already recorded on this device. */
  readonly isDone: (actionId: string) => boolean;
}

export function MessageCard({
  widget,
  index,
  handlers,
}: {
  readonly widget: MessageWidget;
  readonly index: number;
  readonly handlers: CardHandlers;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const frame = {
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: tokens.radius.xl,
    padding: tokens.space["4"],
    gap: tokens.space["3"],
  } as const;

  if (widget.kind === "schedule-change") {
    const actionId = `schedule-change:${index}:acknowledge`;
    const done = handlers.isDone(actionId);
    return (
      <View style={frame} testID="card-schedule-change">
        <Eyebrow icon="schedule" label="Schedule update" />
        <Text variant="phone-heading">{widget.title}</Text>
        <View style={{ gap: tokens.space["1"] }}>
          {widget.previousStartsAt ? (
            <View style={[styles.line, { gap: tokens.space["2"] }]}>
              <Text tone="text-3" variant="phone-meta">
                Was
              </Text>
              <Text
                style={styles.struck}
                tabular
                tone="text-3"
                variant="phone-meta"
              >
                {longWhen(widget.previousStartsAt)}
              </Text>
            </View>
          ) : null}
          <View style={[styles.line, { gap: tokens.space["2"] }]}>
            <Text tone="text-2" variant="phone-meta">
              Now
            </Text>
            <Text tabular variant="phone-body" weight={600}>
              {longWhen(widget.startsAt)}
            </Text>
          </View>
        </View>
        {widget.acknowledgementRequired ? (
          done ? (
            <Done label="Acknowledged" />
          ) : (
            <CardAction
              icon="check"
              label="Acknowledge"
              onPress={() => handlers.onAct(actionId, "acknowledge")}
              testID="card-acknowledge"
            />
          )
        ) : null}
      </View>
    );
  }

  if (widget.kind === "event-update") {
    return (
      <View style={frame}>
        <Eyebrow icon="tournament" label="Event update" />
        <Text variant="phone-heading">{widget.title}</Text>
        {widget.detail ? (
          <Text tone="text-2" variant="phone-body">
            {widget.detail}
          </Text>
        ) : null}
        {widget.startsAt || widget.location ? (
          <Text tabular tone="text-2" variant="phone-meta">
            {[
              widget.startsAt ? longWhen(widget.startsAt) : null,
              widget.location,
            ]
              .filter(Boolean)
              .join(" · ")}
          </Text>
        ) : null}
        {widget.action ? (
          <CardAction
            label={widget.action.label}
            onPress={() => handlers.onOpen(widget.action!.href)}
          />
        ) : null}
      </View>
    );
  }

  if (widget.kind === "payment-request") {
    const status =
      widget.status === "open"
        ? null
        : widget.status === "paid"
          ? "Paid"
          : widget.status === "expired"
            ? "Expired"
            : "Cancelled";
    return (
      <View style={frame} testID="card-payment">
        <Eyebrow icon="pay" label="Payment request" />
        <View style={[styles.line, styles.between]}>
          <Text style={styles.shrink} variant="phone-heading">
            {widget.title}
          </Text>
          <Numerals family="ui" variant="figure-sm">
            {money(widget.amountMinor, widget.currency)}
          </Numerals>
        </View>
        {widget.dueAt ? (
          <Text tabular tone="text-2" variant="phone-meta">
            {`Due ${longWhen(widget.dueAt)}`}
          </Text>
        ) : null}
        {status ? (
          status === "Paid" ? (
            <Done label="Paid" />
          ) : (
            <Chip label={status} />
          )
        ) : (
          <CardAction
            icon="pay"
            label="Review and pay"
            onPress={() => handlers.onOpen(widget.paymentPath)}
            testID="card-pay"
          />
        )}
      </View>
    );
  }

  if (widget.kind === "form-request") {
    return (
      <View style={frame}>
        <Eyebrow icon="waiver" label="Form" />
        <Text variant="phone-heading">{widget.title}</Text>
        {widget.description ? (
          <Text tone="text-2" variant="phone-body">
            {widget.description}
          </Text>
        ) : null}
        {widget.status === "open" ? (
          <CardAction
            label="Open form"
            onPress={() => handlers.onOpen(widget.formPath)}
          />
        ) : widget.status === "submitted" ? (
          <Done label="Submitted" />
        ) : (
          <Chip label="Expired" />
        )}
      </View>
    );
  }

  if (widget.kind === "score-update") {
    const live = widget.status === "live";
    const body = (
      <>
        <View style={[styles.line, styles.between]}>
          <Eyebrow icon="score" label="Score" />
          <Chip
            label={
              live ? "Live" : widget.status === "final" ? "Final" : "Scheduled"
            }
            tone={live ? "live-ink" : "text-2"}
            wash={live ? "live-wash" : "surface-sunken"}
          />
        </View>
        <Text variant="phone-heading">{widget.title}</Text>
        <View style={{ gap: tokens.space["2"] }}>
          {(
            [
              [widget.homeLabel, widget.homeScore],
              [widget.awayLabel, widget.awayScore],
            ] as const
          ).map(([team, score]) => (
            <View key={team} style={[styles.line, styles.between]}>
              <Text style={styles.shrink} variant="phone-body">
                {team}
              </Text>
              <Numerals variant="figure-sm">{String(score)}</Numerals>
            </View>
          ))}
        </View>
      </>
    );
    if (!widget.matchPath) return <View style={frame}>{body}</View>;
    return (
      <Pressable
        accessibilityHint="Opens the match"
        accessibilityRole="button"
        onPress={() => {
          haptics.selection();
          handlers.onOpen(widget.matchPath!);
        }}
        style={({ pressed }) => [frame, { opacity: pressed ? 0.85 : 1 }]}
      >
        {body}
      </Pressable>
    );
  }

  if (widget.kind === "resource-card") {
    const icon: GlyphName =
      widget.resourceType === "practice-plan"
        ? "whistle"
        : widget.resourceType === "video"
          ? "film"
          : "lesson";
    const label =
      widget.resourceType === "practice-plan"
        ? "Practice plan"
        : widget.resourceType === "video"
          ? "Video"
          : "Session";
    return (
      <View style={frame}>
        <Eyebrow icon={icon} label={label} />
        <Text variant="phone-heading">{widget.title}</Text>
        {widget.detail ? (
          <Text tone="text-2" variant="phone-body">
            {widget.detail}
          </Text>
        ) : null}
        <CardAction
          kind="quiet"
          label={widget.action.label}
          onPress={() => handlers.onOpen(widget.action.href)}
        />
      </View>
    );
  }

  if (widget.kind === "poll") {
    const total = widget.options.reduce(
      (sum, option) => sum + (option.voteCount ?? 0),
      0,
    );
    const voters = widget.totalVoters ?? 0;
    return (
      <View style={frame} testID="card-poll">
        <View style={[styles.line, styles.between]}>
          <Eyebrow icon="podium" label="Poll" />
          {widget.closed ? <Chip label="Ended" /> : null}
        </View>
        <Text variant="phone-heading">{widget.title}</Text>
        <Text tone="text-2" variant="phone-meta">
          {widget.closed
            ? "Voting has ended"
            : widget.allowMultipleAnswers
              ? "Choose one or more"
              : "Choose one"}
        </Text>
        <View style={{ gap: tokens.space["2"] }}>
          {widget.options.map((option) => {
            const share = total
              ? Math.round(((option.voteCount ?? 0) / total) * 100)
              : 0;
            const selected = Boolean(option.selected);
            return (
              <Pressable
                accessibilityLabel={`${option.label}, ${option.voteCount ?? 0} vote${option.voteCount === 1 ? "" : "s"}`}
                accessibilityRole={
                  widget.allowMultipleAnswers ? "checkbox" : "radio"
                }
                accessibilityState={{
                  checked: selected,
                  disabled: widget.closed,
                }}
                disabled={widget.closed}
                key={option.id}
                onPress={() => {
                  haptics.selection();
                  handlers.onAct(`poll:${index}:${option.id}`, "poll-vote");
                }}
                style={({ pressed }) => [
                  styles.option,
                  {
                    borderRadius: tokens.radius.lg,
                    borderColor: selected ? colors.action : colors.line,
                    borderWidth: selected ? 1.5 : StyleSheet.hairlineWidth,
                    padding: tokens.space["3"],
                    gap: tokens.space["2"],
                    opacity: pressed ? 0.8 : 1,
                  },
                ]}
                testID={`poll-option-${option.id}`}
              >
                <View style={[styles.line, styles.between]}>
                  <View
                    style={[
                      styles.line,
                      styles.shrink,
                      { gap: tokens.space["2"] },
                    ]}
                  >
                    <View
                      style={[
                        styles.tick,
                        {
                          borderRadius: widget.allowMultipleAnswers ? 6 : 11,
                          borderColor: selected
                            ? colors.action
                            : colors["line-strong"],
                          backgroundColor: selected
                            ? colors.action
                            : "transparent",
                        },
                      ]}
                    >
                      {selected ? (
                        <Icon
                          color={colors["on-action"]}
                          name="check"
                          size="chip"
                        />
                      ) : null}
                    </View>
                    <Text
                      style={styles.shrink}
                      variant="phone-body"
                      weight={600}
                    >
                      {option.label}
                    </Text>
                  </View>
                  <Numerals family="ui" variant="figure-sm">
                    {String(option.voteCount ?? 0)}
                  </Numerals>
                </View>
                <View
                  style={[
                    styles.track,
                    { backgroundColor: colors["surface-sunken"] },
                  ]}
                >
                  <View
                    style={[
                      styles.fill,
                      {
                        width: `${share}%`,
                        backgroundColor: selected
                          ? colors.action
                          : colors["line-strong"],
                      },
                    ]}
                  />
                </View>
                {!widget.hideVoterNames && option.voterNames?.length ? (
                  <Text numberOfLines={2} tone="text-2" variant="micro">
                    {option.voterNames.join(", ")}
                  </Text>
                ) : null}
              </Pressable>
            );
          })}
        </View>
        <Text tabular tone="text-3" variant="micro">
          {`${voters} voter${voters === 1 ? "" : "s"}`}
        </Text>
      </View>
    );
  }

  // Quick replies.
  return (
    <View style={frame}>
      {widget.title ? (
        <Text variant="phone-heading">{widget.title}</Text>
      ) : null}
      <View style={{ gap: tokens.space["2"] }}>
        {widget.actions.map((action) => {
          const done = handlers.isDone(action.id);
          return (
            <CardAction
              icon={done ? "check" : undefined}
              key={action.id}
              kind={action.style === "primary" ? "primary" : "quiet"}
              label={action.label}
              onPress={() => {
                handlers.onAct(action.id, "quick-action");
                handlers.onPrefill(action.label);
              }}
            />
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  eyebrow: { flexDirection: "row", alignItems: "center" },
  line: { flexDirection: "row", alignItems: "center", flexWrap: "wrap" },
  between: { justifyContent: "space-between", flexWrap: "nowrap", gap: 12 },
  shrink: { flexShrink: 1 },
  struck: { textDecorationLine: "line-through" },
  action: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  option: {},
  tick: {
    width: 22,
    height: 22,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  track: { height: 6, borderRadius: 3, overflow: "hidden" },
  fill: { height: 6, borderRadius: 3 },
});
