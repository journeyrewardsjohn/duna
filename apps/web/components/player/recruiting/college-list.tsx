"use client";

import type { RecruitingCollege, RecruitingMine } from "@duna/api";
import {
  affiliationLabel,
  collegeInterestSeenLabel,
  PLAYER_COLLEGE_STAGES,
  type PlayerCollegeStage,
} from "@duna/core/recruiting";
import { report } from "@duna/observability";
import {
  Button,
  calendarDay,
  Chip,
  CollegeMark,
  collegePlace,
  CollegeSearch,
  Icon,
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
  Notice,
  Select,
  Switch,
} from "@duna/ui/tideline";
import { useRef, useState } from "react";
import { ActionError, unwrap } from "../action-result";
import { findCollegesAction, saveRecruitingCollegesAction } from "./actions";
import type { Whose } from "./recruiting-view";

type Row = RecruitingMine["colleges"][number];
const MOST = 40;

/**
 * Keeps the list on the server. Every change saves the whole list; changes
 * made during a save wait for it and go together, so an older list never
 * lands after a newer one.
 */
function useSavedList(
  page: RecruitingMine,
  whose: Whose,
  onSaved: (next: RecruitingMine) => void,
) {
  const [rows, setRows] = useState(page.colleges);
  const [state, setState] = useState<"saved" | "saving" | "failed">("saved");
  const [problem, setProblem] = useState("");
  const latest = useRef(rows);
  const saving = useRef(false);
  const again = useRef(false);

  const save = async () => {
    if (saving.current) {
      again.current = true;
      return;
    }
    saving.current = true;
    setState("saving");
    try {
      let saved: RecruitingMine;
      do {
        again.current = false;
        saved = unwrap(
          await saveRecruitingCollegesAction({
            ...whose,
            colleges: latest.current.map((row) => ({
              universityId: row.college.id,
              stage: row.stage,
              note: row.note,
              visibleToCollege: row.visibleToCollege,
            })),
            idempotencyKey: crypto.randomUUID(),
          }),
        );
      } while (again.current);
      latest.current = saved.colleges;
      setRows(saved.colleges);
      onSaved(saved);
      setState("saved");
    } catch (error) {
      if (!(error instanceof ActionError)) {
        report(error, { event: "web.recruiting.colleges_failed" });
      }
      setProblem(
        error instanceof ActionError
          ? error.message
          : "Check your connection. Your list is still on this screen.",
      );
      setState("failed");
    } finally {
      saving.current = false;
    }
  };
  const change = (next: readonly Row[]) => {
    latest.current = [...next];
    setRows(latest.current);
    void save();
  };
  return { rows, change, save, state, problem };
}

