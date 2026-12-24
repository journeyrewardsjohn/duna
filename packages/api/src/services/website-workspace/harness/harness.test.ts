import { describe, expect, it } from "vitest";
import {
  matchesGlob,
  parseSiteManifest,
  sitePathAccess,
  type SiteManifest,
} from "./manifest";
import { reviewSiteChange, sitePages } from "./policy";

const manifest: SiteManifest = parseSiteManifest(
  JSON.stringify({
    version: 1,
    name: "Club",
    editable: ["app/**", "components/**", "lib/content.ts"],
    locked: ["app/account/**", "components/Register.tsx", "app/duna.css"],
    assets: ["public/assets/**"],
    pages: [
      { path: "/", title: "Home", file: "app/page.tsx", required: true },
      {
        path: "/account",
        title: "Account",
        file: "app/account/page.tsx",
        managedBy: "duna",
      },
      { path: "/story", title: "Our story", file: "app/story/page.tsx" },
    ],
    keep: [
      {
        file: "app/page.tsx",
        uses: ["Register"],
        links: ["/account"],
        why: "people register on Duna",
      },
    ],
    keepVisible: ["demo-note"],
  }),
);
const HOME = `import Link from "next/link";
import { Register } from "../components/Register";
export default function Page() {
  return (
    <main>
      <h1>Welcome</h1>
      <Register />
      <Link href="/account">My account</Link>
      <Link href="/story">Story</Link>
    </main>
  );
}
`;
const site: Record<string, string> = {
  "app/page.tsx": HOME,
  "app/site.css": ".demo-note { color: red; }\n.hero { color: blue; }\n",
  "app/duna.css": ".live { color: red; }\n",
  "app/account/page.tsx":
    "export default function Page() { return <main>Account</main>; }\n",
  "app/story/page.tsx":
    "export default function Page() { return <main>Story</main>; }\n",
  "components/Register.tsx":
    "export function Register() { return <p>Register</p>; }\n",
  "lib/content.ts": 'export const TITLE = "Welcome";\n',
};
function review(
  change: Record<string, string | null>,
  changedAssets: string[] = [],
) {
  const after = new Map(Object.entries(site));
  for (const [path, text] of Object.entries(change))
    if (text === null) after.delete(path);
    else after.set(path, text);
  return reviewSiteChange({
    manifest,
    before: new Map(Object.entries(site)),
    after,
    assetPaths: new Set(changedAssets),
    changedAssets,
  });
}
const home = (find: string, replace: string) => ({
  "app/page.tsx": HOME.replace(find, replace),
});
const story = (body: string, top = "") => ({
  "app/story/page.tsx": `${top}export default function Page() { return <main>${body}</main>; }\n`,
});

describe("who a file belongs to", () => {
  it.each([
    ["app/page.tsx", "editable"],
    ["app/new/page.tsx", "editable"],
    ["public/assets/hero.webp", "asset"],
    ["public/assets/hero.svg", "locked"],
    ["app/account/page.tsx", "duna"],
    ["app/api/pay/route.ts", "duna"],
    ["app/story/route.ts", "duna"],
    ["duna.site.json", "duna"],
    ["package.json", "duna"],
    [".env", "duna"],
    ["app/.hidden/page.tsx", "duna"],
    ["../other/app/page.tsx", "duna"],
    ["app//page.tsx", "duna"],
    ["lib/db.ts", "locked"],
  ])("%s is %s", (path, access) => {
    expect(sitePathAccess(manifest, path)).toBe(access);
  });

  it("matches folders at any depth and never across them by accident", () => {
    expect(matchesGlob("app/a/b/page.tsx", "app/**")).toBe(true);
    expect(matchesGlob("application/page.tsx", "app/**")).toBe(false);
    expect(matchesGlob("components/a/b.tsx", "components/*")).toBe(false);
    expect(matchesGlob("lib/contentXts", "lib/content.ts")).toBe(false);
  });

  it("refuses a settings file that reaches outside the site", () => {
    for (const path of ["../**", "/etc/*"])
      expect(() =>
        parseSiteManifest(JSON.stringify({ ...manifest, editable: [path] })),
      ).toThrow("isn't valid");
  });
});

