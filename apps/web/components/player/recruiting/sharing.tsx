"use client";

import type { RecruitingMine } from "@duna/api";
import { report } from "@duna/observability";
import {
  Button,
  Field,
  Input,
  Notice,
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

/** Who sees what. Only an adult player or a verified guardian changes it. */
export function Sharing({
  page,
  whose,
  onSaved,
}: {
  readonly page: RecruitingMine;
  readonly whose: Whose;
  readonly onSaved: (next: RecruitingMine) => void;
}) {
  const [sharing, setSharing] = useState(page.sharing);
  const set = (part: Partial<typeof sharing>) =>
    setSharing((current) => ({ ...current, ...part }));
  const family = sharing.contactRoute === "family";
  const [tried, setTried] = useState(false);
  const emailMissing =
    family && !/^\S+@\S+\.\S+$/.test(sharing.contactEmail.trim());
  const save = useAction(
    async ({ idempotencyKey }: { idempotencyKey: string }) =>
      unwrap(
        await saveRecruitingSharingAction({
          ...whose,
          sharing: { ...sharing, contactEmail: sharing.contactEmail.trim() },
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
        className="pp-form pr-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          setTried(true);
          if (!emailMissing) void save.run();
        }}
      >
        <Switch
          checked={sharing.sharesSchedule}
          description="Confirmed colleges see which tournaments are ahead, so they can come and watch."
          disabled={locked}
          label="Tournament schedule"
          onCheckedChange={(on) => set({ sharesSchedule: on })}
        />
        <Switch
          checked={sharing.sharesWithClub}
          description="Your club's staff see the list of colleges and how much interest there is."
          disabled={locked}
          label="Share the list with the club"
          onCheckedChange={(on) => set({ sharesWithClub: on })}
        />
        <Switch
          checked={sharing.listedPublicly}
          description="Anyone can read class, position, height and state. Juniors show as a first name and last initial. No club, film or contact."
          disabled={locked}
          label="Open listing on duna.coach"
          onCheckedChange={(on) => set({ listedPublicly: on })}
        />
        {page.clubs.length ? (
          <Field label="Club that colleges contact">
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
        <fieldset className="pr-set">
          <legend className="pp-label">How colleges reach you</legend>
          <RadioGroup
            aria-label="How colleges reach you"
            disabled={locked}
            onValueChange={(value) =>
              set({ contactRoute: value === "family" ? "family" : "club" })
            }
            value={sharing.contactRoute}
          >
            <RadioOption
              description="They get the club's recruiting contact only."
              label="Through the club"
              value="club"
            />
            <RadioOption
              description="The club first. They see your email once the rules allow messages to this class."
              label="The club, and your email when it's allowed"
              value="family"
            />
          </RadioGroup>
        </fieldset>
        {family ? (
          <Field
            error={
              tried && emailMissing ? "Write a full email address." : undefined
            }
            hint="For a junior, use a parent's or guardian's address."
            label="Email for colleges"
          >
            <Input
              autoComplete="email"
              disabled={locked}
              inputMode="email"
              maxLength={254}
              onChange={(event) => set({ contactEmail: event.target.value })}
              required
              type="email"
              value={sharing.contactEmail}
            />
          </Field>
        ) : null}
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
