/**
 * Editing a club's website on its own address. `/page?preview=code` opens
 * the newest finished version of a change nobody has published, and an owner
 * or manager who signs in there can ask Duna for more.
 *
 * Two separate keys. The code in the address opens the preview and nothing
 * else: anyone the club sends it to can look. Editing needs a token given to
 * one person for one site after HQ checked who they are, and their role is
 * read again on every request, so losing it ends the editing at once.
 *
 * Every rule about changes is ./workspace.ts's. Modelled in
 * docs/state-machines/tla/OnSiteEditor.tla.
 */
import { randomInt } from "node:crypto";
import {
  getDatabase,
  organizations,
  websiteChanges,
  websiteEditGrants,
  websitePreviews,
  websitePublishJobs,
  websiteRevisions,
  websiteSites,
  websiteSources,
} from "@duna/db";
import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { resolveAskDunaActor } from "../../ask-duna-store";
import type { ApiActor } from "../../context";
import { getWebsiteBilling, websitePermissions } from "../../website-billing";
import {
  OPAQUE_SECRET_PATTERN,
  randomSecret,
  sha256Hex,
} from "../connect/tokens";
import { WebsiteRefusal } from "./errors";
import { dunaHosting, type SiteHosting } from "./hosting";
import { PREVIEW_CODE, previewOrigin, sitePath } from "./preview-address";
import { changeView, FINISHED_CHANGES, publishingView } from "./views";
import {
  addAttachment,
  attachmentFolder,
  createChange,
  discardChange,
  getChange,
  publishChange,
  refreshChange,
  sendMessage,
  siteFor,
  WEBSITE_CHANGE_CREDITS,
  websiteWorkspaceSetup,
} from "./workspace";

const SIGN_IN_SECONDS = 60;
const EDITING_HOURS = 12;
const LETTERS = "abcdefghijklmnopqrstuvwxyz0123456789";

const newCode = () =>
  Array.from({ length: 20 }, () => LETTERS[randomInt(LETTERS.length)]).join("");

async function previewOf(code: string) {
  if (!PREVIEW_CODE.test(code)) return undefined;
  const [row] = await getDatabase()
    .select({
      preview: websitePreviews,
      site: websiteSites,
      source: websiteSources,
      change: websiteChanges,
      club: organizations.name,
    })
    .from(websitePreviews)
    .innerJoin(websiteSites, eq(websiteSites.id, websitePreviews.siteId))
    .innerJoin(websiteSources, eq(websiteSources.siteId, websiteSites.id))
    .innerJoin(
      organizations,
      eq(organizations.id, websitePreviews.organizationId),
    )
    .leftJoin(websiteChanges, eq(websiteChanges.id, websitePreviews.changeId))
    .where(eq(websitePreviews.code, code));
  return row;
}
type PreviewRow = NonNullable<Awaited<ReturnType<typeof previewOf>>>;
const addressOf = ({ site, source }: PreviewRow) =>
  site.domain ?? source.address;
const openChange = ({ change }: PreviewRow) =>
  change && !FINISHED_CHANGES.includes(change.status) ? change : undefined;
const ended = () =>
  new WebsiteRefusal(
    "not-found",
    "This preview has ended. Ask for a new link.",
  );

// --- Looking -----------------------------------------------------------------

/** The newest finished version of the link's change. */
async function shownBuild(row: PreviewRow) {
  const change = openChange(row);
  if (!change?.previewRevisionId) return undefined;
  const [revision] = await getDatabase()
    .select({
      id: websiteRevisions.deploymentId,
      url: websiteRevisions.deploymentUrl,
      document: websiteRevisions.document,
    })
    .from(websiteRevisions)
    .where(eq(websiteRevisions.id, change.previewRevisionId));
  const version = (revision?.document as { commit?: string } | undefined)
    ?.commit;
  return revision?.id && revision.url && version
    ? {
        id: revision.id,
        url: revision.url,
        link: change.previewUrl ?? undefined,
        version,
      }
    : undefined;
}

const COOKIE_MS = 10 * 60_000;
const cookies = new Map<
  string,
  { readonly until: number; readonly cookie: Promise<string | undefined> }
