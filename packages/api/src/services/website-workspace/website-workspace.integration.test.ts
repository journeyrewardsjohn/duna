import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import * as schema from "@duna/db/schema";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { ApiActor } from "../../context";
import {
  websiteWorkspacePagesSchema,
  websiteWorkspaceSitesSchema,
} from "../../contracts/website-workspace";
import type { FileWrite, SiteRepository } from "./repository";
import type { EditorOutcome, EditorRequest } from "./editor";

const state = vi.hoisted(() => ({
  db: null as unknown,
  repository: null as unknown,
  roles: ["owner"] as string[],
}));
vi.mock("@duna/db", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getDatabase: () => state.db,
  getTransactionalDatabase: () => state.db,
}));
vi.mock("../../payments", () => ({
  getStripeClient: vi.fn(),
  createBillingPortalSession: vi.fn(),
}));
vi.mock("../../ask-duna-store", () => ({
  resolveAskDunaActor: async (personId: string, organizationId: string) => {
    if (!state.roles.length)
      throw Object.assign(new Error("gone"), { code: "FORBIDDEN" });
    return { ...owner, personId, organizationId, roles: state.roles };
  },
}));
vi.mock("../../duna-ai", () => ({
  resolveDunaAiGatewayCredential: () => "test",
}));
vi.mock("../../rate-limit", () => ({
  consumeRateLimit: async () => ({ allowed: true }),
}));
vi.mock("@duna/observability", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  report: vi.fn(),
}));
vi.mock("./repository", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  githubSiteRepository: () => state.repository,
}));

import { HostingError, type BuildState, type SiteHosting } from "./hosting";
import * as onSite from "./on-site";
import * as links from "./preview-address";
import { runWebsiteWork } from "./worker";
import * as workspace from "./workspace";

const org = "10000000-0000-4000-8000-000000000001";
const otherOrg = "10000000-0000-4000-8000-000000000002";
const person = "10000000-0000-4000-8000-000000000003";
const owner: ApiActor = {
  personId: person,
  displayName: "Owner",
  roles: ["owner"],
  organizationId: org,
  scopes: ["*"],
  ageBand: "adult",
  isDemo: false,
};
const manager: ApiActor = { ...owner, roles: ["manager"] };
const staff: ApiActor = { ...owner, roles: ["super-admin"] };

const HOME = `import Link from "next/link";
import { EventCard } from "../components/EventCard";
import { WORDS } from "../lib/content";
export default function Page() {
  return (
    <main>
      <h1>{WORDS.title}</h1>
      <EventCard />
      <Link href="/book">Book</Link>
    </main>
  );
}
`;
const BOOK = `export default function Page() { return <main>Book</main>; }\n`;
const START: Record<string, string> = {
  "duna.site.json": JSON.stringify({
    version: 1,
    name: "Test Club",
    editable: ["app/**", "components/**", "lib/content.ts"],
    locked: ["app/book/**", "components/EventCard.tsx"],
    assets: ["public/assets/**"],
    pages: [
      { path: "/", title: "Home", file: "app/page.tsx", required: true },
      {
        path: "/book",
        title: "Book",
        file: "app/book/page.tsx",
        managedBy: "duna",
      },
    ],
    keep: [
      {
        file: "app/page.tsx",
        uses: ["EventCard"],
        links: ["/book"],
        why: "events come from Duna",
      },
    ],
  }),
  "app/page.tsx": HOME,
  "app/book/page.tsx": BOOK,
  "components/EventCard.tsx":
    "export function EventCard() { return <p>Event</p>; }\n",
  "lib/content.ts": 'export const WORDS = { title: "Welcome" };\n',
};

