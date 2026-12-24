"use client";

import type { RecruitingAccount } from "@duna/api";
import {
  affiliationLabel,
  RECRUITING_PROGRAMS,
  recruitingProgramLabel,
  type RecruitingProgram,
} from "@duna/core/recruiting";
import {
  Avatar,
  Button,
  calendarDay,
  Checkbox,
  Chip,
  CollegeMark,
  collegePlace,
  Notice,
  Switch,
  useAction,
  useConfirm,
} from "@duna/ui/tideline";
import { useState } from "react";
import {
  answerJoinAction,
  checkCollegeAction,
  saveCollegeAccountAction,
} from "@/app/(next)/(hq)/recruiting/actions";
import { reportFailure, unwrap } from "../people/people-result";
import { PageSection } from "../shell/page-header";

const statuses = {
  verified: { label: "Confirmed", tone: "positive" },
  pending: { label: "Waiting for Duna", tone: "attention" },
  declined: { label: "Not confirmed", tone: "warning" },
} as const;
const standings = {
  listed: "From a 2019 federal list. Not checked yet.",
  checked: "Checked by Duna AI",
  confirmed: "Confirmed by a person",
} as const;

type JoinRequest = RecruitingAccount["joinRequests"][number];

/** The school behind the account: who runs it, its programs, and its level. */
export function CollegeAccount({
  account,
}: {
  readonly account: RecruitingAccount;
}) {
  const college = account.college;
  const [programs, setPrograms] = useState(account.programs);
  const [shares, setShares] = useState(account.sharesInterest ?? true);
  const report = reportFailure("hq.recruiting.account_failed");
  const save = useAction(
    async ({ idempotencyKey }: { idempotencyKey: string }) =>
      unwrap(
        await saveCollegeAccountAction({
          programs,
          sharesInterest: shares,
          idempotencyKey,
        }),
      ),
    {
      messages: { success: "Saved", error: "Could not save the account." },
      report,
    },
  );
  const check = useAction(
    async ({ idempotencyKey }: { idempotencyKey: string }) =>
      unwrap(await checkCollegeAction({ idempotencyKey })),
    {
      messages: {
        success: "Checked. The levels below are up to date.",
        error: "Could not check the school right now.",
      },
      report,
    },
  );
  const toggle = (program: RecruitingProgram, on: boolean) =>
    setPrograms((current) =>
      RECRUITING_PROGRAMS.map((item) => item.value).filter((value) =>
        value === program ? on : current.includes(value),
      ),
    );
  const status = account.status ? statuses[account.status] : undefined;
  return (
    <>
      <section aria-label="Your school" className="recruit-card recruit-school">
        <CollegeMark
          id={college?.id}
          name={college?.name ?? account.organization.name}
          size="lg"
        />
        <div className="recruit-hero__text">
          <p className="recruit-hero__line">
            {college?.name ?? account.organization.name}
          </p>
          <p className="recruit-soft">
            {college ? collegePlace(college) : null}
          </p>
        </div>
        {status ? <Chip tone={status.tone}>{status.label}</Chip> : null}
      </section>
      {account.reviewNote ? (
        <Notice title="A note from Duna" tone="attention">
          {account.reviewNote}
        </Notice>
      ) : null}
      {account.joinRequests.length ? <JoinRequests account={account} /> : null}
      <PageSection
        aside={
          account.canManage && account.aiConfigured ? (
            <Button {...check.buttonProps} size="sm" variant="secondary">
              Check with Duna AI
            </Button>
          ) : null
        }
        flush
        id="recruit-levels"
        title="Association and division"
      >
        <ul className="recruit-lines">
          {college?.programs.map((row) => (
            <li key={row.program}>
              <span className="recruit-lines__text">
                <span>{recruitingProgramLabel(row.program)}</span>
                <span className="recruit-soft">
                  {standings[row.standing]}
                  {college.checkedAt && row.standing !== "listed"
                    ? `, ${calendarDay(college.checkedAt)}`
                    : ""}
                </span>
                {row.sources?.map((source) => (
                  <a
                    className="recruit-link"
                    href={source.url}
                    key={source.url}
                    rel="noreferrer"
                    target="_blank"
                  >
                    {source.title}
                  </a>
                ))}
              </span>
              {row.body ? (
                <Chip kind="taxonomy">
                  {affiliationLabel(row.body, row.division)}
                </Chip>
              ) : (
                <Chip tone="attention">Not known yet</Chip>
              )}
            </li>
          ))}
        </ul>
      </PageSection>
      <PageSection id="recruit-programs" title="Programs you recruit for">
        <form
          className="recruit-form"
          onSubmit={(event) => {
            event.preventDefault();
            void save.run();
          }}
        >
          <div className="recruit-checks">
            {RECRUITING_PROGRAMS.map((item) => (
              <Checkbox
                checked={programs.includes(item.value)}
                disabled={!account.canManage}
                key={item.value}
                label={item.label}
                onCheckedChange={(on) => toggle(item.value, on === true)}
              />
            ))}
          </div>
          <Switch
            checked={shares}
            description="A player sees your school once the rules let you write to them. Before that you only add to a count. You can still keep one player private."
            disabled={!account.canManage}
            label="Let players know when we mark them"
            onCheckedChange={setShares}
          />
          {account.canManage ? (
            <Button
              disabled={!programs.length}
              done={save.buttonProps.done}
              loading={save.buttonProps.loading}
              size="sm"
              type="submit"
            >
              Save
            </Button>
          ) : (
            <p className="recruit-soft">
              An owner or manager of this account changes these.
            </p>
          )}
        </form>
      </PageSection>
      {account.siblings.length ? (
        <PageSection
          flush
          id="recruit-siblings"
          title="Other accounts at your school"
        >
          <ul className="recruit-lines">
            {account.siblings.map((item) => (
              <li key={item.organizationId}>
                <CollegeMark id={college?.id} name={item.name} size="sm" />
                <span className="recruit-lines__text">
                  <span>{item.name}</span>
                  <span className="recruit-soft">
                    {item.programs.map(recruitingProgramLabel).join(", ")}
                  </span>
                </span>
                <Chip tone={statuses[item.status].tone}>
                  {statuses[item.status].label}
                </Chip>
              </li>
            ))}
          </ul>
          <p className="recruit-fine recruit-pad">
            Each account keeps its own favorites and notes. Players see your
            school once, however many accounts it has.
          </p>
        </PageSection>
      ) : null}
    </>
  );
}

