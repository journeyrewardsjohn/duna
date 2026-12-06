/**
 * Prize awards (docs/product/duna-live.md, "Prize money"): each division's
 * prize table and pool, and, only when the server sent them, the fee totals
 * behind a percentage pool and what each team is owed. The club pays winners
 * itself: marking an award paid is a record and moves no money. Setting the
 * prize table and editing a split are HQ's.
 */
import { useEffect, useState } from "react";
import { View } from "react-native";
import { PlaceMedal, StatusChip, Text, useTheme } from "@duna/ui/native";
import { useProRuntime } from "../../../../runtime";
import { ConfirmSheet } from "../../session/ConfirmSheet";
import { ActionButton, Notice } from "../../session/parts";
import type { LiveDesk } from "../types";
import { COPY, prizeView, type AwardRow } from "./event-model";
import type { EventPhase, PrizesAnswer } from "./event-types";
import {
  previewMarkAward,
  previewPrizes,
  type PreviewEvent,
} from "./preview-event";
import {
  EventSheet,
  Label,
  Pair,
  Panel,
  ReadStates,
  WordsField,
  useRead,
  useRefusable,
} from "./sheet-parts";

export function PrizesSheet({
  desk,
  visible,
  onClose,
  onChanged,
  canMarkPaid,
  previewEvent,
  phase,
  previewMoney,
}: {
  readonly desk: LiveDesk;
  readonly visible: boolean;
  readonly onClose: () => void;
  readonly onChanged: (note: string) => void;
  readonly canMarkPaid: boolean;
  readonly previewEvent: PreviewEvent;
  readonly phase: EventPhase | undefined;
  /** Preview builds: the example viewer reads club money. */
  readonly previewMoney: boolean;
}) {
  const { client, mode } = useProRuntime();
  const { tokens } = useTheme();
  const preview = mode === "preview";
  const [marking, setMarking] = useState<AwardRow | null>(null);
  const [how, setHow] = useState("");
  const [note, setNote] = useState<string>();
  const refusable = useRefusable();
  useEffect(() => {
    if (!visible) return;
    setMarking(null);
    setHow("");
    setNote(undefined);
    refusable.clear();
    // Reset once each time the sheet opens.
  }, [visible]);
  const read = useRead<PrizesAnswer>(
    visible,
    desk.event.id,
    async () =>
      preview || !client
        ? previewPrizes(previewEvent, phase, previewMoney)
        : client.operator.live.prizes.query({ sessionId: desk.event.id }),
    "pro.live.event.prizes.load-failed",
  );
  const paying = marking?.action === "mark-paid";
  const howReady = how.trim().length > 0;
  return (
    <>
      <EventSheet
        onClose={onClose}
        testID="event-prizes-sheet"
        title={COPY.rows.prizes.title}
        visible={visible && !marking}
      >
        <ReadStates
          label="Loading prize money"
          preview={preview}
          read={read}
          what="this event's prize awards"
        >
          {(answer) => {
            const view = prizeView(answer, desk.event.timezone, canMarkPaid);
            return (
              <>
                <Notice
                  testID="prizes-club-pays"
                  text={view.payoutNote}
                  title={view.notice}
                  tone="info"
                />
                {note ? (
                  <Notice testID="prizes-note" title={note} tone="positive" />
                ) : null}
                {refusable.notice ? (
                  <Notice
                    testID="prizes-refused"
                    title={refusable.notice}
                    tone="warning"
                  />
                ) : null}
                {view.awardsNote ? (
                  <Text tone="text-2" variant="phone-body">
                    {view.awardsNote}
                  </Text>
                ) : null}
                {view.total ? (
                  <Pair figure label="Total prize pool" value={view.total} />
                ) : null}
                {view.divisions.map((division) => (
                  <View
                    key={division.id}
                    style={{ gap: tokens.space["3"] }}
                    testID={`prizes-division-${division.id}`}
                  >
                    <Text
                      accessibilityRole="header"
                      variant="phone-body"
                      weight={600}
                    >
                      {division.name}
                    </Text>
                    {division.refusal ? (
                      <Text tone="text-2" variant="phone-body">
                        {division.refusal}
                      </Text>
                    ) : (
                      <>
                        <Panel>
                          {division.pool ? (
                            <Pair
                              figure
                              label="Prize pool"
                              value={division.pool}
                            />
                          ) : null}
                          {division.poolNote ? (
                            <Text tabular tone="text-2" variant="phone-meta">
                              {division.poolNote}
                            </Text>
                          ) : null}
                          {division.table.map((row) => (
                            <Pair
                              figure
                              key={row.places}
                              label={row.places}
                              value={row.amount}
                            />
                          ))}
                        </Panel>
                        {division.fees ? (
                          <Panel testID={`prizes-fees-${division.id}`}>
                            <Label>{COPY.prizes.fees}</Label>
                            {division.fees.map((fee) => (
                              <Pair
                                figure
                                key={fee.label}
                                label={fee.label}
                                value={fee.value}
                              />
                            ))}
                          </Panel>
                        ) : null}
                        {division.awards.length ? (
                          <Label>{COPY.prizes.awards}</Label>
                        ) : null}
                        {division.awards.map((award) => (
                          <Panel key={award.id} testID={`award-${award.id}`}>
                            <View
                              style={{
                                flexDirection: "row",
                                alignItems: "center",
                                gap: tokens.space["3"],
                              }}
                            >
                              {/* Awards exist only on confirmed results. */}
                              <PlaceMedal
                                final
                                place={award.placeNumber}
                                size="sm"
                                testID={`award-place-${award.id}`}
                              />
                              <View style={{ flex: 1 }}>
                                <Pair
                                  figure
                                  label={`${award.place}: ${award.team}`}
                                  value={award.amount}
                                />
                              </View>
                            </View>
                            <View
                              style={{
                                flexDirection: "row",
                                flexWrap: "wrap",
                                gap: tokens.space["2"],
                              }}
                            >
                              <StatusChip
                                tone={
                                  award.status === "paid"
                                    ? "ok"
                                    : award.status === "owed"
                                      ? "warn"
                                      : "neutral"
                                }
                              >
                                {award.statusText}
                              </StatusChip>
                            </View>
                            {award.status === "void"
                              ? null
                              : award.split.map((part) => (
                                  <Text
                                    key={part}
                                    tabular
                                    tone="text-2"
                                    variant="phone-meta"
                                  >
                                    {part}
                                  </Text>
                                ))}
                            {award.paidLine ? (
                              <Text tabular tone="text-2" variant="phone-meta">
                                {award.paidLine}
                              </Text>
                            ) : null}
                            {award.flag ? (
                              <Notice title={award.flag} tone="warning" />
                            ) : null}
                            {award.action ? (
                              <ActionButton
                                kind={
                                  award.action === "mark-paid"
                                    ? "primary"
                                    : "secondary"
                                }
                                label={
                                  award.action === "mark-paid"
                                    ? COPY.prizes.markPaid
                                    : COPY.prizes.markNotPaid
                                }
                                onPress={() => {
                                  setHow("");
                                  setNote(undefined);
                                  refusable.clear();
                                  setMarking(award);
                                }}
                                testID={`award-${award.id}-${award.action}`}
                              />
                            ) : null}
                          </Panel>
                        ))}
                      </>
                    )}
                  </View>
                ))}
              </>
            );
          }}
        </ReadStates>
      </EventSheet>
      {marking ? (
        <ConfirmSheet
          description={paying ? COPY.prizes.paidText : COPY.prizes.notPaidText}
          event="pro.live.event.mark-award.failed"
          notReadyHint={paying ? COPY.prizes.howHint : undefined}
          onClose={() => setMarking(null)}
          onDone={() => {
            if (!refusable.succeeded()) return;
            const words = preview
              ? COPY.preview
              : paying
                ? `${marking.team}: award marked paid. No money moved.`
                : `${marking.team}: award is owed again.`;
            setNote(words);
            onChanged(words);
          }}
          perform={(idempotencyKey) =>
            refusable.attempt(async () => {
              if (preview || !client) {
                if (read.data)
                  read.set(
                    previewMarkAward(
                      read.data,
                      marking.id,
                      paying,
                      how.trim() || undefined,
                      new Date().toISOString(),
                    ),
                  );
                return;
              }
              await client.operator.live.markPrizeAward.mutate({
                awardId: marking.id,
                paid: paying,
                ...(paying ? { how: how.trim() } : {}),
                confirmed: true,
                idempotencyKey,
              });
              read.reload();
            }, read.reload)
          }
          ready={!paying || howReady}
          rows={[
            { label: "Team", value: marking.team },
            { label: "Place", value: marking.place },
            { label: "Award", value: marking.amount },
          ]}
          testID="event-award-confirm"
          tier={2}
          title={paying ? COPY.prizes.markPaid : COPY.prizes.markNotPaid}
          verb={paying ? COPY.prizes.markPaid : COPY.prizes.markNotPaid}
          visible={visible}
        >
          {paying ? (
            <WordsField
              label={COPY.prizes.how}
              onChange={setHow}
              placeholder={COPY.prizes.howPlaceholder}
              suggestions={COPY.prizes.hows}
              testID="award-how"
              value={how}
            />
          ) : null}
        </ConfirmSheet>
      ) : null}
    </>
  );
}
