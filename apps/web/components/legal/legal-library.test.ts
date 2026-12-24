import { DUNA_LEGAL_ENTITY, legalDocuments } from "@duna/core/legal-documents";
import { describe, expect, it } from "vitest";
import {
  renderLegalCenterMarkdown,
  renderLegalDocumentMarkdown,
} from "@/lib/legal-markdown-pages";
import {
  legalHub,
  legalIndex,
  legalIndexablePaths,
  legalMarkdownBody,
  legalNeighbours,
  legalPage,
  legalSearchEntries,
  legalSlugs,
  parseLegalIndex,
} from "./legal-library";

describe("the legal index", () => {
  it("rejects an unknown group, a duplicate and a path for a slug", () => {
    const base = {
      version: "1",
      lastUpdated: "2026-11-27",
      groups: [{ id: "players", title: "Players", order: 1 }],
    };
    const doc = {
      slug: "terms",
      file: "terms.md",
      title: "Terms",
      group: "players",
      order: 1,
      description: "x",
    };
    expect(() => parseLegalIndex({ ...base, documents: [doc] })).not.toThrow();
    expect(() =>
      parseLegalIndex({ ...base, documents: [{ ...doc, group: "nobody" }] }),
    ).toThrow(/unknown group/);
    expect(() => parseLegalIndex({ ...base, documents: [doc, doc] })).toThrow(
      /listed twice/,
    );
    expect(() =>
      parseLegalIndex({ ...base, documents: [{ ...doc, slug: "../x" }] }),
    ).toThrow(/plain slug/);
  });

  it("holds exactly the documents of the shared list, each on the hub once", () => {
    const shared = legalDocuments.map((entry) => entry.slug as string).sort();
    expect([...legalSlugs()].sort()).toEqual(shared);
    expect(
      legalHub()
        .flatMap((group) => group.rows.map((row) => row.slug))
        .sort(),
    ).toEqual(shared);
  });
});

describe.each(legalDocuments.map((entry) => [entry.slug, entry] as const))(
  "%s",
  (slug, record) => {
    const page = legalPage(slug)!;
    const text = legalMarkdownBody(slug)!;

    it("agrees with the shared list and the index", () => {
      expect(page.frontmatter).toMatchObject({
        slug,
        title: record.title,
        version: record.version,
        effectiveDate: record.effectiveDate,
      });
      expect(page.frontmatter.lastUpdated).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(text).toMatch(new RegExp(`^# ${record.title}$`, "m"));
      expect(
        legalIndex().documents.find((entry) => entry.slug === slug)?.title,
      ).toBe(record.title);
    });

    it("is finished: a summary, no placeholder, no other company", () => {
      expect(page.placeholders).toEqual([]);
      expect(page.summary?.label).toBe("The short version");
      expect(text).not.toMatch(/Beach Elite|privacy@duna|copyright@duna/);
    });

    it("has unique section ids", () => {
      const ids = page.sections.flatMap((section) => [
        section.id,
        ...section.subsections.map((sub) => sub.id),
      ]);
      expect(ids.length).toBeGreaterThan(0);
      expect(new Set(ids).size).toBe(ids.length);
    });

    it("links only to documents and sections that exist", () => {
      for (const [, path, hash] of text.matchAll(
        /\]\((\/[^)#\s]*)(?:#([^)\s]+))?\)/g,
      )) {
        const target = legalSlugs()
          .map((candidate) => legalPage(candidate)!)
          .find((candidate) => candidate.path === path);
        expect(
          target ?? (path === "/legal" ? "hub" : undefined),
          path,
        ).toBeDefined();
        if (hash)
          expect(
            target?.sections.map((section) => section.id),
            `${path}#${hash}`,
          ).toContain(hash);
      }
    });

    it("has a Markdown companion with the whole text", () => {
      const markdown = renderLegalDocumentMarkdown(slug);
      expect(markdown).toContain(`# ${record.title}`);
      expect(markdown).not.toMatch(/\]\(\//);
      for (const section of page.sections)
        expect(markdown).toContain(`## ${section.title}`);
    });
  },
);

describe("agreements", () => {
  it.each(["terms", "eula", "hq-terms", "privacy", "ccpa", "marketing"])(
    "%s names Duna, LLC",
    (slug) => {
      expect(legalMarkdownBody(slug)).toContain(
        `${DUNA_LEGAL_ENTITY.name}, ${DUNA_LEGAL_ENTITY.description}`,
      );
      expect(legalMarkdownBody(slug)).toContain(DUNA_LEGAL_ENTITY.address);
      expect(legalMarkdownBody(slug)).toContain(DUNA_LEGAL_ENTITY.email);
    },
  );
});

describe("addresses", () => {
  it("puts every document at the root and lists it for search engines", () => {
    const paths = legalIndexablePaths();
    expect(paths).toContain("/legal");
    expect(paths).toContain("/terms");
    expect(paths).toContain("/eula");
    expect(paths).toHaveLength(legalDocuments.length + 1);
    expect(legalPage("nope")).toBeUndefined();
    const hub = renderLegalCenterMarkdown();
    for (const { title } of legalDocuments) expect(hub).toContain(title);
  });

  it("links neighbours within a group only", () => {
    const { previous, next } = legalNeighbours("guardians-and-youth");
    expect(previous?.slug).toBe("terms");
    expect(next?.slug).toBe("fees-and-premium");
    expect(legalNeighbours("terms").previous).toBeUndefined();
  });
});

describe("search", () => {
  it("finds document titles and section headings", () => {
    const entries = legalSearchEntries();
    expect(
      entries.some(
        (entry) => entry.kind === "document" && entry.title === "Cookie Policy",
      ),
    ).toBe(true);
    expect(
      entries.find((entry) => entry.haystack.includes("what we do not use"))
        ?.href,
    ).toBe("/cookies#4-what-we-do-not-use");
    expect(new Set(entries.map((entry) => entry.id)).size).toBe(entries.length);
  });
});
