/**
 * LIVE-FINISH on Courts › Event: Publish schedule (a review of what players
 * will see, who is told and what blocks it, in the server's words, then one
 * confirmation), the "Spectators see court numbers" switch (asks once and
 * says what it does) and Unpublish (a reason, then one confirmation; the
 * server refuses an event that has entries, in its own words).
 */
import { useEffect, useRef, useState } from "react";
import { StyleSheet, Switch, View } from "react-native";
import { Text, useTheme } from "@duna/ui/native";
import { useProRuntime } from "../../../../runtime";
import { peekDevParam } from "../../dev/dev-params";
import { ConfirmSheet } from "../../session/ConfirmSheet";
import { ActionButton, Notice } from "../../session/parts";
import { ReasonField } from "../parts";
import type { LiveDesk } from "../types";
import { COPY, reasonReady } from "./event-model";
import type { EventPhase, PublishPreview } from "./event-types";
import { previewPublishPreview } from "./preview-event";
import {
  PUBLISH_COPY,
  publishDoneWords,
  publishView,
  spectatorCourtsWords,
  unpublishDoneWords,
} from "./publish-model";
import {
  EventSheet,
  Lines,
  ReadStates,
  useRead,
  useRefusable,
} from "./sheet-parts";

interface SheetProps {
  readonly desk: LiveDesk;
  readonly visible: boolean;
  readonly onClose: () => void;
  readonly onChanged: (note: string) => void;
}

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

export function PublishScheduleSheet({
  desk,
  visible,
  onClose,
  onChanged,
  phase,
}: SheetProps & { readonly phase: EventPhase | undefined }) {
  const { client, mode } = useProRuntime();
  const preview = mode === "preview";
  const sessionId = desk.event.id;
  const timezone = desk.event.timezone;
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
  const read = useRead<PublishPreview>(
    visible,
    sessionId,
    async () =>
      preview || !client
        ? previewPublishPreview(
            phase ?? "upcoming",
            peekDevParam("publish") === "blocked",
          )
        : client.operator.live.publishSchedulePreview.query({ sessionId }),
    "pro.live.event.publish-preview.failed",
  );
  const reviewed = read.data;
  const view = reviewed ? publishView(reviewed, timezone) : undefined;
  return (
    <>
      <EventSheet
        onClose={onClose}
        testID="event-publish-sheet"
        title={PUBLISH_COPY.rows.publish.title}
        visible={visible && !confirming}
      >
        {done ? (
          <Done note={done} onClose={onClose} testID="event-publish-done" />
        ) : (
          <ReadStates
            label="Checking the schedule"
            preview={preview}
            read={read}
            what="publishing this event's schedule"
          >
            {() =>
              view ? (
                <>
                  {refusable.notice ? (
                    <Notice
                      testID="publish-moved"
                      title={refusable.notice}
                      tone="warning"
                    />
                  ) : null}
                  {view.closed ? (
                    <Notice
                      testID="publish-closed"
                      title={view.closed}
                      tone="info"
                    />
                  ) : null}
                  {view.already ? (
                    <Notice
                      testID="publish-already"
                      text="Players see their courts and times. Courts can still change."
                      title={view.already}
                      tone="positive"
                    />
                  ) : null}
                  <Lines
                    icon="alert"
                    lines={view.blockers}
                    testID="publish-blockers"
                    title={PUBLISH_COPY.publish.blocked}
                    tone="warning"
                  />
                  <Lines
                    lines={view.divisions}
                    testID="publish-divisions"
                    title={PUBLISH_COPY.publish.divisions}
                  />
                  {view.closed || view.already ? null : (
                    <Text testID="publish-told" variant="phone-body">
                      {view.told}
                    </Text>
                  )}
                  {view.ready ? (
                    <ActionButton
                      disabled={read.updating}
                      kind="primary"
                      label={PUBLISH_COPY.publish.verb}
                      onPress={() => setConfirming(true)}
                      testID="publish-review"
                    />
                  ) : view.closed || view.already ? (
                    <ActionButton
                      label="Done"
                      onPress={onClose}
                      testID="publish-close"
                    />
                  ) : (
                    <ActionButton
                      label={PUBLISH_COPY.publish.checkAgain}
                      onPress={read.reload}
                      testID="publish-check-again"
                    />
                  )}
                </>
              ) : null
            }
          </ReadStates>
        )}
      </EventSheet>
      {reviewed && view ? (
        <ConfirmSheet
          description={PUBLISH_COPY.publish.confirmText}
          event="pro.live.event.publish.failed"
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
              const answer = await client.operator.live.publishSchedule.mutate({
                sessionId,
                previewHash: reviewed.previewHash,
                confirmed: true,
                idempotencyKey,
              });
              note.current = publishDoneWords(answer, timezone);
              setDone(note.current);
            }, read.reload)
          }
          ready={view.ready}
          rows={[
            { label: "Event", value: desk.event.title },
            { label: "Shown", value: view.divisions.join("\n") },
            { label: "Told", value: view.told },
          ]}
          testID="event-publish-confirm"
          tier={2}
          title={PUBLISH_COPY.publish.confirmTitle}
          verb={PUBLISH_COPY.publish.verb}
          visible={visible && confirming}
        />
      ) : null}
    </>
  );
}

