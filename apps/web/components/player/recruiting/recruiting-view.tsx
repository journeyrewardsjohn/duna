"use client";

/**
 * A player's recruiting page, for the player and their parent or guardian:
 * whether it is up, which colleges are interested, the list of colleges they
 * want, what the page says and who sees it. A junior fills it in; only an
 * adult player or a verified guardian puts it up.
 */
import type { RecruitingMine, RecruitingVideo } from "@duna/api";
import {
  affiliationLabel,
  collegeInterestSeenLabel,
  recruitingProgramLabel,
} from "@duna/core/recruiting";
import { report } from "@duna/observability";
import {
  Avatar,
  Button,
  calendarDay,
  Chip,
  CollegeMark,
  EmptyState,
  Glass,
  Icon,
  Notice,
  OutcomeMoment,
  Surface,
  useConfirm,
} from "@duna/ui/tideline";
import { useState } from "react";
import { AppLink } from "@/components/app-shell/navigation";
import { unwrap } from "../action-result";
import { setRecruitingStatusAction } from "./actions";
import { CollegeList } from "./college-list";
import { PageFields } from "./page-fields";
import { Sharing } from "./sharing";

export interface Whose {
  readonly personId?: string;
}

const statuses = {
  draft: { label: "Not up yet", tone: "neutral" },
  live: { label: "Colleges can see it", tone: "positive" },
  paused: { label: "Paused", tone: "attention" },
} as const;

