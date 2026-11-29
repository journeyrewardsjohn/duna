import { usesDemoData } from "@duna/api";
import { cookies } from "next/headers";
import {
  applyEdit,
  documentChanges,
  sectionRefFrom,
  starterDocument,
  type WebsiteDocument,
  type WebsitePublicContext,
} from "./website-model";
import type { ChangeStatus, WebsiteChange } from "./website-view";

/**
 * Website on demo data (no database, no AI, no hosting). The website
 * service refuses demo actors, so the demo club's site lives here: a sample
 * page written in visible placeholders, and the demo's own edits, proposals
 * and publishes in a cookie, so the whole flow (edit, ask, review, publish,
 * discard, earlier versions) can be tried end to end. Only ever used when
 * the API serves demo data; real clubs never touch it.
 *
 * Asking is a stand-in: the demo understands "Change the headline (or the
 * introduction, or the button) to: …" and says so for anything else.
 */
export const DEMO_WEBSITE_SITE_ID = "d0170000-0000-4000-8000-000000000001";
const STATE_COOKIE = "duna-demo-website";
/** Browsers keep about 4 KB a cookie. */
const MAX_COOKIE = 3_800;
const MAX_CHANGES = 8;

export function isDemoWebsite(): boolean {
  return usesDemoData();
}

/** The sample site: the starter page in visible placeholders. */
export function demoBaseDocument(club: string): WebsiteDocument {
  return { ...starterDocument(club), changeSummary: "Sample site" };
}

export function demoContext(club: string): WebsitePublicContext {
  return {
    name: club,
    slug: "demo-club",
    offerings: [],
  };
}

interface DemoChange {
  readonly id: string;
  readonly origin: "duna" | "hand";
  readonly request: string;
  readonly summary: string;
  readonly at: number;
  readonly discarded?: true;
  /** Field → new value: "headline", "home:1.body". */
  readonly edits: Record<string, string>;
}

export interface DemoWebsiteState {
  readonly changes: readonly DemoChange[];
  /** The live version: "base" or a change id. */
  readonly liveId: string;
  /** The page as first published. */
  readonly publishedAt?: number;
}

const EMPTY: DemoWebsiteState = { changes: [], liveId: "base" };

export async function readDemoWebsite(): Promise<DemoWebsiteState> {
  const raw = (await cookies()).get(STATE_COOKIE)?.value;
  if (!raw) return EMPTY;
  try {
    const parsed = JSON.parse(raw) as Partial<DemoWebsiteState>;
    return Array.isArray(parsed.changes) && typeof parsed.liveId === "string"
      ? (parsed as DemoWebsiteState)
      : EMPTY;
  } catch {
    return EMPTY;
  }
}

/** Saves the demo state; false when it would not fit in the cookie. */
export async function writeDemoWebsite(
  state: DemoWebsiteState,
): Promise<boolean> {
  const changes = [...state.changes];
  // Forget the oldest thrown-away changes first, then the oldest earlier ones.
  while (changes.length > MAX_CHANGES) {
    const index = changes.findIndex((change) => change.discarded);
    changes.splice(index >= 0 ? index : 0, 1);
  }
  const value = JSON.stringify({ ...state, changes });
  if (value.length > MAX_COOKIE) return false;
  (await cookies()).set(STATE_COOKIE, value, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    maxAge: 60 * 60 * 6,
  });
  return true;
}

/** Applies a change's field edits to a document. */
export function applyDemoEdits(
  document: WebsiteDocument,
  edits: Readonly<Record<string, string>>,
): WebsiteDocument {
  let next = document;
  for (const [key, value] of Object.entries(edits)) {
    if (key === "headline" || key === "introduction" || key === "actionLabel") {
      next = applyEdit(next, { kind: "top" }, { [key]: value });
      continue;
    }
    const [id, field] = key.split(".");
    const ref = sectionRefFrom(id);
    if (ref && (field === "heading" || field === "body"))
      next = applyEdit(next, ref, { [field]: value });
  }
  return next;
}

/** The fields that differ between two documents, as demo edits. */
export function demoEditsBetween(
  before: WebsiteDocument,
  after: WebsiteDocument,
): Record<string, string> {
  const edits: Record<string, string> = {};
  for (const key of ["headline", "introduction", "actionLabel"] as const)
    if (before[key] !== after[key]) edits[key] = after[key];
  for (const page of after.pages) {
    const old = before.pages.find((candidate) => candidate.slug === page.slug);
    page.sections.forEach((section, index) => {
      const previous = old?.sections[index];
      if (previous?.heading !== section.heading)
        edits[`${page.slug}:${index}.heading`] = section.heading;
      if (previous?.body !== section.body)
        edits[`${page.slug}:${index}.body`] = section.body;
    });
  }
  return edits;
}

/** Each version's document, oldest first, discarded ones skipped. */
export function demoVersions(
  state: DemoWebsiteState,
  base: WebsiteDocument,
): Map<string, WebsiteDocument> {
  const versions = new Map<string, WebsiteDocument>([["base", base]]);
  let current = base;
  for (const change of state.changes) {
    if (change.discarded) continue;
    current = {
      ...applyDemoEdits(current, change.edits),
      changeSummary: change.summary,
    };
    versions.set(change.id, current);
  }
  return versions;
}

/** The demo's changes as the screen shows them, newest first. */
export function demoChanges(
  state: DemoWebsiteState,
  base: WebsiteDocument,
): WebsiteChange[] {
  const versions = demoVersions(state, base);
  const kept = state.changes.filter((change) => !change.discarded);
  const liveIndex = kept.findIndex((change) => change.id === state.liveId);
  const rows: WebsiteChange[] = state.changes.map((change) => {
    const index = kept.indexOf(change);
    const status: ChangeStatus = change.discarded
      ? "discarded"
      : change.id === state.liveId
        ? "live"
        : index > liveIndex
          ? "unpublished"
          : "earlier";
    return {
      id: change.id,
      request: change.request,
      summary: change.summary,
      origin: change.origin,
      status,
      createdAt: new Date(change.at).toISOString(),
      document: change.discarded ? undefined : versions.get(change.id),
    };
  });
  rows.push({
    id: "base",
    request: "Sample site",
    summary: "The sample club page this demo starts with",
    origin: "start",
    status: state.liveId === "base" ? "live" : "earlier",
    createdAt: new Date(Date.UTC(2026, 10, 1)).toISOString(),
    document: base,
  });
  return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

const ASK =
  /^\s*(?:please\s+)?(?:change|set|make)\s+the\s+(headline|introduction|intro|button(?:\s+label)?)\s+(?:to|say)\s*:?\s*(.+?)\s*$/is;

/**
 * The demo's stand-in for Duna: one field from a sentence like "Change the
 * headline to: Winter leagues start 6 January". Undefined when it cannot.
 */
export function demoProposal(
  request: string,
  current: WebsiteDocument,
): { edits: Record<string, string>; summary: string } | undefined {
  const match = ASK.exec(request);
  if (!match) return undefined;
  const which = match[1]!.toLowerCase();
  const value = match[2]!.replace(/^["“”']+|["“”']+$/g, "").trim();
  if (!value) return undefined;
  const key = which.startsWith("intro")
    ? "introduction"
    : which.startsWith("button")
      ? "actionLabel"
      : "headline";
  const next = applyDemoEdits(current, { [key]: value });
  const [change] = documentChanges(current, next);
  if (!change) return undefined;
  return {
    edits: { [key]: value },
    summary: `${change.label} changed to “${value}”`,
  };
}
