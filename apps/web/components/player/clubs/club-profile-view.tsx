"use client";

/**
 * One club's page about a player, for the player and their parent or
 * guardian: the club's film, number and fields, the questions the club
 * leaves for them, and the say over the club's website. An adult or a
 * verified guardian says yes; anyone on the page can take it down.
 */
import type { ClubProfile } from "@duna/api";
import { CLUB_TEXT_LIMITS, isFilmFile } from "@duna/core";
import { report } from "@duna/observability";
import {
  Avatar,
  Button,
  Field,
  Input,
  Notice,
  Select,
  Surface,
  Textarea,
  useAction,
  useConfirm,
} from "@duna/ui/tideline";
import { useState } from "react";
import { AppLink } from "@/components/app-shell/navigation";
import { unwrap } from "../action-result";
import {
  answerSharingAction,
  fillClubProfileAction,
  stopSharingAction,
} from "./actions";

type Answer = ClubProfile["answers"][number];
type Shared = NonNullable<ClubProfile["sharing"]["asked"]>;

const words = (answer: Answer) =>
  answer.unit ? `${answer.value} ${answer.unit}` : answer.value;
const fail = (event: string) => (error: unknown) => report(error, { event });

export function ClubProfileView({
  initial,
  isSelf,
}: {
  readonly initial: ClubProfile;
  readonly isSelf: boolean;
}) {
  const [profile, setProfile] = useState(initial);
  const { organization: club, person } = profile;
  const name = person.displayName.split(" ")[0]!;
  const whose = {
    organizationId: club.id,
    ...(isSelf ? {} : { personId: person.personId }),
  };
  const toFill = profile.answers.filter((a) => a.filledBy === "player");
  const facts = profile.answers.filter(
    (answer) => answer.value && answer.filledBy === "staff",
  );
  const past = Boolean(profile.leftAt);
  const film = profile.filmUrl;
  const photo = profile.photoUrl ?? person.avatarUrl;
  const filled = toFill.filter((answer) => answer.value);

  return (
    <>
      <p className="pp-back">
        <AppLink href="/app/profile">Back to your profile</AppLink>
      </p>
      <Surface as="section" className="cp-hero" mesh="tidewater">
        <div className="cp-hero__media">
          {film && isFilmFile(film) ? (
            <video
              aria-label={`${person.displayName}, introduction film`}
              controls
              playsInline
              poster={profile.photoUrl}
              preload="metadata"
              src={film}
            />
          ) : (
            <Avatar
              decorative
              name={person.displayName}
              size="lg"
              src={photo}
            />
          )}
        </div>
        <div className="cp-hero__text">
          <p>{club.name}</p>
          <h1 className="td-display">{person.displayName}</h1>
          <p className="cp-hero__facts td-num">
            {[
              profile.jerseyNumber === undefined
                ? undefined
                : `#${profile.jerseyNumber}`,
              profile.position,
              person.height,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {profile.headline ? <p>{profile.headline}</p> : null}
          {film && !isFilmFile(film) ? (
            <p>
              <a href={film} rel="noreferrer" target="_blank">
                Watch the introduction film
              </a>
            </p>
          ) : null}
        </div>
      </Surface>
      {past ? (
        <Notice title={`${isSelf ? "You" : name} left this club`}>
          {`${club.name} keeps this page as it was. It is not on their website, and nobody can change it.`}
        </Notice>
      ) : (
        <Website
          isSelf={isSelf}
          name={name}
          onChange={setProfile}
          profile={profile}
          whose={whose}
        />
      )}
      {facts.length > 0 ? (
        <section aria-labelledby="cp-facts" className="pp-section">
          <h2 className="pp-h2" id="cp-facts">
            From the club
          </h2>
          <Facts answers={facts} />
        </section>
      ) : null}
      {past ? (
        filled.length > 0 ? (
          <section aria-labelledby="cp-yours" className="pp-section">
            <h2 className="pp-h2" id="cp-yours">
              {isSelf ? "What you filled in" : `What ${name} filled in`}
            </h2>
            <Facts answers={filled} />
          </section>
        ) : null
      ) : toFill.length > 0 ? (
        <FillIn
          answers={toFill}
          clubName={club.name}
          onSaved={setProfile}
          title={isSelf ? "Yours to fill in" : `Fill in for ${name}`}
          whose={whose}
        />
      ) : null}
    </>
  );
}

function Facts({ answers }: { readonly answers: readonly Answer[] }) {
  return (
    <dl className="cp-facts">
      {answers.map((answer) => (
        <div key={answer.id}>
          <dt>{answer.label}</dt>
          <dd className="td-num">
            {answer.kind === "link" ? (
              <a href={answer.value} rel="noreferrer" target="_blank">
                Open the link
              </a>
            ) : (
              words(answer)
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

const teamRow = (teams: NonNullable<Shared["teams"]>) => ({
  label: teams.length > 1 ? "Teams" : "Team",
  value: teams.map((team) => team.name).join(", "),
});

/** Exactly what the website shows, or would show after a yes. */
function Preview({
  content,
  label,
  name,
}: {
  readonly content: Shared;
  readonly label: string;
  readonly name: string;
}) {
  const rows = [
    { label: "Name", value: name },
    ...(content.jerseyNumber === undefined
      ? []
      : [{ label: "Number", value: String(content.jerseyNumber) }]),
    ...(content.teams?.length ? [teamRow(content.teams)] : []),
    ...(content.position
      ? [{ label: "Position", value: content.position }]
      : []),
    ...(content.headline
      ? [{ label: "Introduction", value: content.headline }]
      : []),
    ...content.values,
  ];
  return (
    <div className="cp-preview">
      <h3 className="pp-h3">{label}</h3>
      {content.photoUrl || content.filmUrl ? (
        <div className="cp-preview__media">
          {content.photoUrl ? (
            <img alt="The club’s photo" src={content.photoUrl} />
          ) : null}
          {content.filmUrl ? (
            isFilmFile(content.filmUrl) ? (
              <video
                aria-label="The introduction film"
                controls
                playsInline
                preload="metadata"
                src={content.filmUrl}
              />
            ) : (
              <a href={content.filmUrl} rel="noreferrer" target="_blank">
                Watch the introduction film
              </a>
            )
          ) : null}
        </div>
      ) : null}
      <dl className="cp-facts">
        {rows.map((row) => (
          <div key={row.label}>
            <dt>{row.label}</dt>
            <dd className="td-num">{row.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function Website({
  profile,
  name,
  isSelf,
  whose,
  onChange,
}: {
  readonly profile: ClubProfile;
  readonly name: string;
  readonly isSelf: boolean;
  readonly whose: {
    readonly organizationId: string;
    readonly personId?: string;
  };
  readonly onChange: (next: ClubProfile) => void;
}) {
  const confirm = useConfirm();
  const { sharing, organization: club, person } = profile;
  const publicName = person.isMinor
    ? `${name} and the first letter of the last name`
    : person.displayName;
  const answer = async (reply: "yes" | "no") =>
    unwrap(
      await answerSharingAction({
        ...whose,
        answer: reply,
        askedAt: sharing.askedAt!,
      }),
    );
  const refuse = useAction(() => answer("no"), {
    messages: {
      success: "Nothing new goes on the website",
      error: (error) =>
        error instanceof Error ? error.message : "That didn’t go through.",
    },
    onSuccess: onChange,
    report: fail("web.clubs.answer_failed"),
  });
  const allow = () =>
    void confirm.run({
      tier: "confirm",
      title: `Show ${isSelf ? "this" : name} on ${club.name}’s website?`,
      description: `Anyone can see it there. It shows exactly what is listed on this page, and nothing the club changes later without asking you again.`,
      affected: "You can take it down here at any time.",
      verb: "Yes, show it",
      cancelLabel: "Not now",
      agentConfirm: `Allows ${club.name} to show ${isSelf ? "this player" : name} on its public website`,
      perform: async () => onChange(await answer("yes")),
      success: `${isSelf ? "You’re" : `${name} is`} on ${club.name}’s website`,
      errorMessage: "Nothing went on the website.",
      report: fail("web.clubs.answer_failed"),
    });
  const stop = () =>
    void confirm.run({
      tier: "confirm",
      title: `Take ${isSelf ? "your page" : name} off the website?`,
      description: `${club.name} stops showing it now. The club has to ask again to put it back.`,
      verb: "Take it down",
      cancelLabel: "Keep it up",
      agentConfirm: `Takes ${isSelf ? "this player" : name} off ${club.name}'s public website`,
      perform: async () => onChange(unwrap(await stopSharingAction(whose))),
      success: "It’s off the website",
      errorMessage: "It’s still on the website.",
      report: fail("web.clubs.stop_failed"),
    });
  return (
    <section aria-labelledby="cp-website" className="pp-section">
      <h2 className="pp-h2" id="cp-website">
        {`${club.name}’s website`}
      </h2>
      {sharing.asked ? (
        <>
          <p>
            {sharing.shared
              ? "The club asked to show a newer version. What’s up now stays until you say yes."
              : `The club asked to show ${isSelf ? "you" : name} on its website. Nothing shows until you say yes.`}
          </p>
          <Preview
            content={sharing.asked}
            label="What they want to show"
            name={publicName}
          />
          {sharing.canAnswer ? (
            <div className="pp-row-actions">
              <Button onClick={allow} variant="primary">
                Yes, show it
              </Button>
              <Button
                loading={refuse.pending}
                onClick={() => void refuse.run()}
                variant="ghost"
              >
                No, thanks
              </Button>
            </div>
          ) : (
            <p className="td-meta">
              A parent or guardian on your account answers this.
            </p>
          )}
        </>
      ) : null}
      {sharing.shared ? (
        <>
          <Preview
            content={sharing.shared}
            label="On the website now"
            name={publicName}
          />
          <div className="pp-row-actions">
            <Button onClick={stop} variant="secondary">
              Take it down
            </Button>
          </div>
        </>
      ) : null}
      {sharing.asked || sharing.shared ? null : (
        <p>
          {sharing.state === "declined"
            ? "You said no, so nothing is on the website. The club can ask again."
            : `Not on the website. Only the club’s staff and ${isSelf ? "you see" : "your family see"} this page.`}
        </p>
      )}
      {confirm.dialog}
    </section>
  );
}

function FillIn({
  answers,
  title,
  clubName,
  whose,
  onSaved,
}: {
  readonly answers: readonly Answer[];
  readonly title: string;
  readonly clubName: string;
  readonly whose: {
    readonly organizationId: string;
    readonly personId?: string;
  };
  readonly onSaved: (next: ClubProfile) => void;
}) {
  const saved = Object.fromEntries(answers.map((a) => [a.id, a.value ?? ""]));
  const [draft, setDraft] = useState<Record<string, string>>(saved);
  const [problem, setProblem] = useState<string>();
  const changed = answers.filter((a) => (draft[a.id] ?? "") !== saved[a.id]);
  const save = useAction(
    async () =>
      unwrap(
        await fillClubProfileAction({
          ...whose,
          answers: changed.map((a) => ({
            fieldId: a.id,
            value: draft[a.id] ?? "",
          })),
        }),
      ),
    {
      messages: { success: "Saved. The club can see it" },
      onSuccess: onSaved,
      onError: (error) =>
        setProblem(
          error instanceof Error ? error.message : "That wasn’t saved.",
        ),
      report: fail("web.clubs.fill_failed"),
    },
  );
  return (
    <section aria-labelledby="cp-fill" className="pp-section">
      <h2 className="pp-h2" id="cp-fill">
        {title}
      </h2>
      <form
        aria-labelledby="cp-fill"
        className="cp-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (changed.length > 0) void save.run();
        }}
      >
        {answers.map((answer) => (
          <FillField
            answer={answer}
            clubName={clubName}
            key={answer.id}
            onChange={(value) => {
              setDraft((current) => ({ ...current, [answer.id]: value }));
              setProblem(undefined);
            }}
            value={draft[answer.id] ?? ""}
          />
        ))}
        {problem ? (
          <Notice role="alert" tone="danger">
            {problem}
          </Notice>
        ) : null}
        <div className="pp-row-actions">
          <Button
            disabled={changed.length === 0}
            loading={save.showPending}
            type="submit"
            variant="primary"
          >
            Save
          </Button>
        </div>
      </form>
    </section>
  );
}

function FillField({
  answer,
  value,
  clubName,
  onChange,
}: {
  readonly answer: Answer;
  readonly value: string;
  readonly clubName: string;
  readonly onChange: (value: string) => void;
}) {
  const seen =
    answer.audience === "public"
      ? "Can go on the website after a yes."
      : `Only ${clubName}’s staff and your family see this.`;
  return (
    <Field
      hint={answer.help ? `${answer.help} ${seen}` : seen}
      label={answer.unit ? `${answer.label} (${answer.unit})` : answer.label}
      optional
    >
      {answer.kind === "choice" ? (
        <Select
          onValueChange={(next) => onChange(next ?? "")}
          options={[
            { value: "", label: "Not chosen" },
            ...answer.options.map((option) => ({
              value: option,
              label: option,
            })),
          ]}
          value={value}
        />
      ) : answer.kind === "long-text" ? (
        <Textarea
          maxLength={CLUB_TEXT_LIMITS["long-text"]}
          onChange={(event) => onChange(event.currentTarget.value)}
          rows={3}
          value={value}
        />
      ) : (
        <Input
          autoComplete="off"
          inputMode={answer.kind === "number" ? "decimal" : undefined}
          maxLength={
            answer.kind === "short-text" ? CLUB_TEXT_LIMITS["short-text"] : 1000
          }
          onChange={(event) => onChange(event.currentTarget.value)}
          type={answer.kind === "link" ? "url" : "text"}
          value={value}
        />
      )}
    </Field>
  );
}
