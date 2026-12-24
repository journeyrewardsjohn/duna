"use client";

/**
 * A club asked a player, or a junior's parent, to join on Duna
 * (`/join/club/[token]`). One decision for a player; a parent also says
 * which child it is about. The consent shown is the consent recorded.
 */
import type { ClubInvitationClaimResult, ClubInvitationPage } from "@duna/api";
import { report } from "@duna/observability";
import {
  Button,
  Checkbox,
  ClubMark,
  Field,
  Input,
  Notice,
  OutcomeMoment,
  RadioGroup,
  RadioOption,
  Rise,
  useAction,
} from "@duna/ui/tideline";
import { useState } from "react";
import { claimInvitationAction } from "@/components/club-entry/actions";
import { eventLine } from "@/components/club-entry/event-words";
import { take, wordsOf } from "@/components/club-entry/take";
import { type JoinFact, JoinFrame } from "./join-frame";
import { JoinClosed, JoinRefused } from "./join-states";

const NEW_CHILD = "new";
const relationships = ["Parent", "Legal guardian"] as const;

export interface HouseholdChild {
  readonly personId: string;
  readonly name: string;
}

export function ClubInvitation({
  invitation,
  token,
  viewer,
  householdChildren,
  sample = false,
}: {
  readonly invitation: ClubInvitationPage;
  readonly token: string;
  readonly viewer: { readonly signedIn: boolean; readonly name?: string };
  readonly householdChildren: readonly HouseholdChild[];
  /** What a director sees from the email's preview: nothing can be sent. */
  readonly sample?: boolean;
}) {
  const { club, event, playerFirstName: first, teamName } = invitation;
  const parent = invitation.recipient === "guardian";
  const [childId, setChildId] = useState(
    householdChildren.find((child) =>
      child.name.toLowerCase().startsWith(first.toLowerCase()),
    )?.personId ?? NEW_CHILD,
  );
  const [birthDate, setBirthDate] = useState("");
  const [relationship, setRelationship] = useState<string>(relationships[0]);
  const [agreed, setAgreed] = useState(false);
  const [tried, setTried] = useState(false);
  const [done, setDone] = useState<ClubInvitationClaimResult>();
  const newChild = parent && childId === NEW_CHILD;
  const ready = !newChild || (Boolean(birthDate) && agreed);
  const here = `/join/club/${encodeURIComponent(token)}`;
  const signIn = `/sign-in?returnTo=${encodeURIComponent(here)}`;
  const signUp = `/sign-up?returnTo=${encodeURIComponent(here)}`;

  const claim = useAction(
    async () =>
      take(
        await claimInvitationAction({
          token,
          ...(parent && !newChild ? { childPersonId: childId } : {}),
          ...(newChild
            ? { child: { birthDate, relationship, consentConfirmed: true } }
            : {}),
        }),
      ),
    {
      onSuccess: setDone,
      report: (error) => report(error, { event: "web.join.club_claim_failed" }),
    },
  );
  const open = invitation.status === "open" && !done;
  const team = teamName ? `${club.name} ${teamName}` : club.name;

  if (done) {
    return (
      <JoinFrame
        from={club.name}
        lead={
          event
            ? `${event.title}, ${eventLine(event)}. ${parent ? `${first}’s` : "Your"} schedule and results will be here.`
            : `${parent ? first : "You"} can now see everything ${club.name} shares with its players.`
        }
        title={parent ? `${first} is on the team.` : "You’re on the team."}
      >
        <OutcomeMoment kind="rally" powder size="md" />
        {done.guardianReview ? (
          <Notice role="status" tone="info">
            Duna still checks that you are {first}’s parent or guardian. You can
            follow the tournament in the meantime.
          </Notice>
        ) : null}
        <div className="jn-actions">
          <Button
            href={done.eventSlug ? `/app/events/${done.eventSlug}` : "/app"}
            size="lg"
            variant="primary"
          >
            {done.eventSlug ? "See the tournament" : "Open Duna"}
          </Button>
          {parent ? null : (
            <Button href="/app/profile" size="lg" variant="secondary">
              Finish your profile
            </Button>
          )}
        </div>
      </JoinFrame>
    );
  }

  const facts: JoinFact[] = [
    ...(event
      ? [
          {
            icon: "calendar" as const,
            title: event.title,
            text: eventLine(event),
          },
        ]
      : []),
    {
      icon: "users",
      title: team,
      text: `Invited by ${invitation.inviterName}`,
    },
    {
      icon: "check",
      title: "Free for players and families",
      text: "Schedules, results, match video and a Duna Rating.",
    },
  ];

  return (
    <JoinFrame
      facts={facts}
      from={
        <span className="jn-club">
          <ClubMark
            color={club.primaryColor ?? null}
            decorative
            logo={club.logoUrl ?? null}
            name={club.name}
            size="md"
          />
          {club.name}
        </span>
      }
      lead={
        parent
          ? `${club.name} entered ${first}’s team${event ? ` in ${event.title}` : ""}. Register ${first} on Duna to finish.`
          : `${club.name} entered your team${event ? ` in ${event.title}` : ""}. Create your free account to finish.`
      }
      title={
        invitation.status === "open"
          ? parent
            ? `Register ${first}.`
            : `${first}, finish your registration.`
          : `${club.name} on Duna.`
      }
    >
      {sample ? (
        <Notice title="This is a sample" tone="info">
          Families see this page with their own player’s name. Nothing here can
          be sent.
        </Notice>
      ) : null}
      {claim.status === "error" ? (
        <JoinRefused
          message={wordsOf(claim.error, "This invitation wasn't accepted.")}
          reference={claim.reference}
          signInHref={signIn}
        />
      ) : null}
      {open && !viewer.signedIn ? (
        <div className="jn-actions">
          <Button href={signUp} size="lg" variant="primary">
            Create free account
          </Button>
          <Button href={signIn} size="lg" variant="secondary">
            I have an account
          </Button>
        </div>
      ) : null}
      {open && viewer.signedIn ? (
        <form
          className="jn-fields"
          noValidate
          onSubmit={(submit) => {
            submit.preventDefault();
            setTried(true);
            if (ready && !sample) void claim.run();
          }}
        >
          {parent && householdChildren.length ? (
            <Field label={`Which player is ${first}?`}>
              <RadioGroup
                onValueChange={(value) => setChildId(String(value))}
                value={childId}
              >
                {householdChildren.map((child) => (
                  <RadioOption
                    key={child.personId}
                    label={child.name}
                    value={child.personId}
                  />
                ))}
                <RadioOption
                  description="Not on Duna yet"
                  label={first}
                  value={NEW_CHILD}
                />
              </RadioGroup>
            </Field>
          ) : null}
          {newChild ? (
            <>
              <div className="jn-pair">
                <Field
                  error={
                    tried && !birthDate
                      ? `Enter ${first}’s birth date.`
                      : undefined
                  }
                  label={`${first}’s birth date`}
                >
                  <Input
                    autoComplete="off"
                    onChange={(change) =>
                      setBirthDate(change.currentTarget.value)
                    }
                    required
                    type="date"
                    value={birthDate}
                  />
                </Field>
                <Field label="You are their">
                  <RadioGroup
                    inline
                    onValueChange={(value) => setRelationship(String(value))}
                    value={relationship}
                  >
                    {relationships.map((words) => (
                      <RadioOption key={words} label={words} value={words} />
                    ))}
                  </RadioGroup>
                </Field>
              </div>
              <div className="jn-consent">
                <Checkbox
                  checked={agreed}
                  label={invitation.consentText}
                  onCheckedChange={(checked) => setAgreed(checked === true)}
                />
              </div>
              {tried && !agreed ? (
                <p className="jn-problem" role="alert">
                  Tick the box to confirm you are {first}’s parent or guardian.
                </p>
              ) : null}
            </>
          ) : null}
          <div className="jn-actions">
            <Button
              data-agent-confirm={
                parent
                  ? `Registers a child with ${club.name} and records a parent's consent`
                  : `Joins ${club.name} with this account`
              }
              disabled={sample}
              loading={claim.showPending}
              size="lg"
              type="submit"
              variant="primary"
            >
              {parent ? `Register ${first}` : `Join ${club.name}`}
            </Button>
          </div>
          {viewer.name ? (
            <p className="td-meta">
              Signed in as {viewer.name}. <a href={signIn}>Not you?</a>
            </p>
          ) : null}
        </form>
      ) : null}
      <JoinClosed
        expired={`Ask ${club.name} to send a new one.`}
        status={invitation.status}
      />
      {invitation.status === "claimed" && !done ? (
        <Rise>
          <Notice
            role="status"
            title="This invitation was already accepted"
            tone="positive"
          >
            If that was you, the tournament is in your bookings. If it wasn’t,
            ask {club.name} for a new one.
            <div className="jn-actions">
              <Button href="/app" size="sm" variant="primary">
                Open Duna
              </Button>
            </div>
          </Notice>
        </Rise>
      ) : null}
    </JoinFrame>
  );
}
