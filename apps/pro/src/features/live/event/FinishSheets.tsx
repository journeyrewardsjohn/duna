/**
 * Finish event, Confirm results and Reopen results (docs/product/
 * duna-live.md, "Finishing an event and confirming results"). Each shows
 * the server's own lists, then asks once in a confirmation that says what
 * other people will see. A review that went stale is read again.
 */
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { PlaceMedal, StatusChip, Text, useTheme } from "@duna/ui/native";
import { useProRuntime } from "../../../../runtime";
import { ConfirmSheet } from "../../session/ConfirmSheet";
import { ActionButton, Notice } from "../../session/parts";
import { ReasonField } from "../parts";
import type { LiveDesk } from "../types";
import {
  COPY,
  confirmDoneWords,
  confirmView,
  finishDoneWords,
  finishView,
  plural,
  reasonReady,
  reopenDoneWords,
} from "./event-model";
import type { ConfirmPreview, EventPhase, FinishPreview } from "./event-types";
import { previewConfirmPreview, previewFinishPreview } from "./preview-event";
import {
  EventSheet,
  Label,
  Lines,
  Panel,
  ReadStates,
  SwitchRow,
  useRead,
  useRefusable,
} from "./sheet-parts";

interface SheetProps {
  readonly desk: LiveDesk;
  readonly visible: boolean;
  readonly onClose: () => void;
  readonly onChanged: (note: string) => void;
  /** The phase shown (preview builds may set it from a link). */
  readonly phase: EventPhase | undefined;
}

/** What a write did, with a way out: no sheet ends on a blank. */
function Done({
  note,
  onClose,
  testID,
}: {
  readonly note: string;
  readonly onClose: () => void;
  readonly testID: string;
}) {
  return (
    <>
      <Notice testID={testID} title={note} tone="positive" />
      <ActionButton
        kind="primary"
        label="Done"
        onPress={onClose}
        testID={`${testID}-close`}
      />
    </>
  );
}

