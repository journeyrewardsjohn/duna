"use client";

import type { ClubEntry, ClubEntryLook, ClubEntryLookItem } from "@duna/api";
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
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { ClubMedia } from "../club/club-media";
import { findLookAction, keepLookAction } from "./actions";
import { keptWords, readingWords } from "./entry-model";
import { take, wordsOf } from "./take";

type Part = "logo" | "colors" | "photo" | "video";
const partLabel: Record<Part, string> = {
  logo: "Use this logo",
  colors: "Use these colors",
  photo: "Use this photo",
  video: "Use this video",
};

/**
 * What the club's own website says about it: its logo, colours, photo and
 * video, shown as its page will look, and its coaches and teams. The director
 * keeps all of it, some of it, or none. A site that asks tools not to read it
 * says so here, and the director, whose site it is, can allow it.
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

  // The website was given when the teams were entered: start at once.
  const started = useRef(false);
  const { run } = find;
  useEffect(() => {
    if (started.current || !entry.clubWebsite) return;
    if (look && look.status !== "none") return;
    started.current = true;
    void run(false);
  }, [entry.clubWebsite, look, run]);

  const later = (
    <Button onClick={onLater} variant="ghost">
      Do this later
    </Button>
  );

  if (find.pending || look?.status === "reading") {
    return (
      <div className="ck-stack">
        <div className="ce-reading" role="status">
          <RallyLoader label="Reading your website" size="sm" />
          <span>{readingWords(look?.progress)}</span>
        </div>
        <div className="ce-actions">
          <Button onClick={onLater} variant="ghost">
            Add players while Duna reads
          </Button>
        </div>
      </div>
    );
  }

  if (look?.status === "found") {
    return (
      <Found
        entry={entry}
        later={later}
        look={look}
        onKept={(kept) => onLook(kept, true)}
      />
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
            "Duna found nothing to use there. Try your home page, or add them in Duna HQ."}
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
          Read our website
        </Button>
        {later}
      </div>
    </form>
  );
}

/** Everything found is ticked; the director unticks what is wrong. */
function Found({
  entry,
  look,
  later,
  onKept,
}: {
  readonly entry: ClubEntry;
  readonly look: ClubEntryLook;
  readonly later: ReactNode;
  readonly onKept: (look: ClubEntryLook) => void;
}) {
  const [off, setOff] = useState<readonly string[]>([]);
  const uses = (id: string) => !off.includes(id);
  const set = (ids: readonly string[], on: boolean) =>
    setOff((now) => [
      ...now.filter((id) => !ids.includes(id)),
      ...(on ? [] : ids),
    ]);
  const has: Record<Part, boolean> = {
    logo: Boolean(look.logoUrl),
    colors: Boolean(look.primaryColor),
    photo: Boolean(look.photoUrl),
    video: Boolean(look.videoUrl),
  };
  const parts = (Object.keys(has) as Part[]).filter((part) => has[part]);
  const keeps = (part: Part) => has[part] && uses(part);
  const coaches = look.coaches ?? [];
  const teams = look.teams ?? [];
  const kept = (items: readonly ClubEntryLookItem[]) =>
    items.filter((item) => uses(item.id)).map((item) => item.id);
  const said = keptWords({
    look: parts.some(keeps),
    coaches: kept(coaches).length,
    teams: kept(teams).length,
  });
  const name = entry.club?.name ?? entry.clubName;
  const colour = keeps("colors") ? look.primaryColor : undefined;
  const accent = keeps("colors") ? look.accentColor : undefined;
  const photo = keeps("photo") ? look.photoUrl : undefined;

  const keep = useAction(
    async ({ idempotencyKey }) =>
      take(
        await keepLookAction({
          entryId: entry.id,
          logo: keeps("logo"),
          photo: keeps("photo"),
          video: keeps("video"),
          colors: keeps("colors"),
          coachIds: kept(coaches),
          teamIds: kept(teams),
          idempotencyKey,
        }),
      ),
    {
      messages: { success: "Your club is dressed and saved" },
      onSuccess: onKept,
      report: (error) => report(error, { event: "web.club_entry.keep_look" }),
    },
  );

  return (
    <Rise className="ck-stack">
      {parts.length ? (
        <div className="ce-look">
          <div
            aria-label={`How ${name} will look`}
            className="ce-lookcard"
            role="group"
            style={(colour ? { "--ce-club": colour } : {}) as CSSProperties}
          >
            {keeps("video") ? (
              <ClubMedia
                alt=""
                className="ce-lookcard__media"
                kind="video"
                poster={photo}
                url={look.videoUrl!}
              />
            ) : photo ? (
              <img alt="" referrerPolicy="no-referrer" src={photo} />
            ) : null}
            <span className="ce-lookcard__name">
              <ClubMark
                color={colour}
                decorative
                logo={keeps("logo") ? look.logoUrl : undefined}
                name={name}
                size="lg"
              />
              {name}
              <span className="ce-swatches">
                {[colour, accent]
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
            {parts.map((part) => (
              <Checkbox
                checked={uses(part)}
                key={part}
                label={partLabel[part]}
                onCheckedChange={(on) => set([part], on === true)}
              />
            ))}
          </div>
        </div>
      ) : null}
      {teams.length || coaches.length ? (
        <div className="ce-two">
          <FoundList
            hint="Added to your club, ready for players."
            items={teams}
            set={set}
            title="Your teams"
            uses={uses}
          />
          <FoundList
            hint="Added to your staff list. Nobody is written to, or shown yet."
            items={coaches}
            set={set}
            title="Your coaches"
            uses={uses}
          />
        </div>
      ) : null}
      {keep.status === "error" ? (
        <Notice role="alert" tone="danger">
          {wordsOf(keep.error, "Nothing was saved. Try that again.")}
        </Notice>
      ) : null}
      <div className="ce-actions">
        <Button
          {...keep.buttonProps}
          data-agent-confirm={`Adds ${said ?? "nothing"} to ${name} and its public page`}
          disabled={!said}
          size="lg"
          variant="primary"
        >
          {said ? `Use ${said}` : "Choose what to use"}
        </Button>
        {later}
      </div>
    </Rise>
  );
}

function FoundList({
  title,
  hint,
  items,
  uses,
  set,
}: {
  readonly title: string;
  readonly hint: string;
  readonly items: readonly ClubEntryLookItem[];
  readonly uses: (id: string) => boolean;
  readonly set: (ids: readonly string[], on: boolean) => void;
}) {
  const heading = useId();
  if (!items.length) return null;
  const all = items.every((item) => uses(item.id));
  return (
    <section aria-labelledby={heading} className="ce-found">
      <div className="ck-between">
        <h3 id={heading}>
          {title} <span className="ce-found__count">{items.length}</span>
        </h3>
        {items.length > 1 ? (
          <Button
            aria-label={`${all ? "Clear" : "Choose"} all: ${title}`}
            onClick={() =>
              set(
                items.map((item) => item.id),
                !all,
              )
            }
            size="sm"
            variant="ghost"
          >
            {all ? "Clear all" : "Choose all"}
          </Button>
        ) : null}
      </div>
      <p className="ck-copy">{hint}</p>
      <ul className="ck-rows">
        {items.map((item) => (
          <li key={item.id}>
            <Checkbox
              checked={uses(item.id)}
              label={
                <span className="ce-found__item">
                  <strong>{item.name}</strong>
                  {item.detail ? <small>{item.detail}</small> : null}
                  {item.note ? <small>{item.note}</small> : null}
                </span>
              }
              onCheckedChange={(on) => set([item.id], on === true)}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