>();
function cookieFor(
  build: { readonly id: string; readonly url: string; readonly link?: string },
  hosting: SiteHosting,
) {
  const kept = cookies.get(build.id);
  if (kept && kept.until > Date.now()) return kept.cookie;
  if (cookies.size > 200) cookies.clear();
  const cookie = hosting.previewCookie(build).then(
    (value) => {
      if (!value) cookies.delete(build.id);
      return value;
    },
    (error: unknown) => {
      cookies.delete(build.id);
      throw error;
    },
  );
  cookies.set(build.id, { until: Date.now() + COOKIE_MS, cookie });
  return cookie;
}

export interface PreviewSource {
  /** Where the preview's pages come from. */
  readonly origin: string;
  readonly cookie?: string;
  /** The site's own address, which may show the preview in a frame. */
  readonly address: string;
}
/** What the preview's address serves. Undefined when the code opens nothing. */
export async function previewSource(
  code: string,
  hosting: SiteHosting = dunaHosting,
): Promise<PreviewSource | undefined> {
  const row = await previewOf(code);
  if (!row) return undefined;
  const address = addressOf(row);
  const build = await shownBuild(row);
  if (!build) return { origin: `https://${address}`, address };
  return {
    origin: new URL(build.url).origin,
    cookie: await cookieFor(build, hosting),
    address,
  };
}
// --- Links -------------------------------------------------------------------

/** The link for a change, or one with nothing on it yet for the site. */
export async function openPreview(
  actor: ApiActor,
  input: { readonly siteId?: string; readonly changeId?: string },
): Promise<{ readonly code: string }> {
  const siteId = input.changeId
    ? (await getChange(actor, input.changeId)).siteId
    : input.siteId;
  if (!siteId) throw new WebsiteRefusal("not-found", "Choose a website first.");
  const { site } = await siteFor(actor, siteId);
  const db = getDatabase();
  const existing = async () => {
    const [row] = await db
      .select({ code: websitePreviews.code })
      .from(websitePreviews)
      .where(
        and(
          eq(websitePreviews.siteId, site.id),
          input.changeId
            ? eq(websitePreviews.changeId, input.changeId)
            : and(
                isNull(websitePreviews.changeId),
                eq(websitePreviews.createdByPersonId, actor.personId),
              ),
        ),
      )
      .orderBy(desc(websitePreviews.createdAt))
      .limit(1);
    return row;
  };
  const found = await existing();
  if (found) return found;
  const [created] = await db
    .insert(websitePreviews)
    .values({
      siteId: site.id,
      organizationId: site.organizationId,
      code: newCode(),
      changeId: input.changeId,
      createdByPersonId: actor.personId,
    })
    .onConflictDoNothing()
    .returning({ code: websitePreviews.code });
  // Someone else made the change's link in the same moment.
  const link = created ?? (await existing());
  if (!link) throw new WebsiteRefusal("conflict", "Open the preview again.");
  return link;
}

/** A new code for the same preview; the old link opens nothing from now on. */
async function replaceLink(row: PreviewRow) {
  const code = newCode();
  const [changed] = await getDatabase()
    .update(websitePreviews)
    .set({ code, updatedAt: new Date() })
    .where(
      and(
        eq(websitePreviews.id, row.preview.id),
        eq(websitePreviews.code, row.preview.code),
      ),
    )
    .returning({ code: websitePreviews.code });
  if (!changed) throw ended();
  return changed;
}

// --- Signing in to edit ------------------------------------------------------

const mayEdit = (actor: ApiActor) => {
  const may = websitePermissions(actor.roles);
  if (!may.edit)
    throw new WebsiteRefusal(
      "denied",
      "Only the club's owners and managers can change the website.",
    );
  return may;
};

/**
 * After HQ knows who this is: where to send them back to, with a code that
 * lets them edit this site. The address is always the site's own.
 */
