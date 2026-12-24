"use client";

import type { ClubEntry, ClubEntryMyClubs } from "@duna/api";
import { report } from "@duna/observability";
import {
  Button,
  Checkbox,
  ClubMark,
  Field,
  Input,
  Notice,
  RadioGroup,
  RadioOption,
  useAction,
} from "@duna/ui/tideline";
import { type FormEvent, useState } from "react";
import { createClubAction, linkClubAction } from "./actions";
import { take, wordsOf } from "./take";

/**
 * The entry gets its club: one the director already runs, or a free one
 * made from what they typed when they entered. One press either way.
 */
export function ClubStep({
  entry,
  clubs,
  onDone,
}: {
  readonly entry: ClubEntry;
  readonly clubs: ClubEntryMyClubs["clubs"];
  readonly onDone: (entry: ClubEntry) => void;
}) {
  const [name, setName] = useState(entry.clubName);
  const [website, setWebsite] = useState(entry.clubWebsite ?? "");
  const [plays, setPlays] = useState<"indoor" | "beach" | "both">("indoor");
  const [agreed, setAgreed] = useState(false);
  const [tried, setTried] = useState(false);
  const create = useAction(
    async () =>
      take(
        await createClubAction({
          entryId: entry.id,
          name: name.trim(),
          ...(website.trim() ? { website: website.trim() } : {}),
          volleyballTypes: plays === "both" ? ["indoor", "beach"] : [plays],
          acceptTerms: true,
        }),
      ),
    {
      onSuccess: onDone,
      report: (error) => report(error, { event: "web.club_entry.create_club" }),
    },
  );
  const link = useAction<[string], ClubEntry>(
    async (_context, organizationId) =>
      take(await linkClubAction({ entryId: entry.id, organizationId })),
    {
      onSuccess: onDone,
      report: (error) => report(error, { event: "web.club_entry.link_club" }),
    },
  );
  const failed =
    create.status === "error"
      ? create.error
      : link.status === "error"
        ? link.error
        : undefined;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (name.trim().length < 2 || !agreed) return;
    void create.run();
  };

  return (
    <>
      {clubs.length ? (
        <div className="ck-options">
          {clubs.map((club) => (
            <div className="ck-row" key={club.id}>
              <ClubMark decorative logo={club.logoUrl} name={club.name} />
              <strong>{club.name}</strong>
              <Button
                disabled={create.pending}
                loading={link.pending}
                onClick={() => void link.run(club.id)}
                variant="secondary"
              >
                Use this club
              </Button>
            </div>
          ))}
        </div>
      ) : null}
      <form className="ck-stack" noValidate onSubmit={submit}>
        <div className="ce-two">
          <Field
            error={
              tried && name.trim().length < 2
                ? "Enter your club's name."
                : undefined
            }
            label="Club name"
          >
            <Input
              autoComplete="organization"
              maxLength={120}
              onChange={(event) => setName(event.currentTarget.value)}
              required
              value={name}
            />
          </Field>
          <Field
            hint="Duna finds your logo, colors and teams on it"
            label="Website"
            optional
          >
            <Input
              autoComplete="url"
              inputMode="url"
              maxLength={2000}
              onChange={(event) => setWebsite(event.currentTarget.value)}
              placeholder="yourclub.com"
              value={website}
            />
          </Field>
        </div>
        <RadioGroup
          aria-label="What your club plays"
          inline
          onValueChange={(value) => setPlays(value as typeof plays)}
          value={plays}
        >
          <RadioOption label="Indoor" value="indoor" />
          <RadioOption label="Beach" value="beach" />
          <RadioOption label="Both" value="both" />
        </RadioGroup>
        <div>
          <Checkbox
            checked={agreed}
            label={
              <>
                I run this club and agree to the{" "}
                <a href="/legal/hq-terms" rel="noreferrer" target="_blank">
                  Duna HQ Terms
                </a>{" "}
                and{" "}
                <a href="/legal/privacy" rel="noreferrer" target="_blank">
                  Privacy Policy
                </a>
              </>
            }
            onCheckedChange={(checked) => setAgreed(checked === true)}
          />
          {tried && !agreed ? (
            <p className="ce-said" role="alert">
              Agree to the terms to set up your club.
            </p>
          ) : null}
        </div>
        {failed ? (
          <Notice role="alert" tone="danger">
            {wordsOf(failed, "Your club wasn't set up. Try that again.")}
          </Notice>
        ) : null}
        <div className="ce-actions">
          <Button
            data-agent-confirm={`Creates a free Duna club named ${name.trim()}`}
            disabled={link.pending}
            loading={create.pending}
            size="lg"
            type="submit"
            variant="primary"
          >
            Create my free club
          </Button>
        </div>
      </form>
    </>
  );
}