export function FinishSheet({
  desk,
  visible,
  onClose,
  onChanged,
  phase,
}: SheetProps) {
  const { client, mode } = useProRuntime();
  const preview = mode === "preview";
  const sessionId = desk.event.id;
  const [leave, setLeave] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [done, setDone] = useState<string>();
  const note = useRef<string | undefined>(undefined);
  const refusable = useRefusable();
  useEffect(() => {
    if (!visible) return;
    setLeave(false);
    setConfirming(false);
    setDone(undefined);
    refusable.clear();
    // Reset once each time the sheet opens.
  }, [visible]);
  const read = useRead<FinishPreview>(
    visible,
    sessionId,
    async () =>
      preview || !client
        ? previewFinishPreview(phase ?? "live")
        : client.operator.live.finishEventPreview.query({ sessionId }),
    "pro.live.event.finish-preview.failed",
  );
  const reviewed = read.data;
  const view = reviewed ? finishView(reviewed, leave) : undefined;
  return (
    <>
      <EventSheet
        onClose={onClose}
        testID="event-finish-sheet"
        title={COPY.rows.finish.title}
        visible={visible && !confirming}
      >
        {done ? (
          <Done note={done} onClose={onClose} testID="event-finish-done" />
        ) : (
          <ReadStates
            label="Checking what blocks finishing"
            preview={preview}
            read={read}
            what="finishing this event"
          >
            {() =>
              view ? (
                <>
                  {refusable.notice ? (
                    <Notice
                      testID="finish-moved"
                      title={refusable.notice}
                      tone="warning"
                    />
                  ) : null}
                  {view.blocked && view.blockedWords ? (
                    <Notice
                      testID="finish-blocked"
                      title={view.blockedWords}
                      tone="warning"
                    />
                  ) : null}
                  <Lines
                    icon="alert"
                    lines={view.inPlay}
                    testID="finish-in-play"
                    title={COPY.finish.inPlay}
                    tone="warning"
                  />
                  <Lines
                    lines={view.undecided}
                    testID="finish-undecided"
                    title={COPY.finish.undecided}
                  />
                  {view.needsDecision.length || view.flagged.length ? (
                    <Panel testID="finish-blocks-confirm">
                      <Label>{COPY.finish.blocksConfirm}</Label>
                      <Lines
                        lines={view.needsDecision}
                        title={COPY.finish.needsDecision}
                      />
                      <Lines lines={view.flagged} title={COPY.finish.flagged} />
                    </Panel>
                  ) : null}
                  {view.inPlay.length +
                    view.undecided.length +
                    view.needsDecision.length +
                    view.flagged.length ===
                    0 && !view.blocked ? (
                    <Text variant="phone-body">{COPY.finish.clear}</Text>
                  ) : null}
                  {!view.blocked && view.leaveLabel ? (
                    <SwitchRow
                      label={view.leaveLabel}
                      onChange={setLeave}
                      testID="finish-leave-unplayed"
                      value={leave}
                    />
                  ) : null}
                  {view.blocked ? (
                    <ActionButton
                      label="Check again"
                      onPress={read.reload}
                      testID="finish-check-again"
                    />
                  ) : (
                    <>
                      <ActionButton
                        disabled={!view.ready || read.updating}
                        hint={view.hint}
                        kind="primary"
                        label={COPY.finish.verb}
                        onPress={() => setConfirming(true)}
                        testID="finish-review"
                      />
                      {view.hint ? (
                        <Text tone="text-2" variant="phone-meta">
                          {view.hint}
                        </Text>
                      ) : null}
                    </>
                  )}
                </>
              ) : null
            }
          </ReadStates>
        )}
      </EventSheet>
      {reviewed && view ? (
        <ConfirmSheet
          description={COPY.finish.confirmText}
          event="pro.live.event.finish.failed"
          onClose={() => setConfirming(false)}
          onDone={() => {
            if (refusable.succeeded() && note.current) onChanged(note.current);
          }}
          perform={(idempotencyKey) =>
            refusable.attempt(async () => {
              if (preview || !client) {
                note.current = COPY.preview;
                setDone(COPY.preview);
                return;
              }
              const answer = await client.operator.live.finishEvent.mutate({
                sessionId,
                previewHash: reviewed.previewHash,
                leaveUndecided: leave,
                confirmed: true,
                idempotencyKey,
              });
              note.current = finishDoneWords(answer);
              setDone(note.current);
            }, read.reload)
          }
          ready={view.ready}
          rows={[
            { label: "Event", value: desk.event.title },
            {
              label: "Left unplayed",
              value: view.undecided.length
                ? `${plural(view.undecided.length, "match", "matches")}. Their teams get no final place.`
                : "None",
            },
            ...(view.needsDecision.length + view.flagged.length
              ? [
                  {
                    label: "Still to decide",
                    value: `${plural(view.needsDecision.length + view.flagged.length, "match", "matches")} before results can be confirmed`,
                  },
                ]
              : []),
          ]}
          testID="event-finish-confirm"
          tier={2}
          title={COPY.finish.confirmTitle}
          verb={COPY.finish.verb}
          visible={visible && confirming}
        />
      ) : null}
    </>
  );
}

