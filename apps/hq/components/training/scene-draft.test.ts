import {
  resolveTrainingScene,
  trainingSceneExamples,
  validateTrainingScene,
} from "@duna/core/training-scene";
import { describe, expect, it } from "vitest";
import {
  actionWords,
  addAction,
  addPerson,
  addStep,
  addThing,
  canvasScene,
  commit,
  historyOf,
  historyShortcut,
  importScene,
  moveItem,
  newScene,
  nudgeItem,
  positionsOf,
  redo,
  removeItem,
  setCourt,
  setMeta,
  setNet,
  slotsOf,
  stepWords,
  stepsOf,
  targetChoices,
  undo,
  updateStep,
} from "./scene-draft";

/** A new drill with the words every scene needs. */
function named() {
  return setMeta(newScene(), {
    title: "Serve-receive triangle",
    objective: "Pass to the target and side out.",
  });
}

describe("scene draft: a coach's edits keep a valid duna.drill/2 scene", () => {
  it("round-trips an edited scene through JSON and the scene model", () => {
    let doc = named();
    expect(validateTrainingScene(doc).ok).toBe(true);
    const server = addPerson(doc, "player-B");
    doc = server.doc;
    const target = addThing(doc, "target", { x: 0.5, y: -1.5 });
    doc = target.doc;
    doc = moveItem(doc, server.id, { x: -2, y: 9.4 });
    const step = addStep(doc, -1);
    doc = addAction(step.doc, step.index, {
      actor: server.id,
      verb: "serve",
      to: { slot: "a1" },
    });
    doc = setNet(setCourt(doc, "beach"), { preset: "men" });
    doc = updateStep(doc, 0, {
      caption: "{b1} serves to {a1}.",
      cue: "Serve at a person.",
    });
    doc = setMeta(doc, {
      durationMinutes: 15,
      intensity: 6,
      tags: ["serve-receive", "  "],
      players: { min: 3, max: 6, recommended: 3 },
    });

    const validation = validateTrainingScene(doc);
    expect(validation.errors, JSON.stringify(validation.issues)).toBe(0);
    const roundTrip = JSON.parse(JSON.stringify(doc)) as unknown;
    expect(roundTrip).toEqual(doc);
    const resolved = resolveTrainingScene(roundTrip);
    expect(resolved?.steps).toHaveLength(2);
    expect(resolved?.steps[0]?.actions[0]?.verb).toBe("serve");
    expect(resolved?.court.netHeight).toBe(2.43);
    expect(resolved?.equipment.map((thing) => thing.id)).toEqual([target.id]);
    // The coach's position survives exactly, in metres.
    expect(positionsOf(doc).get(server.id)).toEqual({ x: -2, y: 9.4 });
    expect((doc.meta as { tags: string[] }).tags).toEqual(["serve-receive"]);
  });

  it("keeps what the editor does not touch (rotation, cues, zones, spots)", () => {
    const example = trainingSceneExamples[0]!;
    const moved = moveItem(example, "tgt", { x: 0.5, y: -2 });
    expect(moved.rotation).toEqual(example.rotation);
    expect(moved.zones).toEqual(example.zones);
    expect((moved.slots as unknown[])[0]).toEqual(
      (example.slots as unknown[])[0],
    );
    expect(validateTrainingScene(moved).ok).toBe(true);
  });

  it("places by keyboard: nudges move in metres and stay on the floor", () => {
    const doc = named();
    const start = positionsOf(doc).get("a1")!;
    const right = nudgeItem(doc, "a1", { x: 0, y: 0.5 });
    expect(positionsOf(right).get("a1")).toEqual({
      x: start.x,
      y: start.y + 0.5,
    });
    let far = doc;
    for (let i = 0; i < 60; i += 1) far = nudgeItem(far, "a1", { x: 0, y: -1 });
    // Clamped inside the free zone, never off the floor.
    expect(positionsOf(far).get("a1")!.y).toBeGreaterThan(-11);
    expect(validateTrainingScene(far).ok).toBe(true);
  });

  it("a player dragged across the net plays for the other side", () => {
    const doc = moveItem(named(), "a2", { x: 0, y: 3 });
    expect(slotsOf(doc).find((slot) => slot.id === "a2")?.side).toBe("B");
  });

  it("removing a person leaves nothing dangling", () => {
    const doc = removeItem(named(), "a2");
    expect(slotsOf(doc).map((slot) => slot.id)).toEqual(["a1"]);
    expect((doc.people as unknown[]).length).toBe(1);
    // The pass to a2 now ends where a2 stood.
    const to = stepsOf(doc)[0]!.actions[0]!.to as { x: number };
    expect(typeof to.x).toBe("number");
    expect(validateTrainingScene(doc).errors).toBe(0);
    // Removing the last actor of a step keeps one still step.
    const alone = removeItem(doc, "a1");
    expect(stepsOf(alone)).toHaveLength(0);
  });

  it("draws the layout while the scene is still incomplete", () => {
    const untitled = newScene();
    expect(validateTrainingScene(untitled).ok).toBe(false);
    // Missing words get stand-ins: the steps are still drawn.
    expect(canvasScene(untitled)?.steps).toBe(true);
    // A step with a broken action falls back to the layout alone.
    const broken = addAction(untitled, 0, {
      actor: "a1",
      verb: "pass",
      to: { slot: "nobody" },
    });
    expect(canvasScene(broken)?.steps).toBe(false);
  });

  it("says each step in words (the canvas's list equivalent)", () => {
    let doc = named();
    const target = addThing(doc, "target", { x: 0.5, y: -1.5 });
    doc = addAction(target.doc, 0, {
      actor: "a2",
      verb: "set",
      to: { x: 0.5, y: -1.5 },
    });
    expect(stepWords(doc, 0)).toBe(
      "Step 1: P1 (Passer) passes to P2 (Setter); P2 (Setter) sets to the target",
    );
    expect(
      actionWords(doc, { actor: "a1", verb: "move", to: { x: 3, y: -7 } }),
    ).toMatch(/^P1 \(Passer\) moves to .*side A/);
    const choices = targetChoices(doc, "a1");
    expect(choices[0]).toMatchObject({ label: "P2 (Setter)" });
    expect(choices.some((choice) => choice.label === "Target")).toBe(true);
  });
});

