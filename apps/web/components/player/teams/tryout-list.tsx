"use client";

/**
 * The tryouts open to the person (and to a junior they act for), each with
 * its day, time, place and note, and one row per person: Sign up, Withdraw,
 * or why neither is possible. Sign up is reversible and happens at once;
 * Withdraw asks first (once sign-up closes there is no way back in).
 */
import { report } from "@duna/observability";
import {
  Button,
  Card,
  Chip,
  Icon,
  riseClassName,
  rallyStyle,
  useAction,
  useConfirm,
} from "@duna/ui/tideline";
import { useState } from "react";
import { unwrap } from "../action-result";
import { signUpAction, withdrawAction } from "./actions";
import {
  dayLabel,
  firstName,
  money,
  type OpenTryout,
  peopleFor,
  placeLine,
  registerPath,
  registrationStep,
  registrationStepWords,
  termsLine,
  timeRange,
  type TryoutPerson,
  tryoutState,
  tryoutStateWords,
} from "./teams-model";

export function TryoutList({
  tryouts,
  actingForPersonId,
}: {
  readonly tryouts: readonly OpenTryout[];
  readonly actingForPersonId: string | null;
}) {
  const confirm = useConfirm();
  return (
    <>
      <ul className="tm-list" aria-label="Tryouts">
        {tryouts.map((tryout, index) => (
          <li
            className={riseClassName()}
            key={tryout.id}
            style={rallyStyle(index)}
          >
            <TryoutCard
              actingForPersonId={actingForPersonId}
              confirm={confirm}
              tryout={tryout}
            />
          </li>
        ))}
      </ul>
      {confirm.dialog}
    </>
  );
}

function TryoutCard({
  tryout: initial,
  actingForPersonId,
  confirm,
}: {
  readonly tryout: OpenTryout;
  readonly actingForPersonId: string | null;
  readonly confirm: ReturnType<typeof useConfirm>;
}) {
  const [tryout, setTryout] = useState(initial);
  const place = placeLine(tryout);
  const people = peopleFor(tryout, actingForPersonId);
  const headingId = `tm-tryout-${tryout.id}`;
  return (
    <Card className="tm-tryout">
      <article aria-labelledby={headingId} className="tm-tryout__body">
        <header className="tm-tryout__head">
          <h3 className="td-title tm-tryout__title" id={headingId}>
            {tryout.title}
          </h3>
          <p className="td-meta">
            {tryout.programTitle} · {tryout.organizationName}
          </p>
        </header>
        <dl className="tm-facts">
          <div className="tm-fact">
            <dt>
              <Icon name="schedule" size="inline" />
              <span className="td-sr">When</span>
            </dt>
            <dd className="td-num">
              {dayLabel(tryout.startsAt, tryout.timezone)} ·{" "}
              {timeRange(tryout.startsAt, tryout.endsAt, tryout.timezone)}
            </dd>
          </div>
          {place ? (
            <div className="tm-fact">
              <dt>
                <Icon name="pin" size="inline" />
                <span className="td-sr">Where</span>
              </dt>
              <dd>{place}</dd>
            </div>
          ) : null}
          {termsLine(tryout) ? (
            <div className="tm-fact">
              <dt>
                <Icon name="info" size="inline" />
                <span className="td-sr">To register</span>
              </dt>
              <dd className="td-num">{termsLine(tryout)}</dd>
            </div>
          ) : null}
        </dl>
        {tryout.note ? <p className="tm-note">{tryout.note}</p> : null}
        {people.length ? (
          <ul
            className="tm-people"
            aria-label={`Who is going to ${tryout.title}`}
          >
            {people.map((person) => (
              <PersonRow
                confirm={confirm}
                key={person.personId}
                onChange={setTryout}
                person={person}
                tryout={tryout}
              />
            ))}
          </ul>
        ) : (
          <p className="td-meta">
            This tryout is not open to the account you are showing.
          </p>
        )}
      </article>
    </Card>
  );
}

