"use client";

import {
  isJuniorOn,
  type RosterProblem,
  rosterProblems,
} from "@duna/core/club-roster-draft";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { cx } from "../base/cx";
import { Icon } from "../base/icons";
import { Button } from "../button/button";
import { Field, Input } from "../field/field";
import { AutosaveStatus } from "../form/form";
import { createIdempotencyKey, errorMessage } from "../interactions/errors";
import { useLeaveGuard } from "../interactions/kit-hooks";
import { AUTOSAVE_DELAY_MS } from "../interactions/timing";
import { NumberChange } from "../motion/motion";
import { riseClassName } from "../motion/verbs";
import { Select } from "../select/select";
import { Chip, Notice } from "../surfaces/surfaces";
import { undoToast } from "../toast/notify";
import { Switch } from "../toggles/toggles";
import { DunaBadge } from "./duna-badge";
import { RosterPersonDialog } from "./person-dialog";
import {
  changeTeam,
  collegeWords,
  count,
  dropPerson,
  givePlace,
  inRosterOrder,
  inviteEmail,
  isBlocking,
  problemWords,
  putPerson,
  roleWords,
  type RosterDraftValue,
  type RosterImportView,
  type RosterPersonValue,
  type RosterTeamValue,
  tallyTeam,
} from "./roster-core";
import { RosterSources } from "./roster-sources";

export interface RosterPlace {
  readonly id: string;
  readonly name: string;
  readonly divisionName: string;
}

export interface RosterReviewProps {
  value: RosterImportView;
  /** Places in a tournament that wait for a roster. */
  places?: readonly RosterPlace[];
  /** Said where the places are chosen: "Harbor Winter Classic". */
  eventTitle?: string;
  website?: string;
  now: Date;
  onFile: (file: File) => Promise<RosterImportView>;
  onText: (text: string) => Promise<RosterImportView>;
  onWebsite: (url: string, allowReading: boolean) => Promise<RosterImportView>;
  onSave: (
    draft: RosterDraftValue,
    version: number,
  ) => Promise<RosterImportView>;
  /** Creates or updates the teams, and hands the rosters in for their places. */
  onKeep: (version: number) => Promise<void>;
  /** Shown beside the primary action: "Do this later". */
  secondary?: ReactNode;
  className?: string;
}

/**
 * A director checks what Duna found before anything is kept: teams, players,
 * numbers, class years, colleges and who to invite. Every change is saved as
 * it is made; nothing reaches the club or the tournament until the last
 * button. Shared by the entry pages and HQ.
 */