export function CollegeList({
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
  const { rows, change, save, state, problem } = useSavedList(
    page,
    whose,
    onSaved,
  );
  const [said, setSaid] = useState("");
  const set = (id: string, part: Partial<Row>) =>
    change(
      rows.map((row) => (row.college.id === id ? { ...row, ...part } : row)),
    );
  const move = (index: number, to: number) => {
    const next = [...rows];
    const [row] = next.splice(index, 1);
    next.splice(to, 0, row!);
    change(next);
    setSaid(`${row!.college.name} is number ${to + 1}`);
  };
  return (
    <section aria-labelledby="pr-colleges" className="pp-section">
      <div className="pp-section__head">
        <h2 className="pp-h2" id="pr-colleges">
          {isSelf ? "Colleges you want" : `Colleges ${name} wants`}
        </h2>
        <span aria-live="polite" className="td-meta">
          {state === "saving"
            ? "Saving"
            : state === "saved" && rows.length
              ? "Saved"
              : ""}
        </span>
      </div>
      <p className="td-meta">
        Best first.{" "}
        {page.sharing.sharesWithClub
          ? "Your club's staff see the list so that they can help."
          : "Your club doesn't see it."}
      </p>
      {rows.length < MOST ? (
        <CollegeSearch<RecruitingCollege>
          label="Add a college"
          onPick={(college) => {
            change([
              ...rows,
              {
                college,
                rank: rows.length + 1,
                stage: "interested",
                note: "",
                visibleToCollege: true,
                messages: "unknown",
              },
            ]);
            setSaid(`${college.name} added`);
          }}
          picked={new Set(rows.map((row) => row.college.id))}
          placeholder="Add a college by name or city"
          search={async (q) => unwrap(await findCollegesAction(q))}
        />
      ) : null}
      {state === "failed" ? (
        <Notice role="alert" title="Your list isn’t saved" tone="warning">
          {problem}{" "}
          <Button onClick={() => void save()} size="sm" variant="secondary">
            Save again
          </Button>
        </Notice>
      ) : null}
      <p aria-live="polite" className="td-sr">
        {said}
      </p>
      {rows.length ? (
        <ol className="pr-colleges">
          {rows.map((row, index) => (
            <li key={row.college.id}>
              <span className="pr-colleges__rank td-num">{index + 1}</span>
              <CollegeMark id={row.college.id} name={row.college.name} />
              <span className="pr-rows__text">
                <b>{row.college.name}</b>
                <span className="td-meta">{line(row)}</span>
                <span className="td-meta">{contactWords(row)}</span>
                {row.interest ? (
                  <Chip tone="positive">
                    They marked {isSelf ? "you" : name}:{" "}
                    {collegeInterestSeenLabel(row.interest)}
                  </Chip>
                ) : null}
              </span>
              <Select
                aria-label={`Where things stand with ${row.college.name}`}
                className="pr-colleges__stage"
                onValueChange={(value) =>
                  value &&
                  set(row.college.id, { stage: value as PlayerCollegeStage })
                }
                options={PLAYER_COLLEGE_STAGES.map(({ value, label }) => ({
                  value,
                  label,
                }))}
                value={row.stage}
              />
              <span className="pr-colleges__tell">
                <Switch
                  aria-label={`Tell ${row.college.name}`}
                  checked={row.visibleToCollege}
                  label="Tell them"
                  onCheckedChange={(on) =>
                    set(row.college.id, { visibleToCollege: on })
                  }
                />
              </span>
              <Menu>
                <MenuTrigger
                  aria-label={`Move or remove ${row.college.name}`}
                  className="pr-colleges__more"
                  variant="ghost"
                >
                  <Icon name="more" />
                </MenuTrigger>
                <MenuContent align="end">
                  <MenuItem
                    disabled={index === 0}
                    onClick={() => move(index, 0)}
                  >
                    Move to the top
                  </MenuItem>
                  <MenuItem
                    disabled={index === 0}
                    onClick={() => move(index, index - 1)}
                  >
                    Move up
                  </MenuItem>
                  <MenuItem
                    disabled={index === rows.length - 1}
                    onClick={() => move(index, index + 1)}
                  >
                    Move down
                  </MenuItem>
                  <MenuSeparator />
                  <MenuItem
                    onClick={() => {
                      change(
                        rows.filter(
                          (item) => item.college.id !== row.college.id,
                        ),
                      );
                      setSaid(`${row.college.name} is off the list`);
                    }}
                  >
                    Take off the list
                  </MenuItem>
                </MenuContent>
              </Menu>
            </li>
          ))}
        </ol>
      ) : (
        <p className="pr-empty">
          Add the first college. You can change the order later.
        </p>
      )}
      {rows.length ? (
        <p className="td-meta">
          With “Tell them” on, a college that can see the page also sees that it
          is on this list. It never sees the order or your other colleges.
        </p>
      ) : null}
    </section>
  );
}

function line(row: Row): string {
  const programs = row.college.programs.filter(
    (item) => !row.program || item.program === row.program,
  );
  return [
    collegePlace(row.college),
    [
      ...new Set(
        programs.map((item) => affiliationLabel(item.body, item.division)),
      ),
    ]
      .filter(Boolean)
      .join(", "),
  ]
    .filter(Boolean)
    .join(" · ");
}

function contactWords(row: Row): string {
  if (row.messages === "open") return "Coaches may write to this class now";
  if (row.messagesOpenOn) {
    return `Coaches may write from ${calendarDay(row.messagesOpenOn)}`;
  }
  return row.messages === "check"
    ? "Ask the college when its coaches may write"
    : "";
}
