"use client";

import type { RecruitingAdmin } from "@duna/api";
import {
  affiliationLabel,
  GOVERNING_BODIES,
  type GoverningBody,
  NCAA_DIVISIONS,
  type NcaaDivision,
  RECRUITING_PROGRAMS,
  type RecruitingProgram,
  recruitingProgramLabel,
} from "@duna/core/recruiting";
import { report } from "@duna/observability";
import {
  Button,
  calendarDay,
  Chip,
  CollegeMark,
  collegePlace,
  CollegeSearch,
  type CollegeOption,
  Field,
  Input,
  Notice,
  Select,
  useAction,
  useConfirm,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { searchCollegesAction } from "@/app/(next)/(hq)/recruiting/actions";
import {
  checkRecruitingRulesAction,
  confirmProgramAction,
  reviewCollegeAction,
  reviewRulesAction,
} from "../admin/admin-actions";
import { AdminTable } from "../admin/admin-tables";
import { unwrap as unwrapSearch } from "../people/people-result";
import { unwrap } from "../setup/setup-result";
import { PageSection } from "../shell/page-header";
import { ruleChanges } from "./rule-changes";

type Account = RecruitingAdmin["accounts"][number];
type Proposal = RecruitingAdmin["proposals"][number];
type Check = RecruitingAdmin["checks"][number];

const statuses = {
  pending: { label: "To confirm", tone: "attention" },
  verified: { label: "Confirmed", tone: "positive" },
  declined: { label: "Declined", tone: "neutral" },
} as const;
const results = {
  "no-change": { label: "No change", tone: "positive" },
  "change-found": { label: "Change to read", tone: "attention" },
  failed: { label: "Check failed", tone: "danger" },
  never: { label: "Not checked yet", tone: "neutral" },
} as const;

export function AdminRecruiting({ data }: { readonly data: RecruitingAdmin }) {
  const waiting = data.accounts.filter((item) => item.status === "pending");
  const answered = data.accounts.filter((item) => item.status !== "pending");
  return (
    <>
      <PageSection id="recruit-confirm" title="Colleges to confirm">
        {waiting.length ? (
          <ul className="recruit-lines">
            {waiting.map((account) => (
              <CollegeToConfirm
                account={account}
                key={account.organizationId}
              />
            ))}
          </ul>
        ) : (
          <p className="adm-quiet">
            Nobody is waiting. New college accounts show up here.
          </p>
        )}
      </PageSection>
      <PageSection id="recruit-proposals" title="Rule changes to read">
        {data.proposals.length ? (
          <div className="recruit-find">
            {data.proposals.map((proposal) => (
              <RuleProposal
                key={proposal.id}
                label={
                  data.checks.find((check) => check.key === proposal.key)
                    ?.label ?? proposal.key
                }
                proposal={proposal}
              />
            ))}
          </div>
        ) : (
          <p className="adm-quiet">
            No changes to approve. Duna AI reads the associations&apos; pages
            twice a week.
          </p>
        )}
      </PageSection>
      <PageSection id="recruit-checks" title="The rules checks">
        {data.aiConfigured ? null : (
          <Notice title="The rules check is not configured yet" tone="warning">
            Duna AI needs its production credential before it can read the
            associations&apos; pages. Until then the rules stay as a person last
            read them.
          </Notice>
        )}
        <RuleChecks checks={data.checks} canCheck={data.aiConfigured} />
      </PageSection>
      <PageSection id="recruit-program" title="Set a program's level">
        <ProgramLevel />
      </PageSection>
      <PageSection id="recruit-accounts" title="College accounts">
        <AdminTable
          caption="College accounts"
          count={answered.length}
          empty="No college has been confirmed yet."
          head={["College", "Account", "Programs", "Contact", "Status"]}
        >
          {answered.map((account) => (
            <AnsweredCollege account={account} key={account.organizationId} />
          ))}
        </AdminTable>
      </PageSection>
    </>
  );
}

const programsLine = (account: Account) =>
  account.programs.map(recruitingProgramLabel).join(", ");

function useReview(account: Account) {
  const router = useRouter();
  const confirm = useConfirm();
  const review = async (decision: "verified" | "declined", note: string) => {
    const yes = decision === "verified";
    const outcome = await confirm.run({
      tier: "confirm",
      destructive: !yes,
      title: yes
        ? `Confirm ${account.name} for ${account.college.name}?`
        : `Decline ${account.name}?`,
      description: yes
        ? "Its whole staff can then see the pages families shared with colleges. Many of those players are under 18."
        : "It can't see any player. The coach gets your note and can send more proof.",
      affected: account.email
        ? `${account.askedBy?.displayName ?? "The coach"} gets an email at ${account.email}.`
        : undefined,
      verb: yes ? "Confirm this college" : "Decline",
      cancelLabel: "Not yet",
      agentConfirm: `${yes ? "Opens player pages to" : "Declines"} ${account.name}`,
      perform: async ({ idempotencyKey }) =>
        unwrap(
          await reviewCollegeAction({
            organizationId: account.organizationId,
            decision,
            note,
            idempotencyKey,
          }),
        ),
      success: yes ? `${account.name} confirmed` : `${account.name} declined`,
      report,
    });
    if (outcome.status === "done") router.refresh();
  };
  return { review, dialog: confirm.dialog };
}

function CollegeToConfirm({ account }: { readonly account: Account }) {
  const { review, dialog } = useReview(account);
  const [note, setNote] = useState("");
  return (
    <li>
      <CollegeMark id={account.college.id} name={account.college.name} />
      <span className="recruit-lines__text">
        <span>{account.college.name}</span>
        <span className="recruit-soft">
          {[collegePlace(account.college), programsLine(account)]
            .filter(Boolean)
            .join(" · ")}
        </span>
        <span className="recruit-soft">
          Account: {account.name}, set up{" "}
          {calendarDay(account.createdAt, "short")}
        </span>
      </span>
      <span className="recruit-lines__text">
        <span>
          {[account.askedBy?.displayName, account.roleTitle]
            .filter(Boolean)
            .join(", ")}
        </span>
        <span className="recruit-soft">{account.email ?? "No email"}</span>
        {account.staffPageUrl ? (
          <a
            className="recruit-link"
            href={account.staffPageUrl}
            rel="noreferrer nofollow"
            target="_blank"
          >
            Open their staff page
          </a>
        ) : (
          <span className="recruit-soft">No staff page given</span>
        )}
      </span>
      <Chip tone={account.schoolEmail ? "positive" : "attention"}>
        {account.schoolEmail ? "School email" : "Not a school email"}
      </Chip>
      <div className="recruit-ask">
        <p className="recruit-soft">
          {account.schoolEmail
            ? "Students have school emails too. Check the name on the staff page before you confirm."
            : "Check the name on the college's own staff page, and write to them there, before you confirm."}
        </p>
        <Field
          confirm={false}
          hint="Needed to decline. The coach reads it."
          label="Note to the coach"
        >
          <Input
            maxLength={300}
            onChange={(event) => setNote(event.target.value)}
            value={note}
          />
        </Field>
        <span className="recruit-lines__acts">
          <Button
            onClick={() => void review("verified", note.trim())}
            size="sm"
          >
            Confirm this college
          </Button>
          <Button
            disabled={note.trim().length < 5}
            onClick={() => void review("declined", note.trim())}
            size="sm"
            variant="secondary"
          >
            Decline
          </Button>
        </span>
      </div>
      {dialog}
    </li>
  );
}

function AnsweredCollege({ account }: { readonly account: Account }) {
  const { review, dialog } = useReview(account);
  const status = statuses[account.status];
  const confirmed = account.status === "verified";
  return (
    <tr>
      <th data-label="College" scope="row">
        {account.college.name}
      </th>
      <td data-label="Account">{account.name}</td>
      <td data-label="Programs">{programsLine(account)}</td>
      <td data-label="Contact">
        {account.askedBy?.displayName}
        <br />
        <span className="adm-quiet">{account.email}</span>
      </td>
      <td data-label="Status">
        <span className="recruit-lines__acts">
          <Chip tone={status.tone}>{status.label}</Chip>
          <Button
            onClick={() =>
              void review(
                confirmed ? "declined" : "verified",
                confirmed ? "Duna took back its confirmation." : "",
              )
            }
            size="sm"
            variant="ghost"
          >
            {confirmed ? "Take back" : "Confirm"}
          </Button>
        </span>
        {dialog}
      </td>
    </tr>
  );
}

function RuleProposal({
  proposal,
  label,
}: {
  readonly proposal: Proposal;
  readonly label: string;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const changes = ruleChanges(proposal.current, proposal.proposed);
  const answer = async (decision: "approve" | "dismiss") => {
    const yes = decision === "approve";
    const outcome = await confirm.run({
      tier: "confirm",
      title: yes ? `Put these rules in force?` : "Dismiss this proposal?",
      description: yes
        ? proposal.current
          ? `${label}. Every college, club and player sees the new dates at once, and Duna uses them to decide when a college may be named to a player.`
          : `${label}, the season from ${calendarDay(proposal.proposed.seasonStart)}. It joins the calendar beside this season's dates, which stay as they are, and takes over on its first day.`
        : `${label}. The rules in force stay as they are. The next check looks again.`,
      verb: yes ? "Put in force" : "Dismiss",
      cancelLabel: "Keep reading",
      agentConfirm: `${yes ? "Replaces" : "Keeps"} the recruiting rules for ${label}`,
      perform: async ({ idempotencyKey }) =>
        unwrap(
          await reviewRulesAction({
            id: proposal.id,
            decision,
            idempotencyKey,
          }),
        ),
      success: yes ? "The new rules are in force" : "Proposal dismissed",
      report,
    });
    if (outcome.status === "done") router.refresh();
  };
  return (
    <article className="recruit-card">
      <header className="recruit-card__head">
        <h3 className="recruit-hero__line">{label}</h3>
        <span className="recruit-who">
          {proposal.current ? null : <Chip tone="info">New season</Chip>}
          <span className="recruit-soft">
            Found {calendarDay(proposal.createdAt)}
          </span>
        </span>
      </header>
      <p className="recruit-body">{proposal.summary}</p>
      <AdminTable
        caption={`What changes for ${label}`}
        count={changes.length}
        empty="Nothing differs from the rules in force."
        head={["What", "Now", "Proposed"]}
      >
        {changes.map((change, index) => (
          <tr key={`${change.what}-${index}`}>
            <th data-label="What" scope="row">
              {change.what}
            </th>
            <td data-label="Now">
              {change.before ?? (proposal.current ? "Not there" : "New season")}
            </td>
            <td data-label="Proposed">{change.after ?? "Removed"}</td>
          </tr>
        ))}
      </AdminTable>
      <ul className="recruit-lines">
        {proposal.sources.map((source) => (
          <li key={source.url}>
            <a
              className="recruit-link"
              href={source.url}
              rel="noreferrer nofollow"
              target="_blank"
            >
              {source.title}
            </a>
          </li>
        ))}
      </ul>
      <p className="recruit-soft">
        Duna AI wrote this. Open the source and check each date before you
        approve it.
      </p>
      <span className="recruit-lines__acts">
        <Button onClick={() => void answer("approve")} size="sm">
          Put in force
        </Button>
        <Button
          onClick={() => void answer("dismiss")}
          size="sm"
          variant="secondary"
        >
          Dismiss
        </Button>
      </span>
      {confirm.dialog}
    </article>
  );
}

function RuleChecks({
  checks,
  canCheck,
}: {
  readonly checks: readonly Check[];
  readonly canCheck: boolean;
}) {
  return (
    <AdminTable
      caption="Recruiting rules checks"
      count={checks.length}
      empty="Duna holds no recruiting rules."
      head={["Rules", "Last checked", "Result", "Check"]}
    >
      {checks.map((check) => (
        <tr key={check.key}>
          <th data-label="Rules" scope="row">
            {check.label}
          </th>
          <td data-label="Last checked">
            {check.checkedAt ? calendarDay(check.checkedAt) : "Never"}
            {check.overdue ? (
              <>
                {" "}
                <Chip tone="warning">Overdue</Chip>
              </>
            ) : null}
          </td>
          <td data-label="Result">
            <Chip tone={results[check.result].tone}>
              {results[check.result].label}
            </Chip>
            {check.summary ? (
              <p className="recruit-soft">{check.summary}</p>
            ) : null}
          </td>
          <td data-label="Check">
            <CheckNow canCheck={canCheck} check={check} />
          </td>
        </tr>
      ))}
    </AdminTable>
  );
}

function CheckNow({
  check,
  canCheck,
}: {
  readonly check: Check;
  readonly canCheck: boolean;
}) {
  const router = useRouter();
  const run = useAction(
    async ({ idempotencyKey }: { idempotencyKey: string }) =>
      unwrap(
        await checkRecruitingRulesAction({ key: check.key, idempotencyKey }),
      ),
    {
      messages: {
        success: `Checked: ${check.label}`,
        error: "The check did not finish. The rules are unchanged.",
      },
      report,
      onSuccess: () => router.refresh(),
    },
  );
  return (
    <Button
      {...run.buttonProps}
      aria-label={`Check ${check.label} now`}
      disabled={!canCheck}
      size="sm"
      variant="secondary"
    >
      Check now
    </Button>
  );
}

/** A person's word on a school's level. Later AI checks leave it alone. */
function ProgramLevel() {
  const router = useRouter();
  const [college, setCollege] = useState<CollegeOption>();
  const [program, setProgram] = useState<RecruitingProgram>("womens-indoor");
  const [level, setLevel] = useState("ncaa:I");
  const save = useAction(
    async ({ idempotencyKey }: { idempotencyKey: string }) => {
      if (!college) throw new Error("Choose a college first.");
      const [body, division] = level.split(":") as [
        GoverningBody | "not-offered",
        NcaaDivision?,
      ];
      const offered = body !== "not-offered";
      return unwrap(
        await confirmProgramAction({
          universityId: college.id,
          program,
          offered,
          ...(offered ? { body } : {}),
          ...(offered && division ? { division } : {}),
          idempotencyKey,
        }),
      );
    },
    {
      messages: { success: "Saved", error: "Could not save the level." },
      report,
      onSuccess: () => {
        setCollege(undefined);
        router.refresh();
      },
    },
  );
  if (!college) {
    return (
      <CollegeSearch
        action="Choose"
        label="College"
        onPick={setCollege}
        search={async (q) => unwrapSearch(await searchCollegesAction(q))}
      />
    );
  }
  return (
    <form
      className="recruit-form"
      onSubmit={(event) => {
        event.preventDefault();
        void save.run();
      }}
    >
      <div className="recruit-card__head">
        <span className="recruit-who">
          <CollegeMark id={college.id} name={college.name} />
          <p className="recruit-hero__line">{college.name}</p>
        </span>
        <Button
          onClick={() => setCollege(undefined)}
          size="sm"
          variant="secondary"
        >
          Change
        </Button>
      </div>
      <p className="recruit-soft">
        {college.programs
          .map(
            (row) =>
              `${recruitingProgramLabel(row.program)}: ${affiliationLabel(row.body, row.division) ?? "not known"}`,
          )
          .join(" · ")}
      </p>
      <Field confirm={false} label="Program">
        <Select
          onValueChange={(value) => setProgram(value as RecruitingProgram)}
          options={RECRUITING_PROGRAMS.map(({ value, label }) => ({
            value,
            label,
          }))}
          value={program}
        />
      </Field>
      <Field confirm={false} label="Level">
        <Select
          onValueChange={(value) => value && setLevel(value)}
          options={[
            ...NCAA_DIVISIONS.map((division) => ({
              value: `ncaa:${division}`,
              label: `NCAA Division ${division}`,
            })),
            ...GOVERNING_BODIES.filter((body) => body.value !== "ncaa").map(
              ({ value, label }) => ({ value, label }),
            ),
            { value: "not-offered", label: "They don't have this program" },
          ]}
          value={level}
        />
      </Field>
      <Button
        done={save.buttonProps.done}
        loading={save.buttonProps.loading}
        size="sm"
        type="submit"
      >
        Save as confirmed
      </Button>
    </form>
  );
}
