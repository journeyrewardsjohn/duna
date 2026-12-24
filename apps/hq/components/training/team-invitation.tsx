"use client";

import { minuteOfDayFromTime, wallTimeToInstant } from "@duna/scheduling";
import {
  Button,
  DatePicker,
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  Field,
  Input,
  Switch,
} from "@duna/ui/tideline";
import { useState } from "react";
import {
  answerByProblem,
  answerCounts,
  type Draft,
  type DraftOp,
  invitationWords,
  zoneName,
} from "./teams-model";
import { wallParts } from "./tryout-model";

/**
 * How families answer (TEAMS-HQ): on their team as soon as the club
 * publishes, or asked to accept their place, with a last time to answer.
 * Once published it also counts the answers, and only the time can change.
 */
export function InvitationRow({
  draft,
  frozen,
  write,
}: {
  readonly draft: Draft;
  readonly frozen: boolean;
  readonly write: (op: DraftOp) => Promise<string>;
}) {
  const [open, setOpen] = useState(false);
  const published = draft.status === "published";
  const counts = answerCounts(draft);
  // A published list that never asked has nothing left to choose.
  if (published && !draft.asksToAccept) return null;
  return (
    <section aria-label="How families answer" className="tt-invite">
      <div className="tt-invite__words">
        <span className="tt-invite__title">
          {draft.asksToAccept
            ? "Families accept their place"
            : "Players are placed directly"}
        </span>
        <span className="tr-quiet tt-num-line">{invitationWords(draft)}</span>
        {published ? (
          <span className="tr-quiet tt-num-line" role="status">
            <span className="tr-num">{counts.accepted}</span> accepted ·{" "}
            <span className="tr-num">{counts.waiting}</span> waiting ·{" "}
            <span className="tr-num">{counts.declined}</span> declined
          </span>
        ) : null}
      </div>
      <Button
        disabled={frozen}
        onClick={() => setOpen(true)}
        size="sm"
        variant="secondary"
      >
        {published ? "Change the last day" : "Change"}
      </Button>
      <Dialog onOpenChange={setOpen} open={open}>
        {open ? (
          <DialogContent
            description={
              published
                ? "A later time opens answering again for families who have not answered. Nobody is notified."
                : "Choose before you publish. It can't be switched afterwards."
            }
            title={published ? "Last day to answer" : "How families answer"}
          >
            <InvitationFields
              draft={draft}
              onClose={() => setOpen(false)}
              write={write}
            />
          </DialogContent>
        ) : null}
      </Dialog>
    </section>
  );
}

function InvitationFields({
  draft,
  write,
  onClose,
}: {
  readonly draft: Draft;
  readonly write: (op: DraftOp) => Promise<string>;
  readonly onClose: () => void;
}) {
  const published = draft.status === "published";
  const saved = draft.answerBy
    ? wallParts(draft.answerBy, draft.timezone)
    : undefined;
  const [asks, setAsks] = useState(draft.asksToAccept);
  const [date, setDate] = useState<string | null>(saved?.date ?? null);
  const [time, setTime] = useState(saved?.time ?? "20:00");
  const [problem, setProblem] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    let answerBy: string | null = null;
    if (asks && date) {
      let instant: number | undefined;
      try {
        instant = wallTimeToInstant(
          date,
          minuteOfDayFromTime(time),
          draft.timezone,
        );
      } catch {
        instant = undefined;
      }
      const reason = answerByProblem(draft, instant, Date.now());
      if (reason) return setProblem(reason);
      answerBy = new Date(instant!).toISOString();
    }
    setProblem(undefined);
    setBusy(true);
    try {
      const result = await write({
        kind: "invitation",
        asksToAccept: asks,
        answerBy,
      });
      if (result === "saved") onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="tt-form tt-invitation"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {published ? null : (
        <Switch
          checked={asks}
          description="They open the result, then accept or decline. Declining asks why, and can offer a lower team that has room."
          label="Ask families to accept their place"
          onCheckedChange={setAsks}
        />
      )}
      {asks ? (
        <div className="tt-form__pair">
          <Field hint="Leave empty for no last day." label="Answer by" optional>
            <DatePicker onValueChange={setDate} value={date} />
          </Field>
          <Field hint={zoneName(draft.timezone)} label="Time">
            <Input
              disabled={!date}
              onChange={(event) => setTime(event.currentTarget.value)}
              type="time"
              value={time}
            />
          </Field>
        </div>
      ) : null}
      {problem ? (
        <p className="tt-problem" role="alert">
          {problem}
        </p>
      ) : null}
      <DialogActions>
        <DialogClose>Cancel</DialogClose>
        <Button loading={busy} type="submit" variant="primary">
          Save
        </Button>
      </DialogActions>
    </form>
  );
}
