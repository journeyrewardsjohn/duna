import type {
  WebsiteDocument,
  WebsitePublicContext,
} from "@duna/api/website-document";

/**
 * Website's pure logic (H-WEBSITE): the short list of a page's sections, a
 * section's words, applying an edit, and what changed between two versions
 * in words a person reads before publishing. No server, no DOM.
 */

export type { WebsiteDocument, WebsitePublicContext };

/** Where an edit lands: the top of the site (headline, introduction, button) or one section. */
export type SectionRef =
  | { readonly kind: "top" }
  | {
      readonly kind: "section";
      readonly page: string;
      readonly index: number;
    };

export interface TopFields {
  readonly headline: string;
  readonly introduction: string;
  readonly actionLabel: string;
}

export interface SectionFields {
  readonly heading: string;
  readonly body: string;
}

export type SectionKind =
  WebsiteDocument["pages"][number]["sections"][number]["kind"];

export interface SectionRow {
  readonly id: string;
  readonly ref: SectionRef;
  readonly label: string;
  readonly detail: string;
  /** What the section shows besides its words. */
  readonly kindLabel: string;
}

/** The limits the server's document schema enforces (website-document.ts). */
export const FIELD_LIMITS = {
  headline: 130,
  introduction: 500,
  actionLabel: 40,
  heading: 100,
  body: 1500,
} as const;

const KIND_LABEL: Record<SectionKind, string> = {
  story: "Words",
  offerings: "Words and your offerings",
  contact: "Words and a message button",
  faq: "Questions and answers",
};

export function sectionId(ref: SectionRef): string {
  return ref.kind === "top" ? "top" : `${ref.page}:${ref.index}`;
}

export function sectionRefFrom(id: string | undefined): SectionRef | undefined {
  if (!id) return undefined;
  if (id === "top") return { kind: "top" };
  const match = /^([a-z][a-z0-9-]{0,48}|home):(\d{1,2})$/.exec(id);
  return match
    ? { kind: "section", page: match[1]!, index: Number(match[2]) }
    : undefined;
}

const clip = (value: string, length = 90) =>
  value.length > length ? `${value.slice(0, length - 1).trimEnd()}…` : value;

function pageOf(document: WebsiteDocument, slug: string) {
  return document.pages.find((page) => page.slug === slug);
}

/** The pages to choose from, home first. */
export function pagesOf(document: WebsiteDocument) {
  return [...document.pages]
    .sort((a, b) => Number(b.slug === "home") - Number(a.slug === "home"))
    .map((page) => ({ slug: page.slug, title: page.title }));
}

/** The short list beside the preview: the top of the page, then each section. */
export function sectionsOf(
  document: WebsiteDocument,
  pageSlug = "home",
): readonly SectionRow[] {
  const page = pageOf(document, pageSlug) ?? pageOf(document, "home");
  if (!page) return [];
  const top: SectionRow = {
    id: "top",
    ref: { kind: "top" },
    label: "Headline and introduction",
    detail: clip(document.headline),
    kindLabel: "Top of every page",
  };
  return [
    top,
    ...page.sections.map((section, index) => {
      const ref: SectionRef = { kind: "section", page: page.slug, index };
      return {
        id: sectionId(ref),
        ref,
        label: section.heading,
        detail: clip(section.body),
        kindLabel: KIND_LABEL[section.kind],
      };
    }),
  ];
}

export function readTop(document: WebsiteDocument): TopFields {
  return {
    headline: document.headline,
    introduction: document.introduction,
    actionLabel: document.actionLabel,
  };
}

export function readSection(
  document: WebsiteDocument,
  ref: Extract<SectionRef, { kind: "section" }>,
): SectionFields | undefined {
  const section = pageOf(document, ref.page)?.sections[ref.index];
  return section ? { heading: section.heading, body: section.body } : undefined;
}

/** The section's words, trimmed, or a problem to show beside the field. */
export function checkFields(
  fields: Partial<Record<keyof typeof FIELD_LIMITS, string>>,
): Partial<Record<keyof typeof FIELD_LIMITS, string>> {
  const problems: Partial<Record<keyof typeof FIELD_LIMITS, string>> = {};
  for (const [key, raw] of Object.entries(fields) as [
    keyof typeof FIELD_LIMITS,
    string | undefined,
  ][]) {
    if (raw === undefined) continue;
    const value = raw.trim();
    if (!value) problems[key] = "Write something here, or cancel the edit.";
    else if (value.length > FIELD_LIMITS[key])
      problems[key] = `Keep this to ${FIELD_LIMITS[key]} characters.`;
  }
  return problems;
}

/** A new document with one edit applied. Unknown sections leave it as it was. */
export function applyEdit(
  document: WebsiteDocument,
  ref: SectionRef,
  fields: Partial<TopFields & SectionFields>,
): WebsiteDocument {
  const trim = (value: string | undefined, fallback: string) =>
    value === undefined ? fallback : value.trim();
  if (ref.kind === "top") {
    return {
      ...document,
      headline: trim(fields.headline, document.headline),
      introduction: trim(fields.introduction, document.introduction),
      actionLabel: trim(fields.actionLabel, document.actionLabel),
    };
  }
  return {
    ...document,
    pages: document.pages.map((page) =>
      page.slug !== ref.page
        ? page
        : {
            ...page,
            sections: page.sections.map((section, index) =>
              index !== ref.index
                ? section
                : {
                    ...section,
                    heading: trim(fields.heading, section.heading),
                    body: trim(fields.body, section.body),
                  },
            ),
          },
    ),
  };
}

