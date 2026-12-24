import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DomainNotApproved,
  isApprovedAddress,
  normaliseApprovedDomain,
  readApprovedImage,
  sniffMedia,
} from "./domains";
import { dunaHosting, normaliseSiteDomain } from "./hosting";
import { githubSiteRepository, RepositoryError } from "./repository";

const fetched = vi.fn<typeof fetch>();
const calls = () =>
  fetched.mock.calls.map(([url, init]) => ({
    method: init?.method ?? "GET",
    url: String(url),
    body: init?.body ? (JSON.parse(String(init.body)) as unknown) : undefined,
  }));
const answer = (body: unknown, status = 200) =>
  fetched.mockResolvedValueOnce(Response.json(body, { status }));
beforeEach(() => {
  fetched.mockReset();
  vi.stubGlobal("fetch", fetched);
  vi.stubEnv("DUNA_SITES_GITHUB_TOKEN", "github-secret");
  vi.stubEnv("DUNA_SITES_VERCEL_TOKEN", "hosting-secret");
  vi.stubEnv("DUNA_SITES_VERCEL_TEAM_ID", "team_1");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("the sites repository", () => {
  const repository = () => githubSiteRepository("duna/sites", "sites/club");

  it("sees only the site's own folder", async () => {
    answer({
      truncated: false,
      tree: [
        { path: "sites/club/app/page.tsx", type: "blob", sha: "a", size: 3 },
        { path: "sites/club/app", type: "tree", sha: "b" },
        { path: "sites/club-two/app/page.tsx", type: "blob", sha: "c" },
        { path: "package.json", type: "blob", sha: "d" },
      ],
    });
    expect(await repository().files("commit")).toEqual([
      { path: "app/page.tsx", blob: "a", bytes: 3 },
    ]);
  });

  it("saves a change as one commit inside the folder", async () => {
    answer({ tree: { sha: "base-tree" } });
    answer({ sha: "image-blob" });
    answer({ sha: "new-tree" });
    answer({ sha: "new-commit" });
    const commit = await repository().commit({
      parent: "parent",
      message: "Site change 1",
      files: [
        { path: "app/page.tsx", text: "x" },
        { path: "public/assets/a.png", data: Buffer.from("png") },
        { path: "app/old/page.tsx", remove: true },
      ],
    });
    expect(commit).toBe("new-commit");
    expect(calls()[2]!.body).toMatchObject({
      base_tree: "base-tree",
      tree: [
        { path: "sites/club/app/page.tsx", content: "x" },
        { path: "sites/club/public/assets/a.png", sha: "image-blob" },
        { path: "sites/club/app/old/page.tsx", sha: null },
      ],
    });
    expect(calls()[3]!.body).toMatchObject({ parents: ["parent"] });
  });

  it("only moves a branch forward unless told otherwise", async () => {
    answer({ object: { sha: "old" } });
    answer({});
    await repository().point("main", "new");
    expect(calls()[1]).toMatchObject({
      method: "PATCH",
      body: { sha: "new", force: false },
    });
  });

  it("never puts the token in an error", async () => {
    answer({ message: "github-secret" }, 403);
    const error = await repository()
      .read("a")
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(RepositoryError);
    expect(String(error)).not.toContain("secret");
  });

  it("refuses a folder that climbs out", () => {
    for (const directory of ["../x", "sites/../..", "/sites", ""])
      expect(() => githubSiteRepository("duna/sites", directory)).toThrow();
  });
});

describe("Duna Hosting", () => {
  const input = {
    projectId: "prj_1",
    repository: "duna/sites",
    branch: "main",
    commit: "abc",
    live: true,
    key: "publish:1",
  };

  it("builds a commit once, however often it is asked", async () => {
    answer({ deployments: [] });
    answer({ id: "dpl_1", url: "one.example.com", readyState: "QUEUED" });
    expect(await dunaHosting.build(input)).toMatchObject({
      id: "dpl_1",
      state: "building",
    });
    expect(calls()[1]!.body).toMatchObject({
      target: "production",
      gitSource: { ref: "main", sha: "abc" },
      meta: { dunaKey: "publish:1" },
    });
    answer({
      deployments: [
        {
          uid: "dpl_1",
          url: "one.example.com",
          state: "READY",
          meta: { dunaKey: "publish:1" },
        },
      ],
    });
    expect(await dunaHosting.build(input)).toMatchObject({
      id: "dpl_1",
      state: "ready",
    });
    expect(fetched).toHaveBeenCalledTimes(3);
  });

  it("refuses another project's build", async () => {
    answer({ id: "dpl_1", url: "x", readyState: "READY", projectId: "other" });
    await expect(dunaHosting.status("prj_1", "dpl_1")).rejects.toMatchObject({
      status: 403,
    });
  });

  it("makes a link people can open, or says there is none", async () => {
    const build = {
      id: "dpl_1",
      url: "https://one.example.com",
      state: "ready" as const,
    };
    answer({ protectionBypass: { key1: { scope: "shareable-link" } } });
    expect(await dunaHosting.shareLink(build)).toBe(
      "https://one.example.com/?_vercel_share=key1",
    );
    answer({}, 409);
    expect(await dunaHosting.shareLink(build)).toBeUndefined();
  });

  it("reads a protected preview with a cookie for that build alone", async () => {
    const build = { id: "dpl_1", url: "https://one.example.com" };
    answer({ protectionBypass: { key1: { scope: "shareable-link" } } });
    fetched.mockResolvedValueOnce(
      new Response(null, {
        status: 307,
        headers: [
          ["Set-Cookie", "other=1; Path=/"],
          ["Set-Cookie", "_vercel_jwt=abc.def; Path=/; HttpOnly"],
        ],
      }),
    );
    expect(await dunaHosting.previewCookie(build)).toBe("_vercel_jwt=abc.def");
    expect(fetched.mock.lastCall?.[0]).toBe(
      "https://one.example.com/?_vercel_share=key1",
    );
  });

  it("uses the link the build already has, because hosting gives only one", async () => {
    const url = "https://one.example.com";
    const pass = () =>
      new Response(null, {
        status: 307,
        headers: [["Set-Cookie", "_vercel_jwt=abc.def; Path=/"]],
      });
    fetched.mockResolvedValueOnce(pass());
    const link = `${url}/?_vercel_share=key1`;
    expect(await dunaHosting.previewCookie({ id: "dpl_1", url, link })).toBe(
      "_vercel_jwt=abc.def",
    );
    expect(fetched).toHaveBeenCalledTimes(1);
    expect(fetched.mock.lastCall?.[0]).toBe(link);

    // Another address, or one without a pass, is never opened.
    answer({}, 409);
    expect(
      await dunaHosting.previewCookie({
        id: "dpl_1",
        url,
        link: "https://elsewhere.example.com/?_vercel_share=key1",
      }),
    ).toBeUndefined();
    expect(fetched).toHaveBeenCalledTimes(2);
  });

  it("connects only a domain the club can own", () => {
    expect(normaliseSiteDomain(" Club.com. ")).toBe("club.com");
    for (const domain of ["x.duna.page", "a.vercel.app", "club", "http://a.b"])
      expect(() => normaliseSiteDomain(domain)).toThrow();
  });
});

describe("approved websites", () => {
  const png = Buffer.from("89504e470d0a1a0a0000000000000000", "hex");
  const publicHost = async () => ["93.184.216.34"];

  it("approves a site and the names under it, over https", () => {
    expect(normaliseApprovedDomain("https://www.Club.com/x?y")).toBe(
      "club.com",
    );
    const approved = ["club.com"];
    expect(isApprovedAddress("https://club.com/a", approved)).toBe(true);
    expect(isApprovedAddress("https://photos.club.com/a", approved)).toBe(true);
    for (const address of [
      "http://club.com/a",
      "https://notclub.com/a",
      "https://club.com.evil.com/a",
      "https://evil.com/club.com",
      "file:///etc/passwd",
    ])
      expect(isApprovedAddress(address, approved)).toBe(false);
  });

  it("follows a redirect only to another approved address", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce({
        status: 302,
        location: "https://cdn.club.com/a.png",
        body: Buffer.alloc(0),
      })
      .mockResolvedValueOnce({ status: 200, body: png });
    expect(
      await readApprovedImage("https://club.com/a.png", ["club.com"], {
        resolve: publicHost,
        fetch,
      }),
    ).toMatchObject({ extension: "png" });
    await expect(
      readApprovedImage("https://club.com/a.png", ["club.com"], {
        resolve: publicHost,
        fetch: vi.fn().mockResolvedValue({
          status: 302,
          location: "https://169.254.169.254/",
          body: Buffer.alloc(0),
        }),
      }),
    ).rejects.toBeInstanceOf(DomainNotApproved);
  });

  it("refuses an approved name that points inside a network", async () => {
    const fetch = vi.fn();
    await expect(
      readApprovedImage("https://club.com/a.png", ["club.com"], {
        resolve: async () => ["93.184.216.34", "10.0.0.5"],
        fetch,
      }),
    ).rejects.toBeInstanceOf(DomainNotApproved);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("goes by what a file is, not what it is called", async () => {
    expect(sniffMedia(png)).toEqual({ kind: "image", extension: "png" });
    expect(sniffMedia(Buffer.from("<svg onload=alert(1)>"))).toBeUndefined();
    await expect(
      readApprovedImage("https://club.com/a.png", ["club.com"], {
        resolve: publicHost,
        fetch: vi
          .fn()
          .mockResolvedValue({ status: 200, body: Buffer.from("<html>") }),
      }),
    ).rejects.toThrow("isn't a picture");
  });
});
