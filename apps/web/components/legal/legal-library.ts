/**
 * The legal center's content, read at build time (server only).
 *
 * The text of each document is Markdown in `apps/web/content/legal`, listed
 * in `index.json` with its group, order and one-line description. The
 * version, date and public address come from the shared list in
 * `@duna/core/legal-documents`, which the apps and acceptance records also
 * read. `legal-library.test.ts` refuses a document whose front matter does
 * not agree with that list, or that still has a placeholder.
 *
 * Every document has its own address on the root of the site (`/terms`,
 * `/eula`). The pages are built at `/legal/<slug>`; `next.config.mjs` serves
 * them at the root and redirects the `/legal/<slug>` form there.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  LEGAL_CENTER_PATH,
  legalDocuments,
  type LegalDocumentRecord,
} from "@duna/core/legal-documents";
import {
  parseLegalMarkdown,
  scanPlaceholders,
  type LegalBlock,
  type LegalPlaceholder,
  type LegalSection,
  type LegalSummary,
} from "./legal-markdown";

export interface LegalIndexGroup {
  readonly id: string;
  readonly title: string;
  readonly order: number;
}

export interface LegalIndexEntry {
  readonly slug: string;
  readonly file: string;
  readonly title: string;
  readonly group: string;
  readonly order: number;
  readonly description: string;
}

export interface LegalIndex {
  readonly version: string;
  readonly lastUpdated: string;
  readonly groups: readonly LegalIndexGroup[];
  readonly documents: readonly LegalIndexEntry[];
}

/** One rendered legal page. */
export interface LegalPage {
  readonly slug: string;
  readonly path: string;
  readonly title: string;
  readonly description: string;
  readonly audience: string;
  readonly group: LegalIndexGroup;
  readonly version: string;
  /** ISO date. */
  readonly effectiveDate: string;
  /** ISO date. */
  readonly lastUpdated: string;
  readonly summary?: LegalSummary;
  readonly preamble: readonly LegalBlock[];
  readonly sections: readonly LegalSection[];
  readonly placeholders: readonly LegalPlaceholder[];
  /** The front matter as written, for the check against the shared list. */
  readonly frontmatter: Readonly<Record<string, string>>;
}

export interface LegalHubRow {
  readonly slug: string;
  readonly href: string;
  readonly title: string;
  readonly description: string;
}

export interface LegalHubGroup extends LegalIndexGroup {
  readonly rows: readonly LegalHubRow[];
}

export interface LegalSearchEntry {
  readonly id: string;
  readonly kind: "document" | "heading";
  readonly title: string;
  readonly documentTitle: string;
  readonly href: string;
  /** Lower-cased text the search matches against. */
  readonly haystack: string;
}

/* ------------------------------------------------------------------------ */
/* Reading                                                                  */
/* ------------------------------------------------------------------------ */

function contentDirectory() {
  const candidates = [
    join(process.cwd(), "content", "legal"),
    join(process.cwd(), "apps", "web", "content", "legal"),
  ];
  const found = candidates.find((path) => existsSync(join(path, "index.json")));
  if (!found) throw new Error("The legal content folder was not found.");
  return found;
}

function readContent(file: string) {
  if (!/^[a-z0-9-]+\.(?:md|json)$/.test(file)) {
    throw new Error(`Refusing to read legal content file "${file}".`);
  }
  return readFileSync(join(contentDirectory(), file), "utf8");
}

/** Validates and returns `index.json`. Throws at build time on a bad entry. */
export function parseLegalIndex(raw: unknown): LegalIndex {
  const value = raw as Partial<LegalIndex> | null;
  if (
    !value ||
    !Array.isArray(value.documents) ||
    !Array.isArray(value.groups)
  ) {
    throw new Error("index.json must list groups and documents.");
  }
  const groups = new Set(value.groups.map((group) => group.id));
  const slugs = new Set<string>();
  for (const entry of value.documents) {
    if (!/^[a-z0-9-]+$/.test(entry.slug)) {
      throw new Error(
        `Legal document slug "${entry.slug}" is not a plain slug.`,
      );
    }
    if (slugs.has(entry.slug))
      throw new Error(`Legal document "${entry.slug}" is listed twice.`);
    slugs.add(entry.slug);
    if (!groups.has(entry.group)) {
      throw new Error(
        `Legal document "${entry.slug}" names unknown group "${entry.group}".`,
      );
    }
  }
  return value as LegalIndex;
}

let indexCache: LegalIndex | undefined;
export function legalIndex(): LegalIndex {
  indexCache ??= parseLegalIndex(JSON.parse(readContent("index.json")));
  return indexCache;
}

