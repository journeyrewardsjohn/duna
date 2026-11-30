"use client";

import type { TrainingDrillsDetail, TrainingDrillsProposal } from "@duna/api";
import { hqHref } from "@duna/core/hq-routes";
import { Icon } from "@duna/ui/icons";
import {
  Button,
  Checkbox,
  Chip,
  Field,
  Input,
  Kbd,
  Notice,
  NumberInput,
  Segmented,
  Select,
  Textarea,
  useAction,
  useAutosave,
  useLeaveGuard,
} from "@duna/ui/tideline";
import {
  buildTimeline,
  prepareTrainingScene,
  ScenePlayer,
} from "@duna/ui/tideline/training-scene";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { saveDrillAction } from "@/app/(next)/(hq)/training/actions";
import { unwrap } from "../money/money-action-result";
import { reportFailure } from "../team/team-report";
import { DrillCourt, type CourtSelection, type CourtTool } from "./drill-court";
import { DrillDescribe } from "./drill-describe";
import { DrillInterpret } from "./drill-interpret";
import {
  acceptProposal,
  type DrillInfo,
  type EditorState,
  newEditorState,
  saveInputFrom,
  saveProblems,
  sourceUrlValid,
  stateFromDrill,
  withInfo,
} from "./drill-editor-model";
import {
  actionWords,
  addAction,
  addPerson,
  addStep,
  addThing,
  canvasScene,
  choiceValueOf,
  commit,
  contactVerbs,
  conversionNotes,
  courtChoices,
  courtTypeOf,
  type CourtType,
  type DraftAction,
  type History,
  historyOf,
  historyShortcut,
  importScene,
  isConverted,
  moveItem,
  moveStep,
  netChoices,
  netOf,
  type NetPreset,
  nudgeItem,
  placeWords,
  playerVerbs,
  type Point,
  positionsOf,
  redo,
  removeAction,
  removeItem,
  removeStep,
  type SceneDoc,
  setCourt,
  setNet,
  slotsOf,
  stepsOf,
  stepWords,
  targetChoices,
  thingsOf,
  undo,
  updateAction,
  updateSlot,
  updateStep,
  updateThing,
  validate,
  verbLabel,
} from "./scene-draft";
import type { DescribeState } from "./training-data";

/**
 * The drill editor (H-DRILL): the court as the canvas (the design system's
 * own drawing, so what is edited is what plays), people, targets and
 * equipment placed by drag or keyboard, paths drawn per step, a step
 * timeline with durations, a panel for the selected thing, Play on the
 * real scene player, undo and redo (Ctrl or Cmd + Z), a draft kept on this
 * device while you work, and a guard before leaving with unsaved changes.
 * "Describe a drill" (Ask Duna) proposes a drawing; nothing is saved until
 * the coach saves. On a phone the court can't be drawn on; steps, details
 * and Play work.
 */
export interface DrillEditorProps {
  /** The drill being edited (a new version); none for a new drill. */
  readonly drill?: TrainingDrillsDetail;
  /** A drill to start from as a copy (Duplicate). */
  readonly copyOf?: TrainingDrillsDetail;
  readonly describe?: { readonly state: DescribeState; readonly demo: boolean };
  /** "Write the coaching notes" from the drawing (classic Interpret with Sol). */
  readonly interpret?: {
    readonly state: DescribeState;
    readonly demo: boolean;
  };
}

const STORAGE_PREFIX = "duna.hq.drill-draft:";

interface StoredDraft {
  readonly savedAt: number;
  readonly version: number;
  readonly state: EditorState;
}

function readStored(key: string): StoredDraft | undefined {
  try {
    const text = window.localStorage.getItem(key);
    if (!text) return undefined;
    const value = JSON.parse(text) as StoredDraft;
    return value && typeof value.savedAt === "number" && value.state?.doc
      ? value
      : undefined;
  } catch {
    return undefined;
  }
}

function forget(key: string) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Private windows and full storage: nothing to forget.
  }
}

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) ||
    target.getAttribute("role") === "combobox"
  );
}

const peopleTools = [
  { what: "player-A", label: "Player, side A" },
  { what: "player-B", label: "Player, side B" },
  { what: "coach", label: "Coach" },
] as const;
const thingTools = [
  { what: "target", label: "Target" },
  { what: "cone", label: "Cone" },
  { what: "box", label: "Box" },
  { what: "cart", label: "Ball cart" },
] as const;
const drawVerbs = [
  "serve",
  "pass",
  "set",
  "attack",
  "dig",
  "toss",
  "freeball",
  "move",
] as const;

function stepDurations(doc: SceneDoc): (number | undefined)[] {
  const count = stepsOf(doc).length;
  const canvas = canvasScene(doc);
  const prepared = canvas?.steps
    ? prepareTrainingScene(canvas.scene)
    : undefined;
  if (!prepared?.ok) return Array.from({ length: count }, () => undefined);
  const timeline = buildTimeline(prepared.scene);
  return Array.from({ length: count }, (_, index) => {
    const item = timeline.items.find(
      (entry) =>
        entry.kind === "step" && entry.rep === 0 && entry.stepIndex === index,
    );
    return item ? Math.max(0, item.end - item.t) : undefined;
  });
}

