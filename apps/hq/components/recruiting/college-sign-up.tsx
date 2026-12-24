"use client";

import type { RecruitingCollegeAccounts } from "@duna/api";
import {
  RECRUITING_PROGRAMS,
  recruitingProgramLabel,
  type RecruitingProgram,
} from "@duna/core/recruiting";
import {
  Button,
  Checkbox,
  Chip,
  collegeLine,
  CollegeMark,
  CollegeSearch,
  type CollegeOption,
  Field,
  Input,
  Notice,
  SkeletonListRow,
  Textarea,
  useAction,
} from "@duna/ui/tideline";
import { useActionState, useEffect, useState } from "react";
import {
  askToJoinCollegeAction,
  collegeAccountsAction,
  createCollegeAction,
} from "@/app/(next)/(first-run)/setup/start/college/actions";
import { searchCollegesAction } from "@/app/(next)/(hq)/recruiting/actions";
import { reportFailure, unwrap } from "../people/people-result";

type Account = RecruitingCollegeAccounts["accounts"][number];

/**
 * Three short steps on one page: the college, whether to join the account it
 * already has, and the coach's own details. Nothing is made until the last
 * button.
 */
export function CollegeSignUp({
  canCreate,
  email,
  initialCollege,
  termsUrl,
  privacyUrl,
  termsVersion,
}: {
  readonly canCreate: boolean;
  readonly email?: string;
  readonly initialCollege?: CollegeOption;
  readonly termsUrl: string;
  readonly privacyUrl: string;
  readonly termsVersion: string;
}) {
  const [college, setCollege] = useState(initialCollege);
  if (!college) {
    return (
      <section className="recruit-card" aria-labelledby="college-which">
        <h2 id="college-which">Which college do you coach at?</h2>
        <CollegeSearch
          action="Choose"
          label="Which college do you coach at?"
          onPick={setCollege}
          search={async (q) => unwrap(await searchCollegesAction(q))}
        />
        <p className="setup-quiet">
          Every NCAA, NAIA and junior college with volleyball that we know of is
          here. Not on the list? Write to Duna and we add it.
        </p>
      </section>
    );
  }
  return (
    <>
      <section
        aria-label="Your college"
        className="recruit-card recruit-school"
      >
        <CollegeMark id={college.id} name={college.name} size="lg" />
        <div className="recruit-hero__text">
          <p className="recruit-hero__line">{college.name}</p>
          <p className="recruit-soft">{collegeLine(college)}</p>
        </div>
        <Button
          onClick={() => setCollege(undefined)}
          size="sm"
          variant="secondary"
        >
          Change
        </Button>
      </section>
      <Details
        canCreate={canCreate}
        college={college}
        email={email}
        key={college.id}
        privacyUrl={privacyUrl}
        termsUrl={termsUrl}
        termsVersion={termsVersion}
      />
    </>
  );
}

function Details({
  canCreate,
  college,
  email,
  termsUrl,
  privacyUrl,
  termsVersion,
}: {
  readonly canCreate: boolean;
  readonly college: CollegeOption;
  readonly email?: string;
  readonly termsUrl: string;
  readonly privacyUrl: string;
  readonly termsVersion: string;
}) {
  const [accounts, setAccounts] = useState<readonly Account[]>();
  const [separate, setSeparate] = useState(false);
  useEffect(() => {
    let current = true;
    void collegeAccountsAction(college.id)
      .catch(() => [])
      .then((found) => {
        if (current) setAccounts(found);
      });
    return () => {
      current = false;
    };
  }, [college.id]);
  if (!accounts) {
    return (
      <div aria-busy="true" aria-label="Looking for your college on Duna">
        <SkeletonListRow />
      </div>
    );
  }
  return (
    <>
      {accounts.length ? (
        <ExistingAccounts
          accounts={accounts}
          college={college}
          onSeparate={separate ? undefined : () => setSeparate(true)}
        />
      ) : null}
      {accounts.length && !separate ? null : (
        <CreateForm
          canCreate={canCreate}
          college={college}
          email={email}
          privacyUrl={privacyUrl}
          termsUrl={termsUrl}
          termsVersion={termsVersion}
        />
      )}
    </>
  );
}

function ExistingAccounts({
  accounts,
  college,
  onSeparate,
}: {
  readonly accounts: readonly Account[];
  readonly college: CollegeOption;
  readonly onSeparate?: () => void;
}) {
  return (
    <section aria-labelledby="college-existing" className="recruit-card">
      <h2 id="college-existing">{college.name} is already on Duna</h2>
      <p className="setup-quiet">
        Ask to join, and you share one set of favorites, lists and notes. An
        owner or manager says yes first.
      </p>
      <ul className="recruit-lines">
        {accounts.map((account) => (
          <ExistingAccount
            account={account}
            collegeId={college.id}
            key={account.organizationId}
          />
        ))}
      </ul>
      {onSeparate ? (
        <p className="setup-quiet">
          A different program, or taking over from someone who left?{" "}
          <Button onClick={onSeparate} size="sm" variant="ghost">
            Start a separate account
          </Button>
        </p>
      ) : null}
    </section>
  );
}