export function ConfirmResultsSheet({
  desk,
  visible,
  onClose,
  onChanged,
  phase,
}: SheetProps) {
  const { client, mode } = useProRuntime();
  const { tokens } = useTheme();
  const preview = mode === "preview";
  const sessionId = desk.event.id;
  const [confirming, setConfirming] = useState(false);
  const [done, setDone] = useState<string>();
  const note = useRef<string | undefined>(undefined);
  const refusable = useRefusable();
  useEffect(() => {
    if (!visible) return;
    setConfirming(false);
    setDone(undefined);
    refusable.clear();
    // Reset once each time the sheet opens.
  }, [visible]);
  const read = useRead<ConfirmPreview>(
    visible,
    sessionId,
    async () =>
      preview || !client
        ? previewConfirmPreview(phase ?? "finished")
        : client.operator.live.confirmResultsPreview.query({ sessionId }),
    "pro.live.event.confirm-preview.failed",
  );
  const reviewed = read.data;
  const view = reviewed ? confirmView(reviewed) : undefined;
  const placed =
    view?.divisions.reduce((sum, entry) => sum + entry.placings.length, 0) ?? 0;
  return (
    <>
      <EventSheet
        onClose={onClose}
        testID="event-confirm-sheet"
        title={COPY.rows.confirm.title}
        visible={visible && !confirming}
      >
        {done ? (
          <Done note={done} onClose={onClose} testID="event-confirm-done" />
        ) : (
          <ReadStates
            label="Working out the final placings"
            preview={preview}
            read={read}
            what="confirming this event's results"
          >
            {() =>
              view ? (
                <>
                  {refusable.notice ? (
                    <Notice
                      testID="confirm-moved"
                      title={refusable.notice}
                      tone="warning"
                    />
                  ) : null}
                  {view.needsDecision.length || view.flagged.length ? (
                    <Panel testID="confirm-blocked">
                      <Label>{COPY.confirm.blocked}</Label>
                      <Lines
                        icon="alert"
                        lines={view.needsDecision}
                        title={COPY.finish.needsDecision}
                        tone="warning"
                      />
                      <Lines
                        icon="alert"
                        lines={view.flagged}
                        title={COPY.finish.flagged}
                        tone="warning"
                      />
                    </Panel>
                  ) : null}
                  {view.divisions.map((division) => (
                    <Panel
                      key={division.id}
                      testID={`confirm-division-${division.id}`}
                    >
                      <Label>{division.name}</Label>
                      {division.placings.length === 0 ? (
                        <Text tone="text-2" variant="phone-body">
                          {COPY.confirm.noPlacings}
                        </Text>
                      ) : null}
                      {division.placings.map((placing) => (
                        <View
                          accessibilityLabel={`${placing.place}${placing.shared ? ", shared" : ""}: ${placing.team}`}
                          accessible
                          key={placing.key}
                          style={{
                            flexDirection: "row",
                            flexWrap: "wrap",
                            alignItems: "center",
                            gap: tokens.space["2"],
                          }}
                        >
                          {/* Not final until confirmed: a quiet place chip,
                              never a medal (docs/design/celebrations.md). */}
                          <PlaceMedal
                            final={false}
                            place={placing.placeNumber}
                            size="sm"
                            testID={`confirm-place-${placing.key}`}
                            tied={placing.shared}
                          />
                          <Text
                            style={{ flexGrow: 1, flexShrink: 1 }}
                            variant="phone-body"
                          >
                            {placing.team}
                          </Text>
                          {placing.shared ? (
                            <StatusChip>shared</StatusChip>
                          ) : null}
                        </View>
                      ))}
                      {division.unplaced ? (
                        <Text tone="text-2" variant="phone-meta">
                          {division.unplaced}
                        </Text>
                      ) : null}
                    </Panel>
                  ))}
                  <ActionButton
                    disabled={!view.ready || read.updating}
                    hint={view.hint}
                    kind="primary"
                    label={COPY.confirm.verb}
                    onPress={() => setConfirming(true)}
                    testID="confirm-review"
                  />
                  {view.hint ? (
                    <Text tone="text-2" variant="phone-meta">
                      {view.hint}
                    </Text>
                  ) : null}
                  {!view.ready ? (
                    <ActionButton
                      label="Check again"
                      onPress={read.reload}
                      testID="confirm-check-again"
                    />
                  ) : null}
                </>
              ) : null
            }
          </ReadStates>
        )}
      </EventSheet>
      {reviewed && view ? (
        <ConfirmSheet
          description={COPY.confirm.confirmText}
          event="pro.live.event.confirm-results.failed"
          onClose={() => setConfirming(false)}
          onDone={() => {
            if (refusable.succeeded() && note.current) onChanged(note.current);
          }}
          perform={(idempotencyKey) =>
            refusable.attempt(async () => {
              if (preview || !client) {
                note.current = COPY.preview;
                setDone(COPY.preview);
                return;
              }
              const answer = await client.operator.live.confirmResults.mutate({
                sessionId,
                previewHash: reviewed.previewHash,
                confirmed: true,
                idempotencyKey,
              });
              note.current = confirmDoneWords(answer);
              setDone(note.current);
            }, read.reload)
          }
          ready={view.ready}
          rows={[
            { label: "Event", value: desk.event.title },
            { label: "Placed", value: plural(placed, "team") },
          ]}
          testID="event-confirm-confirm"
          tier={2}
          title={COPY.confirm.confirmTitle}
          verb={COPY.confirm.verb}
          visible={visible && confirming}
        />
      ) : null}
    </>
  );
}