function recordFor(slug: string): LegalDocumentRecord {
  const record = (legalDocuments as readonly LegalDocumentRecord[]).find(
    (document) => document.slug === slug,
  );
  if (!record) {
    throw new Error(
      `Legal document "${slug}" is not in @duna/core/legal-documents.`,
    );
  }
  return record;
}

export function legalSlugs(): string[] {
  return legalIndex().documents.map((entry) => entry.slug);
}

const pageCache = new Map<string, LegalPage>();

export function legalPage(slug: string): LegalPage | undefined {
  const cached = pageCache.get(slug);
  if (cached) return cached;
  const index = legalIndex();
  const entry = index.documents.find((candidate) => candidate.slug === slug);
  if (!entry) return undefined;
  const record = recordFor(slug);
  const parsed = parseLegalMarkdown(readContent(entry.file));
  const front = parsed.frontmatter;
  const page: LegalPage = {
    slug,
    path: record.path,
    title: record.title,
    description: front.summary || entry.description,
    audience: front.audience ?? "",
    group: index.groups.find((group) => group.id === entry.group)!,
    version: record.version,
    effectiveDate: record.effectiveDate,
    lastUpdated: front.lastUpdated || index.lastUpdated,
    ...(parsed.summary ? { summary: parsed.summary } : {}),
    preamble: parsed.preamble,
    sections: parsed.sections,
    placeholders: scanPlaceholders(parsed),
    frontmatter: front,
  };
  pageCache.set(slug, page);
  return page;
}

/**
 * A document's Markdown companion (`/terms.md`): the text itself, with links
 * made absolute, under the front matter every companion carries.
 */
export function legalMarkdownBody(slug: string): string | undefined {
  const entry = legalIndex().documents.find(
    (candidate) => candidate.slug === slug,
  );
  if (!entry) return undefined;
  return readContent(entry.file).replace(/^---\n[\s\S]*?\n---\n+/, "");
}

/** The slug a public path belongs to: `/terms` is `terms`. */
export function legalSlugForPath(path: string): string | undefined {
  return legalSlugs().find((slug) => legalPage(slug)?.path === path);
}

/* ------------------------------------------------------------------------ */
/* Hub, neighbours, search, sitemap                                         */
/* ------------------------------------------------------------------------ */

export function formatLegalDate(iso: string): string {
  const date = new Date(`${iso}T12:00:00Z`);
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

/** Every document, grouped and ordered as the index lists them. */
export function legalHub(): LegalHubGroup[] {
  const index = legalIndex();
  return [...index.groups]
    .sort((a, b) => a.order - b.order)
    .map((group) => ({
      ...group,
      rows: index.documents
        .filter((entry) => entry.group === group.id)
        .sort((a, b) => a.order - b.order)
        .map((entry) => {
          const record = recordFor(entry.slug);
          return {
            slug: entry.slug,
            href: record.path,
            title: record.title,
            description: entry.description,
          };
        }),
    }))
    .filter((group) => group.rows.length > 0);
}

/** Previous and next document in the same group, in hub order. */
export function legalNeighbours(slug: string): {
  readonly previous?: LegalHubRow;
  readonly next?: LegalHubRow;
} {
  for (const group of legalHub()) {
    const position = group.rows.findIndex((row) => row.slug === slug);
    if (position < 0) continue;
    const previous = group.rows[position - 1];
    const next = group.rows[position + 1];
    return { ...(previous ? { previous } : {}), ...(next ? { next } : {}) };
  }
  return {};
}

function headingEntries(page: LegalPage): LegalSearchEntry[] {
  const entry = (
    heading: { readonly id: string; readonly title: string },
    context = "",
  ): LegalSearchEntry => ({
    id: `${page.path}#${heading.id}`,
    kind: "heading",
    title: heading.title,
    documentTitle: page.title,
    href: `${page.path}#${heading.id}`,
    haystack: `${heading.title} ${context} ${page.title}`.toLowerCase(),
  });
  return page.sections.flatMap((section) => [
    entry(section),
    ...section.subsections.map((sub) => entry(sub, section.title)),
  ]);
}

/** Titles, summaries and headings of every page, for the hub's search. */
export function legalSearchEntries(): LegalSearchEntry[] {
  const rows = legalHub().flatMap((group) => group.rows);
  return [
    ...rows.map((row): LegalSearchEntry => ({
      id: row.href,
      kind: "document",
      title: row.title,
      documentTitle: row.title,
      href: row.href,
      haystack: `${row.title} ${row.description}`.toLowerCase(),
    })),
    ...rows.flatMap((row) => headingEntries(legalPage(row.slug)!)),
  ];
}

/** Paths a search engine may index: the hub and every document. */
export function legalIndexablePaths(): string[] {
  return [
    LEGAL_CENTER_PATH,
    ...legalSlugs().map((slug) => recordFor(slug).path),
  ];
}