function ExistingAccount({
  account,
  collegeId,
}: {
  readonly account: Account;
  readonly collegeId: string;
}) {
  const [open, setOpen] = useState(false);
  const [asked, setAsked] = useState(account.asked);
  const [message, setMessage] = useState("");
  const ask = useAction(
    async ({ idempotencyKey }: { idempotencyKey: string }) =>
      unwrap(
        await askToJoinCollegeAction({
          organizationId: account.organizationId,
          message: message.trim(),
          idempotencyKey,
        }),
      ),
    {
      messages: { success: "Asked", error: "Could not send your request." },
      report: reportFailure("hq.college.join_failed"),
      onSuccess: () => {
        setAsked(true);
        setOpen(false);
      },
    },
  );
  return (
    <li>
      <CollegeMark id={collegeId} name={account.name} />
      <span className="recruit-lines__text">
        <span>{account.name}</span>
        <span className="recruit-soft">
          {account.programs.map(recruitingProgramLabel).join(", ")}
        </span>
      </span>
      {asked ? (
        <Chip tone="positive">Asked. Waiting for their answer</Chip>
      ) : open ? null : (
        <Button onClick={() => setOpen(true)} size="sm" variant="secondary">
          Ask to join
        </Button>
      )}
      {open && !asked ? (
        <div className="recruit-ask">
          <Field
            hint="They see your name and email with it."
            label="A short note"
            optional
          >
            <Textarea
              maxLength={300}
              onChange={(event) => setMessage(event.target.value)}
              placeholder="I joined the staff this season as assistant coach."
              rows={2}
              value={message}
            />
          </Field>
          <span className="recruit-lines__acts">
            <Button {...ask.buttonProps} size="sm">
              Send request
            </Button>
            <Button onClick={() => setOpen(false)} size="sm" variant="ghost">
              Cancel
            </Button>
          </span>
        </div>
      ) : null}
    </li>
  );
}

function CreateForm({
  canCreate,
  college,
  email,
  termsUrl,
  privacyUrl,
  termsVersion,
}: {
  readonly canCreate: boolean;
  readonly college: CollegeOption;
  readonly email?: string;
  readonly termsUrl: string;
  readonly privacyUrl: string;
  readonly termsVersion: string;
}) {
  const [state, action, pending] = useActionState(createCollegeAction, {});
  const offered = college.programs.map((row) => row.program);
  // One program is the coach's own; several are for them to pick from.
  const [programs, setPrograms] = useState<readonly RecruitingProgram[]>(
    offered.length === 1 ? offered : [],
  );
  const [name, setName] = useState(`${college.name} Volleyball`.slice(0, 100));
  const [role, setRole] = useState("");
  const [page, setPage] = useState("");
  const [terms, setTerms] = useState(false);
  return (
    <form action={action} className="setup-create">
      {state.error ? (
        <Notice role="alert" title="Check one thing" tone="warning">
          {state.error}
        </Notice>
      ) : null}
      <input name="universityId" type="hidden" value={college.id} />
      <fieldset className="setup-create__group">
        <legend className="setup-create__legend">
          Which programs do you recruit for?
        </legend>
        <div className="recruit-checks">
          {RECRUITING_PROGRAMS.map((item) => (
            <Checkbox
              checked={programs.includes(item.value)}
              key={item.value}
              label={item.label}
              name="programs"
              onCheckedChange={(on) =>
                setPrograms((current) =>
                  on === true
                    ? [...current, item.value]
                    : current.filter((value) => value !== item.value),
                )
              }
              value={item.value}
            />
          ))}
        </div>
        <p className="setup-quiet">
          The contact dates you see follow the program and its division.
        </p>
      </fieldset>
      <Field label="Your role">
        <Input
          autoComplete="organization-title"
          maxLength={80}
          minLength={2}
          name="roleTitle"
          onChange={(event) => setRole(event.target.value)}
          placeholder="Assistant coach, recruiting"
          required
          value={role}
        />
      </Field>
      <Field
        hint="The page on your athletics site that lists you. It is the quickest way for us to confirm you."
        label="Your staff page"
        optional
      >
        <Input
          autoComplete="off"
          inputMode="url"
          maxLength={300}
          name="staffPageUrl"
          onChange={(event) => setPage(event.target.value)}
          placeholder="Paste the address"
          value={page}
        />
      </Field>
      <Field
        hint="Your staff see this. Players see your college's own name."
        label="Account name"
      >
        <Input
          autoComplete="off"
          maxLength={100}
          minLength={2}
          name="name"
          onChange={(event) => setName(event.target.value)}
          required
          value={name}
        />
      </Field>
      <Checkbox
        checked={terms}
        label={
          <>
            I can sign for this program and agree to the{" "}
            <a
              className="setup-link"
              href={termsUrl}
              rel="noreferrer"
              target="_blank"
            >
              Duna HQ Terms
            </a>{" "}
            (version {termsVersion}), which include the{" "}
            <a
              className="setup-link"
              href={new URL("/duna-pay", termsUrl).toString()}
              rel="noreferrer"
              target="_blank"
            >
              Duna Pay Terms
            </a>
            , and the{" "}
            <a
              className="setup-link"
              href={privacyUrl}
              rel="noreferrer"
              target="_blank"
            >
              Privacy Policy
            </a>
            .
          </>
        }
        name="termsAccepted"
        onCheckedChange={(on) => setTerms(on === true)}
        required
        value="on"
      />
      <Button
        disabled={!canCreate}
        loading={pending}
        type="submit"
        variant="primary"
      >
        Create the account
      </Button>
      <p className="setup-quiet">
        {email ? `You are signed in as ${email}. ` : ""}
        Many players here are under 18, so a person at Duna confirms every
        college before it sees a page. You can look up contact dates right away.
      </p>
    </form>
  );
}