export function RosterReview({
  value,
  places = [],
  eventTitle,
  website,
  now,
  onFile,
  onText,
  onWebsite,
  onSave,
  onKeep,
  secondary,
  className,
}: RosterReviewProps) {
  const [draft, setDraft] = useState<RosterDraftValue>(value.draft);
  const [view, setView] = useState(value);
  const [save, setSave] = useState<{
    status: "idle" | "dirty" | "saving" | "saved" | "error";
    savedAt: number | null;
    problem?: string;
  }>({ status: "idle", savedAt: null });
  const [keeping, setKeeping] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [editing, setEditing] = useState<{
    teamId: string;
    person?: RosterPersonValue;
  }>();
  const [toggled, setToggled] = useState<Record<string, boolean>>({});

  const draftNow = useRef(draft);
  const version = useRef(value.version);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const line = useRef<Promise<unknown>>(Promise.resolve());
  const sendDraft = useRef(onSave);
  useEffect(() => {
    sendDraft.current = onSave;
  });
  useEffect(() => () => clearTimeout(timer.current), []);
  useLeaveGuard(save.status === "dirty" || save.status === "error");

  /** Everything that touches the import runs in one line, never at once. */
  const inLine = useCallback(<T,>(work: () => Promise<T>): Promise<T> => {
    const next = line.current.then(work, work);
    line.current = next.catch(() => undefined);
    return next;
  }, []);

  const saveNow = useCallback(async () => {
    clearTimeout(timer.current);
    if (!dirty.current) return;
    dirty.current = false;
    setSave((current) => ({ ...current, status: "saving" }));
    try {
      const saved = await sendDraft.current(draftNow.current, version.current);
      version.current = saved.version;
      setView(saved);
      setSave({
        status: dirty.current ? "dirty" : "saved",
        savedAt: Date.now(),
      });
    } catch (error) {
      dirty.current = true;
      setSave((current) => ({
        ...current,
        status: "error",
        problem: errorMessage(error, "Your changes aren't saved yet."),
      }));
      throw error;
    }
  }, []);

  const change = (next: RosterDraftValue) => {
    draftNow.current = next;
    setDraft(next);
    dirty.current = true;
    setProblem(undefined);
    setSave((current) => ({ ...current, status: "dirty" }));
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      void inLine(saveNow).catch(() => undefined);
    }, AUTOSAVE_DELAY_MS);
  };

  /** Unsaved changes go first, so what a file adds never overwrites them. */
  const addSource = (read: () => Promise<RosterImportView>) =>
    inLine(async () => {
      await saveNow();
      const found = await read();
      version.current = found.version;
      setView(found);
      // Someone typed while the file was read: their words win over it.
      const mine = dirty.current ? draftNow.current : undefined;
      const next = mine
        ? {
            teams: found.draft.teams.map((team) => {
              const kept = mine.teams.find((entry) => entry.id === team.id);
              if (!kept) return team;
              const known = new Set(kept.people.map((person) => person.id));
              return {
                ...kept,
                people: [
                  ...kept.people,
                  ...team.people.filter((person) => !known.has(person.id)),
                ],
              };
            }),
          }
        : found.draft;
      draftNow.current = next;
      setDraft(next);
    });

  const problems = useMemo(() => rosterProblems(draft, now), [draft, now]);
  const onDuna = useMemo(() => new Set(view.onDuna), [view.onDuna]);
  const tallies = draft.teams.map((team) => tallyTeam(team, problems, onDuna));
  const kept = draft.teams.filter(
    (team) => team.included && team.people.length,
  );
  const players = draft.teams.reduce(
    (sum, team, index) => sum + (team.included ? tallies[index]!.players : 0),
    0,
  );
  const blocking = tallies.reduce((sum, tally) => sum + tally.blocking, 0);
  const without = tallies.reduce(
    (sum, tally, index) =>
      sum + (draft.teams[index]!.included ? tally.withoutEmail : 0),
    0,
  );
  const joined = tallies.reduce((sum, tally) => sum + tally.onDuna, 0);
  const waiting = places.filter(
    (place) =>
      !draft.teams.some(
        (team) => team.included && team.entryTeamId === place.id,
      ),
  );

  const keep = async () => {
    if (keeping) return;
    if (blocking) {
      const first = draft.teams.find((_, index) => tallies[index]!.blocking);
      if (first) {
        setToggled((current) => ({ ...current, [first.id]: true }));
        requestAnimationFrame(() =>
          document
            .getElementById(`td-roster-${first.id}`)
            ?.scrollIntoView({ block: "start", behavior: "smooth" }),
        );
      }
      setProblem(
        `${count(blocking, "person needs", "people need")} a look first: a number or a name is used twice on one team.`,
      );
      return;
    }
    setKeeping(true);
    setProblem(undefined);
    try {
      await inLine(async () => {
        await saveNow();
        await onKeep(version.current);
      });
    } catch (error) {
      setProblem(
        errorMessage(error, "The rosters weren't kept. Try that again."),
      );
    } finally {
      setKeeping(false);
    }
  };

  const editingTeam = draft.teams.find((team) => team.id === editing?.teamId);
  const found = draft.teams.length > 0;

  return (
    <div className={cx("td-roster", className)}>
      <RosterSources
        first={!found}
        onFile={(file) => addSource(() => onFile(file))}
        onText={(text) => addSource(() => onText(text))}
        onWebsite={(url, allow) => addSource(() => onWebsite(url, allow))}
        readsDocuments={view.readsDocuments}
        readsWebsites={view.readsWebsites}
        sources={view.sources}
        website={website}
      />

      {found ? (
        <>
          <div className="td-roster__sum" role="status">
            <p className="td-roster__sumline">
              <strong>
                <NumberChange value={kept.length} />{" "}
                {kept.length === 1 ? "team" : "teams"}
              </strong>
              <strong>
                <NumberChange value={players} />{" "}
                {players === 1 ? "player" : "players"}
              </strong>
              {joined ? (
                <span className="td-roster__onduna">
                  <DunaBadge label="" /> {joined} already on Duna
                </span>
              ) : null}
            </p>
            <AutosaveStatus
              onRetry={() => void inLine(saveNow).catch(() => undefined)}
              savedAt={save.savedAt}
              status={save.status}
            />
          </div>
          {save.status === "error" && save.problem ? (
            <Notice role="alert" tone="warning">
              {save.problem}
            </Notice>
          ) : null}
          <div className="td-roster__teams">
            {draft.teams.map((team, index) => {
              const tally = tallies[index]!;
              const open =
                toggled[team.id] ??
                (team.included && (draft.teams.length <= 3 || index === 0));
              return (
                <TeamCard
                  eventTitle={eventTitle}
                  key={team.id}
                  now={now}
                  onAdd={() => setEditing({ teamId: team.id })}
                  onChange={(next) =>
                    change(changeTeam(draftNow.current, team.id, () => next))
                  }
                  onDuna={onDuna}
                  onOpenPerson={(person) =>
                    setEditing({ teamId: team.id, person })
                  }
                  onPlace={(place) =>
                    change(givePlace(draftNow.current, team.id, place))
                  }
                  onToggle={() =>
                    setToggled((current) => ({ ...current, [team.id]: !open }))
                  }
                  open={open}
                  places={places}
                  problems={problems}
                  tally={tally}
                  team={team}
                />
              );
            })}
          </div>

          {waiting.length && places.length ? (
            <Notice tone="info">
              No roster yet for {waiting.map((place) => place.name).join(", ")}.
              You can keep these teams now and add the rest later.
            </Notice>
          ) : null}
          {problem ? (
            <Notice role="alert" tone="danger">
              {problem}
            </Notice>
          ) : null}

          <div className="td-roster__end">
            <p className="td-roster__note">
              {without
                ? `${count(without, "player has", "players have")} no email yet. You can add it when you invite them.`
                : "Nothing is emailed yet. You choose who to invite next."}
            </p>
            <div className="td-roster__actions">
              {secondary}
              <Button
                data-agent-confirm={`Keeps ${count(kept.length, "team")} and ${count(players, "player")}${eventTitle ? ` and hands their rosters in for ${eventTitle}` : ""}`}
                disabled={!kept.length}
                loading={keeping}
                onClick={() => void keep()}
                size="lg"
                variant="primary"
              >
                Keep {count(kept.length, "team")} and {count(players, "player")}
              </Button>
            </div>
          </div>
        </>
      ) : null}

      <RosterPersonDialog
        junior={
          editingTeam
            ? isJuniorOn(
                editingTeam,
                editing?.person ?? { role: "player" },
                now,
              )
            : true
        }
        newId={createIdempotencyKey}
        onClose={() => setEditing(undefined)}
        onRemove={
          editing?.person && editingTeam
            ? () => {
                const before = draftNow.current;
                const { name, id } = editing.person!;
                change(dropPerson(before, editingTeam.id, id));
                setEditing(undefined);
                undoToast(`${name} removed from ${editingTeam.name}`, {
                  onUndo: () =>
                    change(
                      putPerson(
                        draftNow.current,
                        editingTeam.id,
                        editing.person!,
                      ),
                    ),
                });
              }
            : undefined
        }
        onSave={(person) => {
          if (editing)
            change(putPerson(draftNow.current, editing.teamId, person));
        }}
        open={Boolean(editing && editingTeam)}
        person={editing?.person}
        teamName={editingTeam?.name ?? ""}
      />
    </div>
  );
}