function JoinRequests({ account }: { readonly account: RecruitingAccount }) {
  const confirm = useConfirm();
  const answer = async (
    request: JoinRequest,
    accept: boolean,
    role: "manager" | "coach",
  ) => {
    const name = request.person.displayName;
    await confirm.run({
      tier: "confirm",
      destructive: !accept,
      title: accept ? `Add ${name} to this account?` : `Decline ${name}?`,
      description: accept
        ? `They join as a ${role} and see your favorites, lists and notes, and the players who shared their page with colleges.`
        : "They are told that this account said no. They can still set up their own.",
      affected: request.email ? `Signed in as ${request.email}` : undefined,
      verb: accept ? `Add as ${role}` : "Decline",
      cancelLabel: "Not now",
      agentConfirm: `${accept ? "Adds" : "Declines"} ${name} on the college account`,
      perform: async ({ idempotencyKey }) =>
        unwrap(
          await answerJoinAction({
            id: request.id,
            accept,
            role,
            idempotencyKey,
          }),
        ),
      success: accept ? `${name} is on your account` : `Declined ${name}`,
      report: reportFailure("hq.recruiting.join_failed"),
    });
  };
  return (
    <PageSection flush id="recruit-joins" title="Asking to join">
      <ul className="recruit-lines">
        {account.joinRequests.map((request) => (
          <li key={request.id}>
            <Avatar
              decorative
              name={request.person.displayName}
              src={request.person.avatarUrl}
            />
            <span className="recruit-lines__text">
              <span>{request.person.displayName}</span>
              <span className="recruit-soft">{request.email}</span>
              {request.message ? <span>{request.message}</span> : null}
            </span>
            {account.canManage ? (
              <span className="recruit-lines__acts">
                <Button
                  onClick={() => void answer(request, true, "coach")}
                  size="sm"
                >
                  Add as coach
                </Button>
                <Button
                  onClick={() => void answer(request, true, "manager")}
                  size="sm"
                  variant="secondary"
                >
                  As manager
                </Button>
                <Button
                  onClick={() => void answer(request, false, "coach")}
                  size="sm"
                  variant="ghost"
                >
                  Decline
                </Button>
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      {confirm.dialog}
    </PageSection>
  );
}