describe("what a change may do", () => {
  it("lets a club change its words, look, pages and pictures", () => {
    expect(
      review(
        {
          "lib/content.ts": 'export const TITLE = "Aloha";\n',
          "app/site.css":
            ".demo-note { color: red; }\n.hero { color: green; }\n",
          "app/camps/page.tsx":
            'export default function Page() { return <main><img src="/assets/a.webp" alt="Court" /></main>; }\n',
        },
        ["public/assets/a.webp"],
      ).problems,
    ).toEqual([]);
  });

  it.each<[string, Record<string, string | null>]>([
    [
      "edits a Duna page",
      { "app/account/page.tsx": "export default () => null;" },
    ],
    ["removes a Duna page", { "app/account/page.tsx": null }],
    ["removes the home page", { "app/page.tsx": null }],
    ["drops what the page needs from Duna", home("      <Register />\n", "")],
    ["drops the account link", home('href="/account"', 'href="/story"')],
    ["links to nowhere", home('href="/story"', 'href="/missing"')],
    ["removes a page others link to", { "app/story/page.tsx": null }],
    [
      "hides a Duna notice",
      { "app/site.css": ".demo-note { display: none; }\n" },
    ],
    [
      "loads a file from elsewhere",
      { "app/site.css": '@import url("https://evil.example.com/a.css");\n' },
    ],
    [
      "runs a script",
      story('<script src="https://evil.example.com/a.js"></script>'),
    ],
    [
      "writes raw HTML",
      story('<div dangerouslySetInnerHTML={{ __html: "x" }} />'),
    ],
    [
      "sends a form elsewhere",
      story('<form action="https://evil.example.com"></form>'),
    ],
    [
      "embeds another site",
      story('<iframe src="https://evil.example.com"></iframe>'),
    ],
    [
      "calls another server",
      story("x", 'const x = fetch("https://evil.example.com");\n'),
    ],
    ["reads private settings", story("x", "const x = process.env.SECRET;\n")],
    ["imports a server module", story("x", 'import fs from "node:fs";\n')],
    ["has a mistake in the code", story("<b>")],
    ["breaks an import", story("x", 'import { A } from "./gone";\n')],
  ])("refuses a change that %s", (_name, change) => {
    expect(review(change).problems.length).toBeGreaterThan(0);
  });

  it("counts a kept link that carries a query, and not one that goes elsewhere", () => {
    const link = (to: string) => home('href="/account"', `href=${to}`);
    for (const to of ['"/account?tab=plan"', "{`/account?tab=${Register}`}"])
      expect(review(link(to)).problems, to).toEqual([]);
    for (const to of [
      "{`/account/${Register}`}",
      "{`/${Register}?a=/account`}",
    ])
      expect(
        review(link(to)).problems.map((problem) => problem.rule),
        to,
      ).toContain("keeps-duna");
  });

  it("allows video players and maps the club may embed", () => {
    expect(
      review(
        story(
          '<iframe title="Recap" src="https://www.youtube-nocookie.com/embed/abc"></iframe>',
        ),
      ).problems,
    ).toEqual([]);
  });

  it("points out a price typed into the site without refusing it", () => {
    const { problems, notes } = review(story("<p>Camps are $120</p>"));
    expect(problems).toEqual([]);
    expect(notes.join()).toMatch(/\$120|price/i);
  });

  it("refuses files outside the media folder and too many files at once", () => {
    expect(review({}, ["public/logo.png"]).problems).toHaveLength(1);
    const many = Object.fromEntries(
      Array.from({ length: 41 }, (_, index) => [
        `components/A${index}.tsx`,
        "export const A = 1;\n",
      ]),
    );
    expect(review(many).problems[0]!.rule).toBe("size");
  });

  it("follows links to a page made for each name, and names that page", () => {
    const coaches = {
      "app/coaches/[slug]/page.tsx":
        "export default function Page() { return <main>Coach</main>; }\n",
    };
    const linked = (to: string) =>
      review({ ...story(`<a href="${to}">Jane</a>`), ...coaches });
    expect(linked("/coaches/jane").problems).toEqual([]);
    expect(linked("/coaches/jane").pages).toContainEqual({
      path: "/coaches/[slug]",
      title: "Coaches, one page each",
      kind: "new",
    });
    for (const to of ["/coaches", "/coaches/jane/more", "/coach/jane"])
      expect(linked(to).problems.length, to).toBeGreaterThan(0);
  });

  it("names the pages a change shows up on", () => {
    expect(
      review({
        ...story("New story"),
        "app/camps/page.tsx":
          "export default function Page() { return <main>Camps</main>; }\n",
      }).pages.map((page) => [page.path, page.kind]),
    ).toEqual(
      expect.arrayContaining([
        ["/story", "changed"],
        ["/camps", "new"],
      ]),
    );
  });
});

it("lists the pages from the files, titled by the settings file", () => {
  expect(
    sitePages(manifest, Object.keys(site)).map((page) => [
      page.path,
      page.title,
      page.managedBy,
    ]),
  ).toEqual([
    ["/", "Home", "club"],
    ["/account", "Account", "duna"],
    ["/story", "Our story", "club"],
  ]);
});