/** A one-line name for a hand edit, stored as the version's summary. */
export function editSummary(
  before: WebsiteDocument,
  after: WebsiteDocument,
): string {
  const changes = documentChanges(before, after);
  if (changes.length === 0) return "No change";
  const first = changes[0]!.label;
  const what = `${first.charAt(0).toLowerCase()}${first.slice(1)}`;
  return changes.length === 1
    ? `Edited ${what}`
    : `Edited ${what} and ${changes.length - 1} more`;
}

export interface DocumentChange {
  /** What changed, in words: "Headline", "“Our story” text". */
  readonly label: string;
  readonly before?: string;
  readonly after?: string;
}

/**
 * What differs between two versions, as a person reads it before
 * publishing: the headline, the introduction, the button, each page's
 * name and each section's heading and words, pages added or removed, the
 * colour and the look. Text is clipped; nothing is invented.
 */
export function documentChanges(
  before: WebsiteDocument | undefined,
  after: WebsiteDocument,
  limit = 12,
): readonly DocumentChange[] {
  const out: DocumentChange[] = [];
  const text = (
    label: string,
    a: string | undefined,
    b: string | undefined,
  ) => {
    if ((a ?? "") !== (b ?? ""))
      out.push({
        label,
        before: a === undefined ? undefined : clip(a, 160),
        after: b === undefined ? undefined : clip(b, 160),
      });
  };
  if (!before) {
    out.push({
      label: "Whole site",
      after: `${after.pages.length} ${after.pages.length === 1 ? "page" : "pages"}, first version`,
    });
    return out;
  }
  text("Headline", before.headline, after.headline);
  text("Introduction", before.introduction, after.introduction);
  text("Button", before.actionLabel, after.actionLabel);
  text("Site name in search results", before.title, after.title);
  text("Description in search results", before.description, after.description);
  if (before.color.toUpperCase() !== after.color.toUpperCase())
    out.push({
      label: "Accent colour",
      before: before.color,
      after: after.color,
    });
  if (before.style !== after.style)
    out.push({ label: "Look", before: before.style, after: after.style });
  const beforePages = new Map(before.pages.map((page) => [page.slug, page]));
  const afterPages = new Map(after.pages.map((page) => [page.slug, page]));
  for (const page of after.pages) {
    const old = beforePages.get(page.slug);
    if (!old) {
      out.push({ label: "New page", after: page.title });
      continue;
    }
    text(`“${old.title}” page name`, old.title, page.title);
    const count = Math.max(old.sections.length, page.sections.length);
    for (let index = 0; index < count; index++) {
      const a = old.sections[index];
      const b = page.sections[index];
      const name = `“${(a ?? b)!.heading}”`;
      if (!a) out.push({ label: "New section", after: b!.heading });
      else if (!b) out.push({ label: "Section removed", before: a.heading });
      else {
        text(`${name} heading`, a.heading, b.heading);
        text(`${name} text`, a.body, b.body);
      }
    }
  }
  for (const page of before.pages)
    if (!afterPages.has(page.slug))
      out.push({ label: "Page removed", before: page.title });
  return out.slice(0, limit);
}

/** Whether the section differs from the live version (marked "Edited"). */
export function sectionChanged(
  live: WebsiteDocument | undefined,
  draft: WebsiteDocument,
  ref: SectionRef,
): boolean {
  if (!live) return false;
  if (ref.kind === "top") {
    const a = readTop(live);
    const b = readTop(draft);
    return (
      a.headline !== b.headline ||
      a.introduction !== b.introduction ||
      a.actionLabel !== b.actionLabel
    );
  }
  const a = readSection(live, ref);
  const b = readSection(draft, ref);
  return !a || !b || a.heading !== b.heading || a.body !== b.body;
}

/** "$200 a month", from the plan table's minor units. */
export function planPrice(minor: number, currency: string): string {
  const amount = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency.toUpperCase(),
    maximumFractionDigits: minor % 100 === 0 ? 0 : 2,
  }).format(minor / 100);
  return `${amount} a month`;
}

/** The preview's HTML made safe to frame: no navigation away, no scripts. */
export function framedPreview(html: string): string {
  return html.replace(
    "</head>",
    "<style>a{pointer-events:none}main{animation:none}</style></head>",
  );
}

/**
 * A first page a club edits by hand when Duna's AI is not set up: real
 * structure, and visible placeholders for anything only the club can say.
 */
export function starterDocument(club: string): WebsiteDocument {
  return {
    title: club,
    description: "[One sentence about your club for search results.]",
    headline: `Welcome to ${club}`,
    introduction:
      "Book a court, join a session or send the club a message. [Say who the club is for.]",
    actionLabel: "Explore the club",
    style: "editorial",
    color: "#1F4E5F",
    pages: [
      {
        slug: "home",
        title: "Home",
        sections: [
          {
            heading: "About the club",
            body: "[Who you are, where you play and who you welcome.]",
            kind: "story",
          },
          {
            heading: "Sessions and programs",
            body: "What the club runs is listed here, with times and booking on Duna.",
            kind: "offerings",
          },
          {
            heading: "Questions",
            body: "[What to bring, where to park and how to join.]",
            kind: "faq",
          },
          {
            heading: "Get in touch",
            body: "Send the club a message on Duna.",
            kind: "contact",
          },
        ],
      },
    ],
    changeSummary: "First page, ready to edit",
  };
}