export function RecruitingView({
  initial,
  senior,
  videos,
  addVideo,
}: {
  readonly initial: RecruitingMine;
  /** The player's Duna film, to choose from. */
  readonly videos?: readonly RecruitingVideo[];
  /** A recording sent here from Film. */
  readonly addVideo?: string;
  readonly senior: number;
}) {
  const [page, setPage] = useState(initial);
  // The caller is always the first of the people they may act for.
  const isSelf = page.people[0]?.personId === page.person.personId;
  const whose: Whose = isSelf ? {} : { personId: page.person.personId };
  const name = page.person.displayName.split(" ")[0]!;
  return (
    <>
      {page.people.length > 1 ? (
        <nav aria-label="Whose page" className="pr-people">
          {page.people.map((person, index) => (
            <AppLink
              aria-current={
                person.personId === page.person.personId ? "page" : undefined
              }
              href={
                index
                  ? `/app/recruiting?for=${person.personId}`
                  : "/app/recruiting"
              }
              key={person.personId}
            >
              <Avatar
                decorative
                name={person.displayName}
                size="sm"
                src={person.avatarUrl}
              />
              {index ? person.displayName.split(" ")[0] : "You"}
            </AppLink>
          ))}
        </nav>
      ) : null}
      {page.tooYoung ? (
        <EmptyState
          description={`Recruiting pages are for players aged 13 and up. ${isSelf ? "Yours" : `${name}'s`} opens then.`}
          icon="podium"
          title="A little early"
        />
      ) : (
        <>
          <Status
            isSelf={isSelf}
            name={name}
            onChange={setPage}
            page={page}
            whose={whose}
          />
          <div className="pr-columns">
            <div className="pr-columns__main">
              <CollegeList
                isSelf={isSelf}
                name={name}
                onSaved={setPage}
                page={page}
                whose={whose}
              />
              <PageFields
                addVideo={addVideo}
                isSelf={isSelf}
                name={name}
                onSaved={setPage}
                page={page}
                senior={senior}
                videos={videos}
                whose={whose}
              />
            </div>
            <div className="pr-columns__side">
              <Interest page={page} />
              <Sharing
                isSelf={isSelf}
                name={name}
                onSaved={setPage}
                page={page}
                whose={whose}
              />
            </div>
          </div>
        </>
      )}
    </>
  );
}

function Status({
  page,
  name,
  isSelf,
  whose,
  onChange,
}: {
  readonly page: RecruitingMine;
  readonly name: string;
  readonly isSelf: boolean;
  readonly whose: Whose;
  readonly onChange: (next: RecruitingMine) => void;
}) {
  const confirm = useConfirm();
  const [justUp, setJustUp] = useState(0);
  const status = statuses[page.status];
  const live = page.status === "live";
  const { sharing } = page;
  const reach =
    sharing.contactRoute === "club"
      ? "They write to the club first."
      : `They write to ${sharing.contactRoute === "parent" ? "a parent" : isSelf ? "you" : name} once their rules allow it.`;
  const set = (next: "live" | "paused") =>
    void confirm.run({
      tier: "confirm",
      title:
        next === "live"
          ? `Show ${isSelf ? "your page" : `${name}'s page`} to colleges?`
          : `Pause ${isSelf ? "your page" : `${name}'s page`}?`,
      description:
        next === "live"
          ? `College coaches that Duna has confirmed see everything filled in below${sharing.sharesSchedule ? ", and the tournaments ahead" : ""}. ${reach}`
          : "Every college stops seeing it now. Your list and everything you filled in stay here.",
      affected:
        next === "live"
          ? sharing.listedPublicly
            ? "It is also on Duna's open listing, which anyone can read."
            : "You can pause it here at any time."
          : undefined,
      verb: next === "live" ? "Yes, show it" : "Pause it",
      cancelLabel: next === "live" ? "Not now" : "Keep it up",
      agentConfirm: `${next === "live" ? "Shows" : "Hides"} ${isSelf ? "this player's" : `${name}'s`} recruiting page to college coaches`,
      perform: async ({ idempotencyKey }) => {
        onChange(
          unwrap(
            await setRecruitingStatusAction({
              ...whose,
              status: next,
              idempotencyKey,
            }),
          ),
        );
        setJustUp((count) => (next === "live" ? count + 1 : 0));
      },
      success: next === "live" ? "The page is up" : "The page is paused",
      errorMessage: "Nothing changed.",
      report: (error) =>
        report(error, { event: "web.recruiting.status_failed" }),
    });
  return (
    <Surface
      as="section"
      aria-label="Your page"
      className="pr-hero"
      variant="night-court"
    >
      <Avatar
        decorative
        name={page.person.displayName}
        size="lg"
        src={page.person.avatarUrl}
      />
      <div className="pr-hero__text">
        <h2 className="pr-hero__name">{page.person.displayName}</h2>
        <p className="td-num">
          {[
            page.fields.gradYear ? `Class of ${page.fields.gradYear}` : "",
            page.fields.programs.map(recruitingProgramLabel).join(", "),
          ]
            .filter(Boolean)
            .join(" · ") || "Start with the class and position below."}
        </p>
        <span className="pr-hero__chips">
          <Chip tone={status.tone}>{status.label}</Chip>
          {page.commitment ? (
            <Chip tone="positive">
              {page.commitment.status === "signed" ? "Signed" : "Committed"}:{" "}
              {page.commitment.collegeName}
            </Chip>
          ) : null}
        </span>
      </div>
      <div className="pr-hero__act">
        {justUp ? (
          <OutcomeMoment
            key={justUp}
            kind="rally"
            label="The page is up"
            powder
            size="sm"
          />
        ) : null}
        {live ? (
          <Button onClick={() => set("paused")} variant="light">
            Pause
          </Button>
        ) : page.canAllow ? (
          <Button
            disabled={page.missing.length > 0}
            onClick={() => set("live")}
            variant="light"
          >
            Show it to colleges
          </Button>
        ) : null}
      </div>
      <dl className="pr-hero__figures">
        {[
          ["Colleges interested", page.interest.total],
          ["On the list", page.colleges.length],
          ["Films", page.fields.films.length],
        ].map(([label, value]) => (
          <Glass className="pr-hero__figure" key={label} variant="compact">
            <dt>{label}</dt>
            <dd>{value}</dd>
          </Glass>
        ))}
      </dl>
      {live ? null : page.missing.length ? (
        <p className="pr-hero__note">
          <Icon name="info" size="sm" />
          Still needed: {page.missing.join(", ")}.
        </p>
      ) : page.canAllow ? null : (
        <p className="pr-hero__note">
          <Icon name="info" size="sm" />
          Ready. Ask a parent or guardian to open this page from their account
          and show it to colleges.
        </p>
      )}
      {confirm.dialog}
    </Surface>
  );
}

function Interest({ page }: { readonly page: RecruitingMine }) {
  const { interest } = page;
  return (
    <section aria-labelledby="pr-interest" className="pp-section">
      <h2 className="pp-h2" id="pr-interest">
        Colleges interested
      </h2>
      {interest.total === 0 ? (
        <p className="pr-empty">
          {page.status === "live"
            ? "No college has marked this page yet. Film and a full tournament schedule help most."
            : "This starts counting once the page is up."}
        </p>
      ) : null}
      {interest.named.length ? (
        <ul className="pr-rows">
          {interest.named.map((item) => (
            <li key={item.college.id}>
              <CollegeMark id={item.college.id} name={item.college.name} />
              <span className="pr-rows__text">
                <b>{item.college.name}</b>
                <span className="td-meta">
                  {[
                    ...new Set(
                      item.college.programs
                        .filter((row) => item.programs.includes(row.program))
                        .map((row) => affiliationLabel(row.body, row.division)),
                    ),
                    item.programs.map(recruitingProgramLabel).join(", "),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              <Chip
                tone={
                  item.interest === "offer" || item.interest === "priority"
                    ? "positive"
                    : "neutral"
                }
              >
                {collegeInterestSeenLabel(item.interest)}
              </Chip>
            </li>
          ))}
        </ul>
      ) : null}
      {interest.unnamed ? (
        <Notice
          title={`${interest.unnamed} more ${interest.unnamed === 1 ? "college is" : "colleges are"} interested`}
          tone="info"
        >
          {interest.nextNamedOn
            ? `Their rules don't let them write to this class yet. The first name can show from ${calendarDay(interest.nextNamedOn)}.`
            : "Duna shows a name once that college's rules let it write to this class."}
        </Notice>
      ) : null}
    </section>
  );
}