function PersonRow({
  tryout,
  person,
  onChange,
  confirm,
}: {
  readonly tryout: OpenTryout;
  readonly person: TryoutPerson;
  readonly onChange: (tryout: OpenTryout) => void;
  readonly confirm: ReturnType<typeof useConfirm>;
}) {
  const state = tryoutState(tryout, person);
  const name = person.self ? "you" : firstName(person.displayName);
  const signUp = useAction(
    async () =>
      unwrap(
        await signUpAction({ tryoutId: tryout.id, personId: person.personId }),
      ),
    {
      messages: {
        success: person.self
          ? `You’re signed up for ${tryout.title}`
          : `${firstName(person.displayName)} is signed up for ${tryout.title}`,
        error: (error) =>
          error instanceof Error ? error.message : "Sign-up didn’t go through.",
      },
      onSuccess: onChange,
      report: (error) => report(error, { event: "web.teams.sign_up_failed" }),
    },
  );

  const withdraw = () => {
    void confirm
      .run({
        tier: "confirm",
        destructive: true,
        title: person.self
          ? `Withdraw from ${tryout.title}?`
          : `Withdraw ${firstName(person.displayName)} from ${tryout.title}?`,
        description: tryout.signupOpen
          ? "The club takes the name off the list. You can sign up again while sign-up is open."
          : "Sign-up is closed, so there is no way back on the list after this.",
        ...(tryout.feeMinor > 0
          ? {
              affected: `The ${money(tryout.feeMinor, tryout.currency)} fee isn’t refunded automatically. Ask ${tryout.organizationName} about it.`,
            }
          : {}),
        verb: person.self
          ? "Withdraw"
          : `Withdraw ${firstName(person.displayName)}`,
        cancelLabel: "Stay signed up",
        agentConfirm: `Withdraws ${person.displayName} from ${tryout.title}`,
        perform: async () =>
          unwrap(
            await withdrawAction({
              tryoutId: tryout.id,
              personId: person.personId,
            }),
          ),
        success: person.self
          ? `You withdrew from ${tryout.title}`
          : `${firstName(person.displayName)} withdrew from ${tryout.title}`,
        report: (error) =>
          report(error, { event: "web.teams.withdraw_failed" }),
      })
      .then((outcome) => {
        if (outcome.status === "done") onChange(outcome.result);
      });
  };

  const signedUp = state === "signed-up" || state === "closed-signed-up";
  // A fee, a waiver or a choice of program takes the registration page.
  if (tryout.needsRegistration && !signedUp) {
    const step = registrationStep(tryout, person);
    return (
      <li className="tm-person" data-state={step}>
        <div className="tm-person__who">
          <span className="tm-person__name">
            {person.self ? "You" : person.displayName}
          </span>
          <Chip kind="status" tone={step === "paying" ? "warning" : "neutral"}>
            {registrationStepWords(step, person)}
          </Chip>
        </div>
        <div className="tm-person__actions">
          {step === "ready" || step === "birth-date" || step === "paying" ? (
            <Button
              href={registerPath(tryout, person.personId)}
              size="sm"
              variant="secondary"
            >
              {step === "paying"
                ? "Finish paying"
                : person.self
                  ? "Register"
                  : `Register ${name}`}
            </Button>
          ) : (
            <span className="td-meta">
              {step === "full" || step === "closed"
                ? "Ask the club if a place opens."
                : "Look for another date."}
            </span>
          )}
        </div>
      </li>
    );
  }
  return (
    <li className="tm-person" data-state={state}>
      <div className="tm-person__who">
        <span className="tm-person__name">
          {person.self ? "You" : person.displayName}
        </span>
        <Chip kind="status" tone={signedUp ? "positive" : "neutral"}>
          {signedUp ? <Icon name="check" size="chip" /> : null}
          {tryoutStateWords(state, person)}
        </Chip>
      </div>
      <div className="tm-person__actions">
        {signedUp ? (
          <Button onClick={withdraw} size="sm" variant="ghost">
            {person.self ? "Withdraw" : `Withdraw ${name}`}
          </Button>
        ) : state === "open" ? (
          <Button {...signUp.buttonProps} size="sm" variant="secondary">
            {person.self ? "Sign up" : `Sign up ${name}`}
          </Button>
        ) : (
          <span className="td-meta">Ask the club if a place opens.</span>
        )}
      </div>
    </li>
  );
}