/** A repository in memory, with commits, branches and forward-only moves. */
class FakeRepository implements SiteRepository {
  blobs = new Map<string, Uint8Array>();
  commits = new Map<
    string,
    { parent?: string; files: Map<string, string>; message: string }
  >();
  branches = new Map<string, string>();
  constructor(files: Record<string, string>) {
    this.branches.set("main", this.#save(files, undefined, "Start"));
  }
  #blob(data: Uint8Array) {
    const id = createHash("sha1").update(data).digest("hex");
    this.blobs.set(id, data);
    return id;
  }
  #add(commit: {
    parent?: string;
    files: Map<string, string>;
    message: string;
  }) {
    const id = createHash("sha1")
      .update(`${this.commits.size}${commit.message}`)
      .digest("hex");
    this.commits.set(id, commit);
    return id;
  }
  #save(files: Record<string, string>, parent?: string, message = "") {
    return this.#add({
      parent,
      message,
      files: new Map(
        Object.entries(files).map(([path, text]) => [
          path,
          this.#blob(Buffer.from(text)),
        ]),
      ),
    });
  }
  /** Duna staff push straight to the live branch. */
  push(files: Record<string, string>) {
    const parent = this.branches.get("main")!;
    const all = { ...this.texts(parent), ...files };
    this.branches.set("main", this.#save(all, parent, "By hand"));
  }
  texts(commit: string) {
    return Object.fromEntries(
      [...this.commits.get(commit)!.files].map(([path, blob]) => [
        path,
        Buffer.from(this.blobs.get(blob)!).toString("utf8"),
      ]),
    );
  }
  live = () => this.texts(this.branches.get("main")!);
  head = async (branch: string) => this.branches.get(branch);
  files = async (commit: string) =>
    [...this.commits.get(commit)!.files].map(([path, blob]) => ({
      path,
      blob,
      bytes: this.blobs.get(blob)!.byteLength,
    }));
  read = async (blob: string) => this.blobs.get(blob)!;
  commit = async (input: {
    parent: string;
    message: string;
    files: readonly FileWrite[];
  }) => {
    const files = new Map(this.commits.get(input.parent)!.files);
    for (const file of input.files)
      if ("remove" in file) files.delete(file.path);
      else
        files.set(
          file.path,
          "blob" in file
            ? file.blob
            : this.#blob("text" in file ? Buffer.from(file.text) : file.data),
        );
    return this.#add({ parent: input.parent, message: input.message, files });
  };
  point = async (
    branch: string,
    commit: string,
    options?: { force?: boolean },
  ) => {
    const now = this.branches.get(branch);
    let at: string | undefined = commit;
    while (at && at !== now) at = this.commits.get(at)?.parent;
    if (now && !at && !options?.force) throw new Error("not a fast-forward");
    this.branches.set(branch, commit);
  };
}
class FakeHosting implements SiteHosting {
  builds = new Map<
    string,
    { state: BuildState; live: boolean; key: string; commit: string }
  >();
  next: BuildState = "ready";
  refuse = false;
  build: SiteHosting["build"] = async ({ key, live, commit }) => {
    if (this.refuse) throw new HostingError(403, "startBuild");
    const known = [...this.builds].find(([, build]) => build.key === key);
    const id = known?.[0] ?? `build-${this.builds.size + 1}`;
    if (!known) this.builds.set(id, { state: this.next, live, key, commit });
    return this.status("project", id);
  };
  status: SiteHosting["status"] = async (_project, id) => ({
    id,
    url: `https://${id}.example.com`,
    state: this.builds.get(id)!.state,
  });
  buildError = async () => "Type error in app/page.tsx";
  // Like the real one: a build has one link, and asking again gets nothing.
  shared = new Set<string>();
  shareLink: SiteHosting["shareLink"] = async (build) => {
    if (this.shared.has(build.id)) return undefined;
    this.shared.add(build.id);
    return `${build.url}/?share=1`;
  };
  previewCookie: SiteHosting["previewCookie"] = async (build) =>
    (build.link ?? (await this.shareLink(build)))
      ? `seen=${build.id}`
      : undefined;
  connectDomain: SiteHosting["connectDomain"] = async (_project, domain) => ({
    domain,
    ready: true,
    records: [],
  });
}

const pg = new PGlite({ extensions: { btree_gist, pg_trgm, pgcrypto } });
const db = drizzle(pg, { schema });
state.db = db;

let repository: FakeRepository;
let hosting: FakeHosting;
let siteId: string;
const editor = vi.fn<(input: EditorRequest) => Promise<EditorOutcome>>();
const retitle =
  (title: string) =>
  async ({ draft }: EditorRequest): Promise<EditorOutcome> => {
    draft.write(
      "lib/content.ts",
      `export const WORDS = { title: "${title}" };\n`,
    );
    return {
      kind: "done",
      title: `New headline: ${title}`,
      summary: `The home page now says ${title}.`,
      lane: "content",
    };
  };
const run = () =>
  runWebsiteWork({
    repository: () => repository,
    hosting,
    edit: editor,
    download: async () => Buffer.from("89504e470d0a1a0a", "hex"),
  });
const ask = (requestText = "Change the headline", actor = manager) =>
  workspace.createChange(actor, {
    siteId,
    changeId: crypto.randomUUID(),
    requestText,
    attachmentIds: [],
  });
const see = (changeId: string) => workspace.getChange(owner, changeId);
const ready = async (title: string) => {
  editor.mockImplementationOnce(retitle(title));
  const { changeId } = await ask();
  await run();
  await run();
  return changeId;
};
const key = () => crypto.randomUUID();
const goLive = async (changeId: string) => {
  await workspace.publishChange(owner, { changeId, idempotencyKey: key() });
  await run();
  await run();
};
const site = async () => (await workspace.listSites(owner)).sites[0]!;
const creditsLeft = async () =>
  (await db.select().from(schema.websiteCreditGrants))[0]!.remaining;

