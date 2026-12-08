import { describe, expect, it } from "vitest";
import {
  changeFromForm,
  changeSignature,
  confirmWords,
  ratingChangeText,
  reasonProblem,
  saveInput,
  setsFromDraft,
} from "./match-results-form";

describe("match result form", () => {
  it("reads team A first and refuses incomplete boxes", () => {
    expect(setsFromDraft([{ a: "21", b: "17" }])).toEqual([{ a: 21, b: 17 }]);
    expect(setsFromDraft([{ a: "21", b: "" }])).toBeUndefined();
    expect(setsFromDraft([{ a: "-1", b: "3" }])).toBeUndefined();
    expect(setsFromDraft([])).toBeUndefined();
  });

  it("changes the preview signature when the score changes", () => {
    const one = changeFromForm({ mode: "edit", draft: [{ a: "21", b: "17" }] });
    const two = changeFromForm({ mode: "edit", draft: [{ a: "21", b: "18" }] });
    expect(changeSignature("m", one)).not.toBe(changeSignature("m", two));
    expect(
      changeSignature("m", changeFromForm({ mode: "void", draft: [] })),
    ).toBe(changeSignature("m", { kind: "void" }));
  });

  it("shows signed changes to two decimals", () => {
    expect(ratingChangeText(4.1, 4.225)).toBe("+0.13");
    expect(ratingChangeText(4.1, 4.02)).toBe("−0.08");
    expect(ratingChangeText(4.1, 4.1)).toBe("0.00");
    expect(ratingChangeText(null, 4.1)).toBeUndefined();
  });

  it("requires a reason and names who is told", () => {
    expect(reasonProblem("short")).toBeDefined();
    expect(reasonProblem("Score entered wrongly")).toBeUndefined();
    const words = confirmWords({
      change: { kind: "void" },
      before: [{ a: 21, b: 17 }],
      participantCount: 4,
      notify: false,
    });
    expect(words.affected).toContain("will not be told");
  });

  it("builds the void and edit inputs", () => {
    const base = {
      matchId: "m",
      reason: " Wrong court ",
      notify: true,
      idempotencyKey: "k",
    };
    expect(saveInput({ ...base, change: { kind: "void" } })).toMatchObject({
      kind: "void",
      reason: "Wrong court",
    });
    expect(
      saveInput({ ...base, change: { kind: "edit", sets: [{ a: 21, b: 5 }] } }),
    ).toMatchObject({ kind: "edit", sets: [{ a: 21, b: 5 }] });
  });
});