export async function startEditing(input: {
  readonly personId: string;
  readonly code: string;
  readonly path?: string | null;
}): Promise<{ readonly url: string }> {
  const row = await previewOf(input.code);
  if (!row) throw ended();
  mayEdit(await resolveAskDunaActor(input.personId, row.site.organizationId));
  const secret = randomSecret();
  const now = Date.now();
  await getDatabase()
    .insert(websiteEditGrants)
    .values({
      siteId: row.site.id,
      personId: input.personId,
      codeHash: sha256Hex(secret),
      codeExpiresAt: new Date(now + SIGN_IN_SECONDS * 1000),
      expiresAt: new Date(now + EDITING_HOURS * 60 * 60_000),
    });
  const url = new URL(sitePath(input.path), `https://${addressOf(row)}`);
  url.searchParams.set("preview", row.preview.code);
  // After the #, so no server or log on the way sees it.
  url.hash = `edit=${secret}`;
  return { url: url.toString() };
}

/** Swaps the code for a token, once, within its minute. */
export async function acceptEditing(
  code: string,
  secret: string,
): Promise<{ readonly token: string }> {
  const row = await previewOf(code);
  if (!row) throw ended();
  const refused = new WebsiteRefusal(
    "denied",
    "That sign-in was used or ran out. Sign in to edit again.",
  );
  if (!OPAQUE_SECRET_PATTERN.test(secret)) throw refused;
  const token = randomSecret();
  const [grant] = await getDatabase()
    .update(websiteEditGrants)
    .set({ tokenHash: sha256Hex(token) })
    .where(
      and(
        eq(websiteEditGrants.codeHash, sha256Hex(secret)),
        eq(websiteEditGrants.siteId, row.site.id),
        isNull(websiteEditGrants.tokenHash),
        isNull(websiteEditGrants.endedAt),
        gt(websiteEditGrants.codeExpiresAt, new Date()),
      ),
    )
    .returning({ id: websiteEditGrants.id });
  if (!grant) throw refused;
  return { token };
}

/** Who holds this token on this site, with the roles they have right now. */
async function editorOf(row: PreviewRow, token: string | undefined) {
  if (!token || !OPAQUE_SECRET_PATTERN.test(token)) return undefined;
  const [grant] = await getDatabase()
    .select()
    .from(websiteEditGrants)
    .where(
      and(
        eq(websiteEditGrants.tokenHash, sha256Hex(token)),
        eq(websiteEditGrants.siteId, row.site.id),
        isNull(websiteEditGrants.endedAt),
        gt(websiteEditGrants.expiresAt, new Date()),
      ),
    );
  if (!grant) return undefined;
  try {
    const actor = await resolveAskDunaActor(
      grant.personId,
      row.site.organizationId,
    );
    return { actor, may: mayEdit(actor), grantId: grant.id };
  } catch (error) {
    // They left the club or lost the role: they can still look.
    if ((error as { code?: string }).code === "FORBIDDEN") return undefined;
    throw error;
  }
}
/** The person editing, or a refusal the editor turns into "Sign in to edit". */
export async function editingActor(code: string, token: string | undefined) {
  const row = await previewOf(code);
  if (!row) throw ended();
  const editor = await editorOf(row, token);
  if (!editor)
    throw new WebsiteRefusal("denied", "Sign in to edit this website.");
  return { row, ...editor };
}
export async function endEditing(code: string, token: string | undefined) {
  const { grantId } = await editingActor(code, token);
  await getDatabase()
    .update(websiteEditGrants)
    .set({ endedAt: new Date() })
    .where(eq(websiteEditGrants.id, grantId));
}

// --- The editor --------------------------------------------------------------

/**
 * What the editor shows. Someone with only the link learns the site's name,
 * its address and whether a newer version came; the conversation, the plan
 * and the people are for whoever may edit.
 */