const NO_PLACE = "none";

function TeamCard({
  team,
  tally,
  open,
  places,
  eventTitle,
  problems,
  onDuna,
  now,
  onToggle,
  onChange,
  onPlace,
  onAdd,
  onOpenPerson,
}: {
  team: RosterTeamValue;
  tally: ReturnType<typeof tallyTeam>;
  open: boolean;
  places: readonly RosterPlace[];
  eventTitle?: string;
  problems: Record<string, RosterProblem[]>;
  onDuna: ReadonlySet<string>;
  now: Date;
  onToggle: () => void;
  onChange: (team: RosterTeamValue) => void;
  onPlace: (place: string | undefined) => void;
  onAdd: () => void;
  onOpenPerson: (person: RosterPersonValue) => void;
}) {
  const body = useId();
  const place = places.find((entry) => entry.id === team.entryTeamId);
  return (
    <section
      aria-label={team.name}
      className={riseClassName({}, "td-rosterteam")}
      data-out={team.included ? undefined : ""}
      id={`td-roster-${team.id}`}
    >
      <div className="td-rosterteam__head">
        <button
          aria-controls={body}
          aria-expanded={open}
          className="td-rosterteam__toggle"
          onClick={onToggle}
          type="button"
        >
          <Icon
            className="td-rosterteam__chev"
            name={open ? "chevron-down" : "chevron-right"}
          />
          <span className="td-rosterteam__names">
            <span className="td-rosterteam__name">{team.name}</span>
            <span className="td-rosterteam__meta">
              {team.included
                ? [
                    count(tally.players, "player"),
                    tally.staff
                      ? count(tally.staff, "coach", "coaches")
                      : undefined,
                    place ? place.divisionName : undefined,
                  ]
                    .filter(Boolean)
                    .join(" · ")
                : "Left out"}
            </span>
          </span>
          {tally.blocking ? (
            <Chip kind="status" tone="warning">
              {tally.blocking} to check
            </Chip>
          ) : null}
        </button>
        <Switch
          aria-label={`Keep ${team.name}`}
          checked={team.included}
          onCheckedChange={(included) => onChange({ ...team, included })}
        />
      </div>
      {open && team.included ? (
        <div className="td-rosterteam__body" id={body}>
          <div className="td-rosterteam__facts">
            <Field confirm={false} label="Team name">
              <TeamNameInput
                name={team.name}
                onName={(name) => onChange({ ...team, name })}
              />
            </Field>
            {places.length ? (
              <Field
                confirm={false}
                label={eventTitle ? `Plays at ${eventTitle} as` : "Plays as"}
              >
                <Select
                  onValueChange={(next) =>
                    onPlace(next && next !== NO_PLACE ? next : undefined)
                  }
                  options={[
                    ...places.map((entry) => ({
                      value: entry.id,
                      label: `${entry.name} · ${entry.divisionName}`,
                    })),
                    { value: NO_PLACE, label: "Not in this tournament" },
                  ]}
                  value={team.entryTeamId ?? NO_PLACE}
                />
              </Field>
            ) : null}
          </div>
          <ul aria-label={`${team.name} roster`} className="td-rosterlist">
            {inRosterOrder(team.people).map((person) => (
              <RosterPersonRow
                key={person.id}
                onDuna={onDuna.has(person.id)}
                onOpen={() => onOpenPerson(person)}
                person={person}
                problems={problems[person.id] ?? []}
                email={
                  person.role === "player"
                    ? inviteEmail(team, person, now)
                    : person.playerEmail
                }
              />
            ))}
          </ul>
          <div>
            <Button
              icon={<Icon name="plus" />}
              onClick={onAdd}
              size="sm"
              variant="secondary"
            >
              Add a person
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

/** Can be emptied while it is retyped; an empty name is never saved. */
function TeamNameInput({
  name,
  onName,
}: {
  name: string;
  onName: (name: string) => void;
}) {
  const [text, setText] = useState(name);
  return (
    <Input
      autoComplete="off"
      maxLength={80}
      onBlur={() => {
        if (!text.trim()) setText(name);
      }}
      onChange={(event) => {
        const next = event.currentTarget.value;
        setText(next);
        if (next.trim()) onName(next.trim());
      }}
      value={text}
    />
  );
}

/** One person on a team's list; opens them. */
export function RosterPersonRow({
  person,
  email,
  problems = [],
  onDuna,
  onOpen,
}: {
  person: RosterPersonValue;
  email?: string;
  problems?: readonly RosterProblem[];
  onDuna: boolean;
  /** Absent: shown only. */
  onOpen?: () => void;
}) {
  const facts = [
    person.role === "player" ? person.position : roleWords(person.role),
    person.isCaptain ? "Captain" : undefined,
    person.graduationYear ? `Class of ${person.graduationYear}` : undefined,
    collegeWords(person),
  ].filter(Boolean);
  const loud = problems.filter(isBlocking);
  const quiet = problems.filter((problem) => !isBlocking(problem));
  return (
    <li>
      <button
        className="td-rosterrow"
        disabled={!onOpen}
        onClick={onOpen}
        type="button"
      >
        <span className="td-rosterrow__no">
          {person.jerseyNumber ?? (person.role === "player" ? "–" : "")}
        </span>
        <span className="td-rosterrow__who">
          <span className="td-rosterrow__name">
            {person.name}
            {onDuna ? <DunaBadge /> : null}
          </span>
          {facts.length ? (
            <span className="td-rosterrow__meta">{facts.join(" · ")}</span>
          ) : null}
        </span>
        <span className="td-rosterrow__mail">{email}</span>
        <span className="td-rosterrow__flags">
          {loud.map((problem) => (
            <Chip key={problem} kind="status" tone="warning">
              {problemWords[problem]}
            </Chip>
          ))}
          {quiet.map((problem) => (
            <span className="td-rosterrow__quiet" key={problem}>
              {problemWords[problem]}
            </span>
          ))}
        </span>
        {onOpen ? (
          <Icon
            className="td-rosterrow__chev"
            name="chevron-right"
            size="inline"
          />
        ) : null}
      </button>
    </li>
  );
}
