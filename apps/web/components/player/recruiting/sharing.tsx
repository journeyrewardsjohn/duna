"use client";

import type { RecruitingFamilyContact, RecruitingMine } from "@duna/api";
import { report } from "@duna/observability";
import {
  Button,
  Field,
  FilterChip,
  Icon,
  Input,
  Notice,
  PhoneInput,
  RadioGroup,
  RadioOption,
  Select,
  Switch,
  useAction,
} from "@duna/ui/tideline";
import { useState } from "react";
import { unwrap } from "../action-result";
import { saveRecruitingSharingAction } from "./actions";
import type { Whose } from "./recruiting-view";

type Route = RecruitingMine["sharing"]["contactRoute"];
type Family = Exclude<Route, "club">;

const isEmail = (value: string) => /^\S+@\S+\.\S+$/.test(value.trim());
const isMobile = (value: string) => /^\+[1-9]\d{7,14}$/.test(value);
const emailProblem = ({ email }: RecruitingFamilyContact) =>
  email.trim() && !isEmail(email) ? "Write a full email address." : undefined;
const phoneProblem = ({ phone }: RecruitingFamilyContact) =>
  phone && !isMobile(phone) ? "Write the whole mobile number." : undefined;
const reached = (contact: RecruitingFamilyContact) =>
  (Boolean(contact.email.trim()) && contact.emailToColleges) ||
  (Boolean(contact.phone) && contact.phoneToColleges);

/** Who sees what. Only an adult player or a verified guardian changes it. */
export function Sharing({
  page,
  name,
  isSelf,
  whose,
  onSaved,
}: {
  readonly page: RecruitingMine;
  readonly name: string;
  readonly isSelf: boolean;
  readonly whose: Whose;
  readonly onSaved: (next: RecruitingMine) => void;
}) {
  const [sharing, setSharing] = useState(page.sharing);
  const set = (part: Partial<typeof sharing>) =>
    setSharing((current) => ({ ...current, ...part }));
  const change = (family: Family, part: Partial<RecruitingFamilyContact>) =>
    setSharing((current) => ({
      ...current,
      [family]: { ...current[family], ...part },
    }));
  const [tried, setTried] = useState(false);
  const route = sharing.contactRoute;
  const unreached = route !== "club" && !reached(sharing[route]);
  const invalid =
    unreached ||
    [sharing.parent, sharing.player].some(
      (contact) => emailProblem(contact) || phoneProblem(contact),
    );
  const save = useAction(
    async ({ idempotencyKey }: { idempotencyKey: string }) =>
      unwrap(
        await saveRecruitingSharingAction({
          ...whose,
          sharing: {
            ...sharing,
            parent: { ...sharing.parent, email: sharing.parent.email.trim() },
            player: { ...sharing.player, email: sharing.player.email.trim() },
          },
          idempotencyKey,
        }),
      ),
    {
      messages: {
        success: "Sharing saved",
        error: (error) =>
          error instanceof Error ? error.message : "That didn’t save.",
      },
      onSuccess: onSaved,
      report: (error) =>
        report(error, { event: "web.recruiting.sharing_failed" }),
    },
  );
  const locked = !page.canAllow;
  const choose = (next: Route) => {
    // Choosing a person means colleges reach them: their email starts shared.
    if (next !== "club") {
      const contact = sharing[next];
      if (!contact.emailToColleges && !contact.phoneToColleges) {
        change(next, { emailToColleges: true });
      }
    }
    set({ contactRoute: next });
  };
  return (
    <section aria-labelledby="pr-sharing" className="pp-section">
      <h2 className="pp-h2" id="pr-sharing">
        Who sees what
      </h2>
      {locked ? (
        <Notice title="A parent or guardian decides this" tone="info">
          They change it from their own Duna account, on this same page.
        </Notice>
      ) : null}
      <form
        className="pr-share"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          setTried(true);
          if (!invalid) void save.run();
        }}
      >
        <div className="pr-card pr-switches">
          <Switch
            checked={sharing.sharesSchedule}
            description="Confirmed colleges see which tournaments are ahead, so they can come and watch."
            disabled={locked}
            label="Tournament schedule"
            onCheckedChange={(on) => set({ sharesSchedule: on })}
          />
          <Switch
            checked={sharing.sharesWithClub}
            description="The club's staff see the list of colleges and how much interest there is."
            disabled={locked}
            label="College list, with the club"
            onCheckedChange={(on) => set({ sharesWithClub: on })}
          />
          <Switch
            checked={sharing.listedPublicly}
            description="Anyone can read class, position, height, country and state. Juniors show as a first name and last initial. No club, film or contact."
            disabled={locked}
            label="Open listing on duna.coach"
            onCheckedChange={(on) => set({ listedPublicly: on })}
          />
        </div>

        <fieldset className="pr-card pr-set">
          <legend className="pr-legend">Who colleges write to first</legend>
          <RadioGroup
            aria-label="Who colleges write to first"
            disabled={locked}
            onValueChange={(value) => choose(value as Route)}
            value={route}
          >
            <RadioOption
              description="Coaches start with the club's recruiting contact."
              label="Through the club"
              value="club"
            />
            <RadioOption
              description="Coaches start with a parent or guardian."
              label={isSelf ? "Through my parent" : "Through a parent"}
              value="parent"
            />
            <RadioOption
              description={
                isSelf ? "Coaches write to you." : `Coaches write to ${name}.`
              }
              label={isSelf ? "Straight to me" : `Straight to ${name}`}
              value="player"
            />
          </RadioGroup>
          {page.clubs.length ? (
            <Field label="Club">
              <Select
                disabled={locked}
                onValueChange={(value) => set({ clubOrganizationId: value })}
                options={page.clubs.map((club) => ({
                  value: club.id,
                  label: club.name,
                }))}
                placeholder="Choose a club"
                value={sharing.clubOrganizationId}
              />
            </Field>
          ) : null}
        </fieldset>

        <ContactPanel
          // A guardian fills in their own details here, and the browser can help.
          autoFill={!isSelf}
          contact={sharing.parent}
          first={route === "parent"}
          locked={locked}
          onChange={(part) => change("parent", part)}
          title="Parent or guardian"
          tried={tried}
          unreached={route === "parent" && unreached}
          whose="parent"
        />
        <ContactPanel
          autoFill={isSelf}
          contact={sharing.player}
          first={route === "player"}
          locked={locked}
          onChange={(part) => change("player", part)}
          title={isSelf ? "You" : name}
          tried={tried}
          unreached={route === "player" && unreached}
          whose="player"
        />
        <p className="pr-fine">
          <Icon name="key" size="sm" />
          Colleges see an email only once their rules let them write to this
          class, and a mobile number once they may call.
        </p>
        {locked ? null : (
          <div className="pp-row-actions">
            <Button
              done={save.buttonProps.done}
              loading={save.buttonProps.loading}
              type="submit"
              variant="secondary"
            >
              Save who sees what
            </Button>
          </div>
        )}
      </form>
    </section>
  );
}

