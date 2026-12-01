/**
 * A new conversation: who it goes to (a few people, the whole club, an
 * event, a division, a session or a court booking), its name, the first
 * message and an optional poll. The draft belongs to the Messages screen,
 * so going back, a failed send or opening a thread never clears it. Sending
 * to more than one person is reviewed and confirmed by a person first.
 */
import { useMemo, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { Icon, Text, useHaptics, useTheme } from "@duna/ui/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { WindowBand } from "../../app/Band";
import { Field, FormSection, ToggleRow } from "../../shared/form";
import { ActionButton, Notice, PersonRow } from "../session/parts";
import {
  POLL_OPTION_LIMIT,
  SPECIFIC_PEOPLE,
  filterPeople,
  newDraftIssues,
  type AudienceOption,
  type NewDraft,
  type NewIssueField,
  type RelatedPerson,
} from "./messages-model";

const PRESSED = { opacity: 0.82 } as const;
const PEOPLE_SHOWN = 40;
const PAGE_WIDTH = 640;

function CheckMark({
  on,
  round,
}: {
  readonly on: boolean;
  readonly round?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.mark,
        {
          borderRadius: round ? 12 : 8,
          borderColor: on ? colors.action : colors["line-strong"],
          backgroundColor: on ? colors.action : "transparent",
        },
      ]}
    >
      {on ? <Icon name="check" size="chip" tone="on-action" /> : null}
    </View>
  );
}

