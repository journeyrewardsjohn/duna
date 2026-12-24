"use client";

/**
 * A club's entry after the payment (`/club-entries/[id]`): the places are
 * the club's, and four short steps finish the job. The next one is open;
 * the others fold away and open whenever the director likes. The page can
 * be closed at any point and picked up again on another device.
 */
import type { ClubEntry, ClubEntryLook, ClubEntryMyClubs } from "@duna/api";
import { formatMoney } from "@duna/core";
import { report } from "@duna/observability";
import { Icon } from "@duna/ui/icons";
import {
  Button,
  Chip,
  Notice,
  OutcomeMoment,
  Rise,
  useAction,
  useConfirm,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { DUNA_HQ_URL } from "@/lib/site-urls";
import { cancelAction, getEntryAction, payAction } from "./actions";
import { ClubStep } from "./club-step";
import {
  activeTeams,
  entrySteps,
  heldWords,
  isEntered,
  type StepId,
  stepLine,
} from "./entry-model";
import { eventLine } from "./event-words";
import { InviteStep } from "./invite-step";
import { LookStep } from "./look-step";
import { RostersStep } from "./rosters-step";
import { take, wordsOf } from "./take";

/** Looks for the payment again while the bank's answer is on its way. */
const PAYMENT_CHECKS_MS = [2_000, 4_000, 8_000, 15_000];

const titles: Record<StepId, string> = {
  club: "Set up your club",
  look: "Your club’s look",
  rosters: "Add your players",
  invite: "Invite families",
};
const ORDER: readonly StepId[] = ["club", "look", "rosters", "invite"];

const teamStatus = {
  held: { words: "Held", tone: "neutral" },
  entered: { words: "Entered", tone: "positive" },
  waitlisted: { words: "Waitlisted", tone: "warning" },
  released: { words: "Released", tone: "neutral" },
  withdrawn: { words: "Withdrawn", tone: "neutral" },
} as const;

export function EntryPage({
  initial,
  initialLook,
  clubs,
  now: nowIso,
  justPaid,
}: {
  readonly initial: ClubEntry;
  readonly initialLook?: ClubEntryLook;
  readonly clubs: ClubEntryMyClubs["clubs"];
  readonly now: string;
  readonly justPaid: boolean;
}) {
  const [entry, setEntry] = useState(initial);
  const [look, setLook] = useState(initialLook);
  const [skippedLook, setSkippedLook] = useState(false);
  const [chosen, setChosen] = useState<StepId | null>();
  const now = new Date(nowIso);
  const entered = isEntered(entry);
  const count = activeTeams(entry).length;

  // Each finished step hands over to the next one.
  const moveOn = useCallback((next: ClubEntry) => {
    setEntry(next);
    setChosen(undefined);
  }, []);

  usePaymentChecks(justPaid && entry.payment === "waiting", entry.id, setEntry);

  if (!entered) {
    return (
      <Unpaid entry={entry} justPaid={justPaid} now={now} onEntry={setEntry} />
    );
  }

  const steps = entrySteps(entry, look, skippedLook);
  const next = ORDER.find((step) => steps[step] === "next");
  const open = chosen === undefined ? next : chosen;
  const finished = !next;
  const body: Record<StepId, ReactNode> = {
    club: entry.club ? (
      <div className="ce-actions">
        <Button href={`/clubs/${entry.club.slug}`} variant="secondary">
          See your club’s page
        </Button>
        <Button href={DUNA_HQ_URL} variant="ghost">
          Open Duna HQ
        </Button>
      </div>
    ) : (
      <ClubStep clubs={clubs} entry={entry} onDone={moveOn} />
    ),
    look: (
      <LookStep
        entry={entry}
        look={look}
        onLater={() => {
          setSkippedLook(true);
          setChosen(undefined);
        }}
        onLook={(found, kept) => {
          setLook(found);
          if (kept) setChosen(undefined);
        }}
      />
    ),
    rosters: (
      <RostersStep clubs={clubs} entry={entry} now={now} onEntry={moveOn} />
    ),
    invite: <InviteStep entry={entry} onEntry={setEntry} />,
  };

  return (
    <>
      {justPaid ? (
        <section className="ce-moment">
          <OutcomeMoment kind="rally" powder size="md" />
          <h1 className="td-display">
            {count === 1 ? "Your team is in" : `Your ${count} teams are in`}
          </h1>
          <p className="td-lead">
            {entry.event.title}, {eventLine(entry.event)}.
            {next ? " A few short steps and your players see it too." : ""}
          </p>
        </section>
      ) : (
        <header className="ce-head">
          <h1 className="td-display">{entry.clubName}</h1>
          <p className="ce-head__event">
            <a href={`/events/${entry.event.slug}`}>{entry.event.title}</a>
            <span>{eventLine(entry.event)}</span>
          </p>
        </header>
      )}
      {finished ? (
        <Notice role="status" title="Everything is in" tone="positive">
          {entry.event.hostName} has your rosters, and your players see the
          tournament on Duna.
        </Notice>
      ) : null}
      <div className="ck-layout">
        <div className="ce-steps">
          {ORDER.map((step, index) => {
            const state = steps[step];
            const isOpen = open === step && state !== "later";
            return (
              <section
                aria-labelledby={`ce-step-${step}`}
                className="ce-step"
                data-state={state}
                key={step}
              >
                <div className="ce-step__head">
                  <span aria-hidden="true" className="ce-step__n">
                    {state === "done" ? <Icon name="check" /> : index + 1}
                  </span>
                  <div>
                    <h2 id={`ce-step-${step}`}>
                      {titles[step]}
                      {state === "done" ? (
                        <span className="td-sr">, done</span>
                      ) : null}
                    </h2>
                    <p>{stepLine(step, entry, look)}</p>
                  </div>
                  {state === "later" || (state === "next" && isOpen) ? null : (
                    <Button
                      aria-expanded={isOpen}
                      aria-label={`${isOpen ? "Close" : "Open"} ${titles[step]}`}
                      onClick={() => setChosen(isOpen ? null : step)}
                      size="sm"
                      variant="ghost"
                    >
                      {isOpen ? "Close" : "Open"}
                    </Button>
                  )}
                </div>
                {isOpen ? (
                  <Rise className="ce-step__body">{body[step]}</Rise>
                ) : null}
              </section>
            );
          })}
        </div>
        <Teams entry={entry} />
      </div>
    </>
  );
}

function Teams({ entry }: { readonly entry: ClubEntry }) {
  return (
    <aside aria-label="Your teams" className="ck-summary">
      <h2 className="ck-h2">Your teams</h2>
      <ul className="ck-rows">
        {entry.teams.map((team) => {
          const status = teamStatus[team.status];
          return (
            <li className="ck-between ce-teamline" key={team.id}>
              <span className="ck-option__text">
                <strong>{team.name}</strong>
                <small>
                  {team.divisionName}
                  {team.players.length
                    ? ` · ${team.players.length} players`
                    : ""}
                </small>
              </span>
              <Chip kind="status" tone={status.tone}>
                {status.words}
              </Chip>
            </li>
          );
        })}
      </ul>
      <dl className="ck-lines">
        <div className="ck-lines__total">
          <dt>{entry.payment === "paid" ? "Paid" : "Total"}</dt>
          <dd>
            {entry.totalMinor
              ? formatMoney(entry.totalMinor, entry.currency)
              : "Free"}
          </dd>
        </div>
      </dl>
      <p className="ck-copy">
        To change or withdraw a team, ask {entry.event.hostName}.
      </p>
    </aside>
  );
}

/** Held, on its way, or released: the places are not the club's yet. */
function Unpaid({
  entry,
  justPaid,
  now,
  onEntry,
}: {
  readonly entry: ClubEntry;
  readonly justPaid: boolean;
  readonly now: Date;
  readonly onEntry: (entry: ClubEntry) => void;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const [leaving, setLeaving] = useState(false);
  const again = `/events/${entry.event.slug}/enter-club`;
  const pay = useAction(
    async () => take(await payAction({ entryId: entry.id })),
    {
      onSuccess: (answer) => {
        setLeaving(true);
        if (answer.checkoutUrl) window.location.assign(answer.checkoutUrl);
        else router.refresh();
      },
      report: (error) => report(error, { event: "web.club_entry.pay" }),
    },
  );
  const waiting = entry.payment === "waiting";
  const cancel = () =>
    confirm.run({
      tier: "confirm",
      title: "Give up these places?",
      description: "Nothing was charged. Other clubs can take them at once.",
      verb: "Give up the places",
      agentConfirm: `Releases this club's places at ${entry.event.title}`,
      cancelLabel: "Keep them",
      destructive: true,
      perform: async () => {
        take(await cancelAction({ entryId: entry.id }));
        onEntry(take(await getEntryAction({ entryId: entry.id })));
      },
      success: "Your places are released",
      errorMessage: "The places weren't released. Try that again.",
      report: (error) => report(error, { event: "web.club_entry.cancel" }),
    });

  return (
    <>
      <header className="ce-head">
        <h1 className="td-display">
          {waiting
            ? justPaid
              ? "Confirming your payment"
              : "Finish your entry"
            : entry.payment === "refunded"
              ? "This entry was refunded"
              : "These places were released"}
        </h1>
        <p className="ce-head__event">
          <a href={`/events/${entry.event.slug}`}>{entry.event.title}</a>
          <span>{eventLine(entry.event)}</span>
        </p>
      </header>
      <div className="ck-layout">
        <section className="ck-step">
          {waiting && justPaid ? (
            <p className="ck-copy" role="status">
              This takes a few seconds. You can leave this page: your teams are
              entered as soon as the payment arrives.
            </p>
          ) : waiting ? (
            <>
              <p className="ck-copy" role="status">
                {entry.holdExpiresAt
                  ? heldWords(entry.holdExpiresAt, now)
                  : "Your places are held for a short while."}{" "}
                Nothing was charged yet.
              </p>
              {pay.status === "error" ? (
                <Notice role="alert" tone="danger">
                  {wordsOf(pay.error, "The payment page didn't open.")}
                </Notice>
              ) : null}
              <div className="ce-actions">
                <Button
                  data-agent-confirm={`Continues to payment of ${formatMoney(entry.totalMinor, entry.currency)}`}
                  loading={pay.pending || leaving}
                  onClick={() => void pay.run()}
                  size="lg"
                  variant="primary"
                >
                  Pay {formatMoney(entry.totalMinor, entry.currency)}
                </Button>
                <Button onClick={() => void cancel()} variant="ghost">
                  Give up these places
                </Button>
              </div>
            </>
          ) : (
            <>
              <p className="ck-copy">
                {entry.payment === "refunded"
                  ? "Your money is on its way back to the card you used."
                  : "The time to pay ran out, so nothing was charged."}
              </p>
              <div className="ce-actions">
                <Button href={again} variant="primary">
                  Enter your teams again
                </Button>
              </div>
            </>
          )}
        </section>
        <Teams entry={entry} />
      </div>
      {confirm.dialog}
    </>
  );
}

function usePaymentChecks(
  active: boolean,
  entryId: string,
  onEntry: (entry: ClubEntry) => void,
) {
  const turn = useRef(0);
  useEffect(() => {
    if (!active) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const check = () => {
      const delay = PAYMENT_CHECKS_MS[turn.current];
      if (delay === undefined) return;
      timer = setTimeout(async () => {
        turn.current += 1;
        const answer = await getEntryAction({ entryId });
        if (stopped) return;
        if (answer.ok && answer.value.payment !== "waiting") {
          onEntry(answer.value);
        } else check();
      }, delay);
    };
    check();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [active, entryId, onEntry]);
}