function ContactPanel({
  whose,
  title,
  contact,
  first,
  autoFill,
  locked,
  tried,
  unreached,
  onChange,
}: {
  readonly whose: Family;
  readonly title: string;
  readonly contact: RecruitingFamilyContact;
  readonly first: boolean;
  readonly autoFill: boolean;
  readonly locked: boolean;
  readonly tried: boolean;
  readonly unreached: boolean;
  readonly onChange: (part: Partial<RecruitingFamilyContact>) => void;
}) {
  const fill = (kind: string) =>
    autoFill ? `section-${whose} ${kind}` : "off";
  return (
    <fieldset className="pr-card pr-set">
      <legend className="pr-legend">
        {title}
        {first ? <span className="pr-legend__note">First choice</span> : null}
      </legend>
      {tried && unreached ? (
        <p className="pp-error" role="alert">
          Add an email or mobile number and let colleges see it.
        </p>
      ) : null}
      {whose === "parent" ? (
        <Field label="Name" optional>
          <Input
            autoComplete={fill("name")}
            disabled={locked}
            maxLength={120}
            onChange={(event) => onChange({ name: event.target.value })}
            value={contact.name}
          />
        </Field>
      ) : null}
      <div className="pr-reach">
        <Field
          error={tried ? emailProblem(contact) : undefined}
          label="Email"
          optional={!(first && !contact.phone)}
        >
          <Input
            autoComplete={fill("email")}
            disabled={locked}
            inputMode="email"
            maxLength={254}
            onChange={(event) => onChange({ email: event.target.value })}
            type="email"
            value={contact.email}
          />
        </Field>
        <SeenBy
          club={contact.emailToClub}
          colleges={contact.emailToColleges}
          disabled={locked || !contact.email.trim()}
          onClub={(on) => onChange({ emailToClub: on })}
          onColleges={(on) => onChange({ emailToColleges: on })}
          what={`${title}: email`}
        />
      </div>
      <div className="pr-reach">
        <Field
          error={tried ? phoneProblem(contact) : undefined}
          label="Mobile"
          optional
        >
          <PhoneInput
            autoComplete={fill("tel")}
            disabled={locked}
            onValueChange={(phone) => onChange({ phone })}
            value={contact.phone}
          />
        </Field>
        <SeenBy
          club={contact.phoneToClub}
          colleges={contact.phoneToColleges}
          disabled={locked || !contact.phone}
          onClub={(on) => onChange({ phoneToClub: on })}
          onColleges={(on) => onChange({ phoneToColleges: on })}
          what={`${title}: mobile`}
        />
      </div>
    </fieldset>
  );
}

/** Who may see one answer. Nobody, until somebody is pressed. */
function SeenBy({
  what,
  colleges,
  club,
  disabled,
  onColleges,
  onClub,
}: {
  readonly what: string;
  readonly colleges: boolean;
  readonly club: boolean;
  readonly disabled: boolean;
  readonly onColleges: (on: boolean) => void;
  readonly onClub: (on: boolean) => void;
}) {
  return (
    <div aria-label={`${what}, who sees it`} className="pr-seen" role="group">
      <span className="pr-seen__label">
        {disabled || colleges || club ? "Seen by" : "Seen by nobody"}
      </span>
      <FilterChip
        disabled={disabled}
        onPressedChange={onColleges}
        pressed={colleges}
      >
        Colleges
      </FilterChip>
      <FilterChip disabled={disabled} onPressedChange={onClub} pressed={club}>
        My club
      </FilterChip>
    </div>
  );
}
