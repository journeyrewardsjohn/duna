/**
 * The correction log (`operator.live.corrections`): every corrected result
 * with its before and after, the reason, the choices made, the teams
 * affected, who and when. Staff only: the reasons are never public.
 */
import { EmptyState, Text } from "@duna/ui/native";
import { useProRuntime } from "../../../../runtime";
import type { LiveDesk } from "../types";
import { COPY, correctionLogRows } from "./event-model";
import type { CorrectionLog } from "./event-types";
import { previewCorrections, type PreviewEvent } from "./preview-event";
import { EventSheet, Panel, ReadStates, useRead } from "./sheet-parts";

export function CorrectionsSheet({
  desk,
  visible,
  onClose,
  previewEvent,
}: {
  readonly desk: LiveDesk;
  readonly visible: boolean;
  readonly onClose: () => void;
  readonly previewEvent: PreviewEvent;
}) {
  const { client, mode } = useProRuntime();
  const preview = mode === "preview";
  const log = useRead<CorrectionLog>(
    visible,
    desk.event.id,
    async () =>
      preview || !client
        ? previewCorrections(previewEvent)
        : client.operator.live.corrections.query({ sessionId: desk.event.id }),
    "pro.live.event.corrections.load-failed",
  );
  return (
    <EventSheet
      onClose={onClose}
      testID="event-corrections-sheet"
      title={COPY.rows.corrections.title}
      visible={visible}
    >
      <ReadStates
        label="Loading the corrections"
        preview={preview}
        read={log}
        what="this event's corrections"
      >
        {(answer) => {
          const rows = correctionLogRows(answer, desk.event.timezone);
          if (rows.length === 0)
            return (
              <EmptyState
                compact
                text={COPY.corrections.emptyText}
                title={COPY.corrections.empty}
              />
            );
          return rows.map((row) => (
            <Panel key={row.id} testID={`correction-${row.id}`}>
              <Text variant="phone-body" weight={600}>
                {row.title}
              </Text>
              <Text family="mono" tabular variant="phone-body">
                {row.change}
              </Text>
              <Text variant="phone-body">{`Reason: ${row.reason}`}</Text>
              <Text tone="text-2" variant="phone-meta">
                {`${row.details.join(". ")}.`}
              </Text>
              <Text tone="text-2" variant="phone-meta">
                {row.by}
              </Text>
            </Panel>
          ));
        }}
      </ReadStates>
    </EventSheet>
  );
}
