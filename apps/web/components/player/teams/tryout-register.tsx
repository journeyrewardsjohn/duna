"use client";

/**
 * Registering for a tryout that asks for more than a name: who is trying out
 * (their birth date says whether this date is for them), the program they
 * hope for, the club's waiver, and the fee. One page of numbered steps, so a
 * family sees everything it takes before starting. Duna checks it all again
 * when the button is pressed; a fee is paid on the payment page, which comes
 * back here (`?payment=done` or `stopped`).
 */
import type { WaiverRequirement } from "@duna/api";
import { report } from "@duna/observability";
import {
  Button,
  Card,
  Field,
  Icon,
  Notice,
  OutcomeMoment,
  RadioGroup,
  RadioOption,
  Skeleton,
  useAction,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { AppLink } from "@/components/app-shell/navigation";
import { WaiverSignaturePanel } from "@/components/waiver/waiver-signature-panel";
import { unwrap } from "../action-result";
import { registerAction, tryoutWaiverAction } from "./actions";
import {
  bornLine,
  dayLabel,
  firstName,
  heldUntilWords,
  money,
  type OpenTryout,
  peopleFor,
  placeLine,
  placesWords,
  registrationStep,
  registrationStepWords,
  TEAMS_PATH,
  timeRange,
  type TryoutPerson,
} from "./teams-model";

/** Looks for the payment again while the bank's answer is on its way. */
const PAYMENT_CHECKS_MS = [2_000, 4_000, 8_000, 15_000];

type Waiver =
  | { readonly state: "reading" }
  | { readonly state: "failed"; readonly message: string }
  | {
      readonly state: "ready";
      readonly requirements: readonly WaiverRequirement[];
      /** Somebody else still has to sign, after this person did. */
      readonly waiting?: boolean;
    };

export function TryoutRegister({
  tryout,
  actingForPersonId,
  initialPersonId,
  viewerIsJunior,
  payment,
}: {
  readonly tryout: OpenTryout;
  readonly actingForPersonId: string | null;
  readonly initialPersonId?: string;
  readonly viewerIsJunior: boolean;
  readonly payment?: "done" | "stopped";
}) {
  const router = useRouter();
  const people = peopleFor(tryout, actingForPersonId);
  const canStart = (person: TryoutPerson) =>
    ["ready", "paying"].includes(registrationStep(tryout, person));
  const [personId, setPersonId] = useState<string | undefined>(
    () =>
      people.find((person) => person.personId === initialPersonId)?.personId ??
      (people.length === 1 ? people[0]?.personId : undefined),
  );
  const person = people.find((item) => item.personId === personId);
  const step = person ? registrationStep(tryout, person) : undefined;
  const [interestId, setInterestId] = useState<string | undefined>(
    () =>
      person?.registration?.interestProgramId ??
      (tryout.programs.length === 1
        ? tryout.programs[0]?.programId
        : undefined),
  );
  const [confirmed, setConfirmed] = useState<TryoutPerson | undefined>();
  const [leaving, setLeaving] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();
  // One key for one attempt: a second press never registers or charges twice.
  const attempt = useRef<string | undefined>(undefined);

  const { waiver, readWaiver, setWaiver } = useWaiver(
    tryout,
    step === "ready" || step === "paying" ? personId : undefined,
  );
  const signed =
    !tryout.waiverDocumentId ||
    (waiver.state === "ready" &&
      waiver.requirements.every((item) => item.complete));

  const register = useAction(
    async () => {
      if (!person) throw new Error("Choose who is trying out.");
      attempt.current ??= crypto.randomUUID();
      return unwrap(
        await registerAction({
          tryoutId: tryout.id,
          programId: tryout.programId,
          personId: person.personId,
          ...(interestId ? { interestProgramId: interestId } : {}),
          idempotencyKey: attempt.current,
        }),
      );
    },
    {
      messages: {
        success: (answer) =>
          answer.status === "confirmed" || answer.checkout?.demoPaymentSimulated
            ? "Registered"
            : "Place held",
        error: (error) =>
          error instanceof Error
            ? error.message
            : "The registration didn’t go through.",
      },
      onSuccess: (answer) => {
        const url = answer.checkout?.checkoutUrl;
        if (url && answer.status !== "confirmed") {
          setLeaving(true);
          window.location.assign(url);
          return;
        }
        if (
          answer.status === "confirmed" ||
          answer.checkout?.demoPaymentSimulated
        ) {
          setConfirmed(person);
          return;
        }
        attempt.current = undefined;
        router.refresh();
      },
      onError: () => {
        attempt.current = undefined;
      },
      report: (error) => report(error, { event: "web.teams.register_failed" }),
    },
  );

  const done = confirmed ?? (step === "registered" ? person : undefined);
  if (done) return <Registered person={done} tryout={tryout} />;
  if (payment === "done" && step === "paying" && person) {
    return <PaymentPending person={person} tryout={tryout} />;
  }

  const askInterest = tryout.programs.length > 1;
  const ready = Boolean(person && canStart(person));
  const paid = tryout.feeMinor > 0;
  const submit = () => {
    if (!person) return setProblem("Choose who is trying out.");
    if (!ready) return setProblem(registrationStepWords(step!, person) + ".");
    if (askInterest && !interestId)
      return setProblem("Choose a program of interest.");
    if (!signed) return setProblem("Sign the waiver first.");
    setProblem(undefined);
    void register.run();
  };
  let number = 0;
  const next = () => (number += 1);

  return (
    <>
      <header className="pp-head">
        <div className="pp-head__text">
          <AppLink className="tm-back" href={TEAMS_PATH}>
            <Icon name="chevron-left" size="inline" />
            Tryouts and teams
          </AppLink>
          <h1 className="td-display pp-title tm-ui-face">{tryout.title}</h1>
          <p className="td-lead">
            {tryout.programTitle} · {tryout.organizationName}
          </p>
        </div>
      </header>
      {payment === "stopped" && step === "paying" && person ? (
        <Notice role="status" title="Nothing was charged" tone="info">
          {heldLine(tryout, person)}
        </Notice>
      ) : null}
      {viewerIsJunior ? (
        <Notice title="Ask a parent or guardian to register you" tone="info">
          They sign the waiver and pay from their own Duna account.
        </Notice>
      ) : (
        <div className="tm-reg">
          <ol className="tm-reg__steps">
            <Step done={ready} number={next()} title="Who is trying out">
              {people.length ? (
                <Field label="Player">
                  <RadioGroup
                    required
                    onValueChange={(value) => {
                      setPersonId(String(value));
                      setProblem(undefined);
                      attempt.current = undefined;
                    }}
                    value={personId ?? ""}
                  >
                    {people.map((item) => (
                      <RadioOption
                        description={registrationStepWords(
                          registrationStep(tryout, item),
                          item,
                        )}
                        key={item.personId}
                        label={
                          item.self
                            ? `${item.displayName} (you)`
                            : item.displayName
                        }
                        value={item.personId}
                      />
                    ))}
                  </RadioGroup>
                </Field>
              ) : (
                <p>This tryout is not open to the account you are showing.</p>
              )}
              {person && step ? (
                <Trouble person={person} step={step} tryout={tryout} />
              ) : null}
              <p className="td-meta">
                Registering a child you don’t see here?{" "}
                <AppLink href="/app/settings#household">
                  Add them to your family
                </AppLink>
                . They appear once Duna has checked your link to them.
              </p>
            </Step>
            {askInterest ? (
              <Step
                done={Boolean(interestId)}
                number={next()}
                title="Program of interest"
              >
                <Field
                  hint="Coaches see this when they build the teams. It isn’t a promise of a place."
                  label="Which program do you hope for?"
                >
                  <RadioGroup
                    required
                    onValueChange={(value) => {
                      setInterestId(String(value));
                      setProblem(undefined);
                      attempt.current = undefined;
                    }}
                    value={interestId ?? ""}
                  >
                    {tryout.programs.map((program) => (
                      <RadioOption
                        key={program.programId}
                        label={program.title}
                        value={program.programId}
                      />
                    ))}
                  </RadioGroup>
                </Field>
              </Step>
            ) : null}
            {tryout.waiverDocumentId ? (
              <Step
                done={ready && signed}
                number={next()}
                title="Participation waiver"
              >
                {!ready || !person ? (
                  <p className="tm-reg__waiting">
                    Choose who is trying out to read and sign the waiver.
                  </p>
                ) : waiver.state === "reading" ? (
                  <div aria-busy="true">
                    <Skeleton kind="block" height="28px" width="60%" />
                    <Skeleton
                      kind="lines"
                      label="Loading the waiver"
                      lines={6}
                    />
                  </div>
                ) : waiver.state === "failed" ? (
                  <Notice
                    action={
                      <Button onClick={readWaiver} size="sm">
                        Try again
                      </Button>
                    }
                    role="alert"
                    tone="danger"
                  >
                    {waiver.message}
                  </Notice>
                ) : signed ? (
                  <p className="tm-reg__signed" role="status">
                    <Icon name="check" size="inline" />
                    {`The waiver is signed for ${person.self ? "you" : firstName(person.displayName)}.`}
                  </p>
                ) : (
                  <>
                    <WaiverSignaturePanel
                      key={person.personId}
                      lead={`${tryout.organizationName} needs this before you register. ${
                        person.self
                          ? "You sign it for yourself."
                          : `You sign it as ${firstName(person.displayName)}’s parent or guardian.`
                      }`}
                      onRecorded={(remaining) => {
                        setProblem(undefined);
                        if (remaining.length)
                          setWaiver({ ...waiver, waiting: true });
                      }}
                      onSigned={() =>
                        setWaiver({
                          state: "ready",
                          requirements: waiver.requirements.map((item) => ({
                            ...item,
                            complete: true,
                          })),
                        })
                      }
                      organizationId={tryout.organizationId}
                      requirements={waiver.requirements}
                      signedMessage="Signature recorded."
                      title={waiver.requirements[0]?.title ?? "The waiver"}
                    />
                    {waiver.waiting ? (
                      <Button onClick={readWaiver} size="sm">
                        Check for the other signature
                      </Button>
                    ) : null}
                  </>
                )}
              </Step>
            ) : null}
          </ol>
          <Card className="tm-reg__summary">
            <h2 className="td-title">Your tryout date</h2>
            <Facts tryout={tryout} />
            {tryout.placesLeft !== undefined && step !== "paying" ? (
              <p className="td-meta td-num">{placesWords(tryout.placesLeft)}</p>
            ) : null}
            <p className="tm-reg__total td-num">
              <span>Tryout fee</span>
              <span>{money(tryout.feeMinor, tryout.currency)}</span>
            </p>
            {problem ? (
              <Notice role="alert" tone="danger">
                {problem}
              </Notice>
            ) : null}
            <Button
              block
              data-agent-confirm={
                paid
                  ? `Holds a place at ${tryout.title} and opens the payment page for ${money(tryout.feeMinor, tryout.currency)}`
                  : `Registers ${person?.displayName ?? "the player"} for ${tryout.title}`
              }
              loading={register.pending || leaving}
              onClick={submit}
              size="lg"
              variant="primary"
            >
              {paid
                ? step === "paying"
                  ? `Finish paying ${money(tryout.feeMinor, tryout.currency)}`
                  : `Continue to pay ${money(tryout.feeMinor, tryout.currency)}`
                : "Register"}
            </Button>
            <p className="td-meta">
              {step === "paying" && person
                ? heldLine(tryout, person)
                : paid
                  ? "Your place is held while you pay. You’re registered when the payment goes through."
                  : "You can withdraw while sign-up is open."}
            </p>
          </Card>
        </div>
      )}
    </>
  );
}

function useWaiver(tryout: OpenTryout, personId: string | undefined) {
  const { waiverDocumentId, organizationId } = tryout;
  const [waiver, setWaiver] = useState<Waiver>({ state: "reading" });
  const latest = useRef(0);
  const readWaiver = useCallback(() => {
    // Only the last person chosen may answer.
    const read = (latest.current += 1);
    if (!waiverDocumentId || !personId) return;
    setWaiver({ state: "reading" });
    const failed = (message: string) => {
      if (read === latest.current) setWaiver({ state: "failed", message });
    };
    tryoutWaiverAction({ organizationId, waiverDocumentId, personId }).then(
      (answer) => {
        if (!answer.ok) return failed(answer.message);
        if (read === latest.current)
          setWaiver({ state: "ready", requirements: answer.value });
      },
      (error: unknown) => {
        report(error, { event: "web.teams.waiver_failed" });
        failed("The waiver didn’t load. Check your connection.");
      },
    );
  }, [organizationId, personId, waiverDocumentId]);
  useEffect(readWaiver, [readWaiver]);
  return { waiver, readWaiver, setWaiver };
}

function heldLine(tryout: OpenTryout, person: TryoutPerson): string {
  const until = person.registration?.heldUntil;
  const whose = person.self
    ? "Your place"
    : `${firstName(person.displayName)}’s place`;
  return until
    ? `${whose} is held until ${heldUntilWords(until, tryout.timezone)}. Finish paying to keep it.`
    : `${whose} is held for a short time. Finish paying to keep it.`;
}

function Step({
  number,
  title,
  done,
  children,
}: {
  readonly number: number;
  readonly title: string;
  readonly done: boolean;
  readonly children: ReactNode;
}) {
  return (
    <li className="tm-reg__step" {...(done ? { "data-done": "" } : {})}>
      <span aria-hidden="true" className="tm-reg__mark">
        {done ? <Icon name="check" size="inline" /> : number}
      </span>
      <div className="tm-reg__body">
        <h2 className="td-title">
          {title}
          {done ? <span className="td-sr">, done</span> : null}
        </h2>
        {children}
      </div>
    </li>
  );
}

/** Why this person can't register here, and what to do about it. */
function Trouble({
  tryout,
  person,
  step,
}: {
  readonly tryout: OpenTryout;
  readonly person: TryoutPerson;
  readonly step: ReturnType<typeof registrationStep>;
}) {
  const who = person.self ? "you" : firstName(person.displayName);
  if (step === "birth-date") {
    return (
      <Notice
        action={
          <Button href="/app/settings#profile" size="sm">
            Open settings
          </Button>
        }
        title={`Add ${person.self ? "your" : `${who}’s`} birth date`}
        tone="warning"
      >
        {`The club checks ages for this date (${bornLine(tryout)?.toLowerCase() ?? "by birth date"}).`}
      </Notice>
    );
  }
  if (step === "too-young" || step === "too-old") {
    return (
      <Notice
        action={
          <Button href={TEAMS_PATH} size="sm">
            See other dates
          </Button>
        }
        title={`This date isn’t for ${who}`}
        tone="warning"
      >
        {`${bornLine(tryout) ?? "It has an age range"}.`}
      </Notice>
    );
  }
  if (step === "full" || step === "closed") {
    return (
      <Notice
        title={step === "full" ? "This date is full" : "Registration is closed"}
        tone="warning"
      >
        {`Ask ${tryout.organizationName} if a place opens, or look for another date.`}
      </Notice>
    );
  }
  return null;
}

function Facts({ tryout }: { readonly tryout: OpenTryout }) {
  const place = placeLine(tryout);
  const born = bornLine(tryout);
  return (
    <dl className="tm-facts">
      <div className="tm-fact">
        <dt>
          <Icon name="schedule" size="inline" />
          <span className="td-sr">When</span>
        </dt>
        <dd className="td-num">
          {dayLabel(tryout.startsAt, tryout.timezone)}
          <br />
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
      {born ? (
        <div className="tm-fact">
          <dt>
            <Icon name="info" size="inline" />
            <span className="td-sr">Ages</span>
          </dt>
          <dd className="td-num">{born}</dd>
        </div>
      ) : null}
    </dl>
  );
}

function Registered({
  tryout,
  person,
}: {
  readonly tryout: OpenTryout;
  readonly person: TryoutPerson;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  // The page became another one: say so, and start reading from its top.
  useEffect(() => heading.current?.focus(), []);
  return (
    <Card className="tm-reg__done">
      <OutcomeMoment kind="rally" size="lg" />
      <h1 className="td-display pp-title" ref={heading} tabIndex={-1}>
        {person.self
          ? "You’re registered."
          : `${firstName(person.displayName)} is registered.`}
      </h1>
      <p className="td-lead">
        {`${tryout.title} with ${tryout.organizationName}`}
      </p>
      <Facts tryout={tryout} />
      <p className="td-meta">We’ll tell you here when the results are out.</p>
      <Button href={TEAMS_PATH} variant="primary">
        Back to tryouts and teams
      </Button>
    </Card>
  );
}

function PaymentPending({
  tryout,
  person,
}: {
  readonly tryout: OpenTryout;
  readonly person: TryoutPerson;
}) {
  const router = useRouter();
  const [checks, setChecks] = useState(0);
  const waiting = checks < PAYMENT_CHECKS_MS.length;
  useEffect(() => {
    const delay = PAYMENT_CHECKS_MS[checks];
    if (delay === undefined) return;
    const timer = setTimeout(() => {
      setChecks((count) => count + 1);
      router.refresh();
    }, delay);
    return () => clearTimeout(timer);
  }, [checks, router]);
  return (
    <Card aria-live="polite" className="tm-reg__done">
      <h1 className="td-display pp-title">Confirming your payment</h1>
      <p className="td-lead">
        {waiting
          ? "This usually takes a few seconds."
          : "It’s taking longer than usual. You don’t need to pay again."}
      </p>
      {waiting ? (
        <Skeleton kind="lines" label="Confirming your payment" lines={2} />
      ) : (
        <Button onClick={() => router.refresh()}>Check again</Button>
      )}
      <p className="td-meta">
        {`${person.self ? "Your" : `${firstName(person.displayName)}’s`} place at ${tryout.title} is held meanwhile.`}
      </p>
    </Card>
  );
}