export function NewConversation({
  draft,
  onChange,
  audiences,
  people,
  preview,
  busy,
  failure,
  onSubmit,
  onBack,
  onClose,
}: {
  readonly draft: NewDraft;
  readonly onChange: (patch: Partial<NewDraft>) => void;
  readonly audiences: readonly AudienceOption[];
  readonly people: readonly RelatedPerson[];
  readonly preview: boolean;
  readonly busy: boolean;
  readonly failure?: { readonly title: string; readonly text?: string };
  /** Called with a draft that has no issues. */
  readonly onSubmit: (audience: AudienceOption) => void;
  readonly onBack: () => void;
  readonly onClose: () => void;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState("");
  const [checked, setChecked] = useState(false);

  const audience = audiences.find((item) => item.key === draft.audienceKey);
  const issues: Partial<Record<NewIssueField, string>> = checked
    ? newDraftIssues(draft, audience, new Date())
    : {};
  const shown = useMemo(() => {
    const matches = filterPeople(people, query);
    // Chosen people stay on screen whatever is being searched for.
    const chosen = people.filter(
      (person) =>
        draft.personIds.includes(person.personId) && !matches.includes(person),
    );
    return [...chosen, ...matches];
  }, [draft.personIds, people, query]);
  const poll = draft.poll;
  const setPoll = (patch: Partial<NewDraft["poll"]>) =>
    onChange({ poll: { ...poll, ...patch } });

  const submit = () => {
    const found = newDraftIssues(draft, audience, new Date());
    if (!audience || Object.keys(found).length > 0) {
      setChecked(true);
      haptics.refused();
      return;
    }
    onSubmit(audience);
  };

  return (
    <View
      style={[styles.fill, { backgroundColor: colors.ground }]}
      testID="messages-new-screen"
    >
      <WindowBand
        back={{ to: "Messages", onPress: onBack }}
        backTestID="messages-new-back"
        closeLabel="Close Messages"
        closeTestID="messages-close"
        onClose={onClose}
        title="New conversation"
      />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.fill}
      >
        <ScrollView
          contentContainerStyle={[
            styles.page,
            {
              gap: tokens.space["4"],
              paddingTop: tokens.space["4"],
              paddingLeft: insets.left + tokens.space["4"],
              paddingRight: insets.right + tokens.space["4"],
              paddingBottom: insets.bottom + tokens.space["5"],
            },
          ]}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
        >
          {preview ? (
            <Notice
              text="You can walk through it. Nothing is sent."
              title="Preview"
              tone="info"
            />
          ) : null}
          <FormSection
            line="Duna works out who receives it from registrations, lessons, bookings and memberships. This is for club updates, not marketing."
            title="Who is it for?"
          >
            <View
              accessibilityRole="radiogroup"
              style={{ gap: tokens.space["1"] }}
            >
              {audiences.map((option) => {
                const selected = option.key === draft.audienceKey;
                return (
                  <Pressable
                    accessibilityHint={option.meta}
                    accessibilityLabel={option.label}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    key={option.key}
                    onPress={() => {
                      haptics.selection();
                      onChange({
                        audienceKey: option.key,
                        ...(draft.title.trim() || option.key === SPECIFIC_PEOPLE
                          ? {}
                          : { title: option.label }),
                      });
                    }}
                    style={({ pressed }) => [
                      styles.option,
                      { gap: tokens.space["3"] },
                      pressed ? PRESSED : null,
                    ]}
                    testID={`messages-audience-${option.key}`}
                  >
                    <CheckMark on={selected} round />
                    <View style={styles.grow}>
                      <Text variant="phone-body" weight={600}>
                        {option.label}
                      </Text>
                      <Text tone="text-2" variant="phone-meta">
                        {option.meta}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
            {issues.people && draft.audienceKey !== SPECIFIC_PEOPLE ? (
              <Text tone="danger" variant="phone-meta">
                {issues.people}
              </Text>
            ) : null}
          </FormSection>

          {draft.audienceKey === SPECIFIC_PEOPLE ? (
            <FormSection
              line={
                draft.personIds.length
                  ? `${draft.personIds.length} chosen`
                  : undefined
              }
              title="People"
            >
              {people.length === 0 ? (
                <Text tone="text-2" variant="phone-meta">
                  Nobody is connected to your club yet. People appear here once
                  they register, book or join.
                </Text>
              ) : (
                <>
                  {people.length > 8 ? (
                    <Field
                      autoCapitalize="none"
                      autoCorrect={false}
                      label="Find a person"
                      onChangeText={setQuery}
                      placeholder="Name"
                      testID="messages-people-search"
                      value={query}
                    />
                  ) : null}
                  <View>
                    {shown.slice(0, PEOPLE_SHOWN).map((person) => {
                      const selected = draft.personIds.includes(
                        person.personId,
                      );
                      const note = person.isMinor
                        ? `${person.detail} · guardians are copied`
                        : person.detail;
                      return (
                        <Pressable
                          accessibilityHint={note}
                          accessibilityLabel={person.displayName}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: selected }}
                          key={person.personId}
                          onPress={() => {
                            haptics.selection();
                            onChange({
                              personIds: selected
                                ? draft.personIds.filter(
                                    (id) => id !== person.personId,
                                  )
                                : [...draft.personIds, person.personId],
                            });
                          }}
                          style={({ pressed }) => [
                            styles.person,
                            pressed ? PRESSED : null,
                          ]}
                          testID={`messages-person-${person.personId}`}
                        >
                          <PersonRow
                            junior={person.isMinor}
                            name={person.displayName}
                            note={note}
                            trailing={<CheckMark on={selected} />}
                          />
                        </Pressable>
                      );
                    })}
                  </View>
                  {shown.length > PEOPLE_SHOWN ? (
                    <Text tone="text-2" variant="phone-meta">
                      {`${shown.length - PEOPLE_SHOWN} more. Type a name to find someone.`}
                    </Text>
                  ) : shown.length === 0 ? (
                    <Text tone="text-2" variant="phone-meta">
                      Nobody matches that name.
                    </Text>
                  ) : null}
                </>
              )}
              {issues.people ? (
                <Text
                  accessibilityLiveRegion="polite"
                  tone="danger"
                  variant="phone-meta"
                >
                  {issues.people}
                </Text>
              ) : null}
            </FormSection>
          ) : null}

          <FormSection title="The message">
            <Field
              error={issues.title}
              label="Conversation name"
              onChangeText={(title) => onChange({ title })}
              placeholder="Saturday schedule"
              testID="messages-new-title"
              value={draft.title}
            />
            <Field
              error={issues.body}
              label="First message"
              multiline
              onChangeText={(body) => onChange({ body })}
              placeholder="What people need to know"
              scrollEnabled={false}
              testID="messages-new-body"
              value={draft.body}
            />
          </FormSection>

          <FormSection title="Poll">
            <ToggleRow
              line="Ask a question people answer in the conversation."
              onChange={(enabled) => setPoll({ enabled })}
              testID="messages-poll-toggle"
              title="Add a poll"
              value={poll.enabled}
            />
            {poll.enabled ? (
              <>
                <Field
                  label="Question"
                  onChangeText={(title) => setPoll({ title })}
                  placeholder="Which time works?"
                  testID="messages-poll-title"
                  value={poll.title}
                />
                {poll.options.map((option, index) => (
                  <Field
                    key={index}
                    label={`Answer ${index + 1}`}
                    onChangeText={(value) =>
                      setPoll({
                        options: poll.options.map((current, at) =>
                          at === index ? value : current,
                        ),
                      })
                    }
                    testID={`messages-poll-option-${index}`}
                    value={option}
                  />
                ))}
                {poll.options.length < POLL_OPTION_LIMIT ? (
                  <ActionButton
                    icon="plus"
                    label="Add an answer"
                    onPress={() => setPoll({ options: [...poll.options, ""] })}
                    testID="messages-poll-add"
                  />
                ) : null}
                {issues.poll ? (
                  <Text
                    accessibilityLiveRegion="polite"
                    tone="danger"
                    variant="phone-meta"
                  >
                    {issues.poll}
                  </Text>
                ) : null}
                <ToggleRow
                  onChange={(multiple) => setPoll({ multiple })}
                  title="Allow more than one answer"
                  value={poll.multiple}
                />
                <ToggleRow
                  onChange={(hideNames) => setPoll({ hideNames })}
                  title="Hide who voted"
                  value={poll.hideNames}
                />
                <Field
                  autoCapitalize="none"
                  autoCorrect={false}
                  error={issues.pollEnd}
                  hint="Optional. Year-month-day and a 24-hour time."
                  label="Ends"
                  onChangeText={(endsAt) => setPoll({ endsAt })}
                  placeholder="2026-12-24 18:00"
                  testID="messages-poll-ends"
                  value={poll.endsAt}
                />
              </>
            ) : null}
          </FormSection>

          {failure ? (
            <Notice
              testID="messages-new-failed"
              text={failure.text}
              title={failure.title}
              tone="danger"
            />
          ) : null}
          <ActionButton
            busy={busy}
            icon="send"
            kind="primary"
            label={
              draft.audienceKey === SPECIFIC_PEOPLE &&
              draft.personIds.length <= 1
                ? "Send"
                : "Review and send"
            }
            onPress={submit}
            testID="messages-new-send"
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  grow: { flexGrow: 1, flexShrink: 1, flexBasis: 0, gap: 2 },
  page: { width: "100%", maxWidth: PAGE_WIDTH, alignSelf: "center" },
  option: { flexDirection: "row", alignItems: "center", minHeight: 56 },
  person: { minHeight: 56, justifyContent: "center" },
  mark: {
    width: 24,
    height: 24,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
});
