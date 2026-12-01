/**
 * Add a non-member (docs/product/duna-live.md, "Members-only entry"): the
 * event's and each division's entry rule in a line, the people already let
 * in from the desk, and a way to let one more named person enter or to take
 * that back. The server enforces the rule; this only records the allowance.
 */
import { useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import { Text, useTheme } from "@duna/ui/native";
import { useProRuntime } from "../../../../runtime";
import { ConfirmSheet } from "../../session/ConfirmSheet";
import { ActionButton, Notice } from "../../session/parts";
import { ReasonField } from "../parts";
import type { LiveDesk } from "../types";
import {
  COPY,
  entryView,
  filterPeople,
  reasonReady,
  type PersonChoice,
} from "./event-model";
import type { EntryAccess } from "./event-types";
import {
  previewEntryAccess,
  previewPeople,
  previewSetException,
  type PreviewEvent,
} from "./preview-event";
import {
  EventSheet,
  Label,
  Lines,
  Panel,
  PressRow,
  ReadStates,
  WordsField,
  useRead,
  useRefusable,
} from "./sheet-parts";

interface Pending {
  readonly person: PersonChoice;
  readonly allowed: boolean;
}

export function NonMemberSheet({
  desk,
  visible,
  onClose,
  onChanged,
  previewEvent,
}: {
  readonly desk: LiveDesk;
  readonly visible: boolean;
  readonly onClose: () => void;
  readonly onChanged: (note: string) => void;
  readonly previewEvent: PreviewEvent;
}) {
  const runtime = useProRuntime();
  const { client, mode } = runtime;
  const { tokens } = useTheme();
  const preview = mode === "preview";
  const sessionId = desk.event.id;
  const [query, setQuery] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState<string>();
  const refusable = useRefusable();
  useEffect(() => {
    if (!visible) return;
    setQuery("");
    setPending(null);
    setReason("");
    setNote(undefined);
    refusable.clear();
    // Reset once each time the sheet opens.
  }, [visible]);
  const read = useRead<EntryAccess>(
    visible,
    sessionId,
    async () =>
      preview || !client
        ? previewEntryAccess(previewEvent)
        : client.operator.live.entryAccess.query({ sessionId }),
    "pro.live.event.entry-access.load-failed",
  );
  const members = runtime.members;
  const people = useMemo<readonly PersonChoice[]>(
    () =>
      preview
        ? previewPeople
        : (members ?? []).map((member) => ({
            id: member.id,
            name: member.displayName,
          })),
    [preview, members],
  );
  const ask = (person: PersonChoice, allowed: boolean) => {
    setReason("");
    setNote(undefined);
    refusable.clear();
    setPending({ person, allowed });
  };
  return (
    <>
      <EventSheet
        onClose={onClose}
        testID="event-non-member-sheet"
        title={COPY.rows.nonMember.title}
        visible={visible && !pending}
      >
        <ReadStates
          label="Loading who may enter"
          preview={preview}
          read={read}
          what="this event's entry rules"
        >
          {(answer) => {
            const view = entryView(answer, desk.event.timezone);
            const found = filterPeople(
              people,
              query,
              new Set(view.exceptions.map((entry) => entry.personId)),
            );
            return (
              <>
                {note ? (
                  <Notice
                    testID="non-member-note"
                    title={note}
                    tone="positive"
                  />
                ) : null}
                {refusable.notice ? (
                  <Notice
                    testID="non-member-refused"
                    title={refusable.notice}
                    tone="warning"
                  />
                ) : null}
                <Lines
                  icon="policy"
                  lines={view.lines}
                  testID="non-member-rules"
                  title={COPY.entry.rules}
                />
                {view.openToAll ? (
                  <Notice
                    testID="non-member-open"
                    title={COPY.entry.open}
                    tone="info"
                  />
                ) : (
                  <View style={{ gap: tokens.space["2"] }}>
                    <WordsField
                      label={COPY.entry.find}
                      maxLength={60}
                      onChange={setQuery}
                      placeholder={COPY.entry.findPlaceholder}
                      testID="non-member-search"
                      value={query}
                    />
                    {query.trim().length < 2 ? (
                      <Text tone="text-2" variant="phone-meta">
                        {COPY.entry.findHint}
                      </Text>
                    ) : found.length === 0 ? (
                      <Text tone="text-2" variant="phone-meta">
                        {COPY.entry.noMatch}
                      </Text>
                    ) : (
                      found.map((person) => (
                        <PressRow
                          icon="user-plus"
                          key={person.id}
                          label={`Let ${person.name} enter`}
                          onPress={() => ask(person, true)}
                          testID={`non-member-pick-${person.id}`}
                          title={person.name}
                        />
                      ))
                    )}
                  </View>
                )}
                <View style={{ gap: tokens.space["2"] }}>
                  <Label>{COPY.entry.exceptions}</Label>
                  {view.exceptions.length === 0 ? (
                    <Text tone="text-2" variant="phone-body">
                      {COPY.entry.noExceptions}
                    </Text>
                  ) : null}
                  {view.exceptions.map((entry) => (
                    <Panel
                      key={entry.personId}
                      testID={`non-member-${entry.personId}`}
                    >
                      <Text variant="phone-body" weight={600}>
                        {entry.name}
                      </Text>
                      <Text tabular tone="text-2" variant="phone-meta">
                        {entry.detail}
                      </Text>
                      <ActionButton
                        icon="undo"
                        label={COPY.entry.takeBack}
                        onPress={() =>
                          ask({ id: entry.personId, name: entry.name }, false)
                        }
                        testID={`non-member-take-back-${entry.personId}`}
                      />
                    </Panel>
                  ))}
                </View>
              </>
            );
          }}
        </ReadStates>
      </EventSheet>
      {pending ? (
        <ConfirmSheet
          description={
            pending.allowed ? COPY.entry.text : COPY.entry.takeBackText
          }
          destructive={!pending.allowed}
          event="pro.live.event.non-member.failed"
          notReadyHint={COPY.entry.notReady}
          onClose={() => setPending(null)}
          onDone={() => {
            if (!refusable.succeeded()) return;
            const words = preview
              ? COPY.preview
              : pending.allowed
                ? `${pending.person.name} can enter this event without a membership.`
                : `${pending.person.name} is no longer let in without a membership.`;
            setNote(words);
            setQuery("");
            onChanged(words);
          }}
          perform={(idempotencyKey) =>
            refusable.attempt(async () => {
              if (preview || !client) {
                if (read.data)
                  read.set(
                    previewSetException(
                      read.data,
                      pending.person,
                      pending.allowed,
                      reason.trim(),
                      new Date().toISOString(),
                    ),
                  );
                return;
              }
              await client.operator.live.allowNonMemberEntry.mutate({
                sessionId,
                personId: pending.person.id,
                allowed: pending.allowed,
                reason: reason.trim(),
                confirmed: true,
                idempotencyKey,
              });
              read.reload();
            }, read.reload)
          }
          ready={reasonReady(reason)}
          rows={[{ label: "Person", value: pending.person.name }]}
          testID="event-non-member-confirm"
          tier={1}
          title={
            pending.allowed
              ? `Let ${pending.person.name} enter`
              : `Take back ${pending.person.name}'s entry`
          }
          verb={pending.allowed ? COPY.entry.verb : COPY.entry.takeBack}
          visible={visible}
        >
          <ReasonField
            onChange={setReason}
            suggestions={
              pending.allowed ? COPY.entry.reasons : COPY.entry.backReasons
            }
            value={reason}
          />
        </ConfirmSheet>
      ) : null}
    </>
  );
}
