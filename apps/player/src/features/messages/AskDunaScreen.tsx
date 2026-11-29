/**
 * Ask Duna (M-P6): the Duna AI tab beside Messages, on Night Court. The
 * player asks; Duna answers with words and cards (events, venues, the
 * calendar, matches, places nearby, numbers about their game). Suggestions
 * fill the composer, they never send. Duna never acts for the player: a
 * change it proposes arrives as a review card, and only the player's
 * "Approve" in a confirmation that restates the change applies it. Stays
 * mounted while closed so the conversation survives.
 */
import type {
  PlayerDunaAiActionOutcome,
  PlayerDunaAiResponse,
} from "../../../mobile-api";
import {
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { report } from "@duna/observability";
import {
  DunaMark,
  Icon,
  Numerals,
  RallyLoader,
  Rise,
  Text,
  ThemeOverride,
  Title,
  useHaptics,
  useTheme,
  type GlyphName,
} from "@duna/ui/native";
import { usePane } from "@duna/ui/native/layout";
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { dunaWebUrl } from "../../../mobile-api";
import { usePlayerRuntime } from "../../../runtime";
import { DunaTextInput } from "../score/duna-text";
import { Chip, HeaderButton, SpaceSwitch } from "./parts";

type Card = PlayerDunaAiResponse["cards"][number];
type ApprovalCard = Extract<Card, { readonly kind: "approval" }>;

interface Turn {
  readonly id: string;
  readonly role: "assistant" | "user";
  readonly body: string;
  readonly response?: PlayerDunaAiResponse;
}

const STARTERS = [
  "What's next on my calendar?",
  "Find an event that fits my schedule",
  "Show my recent matches",
  "Help me book a court",
];

function previewResponse(): PlayerDunaAiResponse {
  return {
    reply:
      "This is a preview, so I can't read or change an account. Signed in, I compare real events, read your calendar and matches, and open booking for you to finish.",
    cards: [
      {
        kind: "notice",
        title: "Preview is read-only",
        detail:
          "Signed in, answers use what you can see in Duna. Anything that books, pays or changes something waits for you to approve it.",
        tone: "warning",
      },
    ],
    suggestions: STARTERS,
    toolsUsed: [],
    reasoningEffort: "high",
    providerAvailable: false,
    researchUsed: false,
  };
}

function when(value: string | undefined, timezone?: string): string {
  if (!value) return "Time to be announced";
  try {
    return new Intl.DateTimeFormat("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      ...(timezone ? { timeZone: timezone } : {}),
    }).format(new Date(value));
  } catch {
    return new Date(value).toLocaleString("en-US");
  }
}

function mediaUrl(value: string): string {
  return /^(?:data:|file:|https?:\/\/)/i.test(value)
    ? value
    : `${dunaWebUrl}${value.startsWith("/") ? value : `/${value}`}`;
}

function cardKey(card: Card, index: number): string {
  if (card.kind === "event") return `event-${card.eventId}`;
  if (card.kind === "venue") return `venue-${card.venueId}`;
  if (card.kind === "match") return `match-${card.matchId}`;
  if (card.kind === "approval") return `approval-${card.draft.id}`;
  return `${card.kind}-${card.title}-${index}`;
}

export interface AskDunaProps {
  readonly active: boolean;
  readonly initialPrompt?: string;
  readonly onInitialPromptConsumed: () => void;
  readonly onClose: () => void;
  readonly onOpenBooking: (bookingId: string) => void;
  readonly onOpenEvent: (
    eventId: string,
    action: "book-event" | "view-event",
    href: string,
  ) => void;
  readonly onOpenMatch: (matchId: string, href?: string) => void;
  readonly onOpenMessages: () => void;
  readonly onOpenPath: (href: string) => void;
  readonly onOpenVenue: (venueId: string, href: string) => void;
  readonly pathname: string;
}

/** The Duna AI tab, on Night Court whatever the app's theme. */
export function AskDunaScreen(props: AskDunaProps) {
  return (
    <ThemeOverride theme="dark">
      <AskDuna {...props} />
    </ThemeOverride>
  );
}

