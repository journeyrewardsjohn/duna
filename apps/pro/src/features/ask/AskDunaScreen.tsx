/**
 * Ask Duna (the whole-window route the shell keeps mounted, so its
 * conversation survives closing it): one question field, a few questions
 * offered from today's schedule, and Duna's answers with their cards.
 *
 * - The question being typed is kept on this phone until it is asked.
 * - A question that fails stays in the conversation with Try again.
 * - A change Duna proposes is a card that lists exactly what would change.
 *   It runs only when a person taps Approve on that card, once, and says
 *   what happened. Duna checks the person's role again when it runs.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AppState,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type ScrollViewInstance,
} from "react-native";
import {
  Icon,
  RallyLoader,
  Rise,
  Text,
  useHaptics,
  useTheme,
} from "@duna/ui/native";
import { usePane } from "@duna/ui/native/layout";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { ProDunaAiResponse } from "../../../mobile-api";
import { useProRuntime } from "../../../runtime";
import { WindowBand } from "../../app/Band";
import { Card } from "../../app/ui";
import { DunaTextInput } from "../session/duna-text";
import { classifyFailure, type Failure } from "../session/failure";
import { ActionButton, Notice } from "../session/parts";
import {
  canApprove,
  daySuggestions,
  draftKey,
  historyFor,
  mergeSuggestions,
  parseDraft,
  proposalState,
  proposalWords,
  serializeDraft,
  type AskTurn,
} from "./ask-model";

type AskCard = ProDunaAiResponse["cards"][number];
type ApprovalCard = Extract<AskCard, { readonly kind: "approval" }>;
type Outcome = "applied" | "approved-plan" | "failed" | "running";

interface Turn extends AskTurn {
  readonly cards?: readonly AskCard[];
}

const PRESSED = { opacity: 0.82 } as const;
const PREVIEW_ORGANIZATION = "preview";
const PAGE_WIDTH = 720;
/** Below this the suggestions are one column; from it, two. */
const WIDE = 760;

function previewResponse(): ProDunaAiResponse {
  return {
    reply:
      "This is a preview, so I can show how this works without touching a real schedule. Signed in to your club, I read the session, its court, its coach and its roster before I propose one change for you to approve.",
    cards: [
      {
        kind: "notice",
        title: "Preview only",
        detail: "Sign in to your club to ask about its real day.",
        tone: "warning",
      },
    ],
    suggestions: [],
    toolsUsed: [],
    reasoningEffort: "high",
    providerAvailable: false,
    researchUsed: false,
  };
}

function failureWords(failure: Failure): {
  readonly title: string;
  readonly text: string;
} {
  switch (failure.kind) {
    case "offline":
      return {
        title: "No connection",
        text: "Your question is kept. Try again when you have signal.",
      };
    case "denied":
      return {
        title: "You don't have permission for this",
        text: failure.message ?? "Ask a director at your club.",
      };
    case "not-configured":
      return {
        title: "Ask Duna is not set up yet",
        text: "It will answer here once it is connected for your club.",
      };
    default:
      return {
        title: "Duna could not answer",
        text: [
          failure.message ?? "Your question is kept.",
          failure.reference ? `Reference ${failure.reference}` : undefined,
        ]
          .filter(Boolean)
          .join(" "),
      };
  }
}