beforeAll(async () => {
  const folder = new URL("../../../../db/drizzle/", import.meta.url);
  const journal = JSON.parse(
    readFileSync(new URL("meta/_journal.json", folder), "utf8"),
  ) as { entries: { tag: string }[] };
  for (const { tag } of journal.entries)
    for (const statement of readFileSync(
      new URL(`${tag}.sql`, folder),
      "utf8",
    ).split("--> statement-breakpoint"))
      if (statement.trim()) await pg.exec(statement);
  await pg.exec(`
    INSERT INTO organizations (id, slug, name) VALUES
      ('${org}', 'test-club', 'Test Club'), ('${otherOrg}', 'other', 'Other');
    INSERT INTO people (id, display_name, handle)
      VALUES ('${person}', 'Owner', 'owner');`);
}, 120_000);
afterAll(async () => {
  await pg.close();
});
beforeEach(async () => {
  for (const name of [
    "DUNA_SITES_GITHUB_TOKEN",
    "DUNA_SITES_VERCEL_TOKEN",
    "DUNA_SITES_VERCEL_TEAM_ID",
  ])
    vi.stubEnv(name, "test");
  editor.mockReset();
  state.roles = ["owner"];
  await pg.exec("TRUNCATE club_websites CASCADE");
  repository = new FakeRepository(START);
  state.repository = repository;
  hosting = new FakeHosting();
  ({ siteId } = await workspace.connectWebsite(staff, connection));
  await db.insert(schema.websiteSubscriptions).values({
    siteId,
    organizationId: org,
    status: "active",
    periodEndsAt: new Date(Date.now() + 86_400_000),
  });
  await db.insert(schema.websiteCreditGrants).values({
    siteId,
    organizationId: org,
    sourceId: "cycle",
    credits: 1000,
    remaining: 1000,
    expiresAt: new Date(Date.now() + 86_400_000),
  });
});
const connection = {
  organizationSlug: "test-club",
  name: "Test Club",
  repository: "duna/sites",
  directory: "sites/test-club",
  branch: "main",
  hostingProjectId: "project",
  address: "testclub.duna.page",
};

