import { renderWebsitePage } from "@duna/api/website-document";
import { describe, expect, it } from "vitest";
import {
  applyEdit,
  checkFields,
  documentChanges,
  editSummary,
  framedPreview,
  planPrice,
  sectionChanged,
  sectionRefFrom,
  sectionsOf,
  starterDocument,
} from "./website-model";

const doc = starterDocument("Harbor Sands");

describe("Website's sections and edits", () => {
  it("lists the top of the page, then each section, with what it shows", () => {
    const rows = sectionsOf(doc);
    expect(rows.map((row) => row.id)).toEqual([
      "top",
      "home:0",
      "home:1",
      "home:2",
      "home:3",
    ]);
    expect(rows[0]!.label).toBe("Headline and introduction");
    expect(rows[2]!.kindLabel).toBe("Words and your offerings");
  });

  it("round-trips section ids and refuses anything else", () => {
    expect(sectionRefFrom("top")).toEqual({ kind: "top" });
    expect(sectionRefFrom("home:2")).toEqual({
      kind: "section",
      page: "home",
      index: 2,
    });
    for (const bad of ["", "home", "home:x", "../a:1", "HOME:1"])
      expect(sectionRefFrom(bad)).toBeUndefined();
  });

  it("applies an edit to one place only and trims it", () => {
    const next = applyEdit(
      doc,
      { kind: "top" },
      { headline: "  Winter leagues start 6 January " },
    );
    expect(next.headline).toBe("Winter leagues start 6 January");
    expect(next.introduction).toBe(doc.introduction);
    const section = applyEdit(
      doc,
      { kind: "section", page: "home", index: 0 },
      { body: "We play all year." },
    );
    expect(section.pages[0]!.sections[0]!.body).toBe("We play all year.");
    expect(section.pages[0]!.sections[1]).toEqual(doc.pages[0]!.sections[1]);
  });

  it("says what changes, before and after, for the publish confirmation", () => {
    const next = applyEdit(
      doc,
      { kind: "top" },
      { headline: "Winter leagues start 6 January" },
    );
    expect(documentChanges(doc, next)).toEqual([
      {
        label: "Headline",
        before: "Welcome to Harbor Sands",
        after: "Winter leagues start 6 January",
      },
    ]);
    expect(editSummary(doc, next)).toBe("Edited headline");
    expect(documentChanges(undefined, next)[0]!.label).toBe("Whole site");
    expect(documentChanges(doc, doc)).toEqual([]);
    expect(editSummary(doc, doc)).toBe("No change");
  });

  it("marks a section edited only when it differs from the live site", () => {
    const next = applyEdit(
      doc,
      { kind: "section", page: "home", index: 1 },
      { heading: "What we run" },
    );
    expect(
      sectionChanged(doc, next, { kind: "section", page: "home", index: 1 }),
    ).toBe(true);
    expect(sectionChanged(doc, next, { kind: "top" })).toBe(false);
    expect(sectionChanged(undefined, next, { kind: "top" })).toBe(false);
  });

  it("checks words against the page's limits", () => {
    expect(checkFields({ headline: " " }).headline).toMatch(/Write something/);
    expect(checkFields({ actionLabel: "x".repeat(41) }).actionLabel).toMatch(
      /40 characters/,
    );
    expect(checkFields({ heading: "Fine", body: "Fine too" })).toEqual({});
  });

  it("states the plan price from the plan table's minor units", () => {
    expect(planPrice(20_000, "usd")).toBe("$200 a month");
    expect(planPrice(1_999, "usd")).toBe("$19.99 a month");
  });

  it("frames the real renderer's page so it cannot navigate or animate", () => {
    const html = framedPreview(
      renderWebsitePage({
        document: doc,
        context: { name: "Harbor Sands", slug: "harbor-sands", offerings: [] },
        preview: true,
      }),
    );
    expect(html).toContain("a{pointer-events:none}");
    expect(html).toContain("Welcome to Harbor Sands");
    expect(html).not.toMatch(/<script\b/i);
  });

  it("the starter page uses visible placeholders, never invented facts", () => {
    const text = JSON.stringify({ ...doc, color: "" });
    expect(text).toContain("[Who you are");
    expect(text).not.toMatch(/\$\d|award|best|#1|since \d{4}/i);
  });
});