/**
 * "Spectators see court numbers": the event's own setting. Flipping it asks
 * once, says what it does, and shows the server's answer.
 */
export function SpectatorCourtsSwitch({
  desk,
  onChanged,
}: {
  readonly desk: LiveDesk;
  readonly onChanged: (note: string) => void;
}) {
  const { client, mode } = useProRuntime();
  const { colors, tokens } = useTheme();
  const preview = mode === "preview";
  // The desk's copy is the club's setting for spectators (staff always see
  // courts); absent means the product default, which is to show them.
  const served = desk.event.courtsShown ?? true;
  const [shown, setShown] = useState(served);
  const [asking, setAsking] = useState(false);
  const note = useRef<string | undefined>(undefined);
  useEffect(() => setShown(served), [served]);
  const words = spectatorCourtsWords(shown);
  return (
    <View
      style={[
        styles.row,
        {
          gap: tokens.space["3"],
          padding: tokens.space["4"],
          borderRadius: tokens.radius["2xl"],
          borderWidth: 1,
          borderColor: colors.line,
        },
      ]}
      testID="event-spectator-courts"
    >
      <View style={styles.flex}>
        <Text variant="phone-body" weight={600}>
          {words.label}
        </Text>
        <Text tone="text-2" variant="phone-meta">
          {words.state}
        </Text>
      </View>
      <Switch
        accessibilityHint="Asks before it changes"
        accessibilityLabel={words.label}
        onValueChange={() => setAsking(true)}
        testID="event-spectator-courts-switch"
        trackColor={{ true: colors.action, false: colors["surface-sunken"] }}
        value={shown}
      />
      <ConfirmSheet
        description={words.text}
        event="pro.live.event.spectator-courts.failed"
        onClose={() => setAsking(false)}
        onDone={() => {
          if (note.current) onChanged(note.current);
        }}
        perform={async (idempotencyKey) => {
          note.current = undefined;
          if (preview || !client) {
            setShown(!shown);
            note.current = COPY.preview;
            return;
          }
          const answer = await client.operator.live.setSpectatorCourts.mutate({
            sessionId: desk.event.id,
            visible: !shown,
            confirmed: true,
            idempotencyKey,
          });
          setShown(answer.spectatorsSeeCourts);
          note.current = spectatorCourtsWords(!answer.spectatorsSeeCourts).done;
        }}
        rows={[{ label: "Event", value: desk.event.title }]}
        testID="event-spectator-courts-confirm"
        tier={1}
        title={words.title}
        verb={words.verb}
        visible={asking}
      />
    </View>
  );
}

export function UnpublishSheet({
  desk,
  visible,
  onClose,
  onChanged,
}: SheetProps) {
  const { client, mode } = useProRuntime();
  const preview = mode === "preview";
  const [reason, setReason] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [done, setDone] = useState<string>();
  const note = useRef<string | undefined>(undefined);
  const refusable = useRefusable();
  useEffect(() => {
    if (!visible) return;
    setReason("");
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
        testID="event-unpublish-sheet"
        title={PUBLISH_COPY.unpublish.title}
        visible={visible && !confirming}
      >
        {done ? (
          <Done note={done} onClose={onClose} testID="event-unpublish-done" />
        ) : (
          <>
            {preview ? <Notice title={COPY.preview} tone="info" /> : null}
            {refusable.notice ? (
              <Notice
                testID="unpublish-refused"
                title={refusable.notice}
                tone="warning"
              />
            ) : null}
            <Text variant="phone-body">{PUBLISH_COPY.unpublish.text}</Text>
            <ReasonField
              onChange={setReason}
              suggestions={PUBLISH_COPY.unpublish.reasons}
              value={reason}
            />
            <ActionButton
              disabled={!ready}
              hint={ready ? undefined : PUBLISH_COPY.unpublish.notReady}
              kind="primary"
              label={PUBLISH_COPY.unpublish.verb}
              onPress={() => setConfirming(true)}
              testID="unpublish-review"
            />
            {!ready ? (
              <Text tone="text-2" variant="phone-meta">
                {PUBLISH_COPY.unpublish.notReady}
              </Text>
            ) : null}
          </>
        )}
      </EventSheet>
      <ConfirmSheet
        description={PUBLISH_COPY.unpublish.text}
        event="pro.live.event.unpublish.failed"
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
            const answer = await client.operator.live.unpublishEvent.mutate({
              sessionId: desk.event.id,
              reason: reason.trim(),
              confirmed: true,
              idempotencyKey,
            });
            note.current = unpublishDoneWords(answer);
            setDone(note.current);
          })
        }
        ready={ready}
        rows={[
          { label: "Event", value: desk.event.title },
          { label: "Your reason", value: reason.trim() },
        ]}
        testID="event-unpublish-confirm"
        tier={2}
        title={PUBLISH_COPY.unpublish.title}
        verb={PUBLISH_COPY.unpublish.verb}
        visible={visible && confirming}
      />
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
  flex: { flex: 1, minWidth: 0 },
});