describe("asking Duna for a change", () => {
  it("goes from a request to a preview to live, one version at a time", async () => {
    editor.mockImplementationOnce(retitle("Aloha"));
    const asked = await ask("Say Aloha at the top");
    expect(asked).toMatchObject({ number: 1, status: "in-progress" });

    await run();
    expect(await creditsLeft()).toBe(975);
    expect(repository.live()["lib/content.ts"]).toContain("Welcome");
    await run();
    const change = await see(asked.changeId);
    expect(change).toMatchObject({
      status: "ready-for-review",
      title: "New headline: Aloha",
      creditsSpent: 25,
      creditsReserved: 0,
      behindLive: false,
      jobsDone: 3,
    });
    expect(change.previewUrl).toContain("share=1");
    expect(change.pages.map((page) => page.path)).toEqual(["/"]);
    expect(change.messages.map((message) => message.role)).toEqual([
      "person",
      "duna",
    ]);

    await expect(
      workspace.publishChange(manager, {
        changeId: asked.changeId,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    const again = key();
    const [first, second] = [
      await workspace.publishChange(owner, {
        changeId: asked.changeId,
        idempotencyKey: again,
      }),
      await workspace.publishChange(owner, {
        changeId: asked.changeId,
        idempotencyKey: again,
      }),
    ];
    expect(second.jobId).toBe(first.jobId);
    await run();
    expect((await site()).publishing).toMatchObject({ status: "deploying" });
    expect(await site()).toMatchObject({ liveVersion: 1 });
    await run();
    expect(await site()).toMatchObject({ liveVersion: 2, openChanges: 0 });
    expect((await site()).publishing).toBeUndefined();
    expect(repository.live()["lib/content.ts"]).toContain("Aloha");
    expect((await see(asked.changeId)).status).toBe("published");
  });

  it("asks once when the button is pressed twice", async () => {
    const changeId = crypto.randomUUID();
    const input = {
      siteId,
      changeId,
      requestText: "Change the headline",
      attachmentIds: [],
    };
    await workspace.createChange(owner, input);
    await workspace.createChange(owner, input);
    expect((await workspace.listChanges(owner, siteId)).changes).toHaveLength(
      1,
    );
  });

  it("asks the person, gives the credits back, and goes on with the answer", async () => {
    editor.mockResolvedValueOnce({
      kind: "question",
      question: "Which photo should I use?",
    });
    const { changeId } = await ask();
    await run();
    const asking = await see(changeId);
    expect(asking.status).toBe("asking");
    expect(asking.jobs[0]).toMatchObject({
      status: "needs-you",
      question: "Which photo should I use?",
    });
    expect(await creditsLeft()).toBe(1000);

    editor.mockImplementationOnce(async (input) => {
      expect(input.request).toBe("The sunset one");
      expect(input.conversation).toHaveLength(3);
      return retitle("Sunset")(input);
    });
    await workspace.sendMessage(manager, {
      changeId,
      body: "The sunset one",
    });
    await run();
    await run();
    expect((await see(changeId)).status).toBe("ready-for-review");
    expect(await creditsLeft()).toBe(975);
  });

  it("keeps earlier rounds when more is asked", async () => {
    const changeId = await ready("Aloha");
    editor.mockImplementationOnce(async (input) => {
      expect(input.draft.read("lib/content.ts")).toContain("Aloha");
      input.draft.write(
        "app/page.tsx",
        HOME.replace("<main>", "<main><p>Hi</p>"),
      );
      return {
        kind: "done",
        title: "Say hi",
        summary: "The home page says hi.",
        lane: "design",
      };
    });
    await workspace.sendMessage(owner, { changeId, body: "Say hi as well" });
    await run();
    await run();
    await goLive(changeId);
    expect(repository.live()["lib/content.ts"]).toContain("Aloha");
    expect(repository.live()["app/page.tsx"]).toContain("<p>Hi</p>");
  });

  it("hands a failed build back to the editor, then gives up without a charge", async () => {
    hosting.next = "failed";
    const errors: (string | undefined)[] = [];
    let attempt = 0;
    editor.mockImplementation((input) => {
      errors.push(input.buildError);
      attempt += 1;
      return retitle(`Try ${attempt}`)(input);
    });
    const { changeId } = await ask();
    for (let step = 0; step < 6; step += 1) await run();
    expect(errors).toEqual([
      undefined,
      "Type error in app/page.tsx",
      "Type error in app/page.tsx",
    ]);
    expect((await see(changeId)).status).toBe("failed");
    expect(await creditsLeft()).toBe(1000);
  });

  it("never saves what breaks Duna's rules, whoever wrote it", async () => {
    editor.mockImplementationOnce(async ({ draft }) => {
      draft.write("app/book/page.tsx", BOOK.replace("Book", "Free"));
      return {
        kind: "done",
        title: "Free",
        summary: "Everything is free.",
        lane: "content",
      };
    });
    const { changeId } = await ask();
    await run();
    expect((await see(changeId)).status).toBe("failed");
    expect(repository.commits.size).toBe(1);
    expect(await creditsLeft()).toBe(1000);
  });

  it("says why it can't start: no plan, no credits, another club", async () => {
    await expect(
      ask("Change it", { ...owner, roles: ["coach"] }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      ask("Change it", { ...owner, organizationId: otherOrg }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await pg.exec("UPDATE website_credit_grants SET remaining = 10");
    await expect(ask()).rejects.toThrow("10 are left");
    await pg.exec("UPDATE website_subscriptions SET status = 'canceled'");
    await expect(ask()).rejects.toMatchObject({ reason: "plan" });
  });

  it("stops when the person who asked lost their access", async () => {
    const { changeId } = await ask();
    state.roles = ["player"];
    await run();
    expect(editor).not.toHaveBeenCalled();
    expect((await see(changeId)).status).toBe("failed");
  });
});

describe("work that is interrupted", () => {
  it("saves nothing for a change that was discarded meanwhile", async () => {
    editor.mockImplementationOnce(async (input) => {
      await workspace.discardChange(owner, changeId);
      return retitle("Late")(input);
    });
    const { changeId } = await ask();
    await run();
    expect((await see(changeId)).status).toBe("discarded");
    expect(await creditsLeft()).toBe(1000);
    await run();
    expect(hosting.builds.size).toBe(0);
  });

  it("tries again after a crash and gives up after three", async () => {
    editor.mockRejectedValue(new Error("gateway down"));
    const { changeId } = await ask();
    await run();
    await run();
    expect((await see(changeId)).status).toBe("in-progress");
    expect(await creditsLeft()).toBe(975);
    await run();
    expect((await see(changeId)).status).toBe("failed");
    expect(await creditsLeft()).toBe(1000);
  });

  it("two runs at once do the work once", async () => {
    editor.mockImplementation(retitle("Once"));
    await ask();
    await Promise.all([run(), run()]);
    expect(editor).toHaveBeenCalledTimes(1);
  });
});

describe("going live", () => {
  it("puts other previews out of date and moves them on without a charge", async () => {
    const first = await ready("Aloha");
    editor.mockImplementationOnce(async ({ draft }) => {
      draft.write("app/page.tsx", HOME.replace("<main>", "<main><p>Hi</p>"));
      return {
        kind: "done",
        title: "Say hi",
        summary: "The home page says hi.",
        lane: "design",
      };
    });
    const { changeId: second } = await ask();
    await run();
    await run();
    await goLive(first);
    expect(await see(second)).toMatchObject({
      status: "out-of-date",
      behindLive: true,
    });
    await expect(
      workspace.publishChange(owner, {
        changeId: second,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });

    editor.mockReset();
    await workspace.refreshChange(manager, second);
    await run();
    await run();
    expect(editor).not.toHaveBeenCalled();
    expect(await creditsLeft()).toBe(950);
    await goLive(second);
    expect(repository.live()["lib/content.ts"]).toContain("Aloha");
    expect(repository.live()["app/page.tsx"]).toContain("<p>Hi</p>");
  });

  it("asks the editor again only for files both changes touched", async () => {
    const first = await ready("Aloha");
    const second = await ready("Mahalo");
    await goLive(first);
    editor.mockImplementationOnce(async (input) => {
      expect(input.conflicts).toEqual(["lib/content.ts"]);
      expect(input.draft.read("lib/content.ts")).toContain("Aloha");
      return retitle("Aloha and Mahalo")(input);
    });
    await workspace.refreshChange(owner, second);
    await run();
    await run();
    await goLive(second);
    expect(repository.live()["lib/content.ts"]).toContain("Aloha and Mahalo");
  });

  it("publishes one version at a time", async () => {
    const first = await ready("Aloha");
    const second = await ready("Mahalo");
    await workspace.publishChange(owner, {
      changeId: first,
      idempotencyKey: key(),
    });
    await expect(
      workspace.publishChange(owner, {
        changeId: second,
        idempotencyKey: key(),
      }),
    ).rejects.toThrow("being published already");
    await expect(workspace.discardChange(owner, first)).rejects.toThrow(
      "being published",
    );
  });

  it("puts the branch back when hosting can't go live, and can try again", async () => {
    const changeId = await ready("Aloha");
    hosting.next = "failed";
    await goLive(changeId);
    expect(repository.live()["lib/content.ts"]).toContain("Welcome");
    expect((await site()).publishing).toMatchObject({ status: "failed" });
    expect(await see(changeId)).toMatchObject({ status: "ready-for-review" });
    hosting.next = "ready";
    await goLive(changeId);
    expect(await site()).toMatchObject({ liveVersion: 2 });
    expect(repository.live()["lib/content.ts"]).toContain("Aloha");
  });

  it("puts the branch back when hosting refuses to start", async () => {
    const changeId = await ready("Aloha");
    hosting.refuse = true;
    await goLive(changeId);
    expect((await site()).publishing).toMatchObject({ status: "failed" });
    expect(repository.live()["lib/content.ts"]).toContain("Welcome");
  });

  it("never overwrites what Duna staff pushed, and takes it in on connect", async () => {
    const changeId = await ready("Aloha");
    repository.push({ "app/book/page.tsx": BOOK.replace("Book", "Reserve") });
    await goLive(changeId);
    expect((await site()).publishing).toMatchObject({ status: "failed" });
    expect(repository.live()["app/book/page.tsx"]).toContain("Reserve");

    await workspace.connectWebsite(staff, connection);
    expect(await site()).toMatchObject({ liveVersion: 2 });
    expect((await see(changeId)).status).toBe("out-of-date");
    await workspace.refreshChange(owner, changeId);
    await run();
    await run();
    await goLive(changeId);
    expect(repository.live()["app/book/page.tsx"]).toContain("Reserve");
    expect(repository.live()["lib/content.ts"]).toContain("Aloha");
  });

  it("undoes and restores the club's files, never Duna's", async () => {
    const firstId = await ready("Aloha");
    await goLive(firstId);
    repository.push({ "app/book/page.tsx": BOOK.replace("Book", "Reserve") });
    await workspace.connectWebsite(staff, connection);
    const changeId = await ready("Mahalo");
    await goLive(changeId);
    const { events } = await workspace.listVersions(owner, siteId);
    expect(events.map((event) => event.version)).toEqual([4, 3, 2, 1]);
    await workspace.goBack(owner, {
      siteId,
      undoEventId: events[0]!.eventId,
      idempotencyKey: key(),
    });
    await run();
    await run();
    expect(repository.live()["lib/content.ts"]).toContain("Aloha");
    expect((await see(changeId)).status).toBe("undone");
    expect((await see(firstId)).status).toBe("published");

    // Undoing the undo brings the change back, and it says so.
    const again = await workspace.listVersions(owner, siteId);
    await workspace.goBack(owner, {
      siteId,
      undoEventId: again.events[0]!.eventId,
      idempotencyKey: key(),
    });
    await run();
    await run();
    expect(repository.live()["lib/content.ts"]).toContain("Mahalo");
    expect((await see(changeId)).status).toBe("published");

    await workspace.goBack(owner, {
      siteId,
      restoreVersion: 1,
      idempotencyKey: key(),
    });
    await run();
    await run();
    expect(repository.live()["lib/content.ts"]).toContain("Welcome");
    expect(repository.live()["app/book/page.tsx"]).toContain("Reserve");
    expect(await site()).toMatchObject({ liveVersion: 7 });
    expect((await see(firstId)).status).toBe("undone");
    expect((await see(changeId)).status).toBe("undone");
    await expect(
      workspace.goBack(owner, {
        siteId,
        undoEventId: events[0]!.eventId,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });
});

describe("a person's own assistant", () => {
  const propose = (
    files: Parameters<typeof workspace.proposeFiles>[1]["files"],
  ) =>
    workspace.proposeFiles(manager, {
      siteId,
      title: "Winter hours",
      summary: "Adds our winter hours to the home page.",
      files,
    });

  it("reads the files and sends a change without using credits", async () => {
    const { files } = await workspace.listFiles(manager, { siteId });
    expect(
      Object.fromEntries(files.map((file) => [file.path, file.access])),
    ).toMatchObject({
      "app/page.tsx": "editable",
      "app/book/page.tsx": "read-only",
      "duna.site.json": "read-only",
    });
    const { text } = await workspace.readFile(manager, {
      siteId,
      path: "app/page.tsx",
    });
    const change = await propose([
      {
        path: "app/page.tsx",
        text: text.replace("<main>", "<main><p>7-9</p>"),
      },
    ]);
    await run();
    await run();
    expect(editor).not.toHaveBeenCalled();
    expect(await see(change.changeId)).toMatchObject({
      status: "ready-for-review",
      creditsSpent: 0,
    });
    expect(await creditsLeft()).toBe(1000);
  });

  it("is told what to fix and nothing is recorded", async () => {
    await expect(
      propose([{ path: "app/book/page.tsx", text: BOOK }]),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      propose([
        { path: "app/page.tsx", text: HOME.replace("<EventCard />", "") },
      ]),
    ).rejects.toThrow("EventCard");
    await expect(
      propose([
        {
          path: "public/assets/a.png",
          imageAddress: "https://club.example.org/a.png",
        },
      ]),
    ).rejects.toThrow("approved website");
    expect((await workspace.listChanges(owner, siteId)).changes).toEqual([]);
  });

  it("places an attached picture, checked by what it really is", async () => {
    const attach = () =>
      workspace.addAttachment(manager, {
        siteId,
        url: `https://x.public.blob.vercel-storage.com/${workspace.attachmentFolder(org, siteId)}${key()}.png`,
        fileName: "court.png",
        contentType: "image/png",
        bytes: 8,
      });
    const good = await propose([
      {
        path: "public/assets/court.png",
        attachmentId: (await attach()).attachmentId,
      },
    ]);
    const bad = await propose([
      {
        path: "public/assets/court.webp",
        attachmentId: (await attach()).attachmentId,
      },
    ]);
    await run();
    await run();
    expect((await see(good.changeId)).status).toBe("ready-for-review");
    expect(await see(bad.changeId)).toMatchObject({ status: "failed" });
  });
});

describe("attachments, approved websites and connecting", () => {
  it("takes only files in the site's own folder, of the kinds it can use", async () => {
    const file = {
      siteId,
      url: `https://x.public.blob.vercel-storage.com/${workspace.attachmentFolder(org, siteId)}a.png`,
      fileName: "a.png",
      contentType: "image/png",
      bytes: 100,
    };
    await expect(
      workspace.addAttachment(manager, {
        ...file,
        url: "https://evil.example.com/a.png",
      }),
    ).rejects.toThrow("Upload the file");
    await expect(
      workspace.addAttachment(manager, {
        ...file,
        contentType: "image/svg+xml",
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      workspace.addAttachment(manager, { ...file, bytes: 11_000_000 }),
    ).rejects.toThrow("10 MB");
  });

  it("approves whole domains once and refuses shared or private ones", async () => {
    await workspace.approveDomain(manager, siteId, "https://www.club.com/a");
    await workspace.approveDomain(manager, siteId, "club.com");
    expect(
      (await workspace.listApprovedDomains(owner, siteId)).domains.map(
        (row) => row.domain,
      ),
    ).toEqual(["club.com"]);
    for (const address of ["localhost", "10.0.0.1", "vercel.app", "co.uk"])
      await expect(
        workspace.approveDomain(manager, siteId, address),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await workspace.removeApprovedDomain(manager, siteId, "club.com");
    expect(
      (await workspace.listApprovedDomains(owner, siteId)).domains,
    ).toEqual([]);
  });

  it("only staff connect a site, and a folder belongs to one club", async () => {
    await expect(
      workspace.connectWebsite(owner, connection),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      workspace.connectWebsite(staff, {
        ...connection,
        organizationSlug: "other",
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await workspace.connectWebsite(staff, connection);
    expect(await site()).toMatchObject({ liveVersion: 1 });
    const pages = await db
      .select()
      .from(schema.websitePages)
      .where(eq(schema.websitePages.siteId, siteId));
    expect(pages.map((page) => [page.path, page.managedBy])).toEqual([
      ["/", "club"],
      ["/book", "duna"],
    ]);
  });

  it("connects a site with one page per coach", async () => {
    state.repository = new FakeRepository({
      ...START,
      "app/coaches/[slug]/page.tsx": BOOK,
    });
    await pg.exec("TRUNCATE club_websites CASCADE");
    const connected = await workspace.connectWebsite(staff, connection);
    const pages = await db
      .select()
      .from(schema.websitePages)
      .where(eq(schema.websitePages.siteId, connected.siteId));
    expect(pages.map((page) => [page.path, page.title])).toContainEqual([
      "/coaches/[slug]",
      "Coaches, one page each",
    ]);
    // What HQ's Website page reads. An answer that fails its contract is an
    // error page for the whole club.
    websiteWorkspacePagesSchema.parse(
      await workspace.listPages(owner, connected.siteId),
    );
    websiteWorkspaceSitesSchema.parse(await workspace.listSites(owner));
  });
});

describe("editing on the site's own address", () => {
  const PREVIEWS = "preview.duna.page";
  beforeEach(() => vi.stubEnv("DUNA_SITE_PREVIEW_HOST", PREVIEWS));
  const link = async (changeId?: string) =>
    (await onSite.openPreview(manager, { siteId, changeId })).code;
  /** Signs in the way a browser does: HQ, back with a code, then a token. */
  const signIn = async (code: string, path = "/book") => {
    const { url } = await onSite.startEditing({ personId: person, code, path });
    const secret = new URL(url).hash.replace("#edit=", "");
    const { token } = await onSite.acceptEditing(code, secret);
    return { url, secret, token };
  };
  const askHere = (
    code: string,
    token: string,
    text = "Say Aloha",
    id = key(),
  ) =>
    onSite.actOnSite(code, token, {
      do: "ask",
      text,
      attachmentIds: [],
      path: "/book",
      key: id,
    });
  const view = async (code: string, token?: string) =>
    (await onSite.onSiteView(code, token))!;

  it("goes from a link to a live version without leaving the site", async () => {
    const code = await link();
    expect(code).toMatch(/^[a-z0-9]{20}$/);
    expect(await link()).toBe(code);
    expect(await onSite.previewSource(code, hosting)).toEqual({
      origin: "https://testclub.duna.page",
      address: "testclub.duna.page",
    });

    const { url, token } = await signIn(code);
    expect(url).toMatch(
      new RegExp(
        `^https://testclub\\.duna\\.page/book\\?preview=${code}#edit=`,
      ),
    );
    editor.mockImplementationOnce(async (input) => {
      expect(input.request).toContain("Say Aloha");
      expect(input.request).toContain("the page /book");
      return retitle("Aloha")(input);
    });
    const { changeId } = await askHere(code, token);
    // What the person typed is what the conversation shows.
    expect((await see(changeId!)).messages[0]!.body).toBe("Say Aloha");
    expect((await view(code)).version).toBeUndefined();
    await run();
    await run();
    const shown = await view(code, token);
    expect(shown.version).toMatch(/^[0-9a-f]{40}$/);
    expect(shown.previewOrigin).toBe(`https://${code}.${PREVIEWS}`);
    expect(await onSite.previewSource(code, hosting)).toEqual({
      origin: "https://build-1.example.com",
      cookie: "seen=build-1",
      address: "testclub.duna.page",
    });
    expect(repository.live()["lib/content.ts"]).toContain("Welcome");

    await onSite.actOnSite(code, token, {
      do: "publish",
      version: shown.version!,
      key: key(),
    });
    await run();
    expect((await view(code, token)).editor?.publishing?.status).toBe(
      "deploying",
    );
    await run();
    expect(repository.live()["lib/content.ts"]).toContain("Aloha");
    // The link shows the live site again, and the next request starts afresh.
    expect((await onSite.previewSource(code, hosting))?.origin).toBe(
      "https://testclub.duna.page",
    );
    const next = await askHere(code, token, "Now say Mahalo");
    expect(next.changeId).not.toBe(changeId);
  });

  it("keeps showing the last finished version while Duna works", async () => {
    const changeId = await ready("Aloha");
    const code = await link(changeId);
    const { token } = await signIn(code);
    const before = await view(code);
    expect(before.version).toBeDefined();
    await askHere(code, token, "Make it Mahalo");
    expect((await view(code)).version).toBe(before.version);
    expect((await onSite.previewSource(code, hosting))?.cookie).toBeDefined();
    // The next version is ready between the owner's look and their press.
    editor.mockImplementationOnce(retitle("Mahalo"));
    await run();
    await run();
    await expect(
      onSite.actOnSite(code, token, {
        do: "publish",
        version: before.version!,
        key: key(),
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect((await view(code)).version).not.toBe(before.version);
  });

  it("shows only the preview to someone with just the link", async () => {
    const code = await link(await ready("Aloha"));
    expect((await view(code)).editor).toBeUndefined();
    for (const token of ["", "x", "a".repeat(43)]) {
      expect((await view(code, token)).editor).toBeUndefined();
      await expect(askHere(code, token)).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
    }
  });

  it("uses a sign-in once, for its site, within its minute", async () => {
    const code = await link();
    const { secret, token } = await signIn(code);
    await expect(onSite.acceptEditing(code, secret)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    const { url } = await onSite.startEditing({ personId: person, code });
    await db
      .update(schema.websiteEditGrants)
      .set({ codeExpiresAt: new Date(Date.now() - 1000) });
    await expect(
      onSite.acceptEditing(code, new URL(url).hash.replace("#edit=", "")),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await onSite.endEditing(code, token);
    expect((await view(code, token)).editor).toBeUndefined();
  });

  it("reads the role again each time", async () => {
    const code = await link(await ready("Aloha"));
    const { token } = await signIn(code);
    const { version } = await view(code);
    const publish = () =>
      onSite.actOnSite(code, token, {
        do: "publish",
        version: version!,
        key: key(),
      });
    state.roles = ["manager"];
    expect((await view(code, token)).editor?.permissions).toEqual({
      edit: true,
      publish: false,
    });
    await expect(publish()).rejects.toMatchObject({ code: "FORBIDDEN" });
    for (const roles of [["coach"], []]) {
      state.roles = roles;
      expect((await view(code, token)).editor).toBeUndefined();
      await expect(askHere(code, token)).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      await expect(
        onSite.startEditing({ personId: person, code }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
  });

  it("starts one change when two people ask first", async () => {
    const code = await link();
    const { token } = await signIn(code);
    const same = key();
    const results = await Promise.allSettled([
      askHere(code, token, "Say Aloha", same),
      askHere(code, token, "Say Mahalo"),
    ]);
    const { changes } = await workspace.listChanges(owner, siteId);
    expect(changes).toHaveLength(1);
    expect(results.some((result) => result.status === "fulfilled")).toBe(true);
  });

  it("opens nothing with an old or wrong code", async () => {
    const code = await link();
    const { token } = await signIn(code);
    const replaced = await onSite.actOnSite(code, token, {
      do: "replace-link",
    });
    expect(await onSite.onSiteView(code)).toBeUndefined();
    expect(await onSite.previewSource(code, hosting)).toBeUndefined();
    expect((await view(replaced.code!, token)).editor).toBeDefined();
    expect(await onSite.onSiteView("nope")).toBeUndefined();
  });

  it("keeps clubs apart", async () => {
    await expect(
      onSite.openPreview({ ...manager, organizationId: otherOrg }, { siteId }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("knows a preview's address, and only sends people to the site", async () => {
    const code = await link();
    expect(links.previewCodeOf(`${code}.${PREVIEWS}`)).toBe(code);
    for (const host of [
      null,
      "hq.duna.coach",
      PREVIEWS,
      `x.${PREVIEWS}`,
      `${code}.${PREVIEWS}.evil.com`,
      `a.${code}.${PREVIEWS}`,
    ])
      expect(links.previewCodeOf(host)).toBeUndefined();
    for (const path of ["//evil.com", "https://evil.com", "/a?b=c", "/\\x"])
      expect(links.sitePath(path)).toBe("/");
    vi.stubEnv("DUNA_SITE_PREVIEW_HOST", "");
    expect(links.previewOrigin(code)).toBeUndefined();
    expect(links.previewCodeOf(`${code}.${PREVIEWS}`)).toBeUndefined();
  });
});