export function DrillEditor({
  drill,
  copyOf,
  describe,
  interpret,
}: DrillEditorProps) {
  const router = useRouter();
  const initial = useMemo(
    () =>
      drill
        ? stateFromDrill(drill)
        : copyOf
          ? stateFromDrill(copyOf, { copy: true })
          : newEditorState(),
    [drill, copyOf],
  );
  const initialJson = useMemo(() => JSON.stringify(initial), [initial]);
  const storageKey = `${STORAGE_PREFIX}${drill?.id ?? (copyOf ? `copy-${copyOf.id}` : "new")}`;
  const [history, setHistory] = useState<History<EditorState>>(() =>
    historyOf(initial),
  );
  const [preview, setPreview] = useState<EditorState>();
  const [step, setStep] = useState<number>();
  const [tool, setTool] = useState<CourtTool>({ kind: "select" });
  const [selection, setSelection] = useState<CourtSelection>();
  const [pendingActor, setPendingActor] = useState<string>();
  const [mode, setMode] = useState<"draw" | "play">("draw");
  const [saved, setSaved] = useState(false);
  const [stored, setStored] = useState<StoredDraft>();
  const [notes, setNotes] = useState<readonly string[]>(() =>
    drill?.scene?.source === "converted" || isConverted(initial.doc)
      ? conversionNotes(initial.doc)
      : [],
  );
  const [importText, setImportText] = useState("");
  const [importProblem, setImportProblem] = useState<string>();
  const [announce, setAnnounce] = useState("");

  const present = history.present;
  const shown = preview ?? present;
  const doc = shown.doc;
  const info = present.info;
  const dirty = !saved && JSON.stringify(present) !== initialJson;
  const leave = useLeaveGuard(dirty);

  /* ------------------------------------------------ local draft (device) */
  const autosave = useAutosave(present, {
    enabled: dirty,
    guardLeave: false,
    save: async (value) => {
      try {
        window.localStorage.setItem(
          storageKey,
          JSON.stringify({
            savedAt: Date.now(),
            version: drill?.version ?? 0,
            state: value,
          } satisfies StoredDraft),
        );
      } catch {
        throw new Error("This device couldn't keep the draft.");
      }
    },
  });
  useEffect(() => {
    const found = readStored(storageKey);
    if (
      found &&
      found.version === (drill?.version ?? 0) &&
      JSON.stringify(found.state) !== initialJson
    ) {
      setStored(found);
    }
  }, [storageKey, drill?.version, initialJson]);

  /* ---------------------------------------------------------- history */
  const apply = useCallback(
    (
      next: EditorState | ((state: EditorState) => EditorState),
      key?: string,
    ) => {
      setPreview(undefined);
      setHistory((current) =>
        commit(
          current,
          typeof next === "function" ? next(current.present) : next,
          key,
        ),
      );
    },
    [],
  );
  const applyDoc = useCallback(
    (change: (doc: SceneDoc) => SceneDoc, key?: string) =>
      apply((state) => ({ ...state, doc: change(state.doc) }), key),
    [apply],
  );
  const setInfo = useCallback(
    (patch: Partial<DrillInfo>, key: string) =>
      apply((state) => {
        const nextInfo = { ...state.info, ...patch };
        return { info: nextInfo, doc: withInfo(state.doc, nextInfo) };
      }, `info:${key}`),
    [apply],
  );
  const doUndo = useCallback(() => {
    setPreview(undefined);
    setHistory((current) => undo(current));
    setAnnounce("Undone");
  }, []);
  const doRedo = useCallback(() => {
    setPreview(undefined);
    setHistory((current) => redo(current));
    setAnnounce("Redone");
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setPendingActor(undefined);
        setTool({ kind: "select" });
        return;
      }
      if (isTyping(event.target)) return;
      const which = historyShortcut(event);
      if (!which) return;
      event.preventDefault();
      if (which === "undo") doUndo();
      else doRedo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [doRedo, doUndo]);

  // A step that no longer exists, or a selection that is gone, is dropped.
  const steps = useMemo(() => stepsOf(doc), [doc]);
  const slots = useMemo(() => slotsOf(doc), [doc]);
  const things = useMemo(() => thingsOf(doc), [doc]);
  useEffect(() => {
    if (step !== undefined && step >= steps.length) setStep(undefined);
  }, [step, steps.length]);

  const validation = useMemo(() => validate(doc), [doc]);
  const durations = useMemo(() => stepDurations(doc), [doc]);
  const problems = useMemo(() => saveProblems(present), [present]);
  const warnings = validation.issues.filter(
    (issue) => issue.level === "warning",
  );

  /* -------------------------------------------------------------- save */
  const save = useAction(
    async ({ idempotencyKey }) =>
      unwrap(
        await saveDrillAction(
          saveInputFrom(present, {
            ...(drill ? { drillId: drill.id } : {}),
            idempotencyKey,
          }),
        ),
      ),
    {
      report: reportFailure("hq.training.save_drill_failed"),
      messages: {
        success: (result) =>
          drill
            ? `Saved as version ${result.version}`
            : `${result.title} saved`,
      },
      onSuccess: (result) => {
        setSaved(true);
        forget(storageKey);
        router.push(hqHref("trainingDrill", { drillId: result.id }));
      },
    },
  );
  const [showProblems, setShowProblems] = useState(false);

  /* ------------------------------------------------------ court actions */
  const place = (point: Point) => {
    if (tool.kind !== "add") return;
    const what = tool.what;
    const result =
      what === "player-A" || what === "player-B" || what === "coach"
        ? addPerson(present.doc, what, point)
        : addThing(present.doc, what, point);
    apply({ ...present, doc: result.doc });
    setTool({ kind: "select" });
    setSelection({ kind: "item", id: result.id });
  };

  const addBeside = (
    what:
      | (typeof peopleTools)[number]["what"]
      | (typeof thingTools)[number]["what"],
  ) => {
    const result =
      what === "player-A" || what === "player-B" || what === "coach"
        ? addPerson(present.doc, what)
        : addThing(present.doc, what);
    apply({ ...present, doc: result.doc });
    setStep(undefined);
    setSelection({ kind: "item", id: result.id });
    setAnnounce(
      `Added at ${placeWords(result.doc, result.id)}. Use the arrow keys on the court to move it.`,
    );
    // Focus the new mark so the arrow keys move it at once.
    window.requestAnimationFrame(() => {
      const button = document.querySelector<HTMLButtonElement>(
        `.de-court__handle[aria-pressed="true"]`,
      );
      button?.focus();
    });
  };

  const draw = (actor: string, to: unknown) => {
    if (step === undefined || tool.kind !== "draw") return;
    const verb = tool.verb;
    applyDoc((current) => addAction(current, step, { actor, verb, to }));
    setPendingActor(undefined);
    setSelection({
      kind: "action",
      step,
      index: steps[step]?.actions.length ?? 0,
    });
  };

  const moveTarget = (index: number, point: Point, final: boolean) => {
    if (step === undefined) return;
    const to = {
      x: Math.round(point.x * 10) / 10,
      y: Math.round(point.y * 10) / 10,
    };
    if (final) {
      applyDoc((current) => updateAction(current, step, index, { to }));
    } else {
      setPreview({
        ...present,
        doc: updateAction(present.doc, step, index, { to }),
      });
    }
  };

  const chooseStep = (index: number | undefined) => {
    setStep(index);
    setPendingActor(undefined);
    setSelection(undefined);
    setTool(
      index === undefined
        ? { kind: "select" }
        : tool.kind === "draw"
          ? tool
          : { kind: "select" },
    );
  };

  const accept = (proposal: TrainingDrillsProposal) => {
    apply((state) => acceptProposal(state, proposal));
    setStep(undefined);
    setSelection(undefined);
    setNotes([]);
    setAnnounce(
      "Duna's drill is in the editor. Nothing is saved until you save.",
    );
  };

  const selectedSlot =
    selection?.kind === "item"
      ? slots.find((slot) => slot.id === selection.id)
      : undefined;
  const selectedThing =
    selection?.kind === "item"
      ? things.find((thing) => thing.id === selection.id)
      : undefined;
  const selectedAction =
    selection?.kind === "action"
      ? steps[selection.step]?.actions[selection.index]
      : undefined;

  const title = info.title.trim() || (drill ? drill.title : "New drill");
  const playScene = useMemo(() => {
    const canvas = canvasScene(withInfo(doc, info));
    return canvas?.steps ? canvas.scene : undefined;
  }, [doc, info]);
  const playable = Boolean(playScene);
  const net = netOf(doc);

  return (
    <div className="de" data-mode={mode}>
      <span aria-live="polite" className="td-sr">
        {announce}
      </span>
      {stored ? (
        <Notice tone="info" title="You have changes that weren't saved">
          {`Kept on this device at ${new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(stored.savedAt)}. `}
          <span className="tr-actions">
            <Button
              onClick={() => {
                apply(stored.state);
                setStored(undefined);
              }}
              size="sm"
              variant="secondary"
            >
              Restore them
            </Button>
            <Button
              onClick={() => {
                forget(storageKey);
                setStored(undefined);
              }}
              size="sm"
              variant="ghost"
            >
              Discard them
            </Button>
          </span>
        </Notice>
      ) : null}
      {notes.length > 0 ? (
        <Notice
          action={
            <Button onClick={() => setNotes([])} size="sm" variant="ghost">
              Got it
            </Button>
          }
          tone="attention"
          title="This drill was converted from Duna's earlier format"
        >
          <ul className="tr-list">
            {notes.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </Notice>
      ) : null}
      {describe && !drill ? (
        <DrillDescribe
          current={info}
          demo={describe.demo}
          onAccept={accept}
          state={describe.state}
        />
      ) : null}

      <div className="de-bar" role="toolbar" aria-label="Drill editor">
        <Button
          aria-keyshortcuts="Control+Z Meta+Z"
          disabled={history.past.length === 0}
          onClick={doUndo}
          icon={<Icon name="undo" size="control" />}
          size="sm"
          variant="ghost"
        >
          Undo
        </Button>
        <Button
          aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z Control+Y"
          className="de-bar__redo"
          disabled={history.future.length === 0}
          onClick={doRedo}
          icon={<Icon className="de-flip" name="undo" size="control" />}
          size="sm"
          variant="ghost"
        >
          Redo
        </Button>
        <span className="de-bar__keys tr-quiet">
          <Kbd>Ctrl</Kbd> or <Kbd>⌘</Kbd> + <Kbd>Z</Kbd>
        </span>
        <Segmented
          aria-label="Draw or play"
          className="de-bar__mode"
          onValueChange={(value) => setMode(value as "draw" | "play")}
          options={[
            { value: "draw", label: "Draw" },
            { value: "play", label: "Play" },
          ]}
          value={mode}
        />
        <span className="tr-quiet de-bar__draft" role="status">
          {!dirty
            ? ""
            : autosave.status === "error"
              ? "This device couldn't keep a draft. Save to keep your changes."
              : autosave.status === "saved" && autosave.savedAt
                ? `Draft kept on this device at ${new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(autosave.savedAt)}`
                : "Unsaved changes"}
        </span>
      </div>

      <div className="de-grid">
        <section aria-label="The court" className="de-stage">
          {mode === "play" ? (
            playable ? (
              <ScenePlayer
                autoPlay
                label={`${title}: playing the draft`}
                scene={playScene}
              />
            ) : (
              <Notice
                tone="attention"
                title="Fix the problems below to play it"
              >
                The player shows a drill once its drawing checks out.
              </Notice>
            )
          ) : (
            <>
              <p className="de-narrow tr-quiet" role="note">
                Drawing on the court needs a wider screen (at least 900 px).
                Here you can change the steps and the details, and Play the
                drill.
              </p>
              <div className="de-draw">
                <div className="de-tools" role="group" aria-label="Court tools">
                  {step === undefined ? (
                    <>
                      <span className="de-tools__label">Add</span>
                      {[...peopleTools, ...thingTools].map((entry) => (
                        <Button
                          aria-pressed={
                            tool.kind === "add" && tool.what === entry.what
                          }
                          key={entry.what}
                          onClick={() =>
                            tool.kind === "add" && tool.what === entry.what
                              ? setTool({ kind: "select" })
                              : setTool({ kind: "add", what: entry.what })
                          }
                          onKeyDown={(event) => {
                            if (event.key === "Enter") {
                              event.preventDefault();
                              addBeside(entry.what);
                            }
                          }}
                          size="sm"
                          variant={
                            tool.kind === "add" && tool.what === entry.what
                              ? "primary"
                              : "secondary"
                          }
                        >
                          {entry.label}
                        </Button>
                      ))}
                    </>
                  ) : (
                    <>
                      <span className="de-tools__label">{`Draw in step ${step + 1}`}</span>
                      {drawVerbs.map((verb) => (
                        <Button
                          aria-pressed={
                            tool.kind === "draw" && tool.verb === verb
                          }
                          key={verb}
                          onClick={() => {
                            setPendingActor(undefined);
                            setTool(
                              tool.kind === "draw" && tool.verb === verb
                                ? { kind: "select" }
                                : { kind: "draw", verb },
                            );
                          }}
                          size="sm"
                          variant={
                            tool.kind === "draw" && tool.verb === verb
                              ? "primary"
                              : "secondary"
                          }
                        >
                          {verbLabel(verb)}
                        </Button>
                      ))}
                    </>
                  )}
                </div>
                <DrillCourt
                  doc={doc}
                  label={`${title}: the court. Side A on the left.`}
                  onDraw={draw}
                  onMove={(id, point, final) => {
                    if (final)
                      applyDoc((current) => moveItem(current, id, point));
                    else
                      setPreview({
                        ...present,
                        doc: moveItem(present.doc, id, point),
                      });
                  }}
                  onMoveTarget={moveTarget}
                  onNudge={(id, delta) => {
                    applyDoc(
                      (current) => nudgeItem(current, id, delta),
                      `nudge:${id}`,
                    );
                  }}
                  onPendingActor={setPendingActor}
                  onPlace={place}
                  onRemove={(id) => {
                    applyDoc((current) => removeItem(current, id));
                    setSelection(undefined);
                    setAnnounce("Removed. Undo brings it back.");
                  }}
                  onSelect={setSelection}
                  pendingActor={pendingActor}
                  selection={selection}
                  step={step}
                  tool={tool}
                />
              </div>
            </>
          )}
          <StepTimeline
            durations={durations}
            onAdd={() => {
              const result = addStep(present.doc, step);
              apply({ ...present, doc: result.doc });
              chooseStep(result.index);
            }}
            onChoose={chooseStep}
            step={step}
            words={steps.map((_, index) => stepWords(doc, index))}
          />
        </section>

        <aside aria-label="Selected" className="de-panel">
          {selectedSlot ? (
            <SlotPanel
              doc={doc}
              onChange={(patch, key) =>
                applyDoc(
                  (current) => updateSlot(current, selectedSlot.id, patch),
                  `slot:${selectedSlot.id}:${key}`,
                )
              }
              onMove={(point) =>
                applyDoc(
                  (current) => moveItem(current, selectedSlot.id, point),
                  `pos:${selectedSlot.id}`,
                )
              }
              onRemove={() => {
                applyDoc((current) => removeItem(current, selectedSlot.id));
                setSelection(undefined);
              }}
              slot={selectedSlot}
            />
          ) : selectedThing ? (
            <ThingPanel
              doc={doc}
              onLabel={(label) =>
                applyDoc(
                  (current) =>
                    updateThing(current, selectedThing.id, { label }),
                  `thing:${selectedThing.id}`,
                )
              }
              onMove={(point) =>
                applyDoc(
                  (current) => moveItem(current, selectedThing.id, point),
                  `pos:${selectedThing.id}`,
                )
              }
              onRemove={() => {
                applyDoc((current) => removeItem(current, selectedThing.id));
                setSelection(undefined);
              }}
              thing={selectedThing}
            />
          ) : step !== undefined && steps[step] ? (
            <StepPanel
              action={
                selection?.kind === "action" ? selection.index : undefined
              }
              doc={doc}
              index={step}
              last={steps.length - 1}
              onAddAction={(action) => {
                applyDoc((current) => addAction(current, step, action));
                setSelection({
                  kind: "action",
                  step,
                  index: steps[step]!.actions.length,
                });
              }}
              onChangeAction={(index, patch, key) =>
                applyDoc(
                  (current) => updateAction(current, step, index, patch),
                  key ? `action:${step}:${index}:${key}` : undefined,
                )
              }
              onChangeStep={(patch, key) =>
                applyDoc(
                  (current) => updateStep(current, step, patch),
                  `step:${step}:${key}`,
                )
              }
              onMoveStep={(delta) => {
                applyDoc((current) => moveStep(current, step, delta));
                setStep(step + delta);
              }}
              onRemoveAction={(index) => {
                applyDoc((current) => removeAction(current, step, index));
                setSelection(undefined);
              }}
              onRemoveStep={() => {
                applyDoc((current) => removeStep(current, step));
                chooseStep(undefined);
              }}
              onSelectAction={(index) =>
                setSelection({ kind: "action", step, index })
              }
              selectedAction={selectedAction}
              step={steps[step]!}
            />
          ) : (
            <SetupPanel
              doc={doc}
              onSelect={(id) => setSelection({ kind: "item", id })}
            />
          )}
        </aside>
      </div>

      {warnings.length > 0 ? (
        <details className="de-warnings">
          <summary>{`${warnings.length} ${warnings.length === 1 ? "thing" : "things"} worth checking in the drawing`}</summary>
          <ul className="tr-list">
            {warnings.map((issue) => (
              <li key={`${issue.code}-${issue.message}`}>{issue.message}</li>
            ))}
          </ul>
        </details>
      ) : null}

      {interpret ? (
        <DrillInterpret
          demo={interpret.demo}
          doc={doc}
          info={info}
          onAccept={(patch) => {
            apply((state) => {
              const nextInfo = { ...state.info, ...patch };
              return { info: nextInfo, doc: withInfo(state.doc, nextInfo) };
            });
            setAnnounce("Duna's words are in the details.");
          }}
          state={interpret.state}
        />
      ) : null}
      <DetailsForm
        doc={doc}
        editing={Boolean(drill)}
        info={info}
        net={net}
        onCourt={(type) => applyDoc((current) => setCourt(current, type))}
        onInfo={setInfo}
        onNet={(value) => applyDoc((current) => setNet(current, value), "net")}
        version={drill?.version}
      />

      <section aria-label="Import" className="tr-card">
        <details>
          <summary className="tr-h3">Import a drill from text</summary>
          <p className="tr-quiet">
            Paste a Duna drill (a scene document, or a drill from Duna&apos;s
            earlier editor). It is read, never run; older drills are converted
            and Duna says what changed. Undo puts your drawing back.
          </p>
          <Field error={importProblem} label="Drill to import">
            <Textarea
              className="tr-code"
              maxLength={65_536}
              onChange={(event) => {
                setImportText(event.currentTarget.value);
                setImportProblem(undefined);
              }}
              rows={4}
              spellCheck={false}
              value={importText}
            />
          </Field>
          <Button
            onClick={() => {
              const read = importScene(importText);
              if (!read.ok) {
                setImportProblem(read.message);
                return;
              }
              apply((state) => ({
                ...state,
                doc: withInfo(read.doc, state.info),
              }));
              setNotes(read.notes);
              setImportText("");
              chooseStep(undefined);
            }}
            size="sm"
            variant="secondary"
          >
            Import it
          </Button>
        </details>
      </section>

      <div className="de-save tr-card">
        {drill ? (
          <Field label="What changed" optional>
            <Input
              maxLength={500}
              onChange={(event) =>
                setInfo({ changeNote: event.currentTarget.value }, "changeNote")
              }
              value={info.changeNote}
            />
          </Field>
        ) : (
          <Segmented
            aria-label="Who sees it"
            onValueChange={(value) =>
              setInfo({ scope: value as "personal" | "club" }, "scope")
            }
            options={[
              { value: "personal", label: "Only me for now" },
              { value: "club", label: "Share with my club" },
            ]}
            value={info.scope}
          />
        )}
        {problems.length > 0 && showProblems ? (
          <Notice
            id="de-problems"
            role="alert"
            title={`Before you can save: ${problems.length} ${problems.length === 1 ? "thing" : "things"} to fix`}
            tone="attention"
          >
            <ul aria-label="To fix before saving" className="tr-list">
              {problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          </Notice>
        ) : null}
        <div className="tr-actions">
          <Button
            loading={save.showPending}
            onClick={() => {
              setShowProblems(true);
              if (problems.length > 0) {
                setAnnounce(`${problems.length} things to fix before saving.`);
                return;
              }
              void save.run();
            }}
            variant="primary"
          >
            {drill ? `Save as version ${drill.version + 1}` : "Save the drill"}
          </Button>
          <Button
            onClick={() =>
              void leave.guard(() =>
                router.push(
                  drill
                    ? hqHref("trainingDrill", { drillId: drill.id })
                    : hqHref("trainingDrills"),
                ),
              )
            }
            variant="ghost"
          >
            Cancel
          </Button>
        </div>
        {save.status === "error" ? (
          <p className="tr-problem" role="alert">
            <Icon name="alert" size="inline" />
            {save.error instanceof Error ? save.error.message : "Not saved."}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ timeline */

function StepTimeline({
  durations,
  words,
  step,
  onChoose,
  onAdd,
}: {
  readonly durations: readonly (number | undefined)[];
  readonly words: readonly string[];
  readonly step?: number;
  readonly onChoose: (index: number | undefined) => void;
  readonly onAdd: () => void;
}) {
  const total = durations.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  return (
    <div className="de-timeline">
      <ol aria-label="Steps" className="de-timeline__list">
        <li>
          <button
            aria-current={step === undefined ? "step" : undefined}
            className="de-timeline__step"
            onClick={() => onChoose(undefined)}
            type="button"
          >
            <span className="de-timeline__name">Setup</span>
            <span className="de-timeline__words">Where everyone starts</span>
          </button>
        </li>
        {words.map((text, index) => (
          <li
            key={index}
            style={{
              flexGrow: Math.max(1, Math.round(durations[index] ?? 1)),
            }}
          >
            <button
              aria-current={step === index ? "step" : undefined}
              className="de-timeline__step"
              onClick={() => onChoose(index)}
              type="button"
            >
              <span className="de-timeline__name">
                {`Step ${index + 1}`}
                <span className="de-timeline__time">
                  {durations[index] === undefined
                    ? ""
                    : `${durations[index]!.toFixed(1)} s`}
                </span>
              </span>
              <span className="de-timeline__words">
                {text.replace(/^Step \d+: /, "")}
              </span>
            </button>
          </li>
        ))}
      </ol>
      <div className="de-timeline__foot">
        <span className="tr-quiet">
          {total > 0 ? `One repetition takes about ${total.toFixed(1)} s.` : ""}
        </span>
        <Button
          icon={<Icon name="plus" size="control" />}
          onClick={onAdd}
          size="sm"
          variant="secondary"
        >
          Add a step
        </Button>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------- panels */

function PositionFields({
  doc,
  id,
  onMove,
}: {
  readonly doc: SceneDoc;
  readonly id: string;
  readonly onMove: (point: Point) => void;
}) {
  const at = positionsOf(doc).get(id);
  if (!at) return null;
  return (
    <>
      <p className="tr-quiet">{`At ${placeWords(doc, id)}.`}</p>
      <div className="tr-grid2">
        <Field
          hint="Metres along the net; + is to side A's right"
          label="Along the net"
        >
          <NumberInput
            max={14}
            min={-14}
            onValueChange={(value) =>
              value !== null && onMove({ x: value, y: at.y })
            }
            step={0.1}
            value={Math.round(at.x * 10) / 10}
          />
        </Field>
        <Field hint="Metres from the net; − is side A" label="From the net">
          <NumberInput
            max={14}
            min={-14}
            onValueChange={(value) =>
              value !== null && onMove({ x: at.x, y: value })
            }
            step={0.1}
            value={Math.round(at.y * 10) / 10}
          />
        </Field>
      </div>
    </>
  );
}

function SlotPanel({
  doc,
  slot,
  onChange,
  onMove,
  onRemove,
}: {
  readonly doc: SceneDoc;
  readonly slot: ReturnType<typeof slotsOf>[number];
  readonly onChange: (
    patch: Parameters<typeof updateSlot>[2],
    key: string,
  ) => void;
  readonly onMove: (point: Point) => void;
  readonly onRemove: () => void;
}) {
  return (
    <section aria-labelledby="de-slot" className="de-panel__body">
      <h2 className="tr-h2" id="de-slot">
        {slot.label}
      </h2>
      <div className="tr-grid2">
        <Field label="Label">
          <Input
            maxLength={12}
            onChange={(event) =>
              onChange({ label: event.currentTarget.value }, "label")
            }
            value={slot.label}
          />
        </Field>
        <Field label="Role">
          <Input
            maxLength={80}
            onChange={(event) =>
              onChange({ role: event.currentTarget.value }, "role")
            }
            value={slot.role}
          />
        </Field>
      </div>
      <Field label="Side">
        <Segmented
          onValueChange={(value) =>
            onChange({ side: value as "A" | "B" | "neutral" }, "side")
          }
          options={[
            { value: "A", label: "Side A" },
            { value: "B", label: "Side B" },
            { value: "neutral", label: "Off court" },
          ]}
          value={slot.side}
        />
      </Field>
      <Field label="Who">
        <Segmented
          onValueChange={(value) =>
            onChange({ kind: value as "player" | "coach" }, "kind")
          }
          options={[
            { value: "player", label: "Player" },
            { value: "coach", label: "Coach" },
          ]}
          value={slot.kind}
        />
      </Field>
      <Checkbox
        checked={slot.waiting}
        label="Waiting to come in"
        onCheckedChange={(checked) =>
          onChange({ waiting: checked === true }, "waiting")
        }
      />
      <PositionFields doc={doc} id={slot.id} onMove={onMove} />
      <Button onClick={onRemove} size="sm" variant="ghost">
        {`Remove ${slot.label}`}
      </Button>
    </section>
  );
}

function ThingPanel({
  doc,
  thing,
  onLabel,
  onMove,
  onRemove,
}: {
  readonly doc: SceneDoc;
  readonly thing: ReturnType<typeof thingsOf>[number];
  readonly onLabel: (label: string) => void;
  readonly onMove: (point: Point) => void;
  readonly onRemove: () => void;
}) {
  return (
    <section aria-labelledby="de-thing" className="de-panel__body">
      <h2 className="tr-h2" id="de-thing">
        {thing.label}
      </h2>
      <Field label="Label">
        <Input
          maxLength={40}
          onChange={(event) => onLabel(event.currentTarget.value)}
          value={thing.label}
        />
      </Field>
      <PositionFields doc={doc} id={thing.id} onMove={onMove} />
      <Button onClick={onRemove} size="sm" variant="ghost">
        {`Remove ${thing.label}`}
      </Button>
    </section>
  );
}

function SetupPanel({
  doc,
  onSelect,
}: {
  readonly doc: SceneDoc;
  readonly onSelect: (id: string) => void;
}) {
  const slots = slotsOf(doc);
  const things = thingsOf(doc);
  return (
    <section aria-labelledby="de-setup" className="de-panel__body">
      <h2 className="tr-h2" id="de-setup">
        On the court
      </h2>
      <p className="tr-quiet">
        Pick someone or something to change it, or a step below to draw what
        happens.
      </p>
      <ul aria-label="People and equipment" className="de-list">
        {[
          ...slots.map((slot) => ({
            id: slot.id,
            name:
              slot.role && slot.role !== slot.label
                ? `${slot.label}, ${slot.role}`
                : slot.label,
          })),
          ...things.map((thing) => ({ id: thing.id, name: thing.label })),
        ].map((entry) => (
          <li key={entry.id}>
            <button
              className="de-list__item"
              onClick={() => onSelect(entry.id)}
              type="button"
            >
              <span className="de-list__name">{entry.name}</span>
              <span className="tr-quiet">{placeWords(doc, entry.id)}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

const verbOptions = [
  ...contactVerbs.map((verb) => ({ value: verb, label: verbLabel(verb) })),
  ...playerVerbs.map((verb) => ({ value: verb, label: verbLabel(verb) })),
];

function ActionFields({
  doc,
  action,
  onChange,
}: {
  readonly doc: SceneDoc;
  readonly action: DraftAction;
  readonly onChange: (patch: Partial<DraftAction>, key?: string) => void;
}) {
  const people = slotsOf(doc);
  const at = positionsOf(doc).get(action.actor);
  const choices = targetChoices(doc, action.actor, at);
  const moving =
    action.verb === "move" ||
    action.verb === "hold" ||
    action.verb === "shuffle" ||
    action.verb === "transition" ||
    action.verb === "rotate";
  return (
    <div className="tr-grid2">
      <Field label="Who">
        <Select
          onValueChange={(value) => value && onChange({ actor: value })}
          options={people.map((slot) => ({
            value: slot.id,
            label:
              slot.role && slot.role !== slot.label
                ? `${slot.label} (${slot.role})`
                : slot.label,
          }))}
          value={action.actor}
        />
      </Field>
      <Field label="Does">
        <Select
          onValueChange={(value) => value && onChange({ verb: value })}
          options={verbOptions}
          value={action.verb}
        />
      </Field>
      {action.verb === "hold" ? null : (
        <Field label="To">
          <Select
            onValueChange={(value) => {
              const choice = choices.find((entry) => entry.value === value);
              if (choice) onChange({ to: choice.to });
            }}
            options={choices.map(({ value, label }) => ({ value, label }))}
            value={choiceValueOf(doc, action.to)}
          />
        </Field>
      )}
      {moving ? (
        <Field
          hint="Optional; Duna works it out from the distance"
          label="Seconds"
        >
          <NumberInput
            max={20}
            min={0.1}
            onValueChange={(value) =>
              onChange({ duration: value ?? undefined }, "duration")
            }
            step={0.1}
            value={action.duration ?? null}
          />
        </Field>
      ) : null}
    </div>
  );
}

function StepPanel({
  doc,
  index,
  last,
  step,
  action,
  selectedAction,
  onChangeStep,
  onMoveStep,
  onRemoveStep,
  onSelectAction,
  onAddAction,
  onChangeAction,
  onRemoveAction,
}: {
  readonly doc: SceneDoc;
  readonly index: number;
  readonly last: number;
  readonly step: ReturnType<typeof stepsOf>[number];
  readonly action?: number;
  readonly selectedAction?: DraftAction;
  readonly onChangeStep: (
    patch: Parameters<typeof updateStep>[2],
    key: string,
  ) => void;
  readonly onMoveStep: (delta: -1 | 1) => void;
  readonly onRemoveStep: () => void;
  readonly onSelectAction: (index: number) => void;
  readonly onAddAction: (action: DraftAction) => void;
  readonly onChangeAction: (
    index: number,
    patch: Partial<DraftAction>,
    key?: string,
  ) => void;
  readonly onRemoveAction: (index: number) => void;
}) {
  const people = slotsOf(doc);
  const [draft, setDraft] = useState<DraftAction>(() => ({
    actor: people[0]?.id ?? "",
    verb: "pass",
  }));
  const actorKnown = people.some((slot) => slot.id === draft.actor);
  const newAction: DraftAction = actorKnown
    ? draft
    : { ...draft, actor: people[0]?.id ?? "" };
  return (
    <section aria-labelledby="de-step" className="de-panel__body">
      <h2 className="tr-h2" id="de-step">
        {`Step ${index + 1}`}
      </h2>
      <Field
        hint="Optional. Write {a1} to name the person in slot a1."
        label="Caption"
      >
        <Input
          maxLength={500}
          onChange={(event) =>
            onChangeStep({ caption: event.currentTarget.value }, "caption")
          }
          value={step.caption}
        />
      </Field>
      <Field label="Coaching cue" optional>
        <Input
          maxLength={240}
          onChange={(event) =>
            onChangeStep({ cue: event.currentTarget.value }, "cue")
          }
          value={step.cue}
        />
      </Field>
      <Checkbox
        checked={step.after}
        description="Otherwise it starts as soon as its ball arrives."
        label="Wait until everything before it has finished"
        onCheckedChange={(checked) =>
          onChangeStep({ after: checked === true }, "after")
        }
      />
      {step.after ? (
        <Field label="Then wait (seconds)">
          <NumberInput
            max={10}
            min={0}
            onValueChange={(value) => onChangeStep({ gap: value ?? 0 }, "gap")}
            step={0.1}
            value={step.gap ?? 0.4}
          />
        </Field>
      ) : null}
      <h3 className="tr-h3">What happens</h3>
      {step.actions.length === 0 ? (
        <p className="tr-quiet">
          Nothing yet. Draw on the court, or add an action here.
        </p>
      ) : (
        <ol aria-label={`Step ${index + 1} actions`} className="de-list">
          {step.actions.map((entry, actionIndex) => (
            <li key={actionIndex}>
              <button
                aria-current={action === actionIndex ? "true" : undefined}
                className="de-list__item"
                onClick={() => onSelectAction(actionIndex)}
                type="button"
              >
                <span className="de-list__name">{actionWords(doc, entry)}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
      {selectedAction && action !== undefined ? (
        <div
          aria-labelledby="de-change-action"
          className="de-panel__sub"
          role="group"
        >
          <h3 className="tr-h3" id="de-change-action">
            Change this action
          </h3>
          <ActionFields
            action={selectedAction}
            doc={doc}
            onChange={(patch, key) => onChangeAction(action, patch, key)}
          />
          <Button
            onClick={() => onRemoveAction(action)}
            size="sm"
            variant="ghost"
          >
            Remove this action
          </Button>
        </div>
      ) : null}
      {people.length > 0 ? (
        <div
          aria-labelledby="de-add-action"
          className="de-panel__sub"
          role="group"
        >
          <h3 className="tr-h3" id="de-add-action">
            Add an action
          </h3>
          <ActionFields
            action={newAction}
            doc={doc}
            onChange={(patch) =>
              setDraft((current) => ({ ...current, ...patch }))
            }
          />
          <Button
            onClick={() =>
              onAddAction({
                ...newAction,
                ...(newAction.verb === "hold" || newAction.to !== undefined
                  ? {}
                  : { to: targetChoices(doc, newAction.actor)[0]?.to }),
              })
            }
            size="sm"
            variant="secondary"
          >
            Add this action
          </Button>
        </div>
      ) : null}
      <div className="tr-actions">
        <Button
          disabled={index === 0}
          onClick={() => onMoveStep(-1)}
          size="sm"
          variant="ghost"
        >
          Move earlier
        </Button>
        <Button
          disabled={index === last}
          onClick={() => onMoveStep(1)}
          size="sm"
          variant="ghost"
        >
          Move later
        </Button>
        <Button onClick={onRemoveStep} size="sm" variant="ghost">
          Remove this step
        </Button>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------- details */

function DetailsForm({
  doc,
  info,
  editing,
  version,
  net,
  onInfo,
  onCourt,
  onNet,
}: {
  readonly doc: SceneDoc;
  readonly info: DrillInfo;
  readonly editing: boolean;
  readonly version?: number;
  readonly net: ReturnType<typeof netOf>;
  readonly onInfo: (patch: Partial<DrillInfo>, key: string) => void;
  readonly onCourt: (type: CourtType) => void;
  readonly onNet: (net: { preset: NetPreset } | { height: number }) => void;
}) {
  const text = (key: keyof DrillInfo) => ({
    onChange: (event: { currentTarget: { value: string } }) =>
      onInfo({ [key]: event.currentTarget.value } as Partial<DrillInfo>, key),
    value: String(info[key] ?? ""),
  });
  const number = (key: keyof DrillInfo) => ({
    onValueChange: (value: number | null) =>
      onInfo({ [key]: value } as Partial<DrillInfo>, key),
    value: info[key] as number | null,
  });
  const tags = info.tags
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);
  return (
    <section aria-labelledby="de-details" className="tr-card">
      <div className="tr-card__head">
        <h2 className="tr-h2" id="de-details">
          About the drill
        </h2>
        {editing && version ? (
          <span className="tr-quiet">{`Saving makes version ${version + 1}`}</span>
        ) : null}
      </div>
      <div className="tr-grid2">
        <Field label="Name">
          <Input maxLength={160} {...text("title")} />
        </Field>
        <Field label="Focus">
          <Input
            maxLength={80}
            placeholder="Serve-receive"
            {...text("focus")}
          />
        </Field>
        <Field label="Level">
          <Input maxLength={80} {...text("level")} />
        </Field>
        <Field label="Minutes">
          <NumberInput max={480} min={1} {...number("minutes")} />
        </Field>
        <Field label="Fewest players">
          <NumberInput max={40} min={1} {...number("minPlayers")} />
        </Field>
        <Field label="Most players">
          <NumberInput max={40} min={1} {...number("maxPlayers")} />
        </Field>
        <Field label="Best with">
          <NumberInput max={40} min={1} {...number("recommended")} />
        </Field>
        <Field
          hint="1 is easy, 10 is all-out. An estimate, not medical advice."
          label="Intensity"
        >
          <NumberInput max={10} min={1} {...number("intensity")} />
        </Field>
      </div>
      <Field label="Purpose: what it trains">
        <Textarea autoResize maxLength={2000} rows={2} {...text("purpose")} />
      </Field>
      <Field label="In one line" optional>
        <Input maxLength={500} {...text("summary")} />
      </Field>
      <Field hint="One per line" label="Coaching points" optional>
        <Textarea autoResize maxLength={6000} rows={3} {...text("cues")} />
      </Field>
      <div className="tr-grid2">
        <Field hint="One per line" label="Success looks like" optional>
          <Textarea
            autoResize
            maxLength={500}
            rows={2}
            {...text("successCriteria")}
          />
        </Field>
        <Field label="Rotation" optional>
          <Input maxLength={500} {...text("rotation")} />
        </Field>
        <Field hint="Separated by commas" label="Equipment">
          <Input maxLength={400} {...text("equipment")} />
        </Field>
        <Field hint="Separated by commas" label="Tags" optional>
          <Input maxLength={400} {...text("tags")} />
        </Field>
      </div>
      {tags.length > 0 ? (
        <p aria-label="Tags" className="tr-chips">
          {tags.map((tag) => (
            <Chip key={tag} kind="taxonomy">
              {tag}
            </Chip>
          ))}
        </p>
      ) : null}
      <Field label="Who it's for" optional>
        <Input maxLength={500} {...text("audience")} />
      </Field>
      <Field label="Variations and notes" optional>
        <Textarea
          autoResize
          maxLength={20_000}
          rows={3}
          {...text("description")}
        />
      </Field>
      <Checkbox
        checked={info.sourceOn}
        description="Keep where it comes from and the club's right to adapt it."
        label="Adapted from another source"
        onCheckedChange={(checked) =>
          onInfo({ sourceOn: checked === true }, "sourceOn")
        }
      />
      {info.sourceOn ? (
        <div className="de-source">
          <p className="tr-quiet">
            A web address alone doesn&apos;t give permission to copy it.
          </p>
          <div className="tr-grid2">
            <Field label="Source or organisation">
              <Input maxLength={160} {...text("sourceName")} />
            </Field>
            <Field
              error={
                info.sourceUrl.trim() && !sourceUrlValid(info.sourceUrl)
                  ? "Enter a complete http or https address."
                  : undefined
              }
              label="Original address"
            >
              <Input
                inputMode="url"
                maxLength={500}
                type="url"
                {...text("sourceUrl")}
              />
            </Field>
            <Field label="Licence or permission">
              <Input
                maxLength={240}
                placeholder="Owned by our club, CC BY 4.0, written permission…"
                {...text("sourceLicense")}
              />
            </Field>
            <Field label="Credit as" optional>
              <Input maxLength={240} {...text("sourceAttribution")} />
            </Field>
          </div>
          <Checkbox
            checked={info.sourceRights}
            label="I confirm the club may adapt and store this material."
            onCheckedChange={(checked) =>
              onInfo({ sourceRights: checked === true }, "sourceRights")
            }
          />
        </div>
      ) : null}
      <h3 className="tr-h3">Court and net</h3>
      <div className="tr-grid2">
        <Field label="Court">
          <Select
            onValueChange={(value) => value && onCourt(value as CourtType)}
            options={courtChoices}
            value={courtTypeOf(doc)}
          />
        </Field>
        <Field label="Net">
          <Select
            onValueChange={(value) => {
              if (value === "custom") onNet({ height: net.height });
              else if (value) onNet({ preset: value as NetPreset });
            }}
            options={[
              ...netChoices,
              { value: "custom", label: "Another height" },
            ]}
            value={net.preset ?? "custom"}
          />
        </Field>
        {net.preset ? null : (
          <Field hint="Between 2.00 and 2.50 m" label="Net height (m)">
            <NumberInput
              max={2.5}
              min={2}
              onValueChange={(value) =>
                value !== null && onNet({ height: value })
              }
              step={0.01}
              value={net.height}
            />
          </Field>
        )}
      </div>
    </section>
  );
}