function dateTimeWords(iso: string): string {
  return new Date(iso).toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** One card under an answer. A proposed change carries its own Approve. */
function AnswerCard({
  card,
  outcome,
  onApprove,
  canAct,
}: {
  readonly card: AskCard;
  readonly outcome?: Outcome;
  readonly onApprove: (card: ApprovalCard) => void;
  readonly canAct: boolean;
}) {
  const { colors, tokens } = useTheme();
  const frame = {
    borderColor: card.kind === "approval" ? colors["line-strong"] : colors.line,
    backgroundColor: colors["surface-sunken"],
    borderRadius: tokens.radius.lg,
    padding: tokens.space["3"],
    gap: tokens.space["2"],
  };
  const lines: string[] = [];
  if (card.kind === "event")
    lines.push(
      [
        card.startsAt ? dateTimeWords(card.startsAt) : undefined,
        card.venue,
        card.price,
        card.spotsRemaining === undefined
          ? undefined
          : `${card.spotsRemaining} ${card.spotsRemaining === 1 ? "spot" : "spots"} left`,
      ]
        .filter(Boolean)
        .join(" · "),
    );
  if (card.kind === "match")
    lines.push(
      [
        `${card.teamA.join(" and ")} v ${card.teamB.join(" and ")}`,
        card.score?.map(([home, away]) => `${home}-${away}`).join(", "),
        card.venue,
        card.status,
      ]
        .filter(Boolean)
        .join(" · "),
    );
  if (card.kind === "calendar")
    for (const entry of card.entries)
      lines.push(
        `${dateTimeWords(entry.startsAt)} · ${entry.title} · ${entry.venue}`,
      );
  if (card.kind === "map")
    for (const point of card.points)
      lines.push([point.title, point.subtitle].filter(Boolean).join(" · "));

  const state =
    card.kind === "approval"
      ? proposalState(outcome, card.draft.expiresAt, new Date())
      : undefined;

  return (
    <View
      style={[styles.answerCard, frame]}
      testID={card.kind === "approval" ? "ask-proposal" : "ask-card"}
    >
      <Text variant="phone-body" weight={600}>
        {card.title}
      </Text>
      {card.detail ? <Text variant="phone-meta">{card.detail}</Text> : null}
      {lines.filter(Boolean).map((line) => (
        <Text key={line} tone="text-2" variant="phone-meta">
          {line}
        </Text>
      ))}
      {card.kind === "metric"
        ? card.metrics.map((metric) => (
            <View
              accessibilityLabel={`${metric.label}: ${metric.value}${metric.change ? `, ${metric.change}` : ""}`}
              accessible
              key={metric.label}
              style={[styles.between, { gap: tokens.space["3"] }]}
            >
              <Text style={styles.grow} tone="text-2" variant="phone-meta">
                {metric.label}
              </Text>
              <Text tabular variant="phone-meta" weight={600}>
                {metric.change
                  ? `${metric.value} (${metric.change})`
                  : metric.value}
              </Text>
            </View>
          ))
        : null}
      {card.kind === "approval" && state ? (
        <>
          <View style={{ gap: tokens.space["1"] }}>
            {card.changes.map((change) => (
              <View
                key={change}
                style={[styles.change, { gap: tokens.space["2"] }]}
              >
                <Icon name="chevron-right" size="chip" tone="text-2" />
                <Text style={styles.grow} variant="phone-meta">
                  {change}
                </Text>
              </View>
            ))}
          </View>
          {state === "applied" || state === "planned" ? (
            <View style={[styles.change, { gap: tokens.space["2"] }]}>
              <Icon name="check" size="inline" tone="positive" />
              <Text style={styles.grow} variant="phone-meta" weight={600}>
                {proposalWords(state, card.draft.expiresAt)}
              </Text>
            </View>
          ) : (
            <>
              <Text
                accessibilityLiveRegion="polite"
                tone={state === "expired" ? "warning" : "text-2"}
                variant="phone-meta"
              >
                {proposalWords(state, card.draft.expiresAt)}
              </Text>
              {state === "expired" ? null : (
                <ActionButton
                  busy={state === "running"}
                  disabled={!canAct || !canApprove(state)}
                  hint="Makes exactly the change listed above"
                  kind="primary"
                  label={
                    state === "failed" ? "Try again" : "Approve this change"
                  }
                  onPress={() => onApprove(card)}
                  testID="ask-approve"
                />
              )}
            </>
          )}
        </>
      ) : null}
    </View>
  );
}

export function AskDunaScreen({
  onClose,
  pathname,
}: {
  readonly onClose: () => void;
  /** The tab Ask Duna was opened from, so Duna knows the context. */
  readonly pathname: string;
}) {
  const runtime = useProRuntime();
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const insets = useSafeAreaInsets();
  const scroll = useRef<ScrollViewInstance>(null);
  const wide = usePane().width >= WIDE;
  const organizationId =
    runtime.dashboard?.organization.id ?? PREVIEW_ORGANIZATION;
  const organizationName = runtime.dashboard?.organization.name;
  const live = runtime.mode === "live";

  const [question, setQuestion] = useState("");
  const questionRef = useRef(question);
  questionRef.current = question;
  const [draftRead, setDraftRead] = useState(false);
  const [turns, setTurns] = useState<readonly Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure>();
  const [notConfigured, setNotConfigured] = useState(false);
  const [fromDuna, setFromDuna] = useState<readonly string[]>();
  const [outcomes, setOutcomes] = useState<Readonly<Record<string, Outcome>>>(
    {},
  );
  const [approveFailure, setApproveFailure] = useState<Failure>();

  // The question being typed is kept on the phone until it is asked.
  useEffect(() => {
    let active = true;
    setDraftRead(false);
    void AsyncStorage.getItem(draftKey(organizationId))
      .then((raw) => {
        const kept = parseDraft(raw);
        if (active && kept && !questionRef.current) setQuestion(kept);
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setDraftRead(true);
      });
    return () => {
      active = false;
    };
  }, [organizationId]);
  useEffect(() => {
    if (!draftRead) return;
    const write = () => {
      const key = draftKey(organizationId);
      const text = questionRef.current;
      void (
        text.trim()
          ? AsyncStorage.setItem(key, serializeDraft(text))
          : AsyncStorage.removeItem(key)
      ).catch(() => undefined);
    };
    const timer = setTimeout(write, 400);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") write();
    });
    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, [draftRead, organizationId, question]);

  const { getDunaAiSuggestions } = runtime;
  useEffect(() => {
    if (!getDunaAiSuggestions) return;
    let active = true;
    void getDunaAiSuggestions({ pathname, pageTitle: "Duna Pro" })
      .then((response) => {
        if (active) setFromDuna(response.suggestions);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [getDunaAiSuggestions, pathname]);

  const entries = runtime.workspace?.calendar.entries;
  const suggestions = useMemo(
    () => mergeSuggestions(fromDuna, daySuggestions(entries ?? [], new Date())),
    [entries, fromDuna],
  );

  const toEnd = () =>
    requestAnimationFrame(() =>
      scroll.current?.scrollToEnd({ animated: true }),
    );

  /** Asks Duna. `retry` asks the last question again without repeating it. */
  const ask = async (text: string, retry = false) => {
    const value = text.trim();
    if (!value || busy) return;
    const history: readonly Turn[] = retry
      ? turns
      : [...turns, { id: `user-${Date.now()}`, role: "user", body: value }];
    if (!retry) {
      setTurns(history);
      // A tapped suggestion never clears a question still being typed.
      if (value === questionRef.current.trim()) setQuestion("");
    }
    setFailure(undefined);
    setBusy(true);
    toEnd();
    try {
      const response = runtime.askDunaAi
        ? await runtime.askDunaAi({
            message: value,
            pathname,
            pageTitle: "Duna Pro",
            history: [...historyFor(history)],
          })
        : previewResponse();
      setNotConfigured(live && !response.providerAvailable);
      if (response.suggestions.length > 0) setFromDuna(response.suggestions);
      setTurns((current) => [
        ...current,
        {
          id: `assistant-${Date.now()}`,
          role: "assistant",
          body: response.reply,
          cards: response.cards,
        },
      ]);
    } catch (reason) {
      haptics.refused();
      setFailure(classifyFailure(reason, "pro.ask.answer"));
    } finally {
      setBusy(false);
      toEnd();
    }
  };

  /** Runs one proposed change. Called only from that card's Approve. */
  const approve = async (card: ApprovalCard) => {
    const id = card.draft.id;
    const { confirmDunaAiAction } = runtime;
    if (!confirmDunaAiAction || outcomes[id] === "running") return;
    if (
      !canApprove(proposalState(outcomes[id], card.draft.expiresAt, new Date()))
    )
      return;
    setApproveFailure(undefined);
    setOutcomes((current) => ({ ...current, [id]: "running" }));
    try {
      const outcome = await confirmDunaAiAction({
        draftId: id,
        confirmationNonce: card.draft.confirmationNonce,
      });
      setOutcomes((current) => ({ ...current, [id]: outcome.status }));
      if (outcome.status === "failed") haptics.refused();
      else haptics.confirmed(2);
      setTurns((current) => [
        ...current,
        { id: `outcome-${Date.now()}`, role: "assistant", body: outcome.reply },
      ]);
      void runtime.refresh().catch(() => undefined);
    } catch (reason) {
      haptics.refused();
      setOutcomes((current) => ({ ...current, [id]: "failed" }));
      setApproveFailure(classifyFailure(reason, "pro.ask.approve"));
    } finally {
      toEnd();
    }
  };

  const lastQuestion = [...turns]
    .reverse()
    .find((turn) => turn.role === "user");
  const failed = failure ? failureWords(failure) : undefined;
  const approveFailed = approveFailure
    ? failureWords(approveFailure)
    : undefined;
  const pad = {
    paddingLeft: insets.left + tokens.space["4"],
    paddingRight: insets.right + tokens.space["4"],
  };
  const ready = question.trim().length > 0 && !busy;

  const suggestionList = (
    <View
      style={[wide ? styles.suggestionGrid : null, { gap: tokens.space["2"] }]}
      testID="ask-suggestions"
    >
      {suggestions.map((suggestion) => (
        <Pressable
          accessibilityHint="Asks Duna this"
          accessibilityLabel={suggestion}
          accessibilityRole="button"
          disabled={busy}
          key={suggestion}
          onPress={() => {
            haptics.selection();
            void ask(suggestion);
          }}
          style={({ pressed }) => [
            styles.suggestion,
            wide ? styles.suggestionHalf : null,
            {
              gap: tokens.space["3"],
              paddingHorizontal: tokens.space["4"],
              paddingVertical: tokens.space["3"],
              borderRadius: tokens.radius.xl,
              borderColor: colors.line,
              backgroundColor: colors.surface,
            },
            pressed ? PRESSED : null,
          ]}
        >
          <Text style={styles.grow} variant="phone-body">
            {suggestion}
          </Text>
          <Icon name="chevron-right" size="inline" tone="text-2" />
        </Pressable>
      ))}
    </View>
  );

  return (
    <View
      style={[styles.fill, { backgroundColor: colors.ground }]}
      testID="ask-screen"
    >
      <WindowBand
        closeLabel="Close Ask Duna"
        closeTestID="ai-close"
        line={
          organizationName
            ? `${organizationName}. Private to your club's staff.`
            : "Private to your club's staff."
        }
        onClose={onClose}
        title="Ask Duna"
      />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.fill}
      >
        <ScrollView
          contentContainerStyle={[
            styles.page,
            pad,
            {
              gap: tokens.space["3"],
              paddingTop: tokens.space["4"],
              paddingBottom: tokens.space["4"],
            },
          ]}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
          ref={scroll}
          style={styles.fill}
        >
          {!live ? (
            <Notice
              text="Answers are examples. Nothing is changed."
              title="Preview"
              tone="info"
            />
          ) : null}
          {notConfigured ? (
            <Notice
              testID="ask-not-configured"
              text="Duna answered from your club's own records only. Full answers arrive once Ask Duna is connected for your club."
              title="Ask Duna is not fully set up yet"
              tone="info"
            />
          ) : null}
          {turns.length === 0 ? (
            <View style={{ gap: tokens.space["4"] }}>
              <View style={{ gap: tokens.space["1"] }}>
                <Text accessibilityRole="header" variant="phone-heading">
                  What do you need today?
                </Text>
                <Text tone="text-2" variant="phone-body">
                  Ask about your schedule, your people or an event. Duna reads
                  only what your role can see.
                </Text>
              </View>
              {suggestionList}
            </View>
          ) : (
            turns.map((turn) =>
              turn.role === "user" ? (
                <View
                  accessibilityLabel={`You asked: ${turn.body}`}
                  accessible
                  key={turn.id}
                  style={[
                    styles.question,
                    {
                      backgroundColor: colors.action,
                      borderRadius: tokens.radius["2xl"],
                      paddingHorizontal: tokens.space["4"],
                      paddingVertical: tokens.space["3"],
                    },
                  ]}
                >
                  <Text tone="on-action" variant="phone-body">
                    {turn.body}
                  </Text>
                </View>
              ) : (
                <Rise from="bottom" key={turn.id} mode="lift">
                  <Card testID="ask-answer">
                    <Text selectable variant="phone-body">
                      {turn.body}
                    </Text>
                    {turn.cards?.map((card, index) => (
                      <AnswerCard
                        canAct={Boolean(runtime.confirmDunaAiAction)}
                        card={card}
                        key={`${turn.id}-${index}`}
                        onApprove={(approval) => void approve(approval)}
                        outcome={
                          card.kind === "approval"
                            ? outcomes[card.draft.id]
                            : undefined
                        }
                      />
                    ))}
                  </Card>
                </Rise>
              ),
            )
          )}
          {busy ? (
            <View
              accessibilityLiveRegion="polite"
              style={[styles.thinking, { gap: tokens.space["3"] }]}
              testID="ask-thinking"
            >
              <RallyLoader label="Reading your club's day" />
            </View>
          ) : null}
          {failed ? (
            <Notice
              action={lastQuestion ? "Try again" : undefined}
              onAction={() => {
                if (lastQuestion) void ask(lastQuestion.body, true);
              }}
              testID="ask-failed"
              text={failed.text}
              title={failed.title}
              tone={failure?.kind === "offline" ? "warning" : "danger"}
            />
          ) : null}
          {approveFailed ? (
            <Notice
              testID="ask-approve-failed"
              text={`Nothing was changed. ${approveFailed.text}`}
              title={approveFailed.title}
              tone="danger"
            />
          ) : null}
          {turns.length > 0 && !busy && !failed ? suggestionList : null}
        </ScrollView>
        <View
          style={[
            styles.composerShell,
            pad,
            {
              backgroundColor: colors.surface,
              borderTopColor: colors.line,
              paddingTop: tokens.space["2"],
              paddingBottom: insets.bottom + tokens.space["2"],
              gap: tokens.space["2"],
            },
          ]}
        >
          <View style={[styles.composer, { gap: tokens.space["2"] }]}>
            <View style={styles.grow}>
              <DunaTextInput
                accessibilityLabel="Your question for Duna"
                maxLength={2000}
                multiline
                onChangeText={setQuestion}
                placeholder="Ask about your day"
                style={[styles.input, { borderRadius: tokens.radius.xl }]}
                testID="ask-input"
                value={question}
              />
            </View>
            <Pressable
              accessibilityLabel={busy ? "Duna is answering" : "Ask"}
              accessibilityRole="button"
              accessibilityState={{ disabled: !ready, busy }}
              disabled={!ready}
              onPress={() => {
                haptics.confirmed(0);
                void ask(question);
              }}
              style={({ pressed }) => [
                styles.send,
                {
                  backgroundColor: ready
                    ? colors.action
                    : colors["surface-sunken"],
                },
                pressed ? PRESSED : null,
              ]}
              testID="ask-send"
            >
              <Icon
                color={ready ? colors["on-action"] : colors["text-3"]}
                name="send"
                size="control"
              />
            </Pressable>
          </View>
          <Text tone="text-2" variant="micro">
            Duna never changes anything by itself. A change runs only when you
            approve it.
          </Text>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  grow: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 },
  page: { width: "100%", maxWidth: PAGE_WIDTH, alignSelf: "center" },
  between: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
  },
  change: { flexDirection: "row", alignItems: "flex-start" },
  answerCard: { borderWidth: StyleSheet.hairlineWidth },
  question: { alignSelf: "flex-end", maxWidth: "86%" },
  suggestion: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 56,
    borderWidth: StyleSheet.hairlineWidth,
  },
  suggestionGrid: { flexDirection: "row", flexWrap: "wrap" },
  suggestionHalf: { flexBasis: "48%", flexGrow: 1 },
  thinking: { flexDirection: "row", alignItems: "center", minHeight: 48 },
  composerShell: { borderTopWidth: StyleSheet.hairlineWidth },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    width: "100%",
    maxWidth: PAGE_WIDTH,
    alignSelf: "center",
  },
  input: { maxHeight: 132, minHeight: 48 },
  send: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
  },
});
