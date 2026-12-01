/**
 * Correct a result (docs/product/duna-live.md, "Correcting a past match"):
 * choose a decided match, enter the right result, read exactly what the
 * server says changes, choose Replay or Let it stand for each later match
 * already played, say why, then confirm. If the event moved since the
 * review, the review is read again and nothing the person entered is lost.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { EmptyState, StatusChip, Text, useTheme } from "@duna/ui/native";
import { useProRuntime } from "../../../../runtime";
import { ConfirmSheet } from "../../session/ConfirmSheet";
import { DunaTextInput } from "../../session/duna-text";
import { errorCode } from "../../session/failure";
import { ActionButton, Notice } from "../../session/parts";
import { ChoiceChips, ReasonField } from "../parts";
import type { LiveDesk, LiveMatchCard } from "../types";
import {
  COPY,
  chosenMatches,
  correctionDoneWords,
  correctionReady,
  correctionWords,
  decidedGroups,
  draftFromMatch,
  parseResult,
  reasonReady,
  reconcileChoices,
  scoreWords,
  setChoice,
  sideNames,
  type ResultDraft,
} from "./event-model";
import type {
  CorrectionChoice,
  CorrectionPreview,
  SnapshotDivision,
} from "./event-types";
import {
  PREVIEW_CHOICE_MATCH,
  PREVIEW_CHOICE_SETS,
  previewCorrectionPreview,
  previewDivisions,
  type PreviewEvent,
} from "./preview-event";
import {
  EventSheet,
  Label,
  Lines,
  LinkButton,
  Panel,
  PressRow,
  ReadStates,
  useRead,
  useRefusable,
} from "./sheet-parts";

type Kind = ResultDraft["kind"];

export function CorrectSheet({
  desk,
  visible,
  onClose,
  onChanged,
  previewEvent,
  resultsConfirmed,
  startOnChoice = false,
}: {
  readonly desk: LiveDesk;
  readonly visible: boolean;
  readonly onClose: () => void;
  readonly onChanged: (note: string) => void;
  readonly previewEvent: PreviewEvent;
  /** Preview builds: the example event's results are confirmed. */
  readonly resultsConfirmed: boolean;
  /** Preview builds: open on the example that needs a choice. */
  readonly startOnChoice?: boolean;
}) {
  const { client, mode } = useProRuntime();
  const { colors, tokens } = useTheme();
  const preview = mode === "preview";
  const timezone = desk.event.timezone;
  const [match, setMatch] = useState<LiveMatchCard | null>(null);
  const [draft, setDraft] = useState<ResultDraft>({
    kind: "score",
    sets: [["", ""]],
  });
  const [choices, setChoices] = useState<readonly CorrectionChoice[]>([]);
  const [reason, setReason] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [done, setDone] = useState<string>();
  const note = useRef<string | undefined>(undefined);
  const refusable = useRefusable();

  useEffect(() => {
    if (!visible) return;
    const example = preview && startOnChoice ? PREVIEW_CHOICE_MATCH : null;
    setMatch(example);
    setDraft(
      example
        ? { kind: "score", sets: PREVIEW_CHOICE_SETS }
        : { kind: "score", sets: [["", ""]] },
    );
    setChoices([]);
    setReason("");
    setConfirming(false);
    setDone(undefined);
    refusable.clear();
    // Reset once each time the sheet opens.
  }, [visible]);

  const matches = useRead<readonly SnapshotDivision[]>(
    visible,
    desk.event.slug,
    async () => {
      if (preview || !client) return previewDivisions(previewEvent);
      const answer = await client.public.live.snapshot.query({
        slug: desk.event.slug,
      });
      return answer.changed ? answer.divisions : [];
    },
    "pro.live.event.matches.load-failed",
  );

  const result = useMemo(() => parseResult(draft), [draft]);
  const check = useRead<CorrectionPreview>(
    visible && Boolean(match && result),
    JSON.stringify([match?.id, result, choices]),
    async () => {
      if (!match || !result) throw new Error("No result to check.");
      if (preview || !client)
        return previewCorrectionPreview(
          match,
          result,
          choices,
          resultsConfirmed,
        );
      const ask = (sent: readonly CorrectionChoice[]) =>
        client.operator.live.correctMatchResultPreview.query({
          matchId: match.id,
          result,
          choices: [...sent],
        });
      try {
        return await ask(choices);
      } catch (error) {
        // A choice for a match the new result no longer touches is refused:
        // drop the choices and read the review again.
        if (errorCode(error) !== "BAD_REQUEST" || choices.length === 0)
          throw error;
        setChoices([]);
        return ask([]);
      }
    },
    "pro.live.event.correction-preview.failed",
  );
  const reviewed = check.data;
  useEffect(() => {
    if (!reviewed) return;
    setChoices((current) => {
      const kept = reconcileChoices(current, reviewed);
      return kept.length === current.length ? current : kept;
    });
  }, [reviewed]);

  const open = (card: LiveMatchCard) => {
    setMatch(card);
    setDraft(draftFromMatch(card));
    setChoices([]);
    setReason("");
    refusable.clear();
  };
  const names = match ? sideNames(match) : { a: "", b: "" };
  const teams = match
    ? [match.sideA.team, match.sideB.team].filter(
        (team): team is NonNullable<typeof team> => Boolean(team),
      )
    : [];
  const words = reviewed ? correctionWords(reviewed, timezone) : undefined;
  const chosen = reviewed ? chosenMatches(reviewed) : [];
  const ready = correctionReady(reviewed, reason) && !check.updating;
  const field = {
    borderRadius: tokens.radius.lg,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  };

  const choiceBlock = (matchId: string, title: string, detail?: string) => (
    <Panel key={matchId} testID={`correct-choice-${matchId}`}>
      <Text variant="phone-body" weight={600}>
        {title}
      </Text>
      {detail ? (
        <Text tone="text-2" variant="phone-meta">
          {detail}
        </Text>
      ) : null}
      <ChoiceChips
        label={`What happens to ${title}`}
        onChange={(value) =>
          setChoices((current) => setChoice(current, matchId, value))
        }
        options={[
          { value: "replay" as const, label: COPY.choices.replay.label },
          { value: "stand" as const, label: COPY.choices.stand.label },
        ]}
        testID={`correct-choice-${matchId}-pick`}
        value={
          choices.find((entry) => entry.matchId === matchId)?.choice ?? null
        }
      />
      <Text tone="text-2" variant="phone-meta">
        {`${COPY.choices.replay.label}: ${COPY.choices.replay.text}.`}
      </Text>
      <Text tone="text-2" variant="phone-meta">
        {`${COPY.choices.stand.label}: ${COPY.choices.stand.text}.`}
      </Text>
    </Panel>
  );

  return (
    <>
      <EventSheet
        onClose={onClose}
        testID="event-correct-sheet"
        title={COPY.rows.correct.title}
        visible={visible && !confirming}
      >
        {done ? (
          <>
            <Notice testID="event-correct-done" title={done} tone="positive" />
            <ActionButton
              label="Correct another result"
              onPress={() => {
                setDone(undefined);
                setMatch(null);
                matches.reload();
              }}
              testID="event-correct-another"
            />
            <ActionButton
              kind="primary"
              label="Done"
              onPress={onClose}
              testID="event-correct-finished"
            />
          </>
        ) : !match ? (
          <ReadStates
            label="Loading the decided matches"
            preview={preview}
            read={matches}
            what="this event's results"
          >
            {(divisions) => {
              const groups = decidedGroups(divisions, timezone);
              if (groups.length === 0)
                return (
                  <EmptyState
                    compact
                    text={COPY.correct.noneText}
                    title={COPY.correct.none}
                  />
                );
              return (
                <>
                  <Text tone="text-2" variant="phone-body">
                    {COPY.correct.pick}
                  </Text>
                  {groups.map((group) => (
                    <View
                      key={group.id}
                      style={{ gap: tokens.space["2"] }}
                      testID={`correct-division-${group.id}`}
                    >
                      <Label>{group.name}</Label>
                      {group.rows.map((row) => (
                        <PressRow
                          key={row.match.id}
                          mark={row.corrected}
                          onPress={() => open(row.match)}
                          testID={`correct-match-${row.match.id}`}
                          title={row.line}
                        />
                      ))}
                    </View>
                  ))}
                </>
              );
            }}
          </ReadStates>
        ) : (
          <>
            {preview ? <Notice title={COPY.preview} tone="info" /> : null}
            <View style={{ gap: tokens.space["1"] }}>
              <Text variant="phone-body" weight={600}>
                {`${match.divisionName} ${match.label}`}
              </Text>
              <Text tone="text-2" variant="phone-body">
                {`${names.a} v ${names.b}. Stands today: ${scoreWords(match.score)}.`}
              </Text>
              <LinkButton
                label="Choose another match"
                onPress={() => setMatch(null)}
                testID="correct-back"
              />
            </View>
            {refusable.notice ? (
              <Notice
                testID="correct-moved"
                title={refusable.notice}
                tone="warning"
              />
            ) : null}
            <ChoiceChips<Kind>
              label="How the match ended"
              onChange={(kind) =>
                setDraft(
                  kind === "forfeit"
                    ? { kind, teamId: null }
                    : draft.kind === "score"
                      ? draft
                      : draftFromMatch({
                          ...match,
                          score: match.score?.forfeit ? undefined : match.score,
                        }),
                )
              }
              options={[
                { value: "score", label: COPY.correct.score },
                { value: "forfeit", label: COPY.correct.forfeit },
              ]}
              testID="correct-kind"
              value={draft.kind}
            />
            {draft.kind === "score" ? (
              <View style={{ gap: tokens.space["3"] }}>
                {draft.sets.map((set, index) => (
                  <View
                    key={index}
                    style={[styles.row, { gap: tokens.space["2"] }]}
                  >
                    <Text
                      style={styles.setLabel}
                      tabular
                      variant="phone-meta"
                      weight={600}
                    >
                      {`Set ${index + 1}`}
                    </Text>
                    {([0, 1] as const).map((side) => (
                      <DunaTextInput
                        accessibilityLabel={`Set ${index + 1}, ${side === 0 ? names.a : names.b}`}
                        key={side}
                        keyboardType="number-pad"
                        maxLength={2}
                        onChangeText={(text) => {
                          const digits = text.replace(/\D/g, "");
                          setDraft({
                            kind: "score",
                            sets: draft.sets.map((entry, at) =>
                              at !== index
                                ? entry
                                : side === 0
                                  ? ([digits, entry[1]] as const)
                                  : ([entry[0], digits] as const),
                            ),
                          });
                        }}
                        placeholder={side === 0 ? names.a : names.b}
                        style={[styles.setInput, field]}
                        testID={`correct-set-${index}-${side}`}
                        value={set[side]}
                      />
                    ))}
                  </View>
                ))}
                <View style={[styles.row, { gap: tokens.space["4"] }]}>
                  {draft.sets.length < 5 ? (
                    <LinkButton
                      label={COPY.correct.addSet}
                      onPress={() =>
                        setDraft({
                          kind: "score",
                          sets: [...draft.sets, ["", ""]],
                        })
                      }
                      testID="correct-add-set"
                    />
                  ) : null}
                  {draft.sets.length > 1 ? (
                    <LinkButton
                      label={COPY.correct.removeSet}
                      onPress={() =>
                        setDraft({
                          kind: "score",
                          sets: draft.sets.slice(0, -1),
                        })
                      }
                      testID="correct-remove-set"
                    />
                  ) : null}
                </View>
              </View>
            ) : (
              <ChoiceChips
                label={COPY.correct.forfeitLabel}
                onChange={(teamId) => setDraft({ kind: "forfeit", teamId })}
                options={teams.map((team) => ({
                  value: team.id,
                  label: `${team.name} forfeit`,
                }))}
                testID="correct-forfeit-team"
                value={draft.teamId}
              />
            )}
            {!result ? (
              <Text tone="text-2" variant="phone-meta">
                {COPY.correct.incomplete}
              </Text>
            ) : (
              <ReadStates
                label={COPY.correct.checking}
                preview={false}
                read={check}
                what="correcting results"
              >
                {() =>
                  words ? (
                    <View
                      style={{ gap: tokens.space["3"] }}
                      testID="correction-preview"
                    >
                      <View style={{ gap: tokens.space["1"] }}>
                        <Text variant="phone-body" weight={600}>
                          {words.headline}
                        </Text>
                        {words.winnerChanged ? (
                          <StatusChip tone="warn">
                            {words.winnerChanged}
                          </StatusChip>
                        ) : null}
                        <Text tone="text-2" variant="phone-meta">
                          {words.replaces}
                        </Text>
                      </View>
                      {words.blocked ? (
                        <Notice
                          testID="correct-blocked"
                          title={words.blocked}
                          tone="warning"
                        />
                      ) : null}
                      {words.standings.map((table) => (
                        <Lines
                          key={table.pool}
                          lines={table.lines}
                          title={table.pool}
                        />
                      ))}
                      <Lines lines={words.downstream} title="Later matches" />
                      {words.needsChoice.length ? (
                        <Notice title={COPY.correct.choose} tone="warning" />
                      ) : null}
                      {words.needsChoice.map((entry) =>
                        choiceBlock(entry.matchId, entry.title, entry.detail),
                      )}
                      {chosen.map((entry) =>
                        choiceBlock(entry.matchId, entry.title),
                      )}
                      {words.notes.map((note) => (
                        <Text key={note} tone="text-2" variant="phone-meta">
                          {note}
                        </Text>
                      ))}
                    </View>
                  ) : null
                }
              </ReadStates>
            )}
            <Lines
              icon="info"
              lines={COPY.correct.toldLines}
              title={COPY.correct.told}
            />
            <ReasonField
              onChange={setReason}
              suggestions={COPY.correct.reasons}
              value={reason}
            />
            {reason.trim().length > 0 && !reasonReady(reason) ? (
              <Text tone="text-2" variant="phone-meta">
                {COPY.correct.reasonLength}
              </Text>
            ) : null}
            <ActionButton
              disabled={!ready}
              hint={ready ? undefined : COPY.correct.notReady}
              kind="primary"
              label={COPY.correct.review}
              onPress={() => setConfirming(true)}
              testID="correct-review"
            />
            {!ready ? (
              <Text tone="text-2" variant="phone-meta">
                {COPY.correct.notReady}
              </Text>
            ) : null}
          </>
        )}
      </EventSheet>
      {match && reviewed && result ? (
        <ConfirmSheet
          description={COPY.correct.confirmText}
          event="pro.live.event.correct.failed"
          onClose={() => setConfirming(false)}
          onDone={() => {
            if (!refusable.succeeded()) return;
            onChanged(note.current ?? `${match.label} corrected.`);
          }}
          perform={(idempotencyKey) =>
            refusable.attempt(async () => {
              if (preview || !client) {
                note.current = COPY.preview;
                setDone(COPY.preview);
                return;
              }
              const answer =
                await client.operator.live.correctMatchResult.mutate({
                  matchId: match.id,
                  result,
                  choices: [...choices],
                  previewHash: reviewed.previewHash,
                  reason: reason.trim(),
                  confirmed: true,
                  idempotencyKey,
                });
              note.current = correctionDoneWords(answer);
              setDone(note.current);
            }, check.reload)
          }
          ready={ready}
          rows={[
            { label: "Match", value: `${match.divisionName} ${match.label}` },
            {
              label: "Result",
              value: `${scoreWords(match.score)} becomes ${
                result.kind === "forfeit"
                  ? `a forfeit by ${teams.find((team) => team.id === result.forfeitTeamId)?.name ?? "one team"}`
                  : scoreWords(result)
              }`,
            },
            { label: "Winner", value: reviewed.winner.name },
            { label: "Your reason", value: reason.trim() },
          ]}
          testID="event-correct-confirm"
          tier={2}
          title={COPY.correct.confirmTitle}
          verb={COPY.correct.verb}
          visible={visible && confirming}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", flexWrap: "wrap" },
  setLabel: { minWidth: 52 },
  setInput: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 96,
    minHeight: 48,
    borderWidth: 1,
    paddingHorizontal: 12,
  },
});