describe("history: undo and redo", () => {
  it("undoes and redoes edits in order, and a new edit drops the redo", () => {
    let history = historyOf(named());
    const first = history.present;
    history = commit(history, moveItem(first, "a1", { x: 0, y: -6 }));
    const second = history.present;
    history = commit(history, removeItem(second, "a2"));
    expect(undo(history).present).toEqual(second);
    expect(undo(undo(history)).present).toEqual(first);
    expect(redo(undo(undo(history))).present).toEqual(second);
    const branched = commit(
      undo(history),
      moveItem(second, "a1", { x: 1, y: -6 }),
    );
    expect(branched.future).toHaveLength(0);
    expect(redo(branched)).toBe(branched);
  });

  it("coalesces typing in one field into one undo step", () => {
    let history = historyOf(named());
    const start = history.present;
    for (const caption of ["S", "Se", "Ser", "Serve"]) {
      history = commit(
        history,
        updateStep(history.present, 0, { caption }),
        "caption:0",
      );
    }
    expect(history.past).toHaveLength(1);
    expect(undo(history).present).toEqual(start);
  });

  it("ignores a change that changes nothing", () => {
    const history = historyOf(named());
    expect(commit(history, JSON.parse(JSON.stringify(history.present)))).toBe(
      history,
    );
  });

  it("works with Ctrl as well as Cmd (CI runs on Linux)", () => {
    const base = {
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      altKey: false,
    };
    expect(historyShortcut({ ...base, key: "z", ctrlKey: true })).toBe("undo");
    expect(historyShortcut({ ...base, key: "z", metaKey: true })).toBe("undo");
    expect(
      historyShortcut({ ...base, key: "Z", ctrlKey: true, shiftKey: true }),
    ).toBe("redo");
    expect(historyShortcut({ ...base, key: "y", ctrlKey: true })).toBe("redo");
    expect(historyShortcut({ ...base, key: "z" })).toBeUndefined();
  });
});

describe("import: older drills open through the converter", () => {
  it("converts an earlier-format drill and says what changed", () => {
    const older = {
      title: "Old triangle",
      scene: {
        court: "beach-full",
        perspective: "isometric",
        positions: [
          { id: "c", label: "C", x: 50, y: 80, team: "coach" },
          { id: "p1", label: "1", x: 30, y: 30, team: "a" },
          { id: "p2", label: "2", x: 60, y: 40, team: "a" },
        ],
        movements: [
          { id: "m1", from: "c", to: "p1", kind: "ball", order: 1 },
          { id: "m2", from: "p1", to: "p2", kind: "ball", order: 2 },
        ],
        ballCount: 1,
        loopSeconds: 12,
      },
    };
    const read = importScene(JSON.stringify(older));
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.notes[0]).toMatch(/converted: 3 people/);
    expect(read.notes[1]).toMatch(/2 in all/);
    expect(stepsOf(read.doc)[0]!.actions[0]!.verb).toBe("toss");
    expect(validateTrainingScene(read.doc).errors).toBe(0);
  });

  it("refuses text that isn't a drill, without running anything", () => {
    expect(importScene("alert(1)").ok).toBe(false);
    expect(importScene("[1,2]").ok).toBe(false);
    expect(importScene('{"hello":1}').ok).toBe(false);
  });
});
