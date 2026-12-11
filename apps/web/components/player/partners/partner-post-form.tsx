"use client";

/**
 * Posting on the partner board for one division: the Duna Rating range you
 * want in a partner (optional, on top of the division's own rules) and a
 * short note. Registered players post for their team; anyone else posts as
 * a free agent. Saving replaces your earlier post for the same division.
 * A verified guardian posts for their junior (`forPersonId`): the junior is
 * shown by first name and last initial, without a photo, and an adult who
 * wants to partner them must ask the guardian first.
 */
import { report } from "@duna/observability";
import {
  Button,
  Card,
  Field,
  Input,
  Notice,
  Rise,
  Textarea,
  useConfirm,
} from "@duna/ui/tideline";
import { useState } from "react";
import { postForPartnerAction } from "@/app/(next)/(app)/app/partners/actions";
import { unwrap } from "../action-result";
import { OfflineNotice } from "../states";
import { rangeLabel } from "./partner-board";

const parseRating = (value: string): number | undefined => {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? Math.round(parsed * 10) / 10 : undefined;
};

export function PartnerPostForm({
  divisionId,
  divisionName,
  eventTitle,
  eventSlug,
  rules,
  forPersonId,
  forName,
}: {
  readonly forPersonId?: string;
  readonly forName?: string;
  readonly divisionId: string;
  readonly divisionName: string;
  readonly eventTitle: string;
  readonly eventSlug: string;
  readonly rules?: string;
}) {
  const confirm = useConfirm();
  const [minimum, setMinimum] = useState("");
  const [maximum, setMaximum] = useState("");
  const [note, setNote] = useState("");
  const [posted, setPosted] = useState<"team" | "player">();
  const ratingMinimum = parseRating(minimum);
  const ratingMaximum = parseRating(maximum);
  const rangeInvalid =
    (minimum.trim() !== "" && ratingMinimum === undefined) ||
    (maximum.trim() !== "" && ratingMaximum === undefined) ||
    (ratingMinimum !== undefined &&
      ratingMaximum !== undefined &&
      ratingMinimum > ratingMaximum);

  const post = () =>
    void confirm
      .run({
        tier: "confirm",
        title: "Post on the partner board?",
        description: forName
          ? `Players across Duna see ${forName} by first name and last initial (no photo), their Duna Rating, ${divisionName} at ${eventTitle}, the range you want (${rangeLabel(ratingMinimum, ratingMaximum)})${note.trim() ? " and your note" : ""}. Other juniors can team up directly; an adult must ask you first. The post ends when ${forName} has a partner or registration closes.`
          : `Players across Duna see your name, your Duna Rating, ${divisionName} at ${eventTitle}, the range you want (${rangeLabel(ratingMinimum, ratingMaximum)})${note.trim() ? " and your note" : ""}. The post ends when you find a partner or registration closes. Players outside your range can ask, and you decide.`,
        verb: "Post it",
        cancelLabel: "Keep editing",
        agentConfirm: `Posts on the partner board for ${divisionName}`,
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await postForPartnerAction({
              divisionId,
              ...(forPersonId ? { subjectPersonId: forPersonId } : {}),
              ...(ratingMinimum !== undefined ? { ratingMinimum } : {}),
              ...(ratingMaximum !== undefined ? { ratingMaximum } : {}),
              ...(note.trim() ? { note: note.trim() } : {}),
              idempotencyKey,
            }),
          ),
        success: forName
          ? `${forName} is on the partner board`
          : "You’re on the partner board",
        report: (error) =>
          report(error, { event: "web.partner_board.post_failed" }),
      })
      .then((outcome) => {
        if (outcome.status === "done") setPosted(outcome.result.kind);
      });

  if (posted) {
    return (
      <Rise>
        <Notice
          title={
            forName
              ? `${forName} is on the partner board`
              : "You’re on the partner board"
          }
          tone="positive"
        >
          {forName
            ? "Another junior who fits can team up straight away. If an adult asks, you approve or decline them on the partner board, and we tell you either way."
            : posted === "team"
              ? "A player who fits can take the open place on your team straight away. We’ll tell you when they do. Your team stays pending until every spot is paid."
              : "A player who fits can register with you as their teammate. You’ll get the team link to accept."}
          <div className="pp-row-actions">
            <Button
              href={`/app/partners?event=${encodeURIComponent(eventSlug)}${forPersonId ? `&for=${forPersonId}` : ""}`}
              size="sm"
              variant="primary"
            >
              See who else is looking
            </Button>
            <Button href={`/events/${eventSlug}`} size="sm" variant="secondary">
              View the event
            </Button>
          </div>
        </Notice>
      </Rise>
    );
  }

  return (
    <div className="pp-form">
      <OfflineNotice />
      <Card className="pp-plan">
        <p className="pp-plan__title">{divisionName}</p>
        <p className="pp-plan__when">{eventTitle}</p>
        {rules ? <p className="pp-plan__where">{rules}</p> : null}
        <p className="td-meta">
          {forName
            ? `Posting for ${forName}, as their parent or guardian. The post stays up until ${forName} has a partner or registration closes.`
            : "Your post stays up until you find a partner or registration closes."}
        </p>
      </Card>
      <section aria-labelledby="pp-range" className="pp-step">
        <h2 className="pp-h2" id="pp-range">
          Who you want to play with
        </h2>
        <p className="td-meta">
          The division’s age and gender rules always apply. Add a Duna Rating
          range if you want one; leave it empty for anyone who fits the
          division. Players outside the range can ask, and you decide.
        </p>
        <div className="pp-fieldrow">
          <Field
            error={
              rangeInvalid
                ? "Enter a range from low to high, 0 to 10."
                : undefined
            }
            label="Lowest Duna Rating"
            optional
          >
            <Input
              inputMode="decimal"
              onValueChange={(value) => setMinimum(String(value ?? ""))}
              placeholder="e.g. 3.0"
              value={minimum}
            />
          </Field>
          <Field label="Highest Duna Rating" optional>
            <Input
              inputMode="decimal"
              onValueChange={(value) => setMaximum(String(value ?? ""))}
              placeholder="e.g. 4.0"
              value={maximum}
            />
          </Field>
        </div>
        <Field
          hint="Up to 140 characters, such as the side you play."
          label="A note for your partner"
          optional
        >
          <Textarea
            maxLength={140}
            onChange={(event) => setNote(event.target.value)}
            rows={3}
            value={note}
          />
        </Field>
      </section>
      <div className="pp-submit">
        <Button
          disabled={rangeInvalid}
          onClick={post}
          size="lg"
          variant="primary"
        >
          Post on the partner board
        </Button>
      </div>
      {confirm.dialog}
    </div>
  );
}