function CardFrame({
  children,
  testID,
}: {
  readonly children: ReactNode;
  readonly testID?: string;
}) {
  const { colors, tokens } = useTheme();
  return (
    <View
      style={{
        backgroundColor: colors.surface,
        borderColor: colors.line,
        borderWidth: StyleSheet.hairlineWidth,
        borderRadius: tokens.radius.xl,
        padding: tokens.space["4"],
        gap: tokens.space["3"],
        overflow: "hidden",
      }}
      testID={testID}
    >
      {children}
    </View>
  );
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
    <View style={[styles.inline, { gap: tokens.space["1"] }]}>
      <Icon name={icon} size="chip" tone="text-2" />
      <Text family="mono" tone="text-2" variant="micro">
        {label.toUpperCase()}
      </Text>
    </View>
  );
}

function CardButton({
  label,
  onPress,
  kind = "primary",
  disabled = false,
}: {
  readonly label: string;
  readonly onPress: () => void;
  readonly kind?: "primary" | "quiet";
  readonly disabled?: boolean;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const ink = kind === "primary" ? colors["on-action"] : colors.text;
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={() => {
        haptics.confirmed(0);
        onPress();
      }}
      style={({ pressed }) => [
        styles.cardButton,
        {
          backgroundColor:
            kind === "primary" ? colors.action : colors["surface-sunken"],
          borderRadius: tokens.radius.lg,
          opacity: disabled ? 0.5 : pressed ? 0.78 : 1,
        },
      ]}
    >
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

function AskDuna({
  active,
  initialPrompt,
  onInitialPromptConsumed,
  onClose,
  onOpenBooking,
  onOpenEvent,
  onOpenMatch,
  onOpenMessages,
  onOpenPath,
  onOpenVenue,
  pathname,
}: AskDunaProps) {
  const runtime = usePlayerRuntime();
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const insets = useSafeAreaInsets();
  const pane = usePane();
  const scroll = useRef<import("react-native").ScrollViewInstance>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<{ text: string; reference: string }>();
  const [suggestions, setSuggestions] = useState<readonly string[]>(STARTERS);
  const [turns, setTurns] = useState<readonly Turn[]>([]);
  const getSuggestions = runtime.getDunaAiSuggestions;

  useEffect(() => {
    if (!active || !getSuggestions) return;
    let subscribed = true;
    void getSuggestions({ pathname, pageTitle: "Duna Player copilot" })
      .then((response) => {
        if (subscribed && response.suggestions.length > 0)
          setSuggestions([...response.suggestions]);
      })
      .catch(() => undefined);
    return () => {
      subscribed = false;
    };
  }, [active, getSuggestions, pathname]);

  const ask = async (text: string) => {
    const value = text.trim();
    if (!value || busy) return;
    haptics.confirmed(1);
    const userTurn: Turn = {
      id: `user-${Date.now()}`,
      role: "user",
      body: value,
    };
    const history = [...turns, userTurn];
    setTurns(history);
    setMessage("");
    setFailure(undefined);
    setBusy(true);
    try {
      const response = runtime.askDunaAi
        ? await runtime.askDunaAi({
            message: value,
            pathname,
            pageTitle: "Duna Player copilot",
            history: history
              .slice(-8)
              .map(({ role, body }) => ({ role, body })),
          })
        : previewResponse();
      if (response.suggestions.length > 0)
        setSuggestions([...response.suggestions]);
      setTurns((current) => [
        ...current,
        {
          id: `assistant-${Date.now()}`,
          role: "assistant",
          body: response.reply,
          response,
        },
      ]);
    } catch (reason) {
      haptics.refused();
      setFailure({
        text: "Duna couldn't answer that. Try again in a moment.",
        reference: report(reason, { event: "player.ask_duna.failed" }),
      });
    } finally {
      setBusy(false);
      requestAnimationFrame(() =>
        scroll.current?.scrollToEnd({ animated: true }),
      );
    }
  };

  const consumeInitialPrompt = useEffectEvent((prompt: string) => {
    onInitialPromptConsumed();
    void ask(prompt);
  });
  const received = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!initialPrompt) {
      received.current = undefined;
      return;
    }
    if (!active || busy || received.current === initialPrompt) return;
    received.current = initialPrompt;
    consumeInitialPrompt(initialPrompt);
  }, [active, busy, initialPrompt]);

  const apply = async (card: ApprovalCard) => {
    if (!runtime.confirmDunaAiAction || busy) return;
    setBusy(true);
    setFailure(undefined);
    try {
      const outcome: PlayerDunaAiActionOutcome =
        await runtime.confirmDunaAiAction({
          draftId: card.draft.id,
          confirmationNonce: card.draft.confirmationNonce,
        });
      await runtime.refresh();
      if (outcome.status === "failed") haptics.refused();
      else haptics.confirmed(2);
      setTurns((current) => [
        ...current,
        { id: `outcome-${Date.now()}`, role: "assistant", body: outcome.reply },
      ]);
      if (outcome.href) onOpenPath(outcome.href);
    } catch (reason) {
      haptics.refused();
      setFailure({
        text: "That change wasn't applied. Nothing changed.",
        reference: report(reason, { event: "player.ask_duna.approve_failed" }),
      });
    } finally {
      setBusy(false);
    }
  };

  /** Restate the exact change and ask; only "Approve" applies it. */
  const confirmApproval = (card: ApprovalCard) => {
    haptics.confirmed(1);
    const changes = card.changes.map((change) => `• ${change}`).join("\n");
    Alert.alert(
      card.title,
      `${card.detail}${changes ? `\n\n${changes}` : ""}\n\nDuna makes only this change.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Approve", onPress: () => void apply(card) },
      ],
    );
  };

  const renderCard = (card: Card, index: number) => {
    const key = cardKey(card, index);
    if (card.kind === "event") {
      return (
        <CardFrame key={key}>
          {card.imageUrl ? (
            <Image
              accessibilityIgnoresInvertColors
              resizeMode="cover"
              source={{ uri: mediaUrl(card.imageUrl) }}
              style={[styles.hero, { borderRadius: tokens.radius.lg }]}
            />
          ) : null}
          <Eyebrow icon="tournament" label="Event" />
          <Text variant="phone-heading">{card.title}</Text>
          {card.detail ? (
            <Text tone="text-2" variant="phone-meta">
              {card.detail}
            </Text>
          ) : null}
          <View style={[styles.wrap, { gap: tokens.space["2"] }]}>
            {card.startsAt ? (
              <Chip icon="schedule" label={when(card.startsAt)} />
            ) : null}
            {card.price ? <Chip icon="pay" label={card.price} /> : null}
            {card.spotsRemaining !== undefined ? (
              <Chip
                icon="users"
                label={
                  card.spotsRemaining === 0
                    ? "Waitlist"
                    : `${card.spotsRemaining} spot${card.spotsRemaining === 1 ? "" : "s"} left`
                }
              />
            ) : null}
          </View>
          <CardButton
            label={
              card.primaryAction === "book-event"
                ? "Choose a division"
                : "View event"
            }
            onPress={() =>
              onOpenEvent(
                card.eventId,
                card.primaryAction ?? "view-event",
                card.href,
              )
            }
          />
        </CardFrame>
      );
    }
    if (card.kind === "venue") {
      return (
        <CardFrame key={key}>
          {card.imageUrl ? (
            <Image
              accessibilityIgnoresInvertColors
              resizeMode="cover"
              source={{ uri: mediaUrl(card.imageUrl) }}
              style={[styles.hero, { borderRadius: tokens.radius.lg }]}
            />
          ) : null}
          <Eyebrow icon="venue" label="Venue" />
          <Text variant="phone-heading">{card.title}</Text>
          {card.detail ? (
            <Text tone="text-2" variant="phone-meta">
              {card.detail}
            </Text>
          ) : null}
          <CardButton
            label="See court times"
            onPress={() => onOpenVenue(card.venueId, card.href)}
          />
        </CardFrame>
      );
    }
    if (card.kind === "calendar") {
      return (
        <CardFrame key={key}>
          <Eyebrow icon="schedule" label="Your calendar" />
          <Text variant="phone-heading">{card.title}</Text>
          <View style={{ gap: tokens.space["1"] }}>
            {card.entries.map((entry) => (
              <Pressable
                accessibilityRole="button"
                disabled={!entry.bookingId && !entry.eventId}
                key={entry.id}
                onPress={() => {
                  haptics.selection();
                  if (entry.bookingId) onOpenBooking(entry.bookingId);
                  else if (entry.eventId)
                    onOpenEvent(
                      entry.eventId,
                      "view-event",
                      `/events/${entry.eventId}`,
                    );
                }}
                style={({ pressed }) => [
                  styles.inline,
                  {
                    gap: tokens.space["3"],
                    paddingVertical: tokens.space["2"],
                    opacity: pressed ? 0.75 : 1,
                  },
                ]}
              >
                <View style={styles.fill}>
                  <Text variant="phone-body" weight={600}>
                    {entry.title}
                  </Text>
                  <Text tabular tone="text-2" variant="phone-meta">
                    {`${when(entry.startsAt, entry.timezone)} · ${entry.venue}`}
                  </Text>
                </View>
                <Chip label={entry.status} />
              </Pressable>
            ))}
          </View>
        </CardFrame>
      );
    }
    if (card.kind === "match") {
      return (
        <CardFrame key={key}>
          <View style={[styles.inline, styles.between]}>
            <Eyebrow icon="score" label="Match" />
            {card.live ? (
              <Chip label="Live" tone="live-ink" wash="live-wash" />
            ) : null}
          </View>
          <Text variant="phone-heading">{card.title}</Text>
          {card.playedAt || card.startsAt ? (
            <Text tabular tone="text-2" variant="phone-meta">
              {`${when(card.playedAt ?? card.startsAt)}${card.venue ? ` · ${card.venue}` : ""}`}
            </Text>
          ) : null}
          <View style={{ gap: tokens.space["1"] }}>
            {[card.teamA, card.teamB].map((team, side) => (
              <View key={side} style={[styles.inline, styles.between]}>
                <Text style={styles.shrink} variant="phone-body">
                  {team.join(" / ")}
                </Text>
                {card.score?.length ? (
                  <Numerals variant="figure-sm">
                    {card.score.map((set) => String(set[side])).join("  ")}
                  </Numerals>
                ) : null}
              </View>
            ))}
          </View>
          {card.ratingDelta !== undefined ? (
            <Text
              tone={card.ratingDelta >= 0 ? "positive" : "danger"}
              variant="phone-meta"
              weight={600}
            >
              {`Sand Rating ${card.ratingDelta > 0 ? "+" : ""}${card.ratingDelta}`}
            </Text>
          ) : null}
          <CardButton
            kind="quiet"
            label="Open match"
            onPress={() => onOpenMatch(card.matchId, card.href)}
          />
        </CardFrame>
      );
    }
    if (card.kind === "map") {
      return (
        <CardFrame key={key}>
          <Eyebrow icon="map" label="Nearby" />
          <Text variant="phone-heading">{card.title}</Text>
          {card.points.map((point) => (
            <Pressable
              accessibilityRole="button"
              key={point.id}
              onPress={() => {
                haptics.selection();
                onOpenPath(point.href);
              }}
              style={({ pressed }) => [
                styles.inline,
                {
                  gap: tokens.space["3"],
                  paddingVertical: tokens.space["2"],
                  opacity: pressed ? 0.75 : 1,
                },
              ]}
            >
              <Icon name="pin" size="control" tone="text-2" />
              <View style={styles.fill}>
                <Text variant="phone-body" weight={600}>
                  {point.title}
                </Text>
                <Text tone="text-2" variant="phone-meta">
                  {point.startsAt
                    ? `${point.subtitle} · ${when(point.startsAt)}`
                    : point.subtitle}
                </Text>
              </View>
              <Icon name="chevron-right" size="inline" tone="text-3" />
            </Pressable>
          ))}
        </CardFrame>
      );
    }
    if (card.kind === "metric") {
      return (
        <CardFrame key={key}>
          <Eyebrow icon="rating" label="Your game" />
          <Text variant="phone-heading">{card.title}</Text>
          <View style={[styles.wrap, { gap: tokens.space["4"] }]}>
            {card.metrics.map((metric) => (
              <View key={metric.label} style={{ gap: 2 }}>
                <Numerals variant="figure-sm">{metric.value}</Numerals>
                <Text tone="text-2" variant="micro">
                  {metric.label}
                </Text>
                {metric.change ? (
                  <Text tone="text-3" variant="micro">
                    {metric.change}
                  </Text>
                ) : null}
              </View>
            ))}
          </View>
        </CardFrame>
      );
    }
    if (card.kind === "approval") {
      const expires = new Date(card.draft.expiresAt).toLocaleTimeString(
        "en-US",
        {
          hour: "numeric",
          minute: "2-digit",
        },
      );
      return (
        <CardFrame key={key} testID="ask-duna-approval">
          <Eyebrow icon="policy" label="Needs your approval" />
          <Text variant="phone-heading">{card.title}</Text>
          {card.detail ? (
            <Text tone="text-2" variant="phone-meta">
              {card.detail}
            </Text>
          ) : null}
          <View style={{ gap: tokens.space["2"] }}>
            {card.changes.map((change) => (
              <View
                key={change}
                style={[
                  styles.inline,
                  { gap: tokens.space["2"], alignItems: "flex-start" },
                ]}
              >
                <Icon name="check" size="inline" tone="text-2" />
                <Text style={styles.fill} variant="phone-meta">
                  {change}
                </Text>
              </View>
            ))}
          </View>
          <CardButton
            disabled={busy || !runtime.confirmDunaAiAction}
            label="Review and approve"
            onPress={() => confirmApproval(card)}
          />
          <Text tabular tone="text-3" variant="micro">
            {`Nothing changes unless you approve · Expires ${expires}`}
          </Text>
        </CardFrame>
      );
    }
    return (
      <CardFrame key={key}>
        <Eyebrow
          icon={card.kind === "notice" ? "info" : "chevron-right"}
          label={card.kind === "notice" ? "Note" : "Link"}
        />
        <Text variant="phone-heading">{card.title}</Text>
        {card.detail ? (
          <Text tone="text-2" variant="phone-meta">
            {card.detail}
          </Text>
        ) : null}
        {card.href ? (
          <CardButton
            kind="quiet"
            label="Open in Duna"
            onPress={() => onOpenPath(card.href!)}
          />
        ) : null}
      </CardFrame>
    );
  };

  // Closed: keep the conversation (this stays mounted), draw nothing.
  if (!active) return null;
  const ready = message.trim().length > 0 && !busy;
  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={[styles.fill, { backgroundColor: colors.ground }]}
      testID="ask-duna-screen"
    >
      <View
        style={[
          styles.inline,
          styles.between,
          {
            paddingTop: insets.top + tokens.space["2"],
            paddingLeft: insets.left + tokens.space["4"],
            paddingRight: insets.right + tokens.space["4"],
            paddingBottom: tokens.space["2"],
          },
        ]}
      >
        <HeaderButton
          hint="Returns to where you were"
          icon="close"
          label="Close Duna AI"
          onDark
          onPress={onClose}
          testID="ask-duna-close"
        />
        <SpaceSwitch
          onChange={(space) => {
            if (space === "messages") onOpenMessages();
          }}
          onDark
          value="ai"
        />
        <View style={styles.spacer} />
      </View>
      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: tokens.space["4"],
          paddingTop: tokens.space["4"],
          paddingBottom: tokens.space["6"],
          gap: tokens.space["4"],
          flexGrow: 1,
        }}
        keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={() =>
          scroll.current?.scrollToEnd({ animated: true })
        }
        ref={scroll}
      >
        <Rise mode="lift">
          <View style={{ gap: tokens.space["3"] }}>
            <DunaMark color={tokens.brand.dune} size={40} decorative />
            <Title style={{ color: tokens.brand.salt }}>Ask Duna</Title>
            <Text style={{ color: tokens.brand.dune }} variant="phone-body">
              Find a game, plan your week or understand your progress. Duna asks
              you before it books, pays or changes anything.
            </Text>
          </View>
        </Rise>
        {turns.map((turn) => (
          <Rise from="bottom" key={turn.id} mode="lift">
            {turn.role === "user" ? (
              <View
                style={[
                  styles.userBubble,
                  {
                    backgroundColor: tokens.brand.salt,
                    borderRadius: tokens.radius["2xl"],
                    borderBottomRightRadius: 6,
                    paddingHorizontal: tokens.space["4"],
                    paddingVertical: tokens.space["3"],
                  },
                ]}
              >
                <Text
                  selectable
                  style={{ color: tokens.brand["night-court"] }}
                  variant="phone-body"
                >
                  {turn.body}
                </Text>
              </View>
            ) : (
              <View style={{ gap: tokens.space["3"] }}>
                <View style={[styles.inline, { gap: tokens.space["2"] }]}>
                  <DunaMark
                    color={tokens.brand.dune}
                    decorative
                    micro
                    size={14}
                  />
                  <Text
                    family="mono"
                    style={{ color: tokens.brand.dune }}
                    variant="micro"
                  >
                    DUNA AI
                  </Text>
                </View>
                <Text selectable variant="phone-body">
                  {turn.body}
                </Text>
                {turn.response?.cards.map(renderCard)}
              </View>
            )}
          </Rise>
        ))}
        {busy ? (
          <View style={[styles.inline, { gap: tokens.space["3"] }]}>
            <RallyLoader
              color={tokens.brand.dune}
              label="Duna is thinking"
              size={28}
            />
            <Text style={{ color: tokens.brand.dune }} variant="phone-meta">
              Checking your Duna…
            </Text>
          </View>
        ) : null}
        {failure ? (
          <View
            accessibilityLiveRegion="polite"
            style={[
              styles.inline,
              {
                gap: tokens.space["2"],
                backgroundColor: colors["danger-wash"],
                borderRadius: tokens.radius.lg,
                padding: tokens.space["3"],
              },
            ]}
          >
            <Icon name="alert" size="control" tone="danger" />
            <View style={styles.fill}>
              <Text variant="phone-meta" weight={600}>
                {failure.text}
              </Text>
              <Text family="mono" tone="text-2" variant="micro">
                {`Reference ${failure.reference}`}
              </Text>
            </View>
          </View>
        ) : null}
      </ScrollView>
      <View
        style={{
          paddingHorizontal: tokens.space["3"],
          paddingTop: tokens.space["2"],
          paddingBottom:
            Math.max(pane.insets.bottom, insets.bottom) + tokens.space["2"],
          gap: tokens.space["2"],
          borderTopColor: colors.line,
          borderTopWidth: StyleSheet.hairlineWidth,
        }}
      >
        <ScrollView
          contentContainerStyle={{ gap: tokens.space["2"] }}
          horizontal
          keyboardShouldPersistTaps="handled"
          showsHorizontalScrollIndicator={false}
        >
          {suggestions.map((suggestion) => (
            <Pressable
              accessibilityHint="Puts it in the message box"
              accessibilityLabel={suggestion}
              accessibilityRole="button"
              disabled={busy}
              key={suggestion}
              onPress={() => {
                haptics.selection();
                setMessage(suggestion);
              }}
              style={({ pressed }) => [
                styles.suggestion,
                {
                  borderRadius: tokens.radius.pill,
                  borderColor: "rgba(217,195,160,0.4)",
                  paddingHorizontal: tokens.space["4"],
                  opacity: pressed ? 0.7 : 1,
                },
              ]}
            >
              <Text
                style={{ color: tokens.brand.salt }}
                variant="phone-meta"
                weight={600}
              >
                {suggestion}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
        <View
          style={[
            styles.inline,
            { gap: tokens.space["2"], alignItems: "flex-end" },
          ]}
        >
          <View
            style={[
              styles.field,
              {
                backgroundColor: colors.surface,
                borderRadius: tokens.radius["2xl"],
                paddingHorizontal: tokens.space["4"],
              },
            ]}
          >
            <DunaTextInput
              accessibilityLabel="Ask Duna AI"
              editable={!busy}
              maxLength={4000}
              multiline
              onChangeText={setMessage}
              placeholder="Ask about matches, plans, events or booking"
              style={styles.input}
              testID="ask-duna-input"
              value={message}
            />
          </View>
          <Pressable
            accessibilityLabel="Send to Duna AI"
            accessibilityRole="button"
            accessibilityState={{ disabled: !ready, busy }}
            disabled={!ready}
            onPress={() => void ask(message)}
            style={({ pressed }) => [
              styles.send,
              {
                backgroundColor: ready ? tokens.brand.dune : colors.surface,
                opacity: pressed ? 0.75 : 1,
              },
            ]}
            testID="ask-duna-send"
          >
            <Icon
              color={ready ? tokens.brand["night-court"] : colors["text-3"]}
              name="send"
              size="control"
            />
          </Pressable>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  shrink: { flexShrink: 1 },
  inline: { flexDirection: "row", alignItems: "center" },
  between: { justifyContent: "space-between" },
  wrap: { flexDirection: "row", flexWrap: "wrap" },
  spacer: { width: 44, height: 44 },
  hero: { width: "100%", aspectRatio: 16 / 9 },
  cardButton: {
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  userBubble: { alignSelf: "flex-end", maxWidth: "85%" },
  suggestion: {
    minHeight: 40,
    borderWidth: 1,
    justifyContent: "center",
  },
  field: { flex: 1, minHeight: 44, justifyContent: "center" },
  input: { maxHeight: 132, paddingTop: 11, paddingBottom: 11 },
  send: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
});