export async function onSiteView(code: string, token?: string) {
  const row = await previewOf(code);
  if (!row) return undefined;
  const [build, editor] = await Promise.all([
    shownBuild(row),
    editorOf(row, token),
  ]);
  const looking = {
    code: row.preview.code,
    club: row.club,
    name: row.site.name,
    address: addressOf(row),
    previewOrigin: previewOrigin(row.preview.code),
    /** Changes when a new version is ready to look at. */
    version: build?.version,
  };
  if (!editor) return { ...looking, editor: undefined };
  const { actor, may } = editor;
  const [billing, [job], change] = await Promise.all([
    getWebsiteBilling(actor, row.site.id),
    getDatabase()
      .select()
      .from(websitePublishJobs)
      .where(eq(websitePublishJobs.siteId, row.site.id))
      .orderBy(desc(websitePublishJobs.createdAt))
      .limit(1),
    // A finished change stays in the conversation until the next request.
    row.change ? changeView(row.change) : undefined,
  ]);
  return {
    ...looking,
    editor: {
      siteId: row.site.id,
      person: actor.displayName,
      permissions: may,
      change,
      publishing:
        job &&
        job.status !== "published" &&
        (job.status !== "failed" || job.changeId === change?.changeId)
          ? publishingView(job)
          : undefined,
      setup: websiteWorkspaceSetup(),
      plan: {
        active: billing.active,
        creditsAvailable: billing.creditsAvailable,
        changeCredits: WEBSITE_CHANGE_CREDITS,
      },
      uploadFolder: attachmentFolder(row.site.organizationId, row.site.id),
    },
  };
}
export type OnSiteView = NonNullable<Awaited<ReturnType<typeof onSiteView>>>;

export type OnSiteAction =
  | {
      readonly do: "ask";
      readonly text: string;
      readonly attachmentIds: readonly string[];
      /** The page they had open. */
      readonly path?: string;
      readonly key: string;
    }
  | {
      readonly do: "attach";
      readonly url: string;
      readonly fileName: string;
      readonly contentType: string;
      readonly bytes: number;
    }
  | { readonly do: "publish"; readonly version: string; readonly key: string }
  | { readonly do: "refresh" | "discard" | "replace-link" };

/** One press in the editor. */
export async function actOnSite(
  code: string,
  token: string | undefined,
  action: OnSiteAction,
): Promise<{
  readonly changeId?: string;
  readonly attachmentId?: string;
  readonly code?: string;
}> {
  const { row, actor } = await editingActor(code, token);
  const siteId = row.site.id;
  const change = openChange(row);
  const theChange = () => {
    if (!change)
      throw new WebsiteRefusal("conflict", "There is no open change here.");
    return change.id;
  };
  switch (action.do) {
    case "ask": {
      const context = `The person was looking at the page ${sitePath(action.path)} of the site when they asked.`;
      if (change) {
        const { changeId } = await sendMessage(actor, {
          changeId: change.id,
          body: action.text,
          attachmentIds: action.attachmentIds,
          context,
        });
        return { changeId };
      }
      // Pressed twice, or sent again after a lost answer: it is there already.
      if (row.change?.id === action.key) return { changeId: action.key };
      const { changeId } = await createChange(
        actor,
        {
          siteId,
          changeId: action.key,
          requestText: action.text,
          attachmentIds: action.attachmentIds,
          context,
        },
        async (tx) => {
          const before = row.preview.changeId;
          const [attached] = await tx
            .update(websitePreviews)
            .set({ changeId: action.key, updatedAt: new Date() })
            .where(
              and(
                eq(websitePreviews.id, row.preview.id),
                before
                  ? eq(websitePreviews.changeId, before)
                  : isNull(websitePreviews.changeId),
              ),
            )
            .returning({ id: websitePreviews.id });
          if (!attached)
            throw new WebsiteRefusal(
              "conflict",
              "Someone else just asked for a change here. Look at it, then ask.",
            );
        },
      );
      return { changeId };
    }
    case "attach": {
      const { url, fileName, contentType, bytes } = action;
      const { attachmentId } = await addAttachment(actor, {
        siteId,
        url,
        fileName,
        contentType,
        bytes,
      });
      return { attachmentId };
    }
    case "refresh":
      await refreshChange(actor, theChange());
      return {};
    case "discard":
      await discardChange(actor, theChange());
      return {};
    case "publish":
      await publishChange(actor, {
        changeId: theChange(),
        version: action.version,
        idempotencyKey: action.key,
      });
      return {};
    case "replace-link":
      return replaceLink(row);
  }
}
