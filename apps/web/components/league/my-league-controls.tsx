"use client";

import type { LeagueFixture } from "@duna/api";
import { Button, Field, Input, Notice, Select } from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  confirmResultAction,
  disputeResultAction,
  payRegistrationAction,
  reportResultAction,
  requestSubAction,
} from "@/app/(next)/(app)/app/leagues/actions";
import { parseSets, scoreLine } from "./league-words";

function useRun() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{
    tone: "positive" | "danger";
    text: string;
  }>();
  const run = async (
    perform: () => Promise<{ ok: true } | { ok: false; message: string }>,
    success: string,
  ) => {
    setBusy(true);
    setMessage(undefined);
    const result = await perform();
    setBusy(false);
    if (result.ok) {
      setMessage({ tone: "positive", text: success });
      router.refresh();
    } else {
      setMessage({ tone: "danger", text: result.message });
    }
    return result.ok;
  };
  const notice = message ? (
    <Notice
      role={message.tone === "danger" ? "alert" : "status"}
      tone={message.tone}
    >
      {message.text}
    </Notice>
  ) : null;
  return { busy, run, notice };
}

/**
 * This week's result, from my team's side: report the score, or confirm or
 * dispute the other team's report. The club settles a dispute.
 */
export function ResultControls({
  seasonId,
  fixture,
  myTeamId,
}: {
  readonly seasonId: string;
  readonly fixture: LeagueFixture;
  readonly myTeamId: string;
}) {
  const { busy, run, notice } = useRun();
  const [text, setText] = useState("");
  const [reason, setReason] = useState("");
  const sets = parseSets(text);
  const opponent =
    fixture.teamAId === myTeamId ? fixture.teamBName : fixture.teamAName;
  if (!fixture.teamAId || !fixture.teamBId) return null;
  if (fixture.status === "scheduled") {
    return (
      <form
        className="lgw-stack"
        onSubmit={async (event) => {
          event.preventDefault();
          if (!sets) return;
          if (
            await run(
              () => reportResultAction(seasonId, fixture.id, sets),
              "Result sent: the other team confirms it.",
            )
          ) {
            setText("");
          }
        }}
      >
        <Field
          hint="Your score first, set by set: 21-15, 18-21, 15-12"
          label={`Your score against ${opponent ?? "them"}`}
        >
          <Input
            inputMode="text"
            onChange={(event) => setText(event.currentTarget.value)}
            value={text}
          />
        </Field>
        {notice}
        <Button disabled={!sets} loading={busy} type="submit" variant="primary">
          Send result
        </Button>
      </form>
    );
  }
  if (fixture.status === "reported" && fixture.reportedByTeamId !== myTeamId) {
    const ours = fixture.teamAId === myTeamId;
    const shown = ours
      ? scoreLine(fixture)
      : fixture.sets.map((set) => `${set.b}–${set.a}`).join(", ");
    return (
      <div className="lgw-stack">
        <p className="lgw-lead">{`${opponent ?? "The other team"} reported: ${shown} (your score first).`}</p>
        <Button
          loading={busy}
          onClick={() =>
            run(
              () => confirmResultAction(seasonId, fixture.id),
              "Result confirmed",
            )
          }
          variant="primary"
        >
          Confirm result
        </Button>
        <Field label="Not right? Say what happened">
          <Input
            onChange={(event) => setReason(event.currentTarget.value)}
            value={reason}
          />
        </Field>
        <Button
          disabled={reason.trim().length < 5}
          loading={busy}
          onClick={() =>
            run(
              () => disputeResultAction(seasonId, fixture.id, reason.trim()),
              "Dispute sent to the club",
            )
          }
        >
          Dispute result
        </Button>
        {notice}
      </div>
    );
  }
  if (fixture.status === "reported") {
    return (
      <p className="lgw-quiet">
        Sent. Waiting for the other team to confirm (it is accepted after 30
        minutes).
      </p>
    );
  }
  if (fixture.status === "disputed") {
    return (
      <p className="lgw-quiet">Disputed: the club will settle the score.</p>
    );
  }
  return null;
}

/** Ask someone from the season's sub list to fill in for a week. */
export function SubRequest({
  seasonId,
  teamId,
  weeks,
  pool,
}: {
  readonly seasonId: string;
  readonly teamId: string;
  readonly weeks: readonly { readonly id: string; readonly label: string }[];
  readonly pool: readonly {
    readonly personId: string;
    readonly displayName: string;
  }[];
}) {
  const { busy, run, notice } = useRun();
  const [weekId, setWeekId] = useState(weeks[0]?.id ?? "");
  const [personId, setPersonId] = useState(pool[0]?.personId ?? "");
  if (weeks.length === 0) return null;
  if (pool.length === 0) {
    return <p className="lgw-quiet">Nobody is on the sub list yet.</p>;
  }
  return (
    <div className="lgw-stack">
      <Field label="Week">
        <Select
          onValueChange={(value) => setWeekId(value ?? weekId)}
          options={weeks.map((week) => ({ value: week.id, label: week.label }))}
          value={weekId}
        />
      </Field>
      <Field label="Sub">
        <Select
          onValueChange={(value) => setPersonId(value ?? personId)}
          options={pool.map((entry) => ({
            value: entry.personId,
            label: entry.displayName,
          }))}
          value={personId}
        />
      </Field>
      {notice}
      <Button
        disabled={!weekId || !personId}
        loading={busy}
        onClick={() =>
          run(
            () =>
              requestSubAction({
                seasonId,
                weekId,
                teamId,
                subPersonId: personId,
              }),
            "Sub asked for",
          )
        }
      >
        Ask for a sub
      </Button>
    </div>
  );
}

/** A place waiting on payment (for example, moved off the waitlist). */
export function PayButton({
  seasonId,
  registrationId,
}: {
  readonly seasonId: string;
  readonly registrationId: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [key] = useState(() => crypto.randomUUID());
  return (
    <div className="lgw-stack">
      {error ? (
        <Notice role="alert" tone="danger">
          {error}
        </Notice>
      ) : null}
      <Button
        loading={busy}
        onClick={async () => {
          setBusy(true);
          const result = await payRegistrationAction(
            seasonId,
            registrationId,
            key,
          );
          if (!result.ok) {
            setBusy(false);
            setError(result.message);
            return;
          }
          if (result.data?.checkoutUrl)
            window.location.assign(result.data.checkoutUrl);
          else router.refresh();
        }}
        variant="primary"
      >
        Pay to confirm your place
      </Button>
    </div>
  );
}
