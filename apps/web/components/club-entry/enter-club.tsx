"use client";

/**
 * A club director enters several teams at once and pays once
 * (`/events/[slug]/enter-club`). One page: the club, the teams (typing "16
 * Gold" finds its division), what the host asks everyone to agree to, and
 * the total. Nobody signs in to look; the choices wait in this tab while a
 * new director makes their account. Players come after paying, so a place is
 * never lost to a spreadsheet. Rules: docs/product/club-entries.md.
 */
import type {
  ClubEntryMyClubs,
  ClubEntryOptions,
  ClubEntryQuote,
} from "@duna/api";
import { formatMoney } from "@duna/core";
import { legalDocument } from "@duna/core/legal-documents";
import { MARKETING_SENTENCES } from "@duna/core/marketing-consent";
import { report } from "@duna/observability";
import { Icon } from "@duna/ui/icons";
import {
  AnimatedList,
  Button,
  Card,
  Checkbox,
  ClubMark,
  Field,
  FloatingBar,
  Glass,
  GlassCard,
  IconButton,
  Input,
  Notice,
  Select,
  Surface,
  useAction,
  useDebouncedValue,
  useLatest,
  useOnline,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { quoteAction, startAction } from "./actions";
import {
  clearDraft,
  divisionLine,
  type EnterDraft,
  enterProblems,
  entrySubtotal,
  keepDraft,
  type MyClub,
  nameTeam,
  NEW_CLUB,
  pickClubTeam,
  readDraft,
  type TeamPick,
} from "./enter-model";
import { legalLink } from "./legal-link";
import { take, wordsOf } from "./take";

const blankTeam = (): TeamPick => ({ key: crypto.randomUUID(), name: "" });

const TERMS = legalDocument("terms");

export function EnterClub({
  options,
  clubs,
  signedIn,
}: {
  readonly options: ClubEntryOptions;
  readonly clubs: ClubEntryMyClubs["clubs"];
  readonly signedIn: boolean;
}) {
  const router = useRouter();
  const online = useOnline();
  const { event, divisions, policies } = options;
  const currency = divisions[0]?.currency ?? "USD";
  const money = (minor: number) =>
    minor === 0 ? "Free" : formatMoney(minor, currency);
  const [draft, setDraft] = useState<EnterDraft>(() => ({
    club: clubs.length ? clubs[0]!.id : NEW_CLUB,
    clubName: "",
    clubWebsite: "",
    teams: clubs[0]?.teams.length ? [] : [{ key: "first", name: "" }],
  }));
  const [restored, setRestored] = useState(false);
  const [tried, setTried] = useState(false);
  const [agreed, setAgreed] = useState<readonly string[]>([]);
  const [terms, setTerms] = useState(false);
  const [email, setEmail] = useState(false);
  const [read, setRead] = useState<readonly string[]>([]);
  const [leaving, setLeaving] = useState(false);
  const attempt = useRef<string | undefined>(undefined);
  const list = useRef<HTMLDivElement>(null);

  // What was chosen before signing in comes back; a club the person runs
  // was not known then.
  useEffect(() => {
    const stored = readDraft(event.slug);
    if (stored) {
      const known = clubs.some((club) => club.id === stored.club);
      setDraft({
        ...stored,
        club: known
          ? stored.club
          : stored.clubName.trim() || !clubs.length
            ? NEW_CLUB
            : clubs[0]!.id,
        teams: stored.teams.map((team) =>
          known ? team : { ...team, clubTeamId: undefined },
        ),
      });
    }
    setRestored(true);
  }, [clubs, event.slug]);
  useEffect(() => {
    if (restored) keepDraft(event.slug, draft);
  }, [draft, event.slug, restored]);

  const change = (next: Partial<EnterDraft>) => {
    attempt.current = undefined;
    setDraft((current) => ({ ...current, ...next }));
  };
  const setTeam = (key: string, make: (team: TeamPick) => TeamPick) => {
    attempt.current = undefined;
    setDraft((current) => ({
      ...current,
      teams: current.teams.map((team) =>
        team.key === key ? make(team) : team,
      ),
    }));
  };
  const addTeam = (team = blankTeam()) => {
    change({
      teams: [...draft.teams.filter((t) => t.name || !team.name), team],
    });
    if (!team.name) {
      requestAnimationFrame(() =>
        list.current
          ?.querySelector<HTMLInputElement>(`[data-team="${team.key}"] input`)
          ?.focus(),
      );
    }
  };

  const club: MyClub | undefined = clubs.find((item) => item.id === draft.club);
  const ownTeams = (club?.teams ?? []).filter(
    (team) => !draft.teams.some((pick) => pick.clubTeamId === team.id),
  );
  const problems = enterProblems(draft, divisions);
  const problemOf = (key: string, field: "name" | "division") =>
    problems.find(
      (item) => item.at === "team" && item.key === key && item.field === field,
    )?.words;
  // Too many teams for a division is said at once; empty fields wait.
  const shown = (key: string, field: "name" | "division") => {
    const words = problemOf(key, field);
    const team = draft.teams.find((item) => item.key === key);
    return words && (tried || (field === "division" && team?.divisionId))
      ? words
      : undefined;
  };
  const required = policies.filter((policy) => policy.required);
  const unagreed = required.filter((policy) => !agreed.includes(policy.id));

  const subtotal = entrySubtotal(draft, divisions);
  const quote = useQuote(
    signedIn && problems.every((item) => item.at !== "team")
      ? draft.teams.map((team) => ({
          divisionId: team.divisionId!,
          name: team.name.trim(),
          ...(team.clubTeamId ? { clubTeamId: team.clubTeamId } : {}),
        }))
      : [],
    event.sessionId,
  );
  const total = quote.value?.totalMinor ?? subtotal;
  const placed = draft.teams.filter((team) => team.divisionId).length;
  const teamsWords = `${placed} ${placed === 1 ? "team" : "teams"}`;

  const start = useAction(
    async () => {
      attempt.current ??= crypto.randomUUID();
      return take(
        await startAction({
          sessionId: event.sessionId,
          teams: draft.teams.map((team) => ({
            divisionId: team.divisionId!,
            name: team.name.trim(),
            ...(team.clubTeamId ? { clubTeamId: team.clubTeamId } : {}),
          })),
          ...(club ? { organizationId: club.id } : {}),
          clubName: club?.name ?? draft.clubName.trim(),
          ...(!club && draft.clubWebsite.trim()
            ? { clubWebsite: draft.clubWebsite.trim() }
            : {}),
          acceptedPolicyIds: [...agreed],
          readPolicyIds: [...read],
          acceptedTermsVersion: TERMS.version,
          marketingEmail: email,
          expectedTotalMinor: total,
          idempotencyKey: attempt.current,
        }),
      );
    },
    {
      onSuccess: (answer) => {
        clearDraft(event.slug);
        setLeaving(true);
        if (answer.checkoutUrl) window.location.assign(answer.checkoutUrl);
        else router.push(`/club-entries/${answer.entryId}?paid=1`);
      },
      onError: () => {
        attempt.current = undefined;
        // A price or a place may have changed: show what holds now.
        router.refresh();
        quote.again();
      },
      report: (error) => report(error, { event: "web.club_entry.start" }),
    },
  );

  const returnTo = `/events/${event.slug}/enter-club`;
  const next = () => {
    setTried(true);
    if (problems.length) {
      requestAnimationFrame(() => {
        const target = document.querySelector<HTMLElement>(
          ".ce-enter [aria-invalid=true], .ce-enter [data-invalid] input",
        );
        target?.focus();
      });
      return;
    }
    if (!signedIn) {
      keepDraft(event.slug, draft);
      window.location.assign(
        `/sign-up?returnTo=${encodeURIComponent(returnTo)}`,
      );
      return;
    }
    if (unagreed.length) {
      document
        .getElementById(`ce-policy-${unagreed[0]!.id}`)
        ?.scrollIntoView({ block: "center", behavior: "smooth" });
      return;
    }
    if (!terms) {
      document.getElementById("ce-terms")?.focus();
      return;
    }
    void start.run();
  };
  const said = tried
    ? (problems.find((item) => item.at === "teams")?.words ??
      (problems.length
        ? "Check the highlighted fields."
        : signedIn && unagreed.length
          ? `Agree to ${unagreed[0]!.title} to continue.`
          : signedIn && !terms
            ? "Agree to Duna’s terms to continue."
            : undefined))
    : undefined;

  const confirmWords =
    total > 0
      ? `Continues to payment of ${formatMoney(total, currency)} for ${teamsWords} at ${event.title}`
      : `Enters ${teamsWords} at ${event.title}`;

  let step = 0;
  const number = () => (step += 1);

  return (
    <div className="ck-layout ce-enter">
      <div className="ck-main">
        <section aria-labelledby="ce-club" className="ce-part">
          <div className="ck-step__head">
            <span aria-hidden="true" className="ck-step__n">
              {number()}
            </span>
            <h2 id="ce-club">Your club</h2>
          </div>
          {clubs.length ? (
            <div aria-label="Your club" className="ck-options" role="group">
              {clubs.map((item) => (
                <button
                  aria-pressed={draft.club === item.id}
                  className="ck-option"
                  key={item.id}
                  onClick={() =>
                    change({
                      club: item.id,
                      teams: draft.teams.filter((team) => !team.clubTeamId),
                    })
                  }
                  type="button"
                >
                  <ClubMark
                    decorative
                    logo={item.logoUrl}
                    name={item.name}
                    size="md"
                  />
                  <span className="ck-option__text">
                    <strong>{item.name}</strong>
                    <small>
                      {item.teams.length
                        ? `${item.teams.length} ${item.teams.length === 1 ? "team" : "teams"} on Duna`
                        : "On Duna"}
                    </small>
                  </span>
                  {draft.club === item.id ? <Icon name="check" /> : <span />}
                </button>
              ))}
              <button
                aria-pressed={draft.club === NEW_CLUB}
                className="ck-option"
                onClick={() =>
                  change({
                    club: NEW_CLUB,
                    teams: draft.teams.filter((team) => !team.clubTeamId),
                  })
                }
                type="button"
              >
                <Icon name="plus" />
                <span className="ck-option__text">
                  <strong>Another club</strong>
                </span>
                {draft.club === NEW_CLUB ? <Icon name="check" /> : <span />}
              </button>
            </div>
          ) : null}
          {draft.club === NEW_CLUB ? (
            <div className="ce-two">
              <Field
                error={
                  tried
                    ? problems.find((item) => item.at === "clubName")?.words
                    : undefined
                }
                label="Club name"
              >
                <Input
                  autoComplete="organization"
                  maxLength={120}
                  onChange={(e) => change({ clubName: e.currentTarget.value })}
                  required
                  value={draft.clubName}
                />
              </Field>
              <Field
                hint="Finds your logo, colors and teams later"
                label="Club website"
                optional
              >
                <Input
                  autoComplete="url"
                  inputMode="url"
                  maxLength={2000}
                  onChange={(e) =>
                    change({ clubWebsite: e.currentTarget.value })
                  }
                  placeholder="yourclub.com"
                  value={draft.clubWebsite}
                />
              </Field>
            </div>
          ) : null}
        </section>

        <section aria-labelledby="ce-teams" className="ce-part">
          <div className="ck-step__head">
            <span aria-hidden="true" className="ck-step__n">
              {number()}
            </span>
            <h2 id="ce-teams">Your teams</h2>
          </div>
          {ownTeams.length ? (
            <div className="ce-own">
              <p className="ck-copy">Tap a team to enter it.</p>
              <div className="ce-own__list">
                {ownTeams.map((team) => (
                  <Button
                    icon={<Icon name="plus" size="inline" />}
                    key={team.id}
                    onClick={() =>
                      addTeam(
                        pickClubTeam(crypto.randomUUID(), team, divisions),
                      )
                    }
                    size="sm"
                    variant="secondary"
                  >
                    {team.name}
                  </Button>
                ))}
              </div>
            </div>
          ) : null}
          <div ref={list}>
            <AnimatedList
              className="ce-teams"
              getKey={(team) => team.key}
              items={draft.teams}
              renderItem={(team) => (
                <Card className="ce-team" data-team={team.key}>
                  <Field
                    confirm={false}
                    error={shown(team.key, "name")}
                    label="Team"
                  >
                    <Input
                      autoComplete="off"
                      maxLength={80}
                      onChange={(e) => {
                        const name = e.currentTarget.value;
                        setTeam(team.key, (now) =>
                          nameTeam(now, name, divisions),
                        );
                      }}
                      onKeyDown={(e) => {
                        if (e.key !== "Enter") return;
                        e.preventDefault();
                        if (team.name.trim()) addTeam();
                      }}
                      placeholder="16 Gold"
                      required
                      value={team.name}
                    />
                  </Field>
                  <Field
                    confirm={false}
                    error={shown(team.key, "division")}
                    label="Division"
                  >
                    <Select
                      onValueChange={(divisionId) =>
                        setTeam(team.key, (now) => ({
                          ...now,
                          divisionId: divisionId ?? undefined,
                          chosen: true,
                        }))
                      }
                      options={divisions.map((division) => ({
                        value: division.id,
                        label: divisionLine(
                          division,
                          money(division.teamPriceMinor),
                        ),
                        disabled: Boolean(division.closed),
                      }))}
                      value={team.divisionId ?? null}
                    />
                  </Field>
                  <IconButton
                    className="ce-team__remove"
                    label={`Remove ${team.name || "this team"}`}
                    onClick={() =>
                      change({
                        teams: draft.teams.filter(
                          (item) => item.key !== team.key,
                        ),
                      })
                    }
                  >
                    <Icon name="close" />
                  </IconButton>
                </Card>
              )}
            />
          </div>
          <div>
            <Button
              icon={<Icon name="plus" />}
              onClick={() => addTeam()}
              variant="secondary"
            >
              {draft.teams.length ? "Add another team" : "Add a team"}
            </Button>
          </div>
          <p className="ck-copy">
            You add players after you enter, from a spreadsheet, a photo or your
            website.
          </p>
        </section>

        {signedIn && policies.length ? (
          <section aria-labelledby="ce-agree" className="ce-part">
            <div className="ck-step__head">
              <span aria-hidden="true" className="ck-step__n">
                {number()}
              </span>
              <h2 id="ce-agree">What {event.hostName} asks</h2>
            </div>
            {policies.map((policy) => {
              const opened =
                !policy.requireFullScroll || read.includes(policy.id);
              return (
                <article
                  className="ck-doc"
                  id={`ce-policy-${policy.id}`}
                  key={policy.id}
                >
                  <strong>{policy.title}</strong>
                  <div
                    aria-label={`${policy.title}: full text`}
                    className="ck-doc__scroll"
                    onScroll={({ currentTarget: area }) => {
                      if (
                        area.scrollTop + area.clientHeight >=
                        area.scrollHeight - 8
                      ) {
                        setRead((now) =>
                          now.includes(policy.id) ? now : [...now, policy.id],
                        );
                      }
                    }}
                    ref={(area) => {
                      // A short text has nothing to scroll: it is read.
                      if (
                        area &&
                        policy.requireFullScroll &&
                        area.scrollHeight <= area.clientHeight + 8
                      ) {
                        setRead((now) =>
                          now.includes(policy.id) ? now : [...now, policy.id],
                        );
                      }
                    }}
                    role="region"
                    tabIndex={0}
                  >
                    {policy.markdown}
                  </div>
                  <Checkbox
                    checked={agreed.includes(policy.id)}
                    disabled={!opened}
                    label={
                      opened
                        ? `I agree to ${policy.title}`
                        : "Scroll to the end to continue"
                    }
                    onCheckedChange={(checked) =>
                      setAgreed((now) =>
                        checked === true
                          ? [...now.filter((id) => id !== policy.id), policy.id]
                          : now.filter((id) => id !== policy.id),
                      )
                    }
                  />
                </article>
              );
            })}
          </section>
        ) : null}
      </div>

      <Surface
        aria-label="Your entry"
        as="aside"
        className="ce-total"
        variant="night-court"
      >
        <h2>Your entry</h2>
        <Glass variant="frame">
          <GlassCard className="ck-stack">
            {placed ? (
              <dl className="ck-lines">
                {divisions
                  .map((division) => ({
                    division,
                    teams: draft.teams.filter(
                      (team) => team.divisionId === division.id,
                    ).length,
                  }))
                  .filter((line) => line.teams > 0)
                  .map(({ division, teams }) => (
                    <div key={division.id}>
                      <dt>
                        {division.name}
                        {teams > 1 ? ` × ${teams}` : ""}
                      </dt>
                      <dd>{money(division.teamPriceMinor * teams)}</dd>
                    </div>
                  ))}
                {quote.value?.feeMinor ? (
                  <div>
                    <dt>Fees</dt>
                    <dd>{money(quote.value.feeMinor)}</dd>
                  </div>
                ) : null}
                <div className="ck-lines__total">
                  <dt>Total</dt>
                  <dd aria-live="polite">{money(total)}</dd>
                </div>
              </dl>
            ) : (
              <p className="ck-copy">
                Choose a team and its division to see the total.
              </p>
            )}
            {quote.value?.taxAtPayment ? (
              <p className="ck-copy">Tax is added on the payment page.</p>
            ) : null}
            {quote.problem ? (
              <Notice role="alert" tone="warning">
                {quote.problem}
              </Notice>
            ) : null}
            {start.status === "error" ? (
              <Notice
                role="alert"
                title="Your teams aren’t entered"
                tone="danger"
              >
                {wordsOf(start.error, "Something didn’t work on our side.")}{" "}
                Nothing was charged.
              </Notice>
            ) : null}
            {signedIn ? (
              <div className="ce-agree">
                <Checkbox
                  checked={terms}
                  id="ce-terms"
                  label={
                    <>
                      I’m 18 or older, I enter these teams for my club, and I
                      agree to the {legalLink("terms")}. I have read the{" "}
                      {legalLink("privacy")}.
                    </>
                  }
                  onCheckedChange={(checked) => setTerms(checked === true)}
                />
                <Checkbox
                  checked={email}
                  label={
                    <>
                      <strong>Optional:</strong>{" "}
                      {MARKETING_SENTENCES["marketing-email"]}
                    </>
                  }
                  onCheckedChange={(checked) => setEmail(checked === true)}
                />
              </div>
            ) : null}
            <Button
              block
              className="ce-total__go"
              data-agent-confirm={confirmWords}
              disabled={!online}
              loading={start.pending || leaving}
              onClick={next}
              size="lg"
              variant="primary"
            >
              {!signedIn
                ? "Continue"
                : total > 0
                  ? `Pay ${formatMoney(total, currency)}`
                  : placed
                    ? `Enter ${teamsWords}`
                    : "Enter your teams"}
            </Button>
            {said ? (
              <p className="ce-said" role="alert">
                {said}
              </p>
            ) : null}
            {signedIn ? (
              <p className="ck-copy">
                One payment for every team. Places are held while you pay.
              </p>
            ) : (
              <p className="ck-copy">
                Next, a free Duna account so you can manage your teams.{" "}
                <a
                  href={`/sign-in?returnTo=${encodeURIComponent(returnTo)}`}
                  onClick={() => keepDraft(event.slug, draft)}
                >
                  I already have one
                </a>
              </p>
            )}
          </GlassCard>
        </Glass>
      </Surface>
      {/* On a phone the total and its one button stay in reach. */}
      <FloatingBar
        action={
          <Button
            data-agent-confirm={confirmWords}
            disabled={!online}
            loading={start.pending || leaving}
            onClick={next}
            variant="primary"
          >
            {signedIn && total > 0 ? "Pay" : "Continue"}
          </Button>
        }
        className="ce-bar"
        detail={teamsWords}
        label="Your entry"
        open={placed > 0}
        title={total > 0 ? formatMoney(total, currency) : "Free"}
      />
    </div>
  );
}

/** The server's price for these teams, a moment after they settle. */
function useQuote(
  teams: readonly {
    readonly divisionId: string;
    readonly name: string;
    readonly clubTeamId?: string;
  }[],
  sessionId: string,
) {
  const wanted = useDebouncedValue(JSON.stringify(teams));
  const { run } = useLatest();
  const [turn, setTurn] = useState(0);
  const [answer, setAnswer] = useState<{
    for: string;
    value?: ClubEntryQuote;
    problem?: string;
  }>();
  useEffect(() => {
    const asked = JSON.parse(wanted) as {
      divisionId: string;
      name: string;
      clubTeamId?: string;
    }[];
    if (!asked.length) return;
    void run(() => quoteAction({ sessionId, teams: asked })).then((outcome) => {
      if (outcome.status !== "ok") return;
      const result = outcome.value;
      setAnswer(
        result.ok
          ? { for: wanted, value: result.value }
          : { for: wanted, problem: result.message },
      );
    });
  }, [run, sessionId, turn, wanted]);
  const current = answer?.for === JSON.stringify(teams) ? answer : undefined;
  return {
    value: current?.value,
    problem: current?.problem,
    again: () => setTurn((now) => now + 1),
  };
}