export function ReopenSheet({
  desk,
  visible,
  onClose,
  onChanged,
}: Omit<SheetProps, "phase">) {
  const { client, mode } = useProRuntime();
  const preview = mode === "preview";
  const [reason, setReason] = useState("");
  const [resumePlay, setResumePlay] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [done, setDone] = useState<string>();
  const note = useRef<string | undefined>(undefined);
  const refusable = useRefusable();
  useEffect(() => {
    if (!visible) return;
    setReason("");
    setResumePlay(false);
    setConfirming(false);
    setDone(undefined);
    refusable.clear();
    // Reset once each time the sheet opens.
  }, [visible]);
  const ready = reasonReady(reason);
  return (
    <>
      <EventSheet
        onClose={onClose}
        testID="event-reopen-sheet"
        title={COPY.reopen.title}
        visible={visible && !confirming}
      >
        {done ? (
          <Done note={done} onClose={onClose} testID="event-reopen-done" />
        ) : (
          <>
            {preview ? <Notice title={COPY.preview} tone="info" /> : null}
            {refusable.notice ? (
              <Notice
                testID="reopen-refused"
                title={refusable.notice}
                tone="warning"
              />
            ) : null}
            <Text variant="phone-body">{COPY.reopen.text}</Text>
            <SwitchRow
              label={COPY.reopen.resume}
              onChange={setResumePlay}
              testID="reopen-resume-play"
              value={resumePlay}
            />
            <ReasonField
              onChange={setReason}
              suggestions={COPY.reopen.reasons}
              value={reason}
            />
            <ActionButton
              disabled={!ready}
              hint={ready ? undefined : COPY.reopen.notReady}
              kind="primary"
              label={COPY.reopen.verb}
              onPress={() => setConfirming(true)}
              testID="reopen-review"
            />
            {!ready ? (
              <Text tone="text-2" variant="phone-meta">
                {COPY.reopen.notReady}
              </Text>
            ) : null}
          </>
        )}
      </EventSheet>
      <ConfirmSheet
        description={COPY.reopen.text}
        event="pro.live.event.reopen.failed"
        onClose={() => setConfirming(false)}
        onDone={() => {
          if (refusable.succeeded() && note.current) onChanged(note.current);
        }}
        perform={(idempotencyKey) =>
          refusable.attempt(async () => {
            if (preview || !client) {
              note.current = COPY.preview;
              setDone(COPY.preview);
              return;
            }
            const answer = await client.operator.live.reopenResults.mutate({
              sessionId: desk.event.id,
              reason: reason.trim(),
              resumePlay,
              confirmed: true,
              idempotencyKey,
            });
            note.current = reopenDoneWords(answer);
            setDone(note.current);
          })
        }
        ready={ready}
        rows={[
          { label: "Event", value: desk.event.title },
          {
            label: "Play",
            value: resumePlay
              ? "Resumes: scoring and court calls work again"
              : "Stays closed",
          },
          { label: "Your reason", value: reason.trim() },
        ]}
        testID="event-reopen-confirm"
        tier={2}
        title={COPY.reopen.title}
        verb={COPY.reopen.verb}
        visible={visible && confirming}
      />
    </>
  );
}
