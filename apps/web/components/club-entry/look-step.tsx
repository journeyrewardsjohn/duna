"use client";

import type { ClubEntry, ClubEntryLook } from "@duna/api";
import { report } from "@duna/observability";
import {
  Button,
  Checkbox,
  ClubMark,
  Field,
  Input,
  Notice,
  RallyLoader,
  Rise,
  useAction,
} from "@duna/ui/tideline";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { findLookAction, keepLookAction } from "./actions";
import { take, wordsOf } from "./take";

/**
 * The club's logo, colours and photo, found on its own website and shown as
 * its page will look. The director keeps all of it, some of it, or none. A
 * site that asks tools not to read it says so here, and the director, whose
 * site it is, can allow it.
 */
export function LookStep({
  entry,
  look,
  onLook,
  onLater,
}: {
  readonly entry: ClubEntry;
  readonly look: ClubEntryLook | undefined;
  readonly onLook: (look: ClubEntryLook, kept: boolean) => void;
  readonly onLater: () => void;
}) {
  const [website, setWebsite] = useState(entry.clubWebsite ?? "");
  const [use, setUse] = useState({ logo: true, photo: true, colors: true });
  const find = useAction(
    async (_context, allowReading: boolean) =>
      take(
        await findLookAction({
          entryId: entry.id,
          website: website.trim(),
          ...(allowReading ? { allowReading: true } : {}),
        }),
      ),
    {
      onSuccess: (found) => onLook(found, false),
      report: (error) => report(error, { event: "web.club_entry.find_look" }),
    },
  );
  const keep = useAction(
    async ({ idempotencyKey }) =>
      take(
        await keepLookAction({
          entryId: entry.id,
          logo: use.logo && Boolean(look?.logoUrl),
          photo: use.photo && Boolean(look?.photoUrl),
          colors: use.colors && Boolean(look?.primaryColor),
          idempotencyKey,
        }),
      ),
    {
      messages: { success: "Your club's look is saved" },
      onSuccess: (saved) => onLook(saved, true),
      report: (error) => report(error, { event: "web.club_entry.keep_look" }),
    },
  );

  // The website was given when the teams were entered: start at once.
  const started = useRef(false);
  const { run } = find;
  useEffect(() => {
    if (started.current || !entry.clubWebsite) return;
    if (look && look.status !== "none") return;
    started.current = true;
    void run(false);
  }, [entry.clubWebsite, look, run]);

  const name = entry.club?.name ?? entry.clubName;
  const later = (
    <Button onClick={onLater} variant="ghost">
      Do this later
    </Button>
  );

  if (find.pending || look?.status === "reading") {
    return (
      <div className="ce-reading" role="status">
        <RallyLoader label="Reading your website" size="sm" />
        <span>Looking for your logo, colors and photos…</span>
      </div>
    );
  }

  if (look?.status === "found") {
    const nothing =
      !(use.logo && look.logoUrl) &&
      !(use.photo && look.photoUrl) &&
      !(use.colors && look.primaryColor);
    const colour = use.colors ? look.primaryColor : undefined;
    return (
      <Rise className="ce-look">
        <div
          aria-label={`How ${name} will look`}
          className="ce-lookcard"
          role="img"
          style={(colour ? { "--ce-club": colour } : {}) as CSSProperties}
        >
          {use.photo && look.photoUrl ? (
            <img alt="" referrerPolicy="no-referrer" src={look.photoUrl} />
          ) : null}
          <span className="ce-lookcard__name">
            <ClubMark
              color={colour}
              decorative
              logo={use.logo ? look.logoUrl : undefined}
              name={name}
              size="lg"
            />
            {name}
            <span className="ce-swatches">
              {[colour, use.colors ? look.accentColor : undefined]
                .filter((value) => value !== undefined)
                .map((value) => (
                  <span
                    key={value}
                    style={{ "--ce-swatch": value } as CSSProperties}
                  />
                ))}
            </span>
          </span>
        </div>
        <div className="ce-look__choices">
          <p className="ck-copy">
            Found on your website. It dresses your club’s page, schedules and
            invitations.
          </p>
          {look.logoUrl ? (
            <Checkbox
              checked={use.logo}
              label="Use this logo"
              onCheckedChange={(on) => setUse({ ...use, logo: on === true })}
            />
          ) : null}
          {look.primaryColor ? (
            <Checkbox
              checked={use.colors}
              label="Use these colors"
              onCheckedChange={(on) => setUse({ ...use, colors: on === true })}
            />
          ) : null}
          {look.photoUrl ? (
            <Checkbox
              checked={use.photo}
              label="Use this photo"
              onCheckedChange={(on) => setUse({ ...use, photo: on === true })}
            />
          ) : null}
          {keep.status === "error" ? (
            <Notice role="alert" tone="danger">
              {wordsOf(keep.error, "Your look wasn't saved. Try that again.")}
            </Notice>
          ) : null}
          <div className="ce-actions">
            <Button
              {...keep.buttonProps}
              data-agent-confirm={`Shows this logo, photo and colors on ${name}'s public page`}
              disabled={nothing}
              variant="primary"
            >
              Use this look
            </Button>
            {later}
          </div>
        </div>
      </Rise>
    );
  }

  if (look?.status === "not-configured") {
    return (
      <div className="ck-stack">
        <Notice tone="info">
          Reading websites isn’t set up here yet. You can add your logo and
          colors in Duna HQ.
        </Notice>
        <div className="ce-actions">
          <Button onClick={onLater} variant="primary">
            Continue to your players
          </Button>
        </div>
      </div>
    );
  }

  const permission = look?.status === "needs-permission";
  return (
    <form
      className="ck-stack"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (website.trim().length > 3) void find.run(false);
      }}
    >
      {permission ? (
        <Notice
          action={
            <Button onClick={() => void find.run(true)} size="sm">
              Allow Duna to read it
            </Button>
          }
          role="status"
          title="Your website asks automated tools not to read it"
          tone="info"
        >
          It’s your club’s site, so you can allow Duna to read it this once.
        </Notice>
      ) : null}
      {look?.status === "nothing-found" || look?.status === "failed" ? (
        <Notice role="status" tone="info">
          {look.message ??
            "Duna found no logo or colors there. Try your home page, or add them in Duna HQ."}
        </Notice>
      ) : null}
      {find.status === "error" ? (
        <Notice role="alert" tone="danger">
          {wordsOf(find.error, "Your website couldn't be read. Try again.")}
        </Notice>
      ) : null}
      <Field label="Club website">
        <Input
          autoComplete="url"
          inputMode="url"
          maxLength={2000}
          onChange={(event) => setWebsite(event.currentTarget.value)}
          placeholder="yourclub.com"
          required
          value={website}
        />
      </Field>
      <div className="ce-actions">
        <Button
          disabled={website.trim().length < 4}
          type="submit"
          variant={permission ? "secondary" : "primary"}
        >
          Find our look
        </Button>
        {later}
      </div>
    </form>
  );
}
