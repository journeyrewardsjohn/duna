"use client";

/**
 * Answering a place on a team, at the end of the reveal: accept it, or say
 * why not. When the reason is cost or travel and the club named a lower team
 * that has room, that team is offered in the same step, and taking it
 * declines the first place at the same moment. An answer is final here; only
 * the club can change it.
 */
import { report } from "@duna/observability";
import {
  Button,
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  Field,
  Icon,
  RadioGroup,
  RadioOption,
  Skeleton,
  Textarea,
  useAction,
  useConfirm,
} from "@duna/ui/tideline";
import { type CSSProperties, useEffect, useState } from "react";
import { AppLink } from "@/components/app-shell/navigation";
import { unwrap } from "../action-result";
import {
  acceptInvitationAction,
  declineInvitationAction,
  stepDownAction,
} from "./actions";
import {
  answerByWords,
  DECLINE_REASONS,
  type DeclineReason,
  firstName,
  type Invitation,
  type MadeReveal,
  mayStepDown,
  offeringPrice,
  placesWords,
  type ResultCard,
  resultPath,
  type Reveal,
  type StepDownOffer,
  teamColour,
  teamPath,
} from "./teams-model";

export function InvitationAnswer({
  card,
  reveal,
  invitation,
  viewerIsJunior,
  onAnswered,
  className,
  style,
}: {
  readonly card: ResultCard;
  readonly reveal: MadeReveal;
  readonly invitation: Invitation;
  readonly viewerIsJunior: boolean;
  readonly onAnswered: (reveal: Reveal) => void;
  readonly className?: string;
  readonly style?: CSSProperties;
}) {
  const [declining, setDeclining] = useState(false);
  const confirm = useConfirm();
  const { team } = reveal;
  const name = firstName(reveal.person.displayName);
  const guardian = card.actingAsGuardian;
  const place = guardian ? `${name}’s place` : "your place";
  const zone = card.timezone ?? "UTC";
  const toTeam = teamPath(team.teamId, reveal.person.personId);
  const price = invitation.offering
    ? offeringPrice(invitation.offering)
    : undefined;

  const accept = () =>
    void confirm
      .run({
        tier: "confirm",
        title: `Accept ${place} on ${team.name}?`,
        description: `${team.organizationName} is told right away. After this, only the club can change the answer.`,
        ...(price
          ? { affected: `Joining costs extra. ${price}, paid separately.` }
          : {}),
        verb: `Accept ${place}`,
        cancelLabel: "Not yet",
        agentConfirm: `Accepts ${reveal.person.displayName}'s place on ${team.name}`,
        perform: async () =>
          unwrap(await acceptInvitationAction({ resultId: reveal.resultId })),
        success: guardian
          ? `${name} is on ${team.name}`
          : `You’re on ${team.name}`,
        report: (error) => report(error, { event: "web.teams.accept_failed" }),
      })
      .then((outcome) => {
        if (outcome.status === "done") onAnswered(outcome.result);
      });

  return (
    <>
      <div className={`tm-answer ${className ?? ""}`} style={style}>
        {invitation.answer === "accepted" ? (
          <>
            <p className="tm-answer__line" role="status">
              <Icon name="check" size="inline" />
              {guardian
                ? `You accepted ${name}’s place.`
                : "You accepted your place."}
            </p>
            <div className="tm-stage__actions">
              {invitation.offering ? (
                <Button
                  href={invitation.offering.href}
                  size="lg"
                  variant="light"
                >
                  {price ? "See dues and pay" : "See how to join"}
                </Button>
              ) : null}
              <Button
                href={toTeam}
                size="lg"
                variant={invitation.offering ? "ghost" : "light"}
              >
                Meet your team
              </Button>
            </div>
            {invitation.offering ? (
              <p className="tm-stage__line td-num">
                {[invitation.offering.title, price].filter(Boolean).join(" · ")}
              </p>
            ) : null}
          </>
        ) : invitation.answer === "declined" ? (
          invitation.steppedTo ? (
            <>
              <p className="tm-answer__line" role="status">
                <Icon name="check" size="inline" />
                {`${guardian ? `${name} is` : "You’re"} on ${invitation.steppedTo.name} instead.`}
              </p>
              <div className="tm-stage__actions">
                <Button
                  href={
                    invitation.steppedTo.resultId
                      ? resultPath(invitation.steppedTo.resultId)
                      : teamPath(
                          invitation.steppedTo.teamId,
                          reveal.person.personId,
                        )
                  }
                  size="lg"
                  variant="light"
                >
                  {`Meet ${invitation.steppedTo.name}`}
                </Button>
              </div>
            </>
          ) : (
            <p className="tm-answer__line" role="status">
              The club knows. If things change, message them about a place.
            </p>
          )
        ) : (
          <>
            {invitation.closed ? (
              <p className="tm-answer__line">
                {`The time to answer has passed. Ask ${team.organizationName} about ${place}.`}
              </p>
            ) : viewerIsJunior ? (
              <p className="tm-answer__line">
                Your parent or guardian answers this for you.
                {invitation.answerBy
                  ? ` ${answerByWords(invitation.answerBy, zone)}`
                  : ""}
              </p>
            ) : (
              <>
                {invitation.answerBy ? (
                  <p className="tm-answer__line td-num">
                    <Icon name="clock" size="inline" />
                    {answerByWords(invitation.answerBy, zone)}
                  </p>
                ) : null}
                <div className="tm-stage__actions">
                  <Button onClick={accept} size="lg" variant="light">
                    {`Accept ${place}`}
                  </Button>
                  <Button
                    onClick={() => setDeclining(true)}
                    size="lg"
                    variant="ghost"
                  >
                    {guardian ? `${name} can’t join` : "I can’t join"}
                  </Button>
                </div>
              </>
            )}
            <AppLink className="tm-answer__link" href={toTeam}>
              Meet your team
            </AppLink>
          </>
        )}
      </div>
      {/* Outside the answer: a box still rising would carry a fixed dialog along. */}
      <DeclineDialog
        guardian={guardian}
        name={name}
        onAnswered={(next) => {
          setDeclining(false);
          onAnswered(next);
        }}
        onClose={() => setDeclining(false)}
        open={declining}
        reveal={reveal}
      />
      {confirm.dialog}
    </>
  );
}

