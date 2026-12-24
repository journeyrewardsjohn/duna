"use client";

import { parseTeamList, type TeamListTeam } from "@duna/core/team-list";
import type { TeamListPreview } from "@duna/api";
import { Icon } from "@duna/ui/icons";
import {
  Button,
  Chip,
  ConfirmSlot,
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  Field,
  Notice,
  RadioGroup,
  RadioOption,
  Select,
  Textarea,
  useConfirm,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import {
  importTeamListAction,
  previewTeamListAction,
} from "@/app/(next)/(hq)/events/actions";
import { unwrap } from "../money/money-action-result";
import { failed } from "./event-actions";
import {
  BOTH,
  namesOf,
  noAnswers,
  reviewList,
  type ListAnswers,
  type PersonQuestion,
} from "./team-list-model";

const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

/**
 * Teams from a spreadsheet: paste the table (or choose a CSV), check every
 * team and who Duna already knows, then add them all at once. Nothing is
 * written before the last yes. Rules: docs/product/team-board.md.
 */
export function TeamListDialog({
  open,
  onClose,
  eventId,
  divisionId,
  divisionName,
  teamSize,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly eventId: string;
  readonly divisionId: string;
  readonly divisionName: string;
  readonly teamSize: number;
}) {
  const router = useRouter();
  const inline = useConfirm({ presentation: "inline" });
  const file = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [reading, setReading] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [read, setRead] = useState<{
    readonly teams: readonly TeamListTeam[];
    readonly preview: TeamListPreview;
  }>();
  const [answers, setAnswers] = useState<ListAnswers>(noAnswers);
  const [payment, setPayment] = useState<"paid-outside" | "free">(
    "paid-outside",
  );

  const back = () => {
    setRead(undefined);
    setAnswers(noAnswers);
  };
  const close = () => {
    back();
    setText("");
    setProblem(undefined);
    onClose();
  };
  const readList = async (value: string) => {
    const list = parseTeamList(value);
    if (list.problem || !list.teams.length) {
      setProblem(list.problem ?? "Paste your list first.");
      return;
    }
    setProblem(undefined);
    setReading(true);
    try {
      const preview = unwrap(
        await previewTeamListAction({
          sessionId: eventId,
          divisionId,
          names: namesOf(list.teams),
        }),
      );
      setAnswers(noAnswers);
      setRead({ teams: list.teams, preview });
    } catch (error) {
      failed("hq.events.team_list_preview_failed")(error);
      setProblem(
        error instanceof Error && error.message
          ? error.message
          : "The list couldn't be checked. Try again.",
      );
    } finally {
      setReading(false);
    }
  };
  const choose = async (chosen: File | undefined) => {
    if (!chosen) return;
    if (chosen.size > 200_000) {
      setProblem("That file is too big for a team list.");
      return;
    }
    const value = await chosen.text();
    setText(value);
    await readList(value);
  };

  const review = read
    ? reviewList({
        teams: read.teams,
        preview: read.preview,
        teamSize,
        answers,
      })
    : undefined;
  const add = () => {
    const teams = review?.request;
    if (!review || !teams) return;
    void inline
      .run({
        tier: "confirm",
        title: `Add ${plural(teams.length, "team")} to ${divisionName}?`,
        description: `${plural(review.players, "player")} go straight into the field, in the list's order: ${review.newPlayers} new to your club's people, ${review.players - review.newPlayers} Duna already knows. The first player on each team is its captain.`,
        affected: `Nobody is messaged or charged. The teams are marked as ${payment === "free" ? "free entries" : "paid outside Duna"}.`,
        verb: `Add ${plural(teams.length, "team")}`,
        cancelLabel: "Not yet",
        agentConfirm: `Adds ${teams.length} teams with ${review.players} players to ${divisionName}`,
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await importTeamListAction({
              sessionId: eventId,
              divisionId,
              teams,
              payment,
              idempotencyKey,
            }),
          ),
        success: (result) =>
          `${plural(result.teams, "team")} added with ${plural(result.newPlayers + result.existingPlayers, "player")}`,
        report: failed("hq.events.team_list_import_failed"),
      })
      .then((outcome) => {
        if (outcome.status === "done") {
          close();
          router.refresh();
        }
      });
  };

  return (
    <Dialog
      {...inline.hostProps}
      onOpenChange={(next) => (next ? undefined : close())}
      open={open}
    >
      {open ? (
        <DialogContent
          description={
            review
              ? `${plural(review.teams.length, "team")}, ${plural(review.players, "player")}. Nothing is added yet.`
              : "Copy the table from your spreadsheet, with the row that names the teams, and paste it here. A CSV file works too."
          }
          title={review ? "Check the teams" : "Paste a team list"}
        >
          <ConfirmSlot confirm={inline}>
            {review ? (
              <div className="ev-form">
                {review.problems.length ? (
                  <Notice
                    role="alert"
                    title="Change this first"
                    tone="attention"
                  >
                    <ul className="ev-lines">
                      {review.problems.map((words) => (
                        <li key={words}>{words}</li>
                      ))}
                    </ul>
                  </Notice>
                ) : null}
                {review.repeats.map((repeat) => (
                  <fieldset className="ev-ask" key={repeat.key}>
                    <legend>{`${repeat.name} is on ${plural(repeat.teams.length, "team")}`}</legend>
                    <RadioGroup
                      aria-label={`Which team ${repeat.name} plays for`}
                      onValueChange={(value) =>
                        setAnswers((current) => ({
                          ...current,
                          repeats: {
                            ...current.repeats,
                            [repeat.key]: String(value),
                          },
                        }))
                      }
                      value={repeat.value ?? ""}
                    >
                      {repeat.teams.map((team) => (
                        <RadioOption
                          key={team.index}
                          label={`Only ${team.name}`}
                          value={String(team.index)}
                        />
                      ))}
                      <RadioOption
                        description="Each gets their own place in your club's people."
                        label="Different people with the same name"
                        value={BOTH}
                      />
                    </RadioGroup>
                  </fieldset>
                ))}
                <PeopleQuestions
                  onAnswer={(key, value) =>
                    setAnswers((current) => ({
                      ...current,
                      people: { ...current.people, [key]: value },
                    }))
                  }
                  people={review.people}
                />
                <ul aria-label="Teams in the list" className="ev-listed">
                  {review.teams.map((team, index) => (
                    <li key={`${team.name}-${index}`}>
                      <h3 className="ev-team__name">
                        {team.name}
                        <span className="ev-team__count">
                          {plural(team.players.length, "player")}
                        </span>
                      </h3>
                      <ul className="ev-lines">
                        {team.players.map((player, at) => (
                          <li key={`${player.name}-${at}`}>
                            <span>
                              {player.name}
                              {player.position ? (
                                <span className="ev-quiet">{` · ${player.position}`}</span>
                              ) : null}
                            </span>
                            {player.state === "known" ? (
                              <Chip tone="positive">Matched</Chip>
                            ) : player.state === "ask" ? (
                              <Chip tone="attention">Needs an answer</Chip>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    </li>
                  ))}
                </ul>
                <RadioGroup
                  aria-label="Entry fee"
                  onValueChange={(value) =>
                    setPayment(value as "paid-outside" | "free")
                  }
                  value={payment}
                >
                  <RadioOption
                    description="You collected the fee yourself. Duna records no money."
                    label="Paid outside Duna"
                    value="paid-outside"
                  />
                  <RadioOption
                    description="The fee is waived."
                    label="Free entry"
                    value="free"
                  />
                </RadioGroup>
                <p className="ev-quiet">
                  {`Everyone not marked “Matched” is added to your club's people as a player without an account. Add juniors in People first, with their guardian, and they are matched here.${review.notes.length ? ` Notes in brackets are left out: ${review.notes.slice(0, 5).join(", ")}${review.notes.length > 5 ? " and more" : ""}.` : ""}`}
                </p>
              </div>
            ) : (
              <div className="ev-form">
                <Field
                  error={problem}
                  hint="Teams across the top with players below, a team per row, or a player per line."
                  label="Your list"
                >
                  <Textarea
                    onChange={(event) => {
                      setText(event.currentTarget.value);
                      setProblem(undefined);
                    }}
                    rows={10}
                    spellCheck={false}
                    value={text}
                  />
                </Field>
                <div className="ev-actions">
                  <Button
                    icon={<Icon name="upload" size="inline" />}
                    onClick={() => file.current?.click()}
                    size="sm"
                    variant="ghost"
                  >
                    Choose a CSV file
                  </Button>
                  <input
                    accept=".csv,.tsv,.txt,text/csv,text/plain"
                    aria-label="Team list file"
                    className="ev-sr"
                    onChange={(event) => {
                      void choose(event.currentTarget.files?.[0]);
                      event.currentTarget.value = "";
                    }}
                    ref={file}
                    tabIndex={-1}
                    type="file"
                  />
                </div>
              </div>
            )}
            {review ? (
              <DialogActions>
                {review.unanswered ? (
                  <span className="ev-quiet" role="status">
                    {`${plural(review.unanswered, "question")} left`}
                  </span>
                ) : null}
                <Button onClick={back} variant="secondary">
                  Change the list
                </Button>
                <Button
                  disabled={!review.request}
                  onClick={add}
                  variant="primary"
                >
                  Review and add
                </Button>
              </DialogActions>
            ) : (
              <DialogActions>
                <DialogClose>Cancel</DialogClose>
                <Button
                  disabled={!text.trim()}
                  loading={reading}
                  onClick={() => void readList(text)}
                  variant="primary"
                >
                  Read the list
                </Button>
              </DialogActions>
            )}
          </ConfirmSlot>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

function PeopleQuestions({
  people,
  onAnswer,
}: {
  readonly people: readonly PersonQuestion[];
  readonly onAnswer: (key: string, value: string) => void;
}) {
  const [showRead, setShowRead] = useState(false);
  const asked = people.filter((person) => !person.read);
  const matched = people.filter((person) => person.read);
  const row = (person: PersonQuestion) => (
    <Field
      hint={
        person.entered
          ? "The person Duna knows is already on a team here."
          : undefined
      }
      key={person.key}
      label={person.name}
    >
      <Select
        onValueChange={(value) => value && onAnswer(person.key, value)}
        options={person.options}
        value={person.value ?? null}
      />
    </Field>
  );
  return (
    <>
      {asked.length ? (
        <section aria-label="Who is who" className="ev-form">
          <p className="ev-quiet">
            Duna knows someone with these names. Say if it is the same person.
          </p>
          {asked.map(row)}
        </section>
      ) : null}
      {matched.length ? (
        <section aria-label="Already in your club" className="ev-form">
          <div className="ev-actions">
            <Button
              aria-expanded={showRead}
              onClick={() => setShowRead(!showRead)}
              size="sm"
              variant="ghost"
            >
              {`${plural(matched.length, "player")} matched to your club's people`}
            </Button>
          </div>
          {showRead ? matched.map(row) : null}
        </section>
      ) : null}
    </>
  );
}