type Offer =
  | { readonly state: "none" }
  | { readonly state: "reading" }
  | { readonly state: "ready"; readonly offer?: StepDownOffer };

function DeclineDialog({
  open,
  reveal,
  name,
  guardian,
  onClose,
  onAnswered,
}: {
  readonly open: boolean;
  readonly reveal: MadeReveal;
  readonly name: string;
  readonly guardian: boolean;
  readonly onClose: () => void;
  readonly onAnswered: (reveal: Reveal) => void;
}) {
  return (
    <Dialog
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      open={open}
    >
      {open ? (
        <DialogContent
          description={`Tell ${reveal.team.organizationName} why. Only the club’s staff see it.`}
          title={
            guardian
              ? `${name} can’t join ${reveal.team.name}?`
              : `Can’t join ${reveal.team.name}?`
          }
        >
          <DeclineFields
            guardian={guardian}
            name={name}
            onAnswered={onAnswered}
            reveal={reveal}
          />
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

function DeclineFields({
  reveal,
  name,
  guardian,
  onAnswered,
}: {
  readonly reveal: MadeReveal;
  readonly name: string;
  readonly guardian: boolean;
  readonly onAnswered: (reveal: Reveal) => void;
}) {
  const [reason, setReason] = useState<DeclineReason | undefined>();
  const [note, setNote] = useState("");
  const [offer, setOffer] = useState<Offer>({ state: "none" });
  const [problem, setProblem] = useState<string | undefined>();
  const { resultId, team } = reveal;

  // Cost or travel: ask whether the club has another team with room.
  useEffect(() => {
    if (!reason || !mayStepDown(reason)) {
      setOffer({ state: "none" });
      return;
    }
    let live = true;
    setOffer({ state: "reading" });
    void stepDownAction({ resultId, reason })
      .then((answer) => {
        if (!live) return;
        setOffer(
          answer.ok && answer.value.offer
            ? { state: "ready", offer: answer.value.offer }
            : { state: "ready" },
        );
      })
      .catch(() => {
        // No offer is the honest answer when it can't be read.
        if (live) setOffer({ state: "ready" });
      });
    return () => {
      live = false;
    };
  }, [reason, resultId]);

  const decline = useAction<[string | undefined], Reveal>(
    async (_context, takeTeamId) => {
      if (!reason) throw new Error("Choose a reason.");
      return unwrap(
        await declineInvitationAction({
          resultId,
          reason,
          ...(note.trim() ? { note: note.trim() } : {}),
          ...(takeTeamId ? { takeTeamId } : {}),
        }),
      );
    },
    {
      messages: {
        success: (_reveal, takeTeamId) =>
          takeTeamId
            ? "The place is yours"
            : "The club knows. Thank you for telling them",
        error: (error) =>
          error instanceof Error ? error.message : "That didn’t go through.",
      },
      onSuccess: onAnswered,
      report: (error) => report(error, { event: "web.teams.decline_failed" }),
    },
  );
  const other = offer.state === "ready" ? offer.offer : undefined;
  const submit = (takeTeamId?: string) => {
    if (!reason) return setProblem("Choose a reason to continue.");
    setProblem(undefined);
    void decline.run(takeTeamId);
  };

  return (
    <div className="tm-decline">
      <Field error={problem} label="What’s the main reason?">
        <RadioGroup
          required
          onValueChange={(value) => {
            setReason(value as DeclineReason);
            setProblem(undefined);
          }}
          value={reason ?? ""}
        >
          {DECLINE_REASONS.map((item) => (
            <RadioOption
              key={item.value}
              label={item.label}
              value={item.value}
            />
          ))}
        </RadioGroup>
      </Field>
      {offer.state === "reading" ? (
        <div aria-busy="true" className="tm-offer" role="status">
          <Skeleton
            kind="lines"
            label="Looking for another team with room"
            lines={3}
          />
        </div>
      ) : null}
      {other ? (
        <OfferCard name={guardian ? name : "you"} offer={other} />
      ) : null}
      <Field label="Anything to add?" optional>
        <Textarea
          maxLength={1000}
          onChange={(event) => setNote(event.currentTarget.value)}
          rows={2}
          value={note}
        />
      </Field>
      <DialogActions>
        <DialogClose>Keep the place for now</DialogClose>
        <Button
          data-agent-confirm={`Declines ${reveal.person.displayName}'s place on ${team.name}`}
          disabled={offer.state === "reading" || decline.pending}
          onClick={() => submit()}
          variant={other ? "ghost" : "primary"}
        >
          {other ? "Decline both" : `Decline ${team.name}`}
        </Button>
        {other ? (
          <Button
            data-agent-confirm={`Declines ${reveal.person.displayName}'s place on ${team.name} and takes a place on ${other.team.name}`}
            loading={decline.pending}
            onClick={() => submit(other.team.teamId)}
            variant="primary"
          >
            {`Join ${other.team.name} instead`}
          </Button>
        ) : null}
      </DialogActions>
    </div>
  );
}

function OfferCard({
  offer,
  name,
}: {
  readonly offer: StepDownOffer;
  readonly name: string;
}) {
  const { team, placesLeft, offering } = offer;
  const price = offering ? offeringPrice(offering) : undefined;
  return (
    <section
      aria-label={`${team.name}, another team with room`}
      aria-live="polite"
      className="tm-offer"
      style={{ "--tm-team": teamColour(team.colourKey).token } as CSSProperties}
    >
      <p className="tm-offer__lead">
        {`${team.organizationName} has a place for ${name} on another team.`}
      </p>
      <h3 className="tm-offer__team">
        <span aria-hidden="true" className="tm-offer__swatch" />
        {team.name}
      </h3>
      <ul className="tm-offer__facts td-num">
        <li>{team.programTitle}</li>
        {team.headCoach ? (
          <li>{`Head coach ${team.headCoach.displayName}`}</li>
        ) : null}
        {price ? <li>{price}</li> : null}
        {placesLeft ? <li>{placesWords(placesLeft)}</li> : null}
      </ul>
    </section>
  );
}
