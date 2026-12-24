import { describe, expect, it } from "vitest";
import { planPages, readablePages } from "./discovery";
import { cssColors, readHtml } from "./html";
import { createOwnSetupReader } from "./own-reader";
import type { PublicFile } from "./public-fetch";
import { hostedBranding } from "./reader";

const site = "https://harbor.example.com";
const home = `<!doctype html><html><head>
  <title>Harbor Volleyball</title>
  <meta property="og:image" content="/share.jpg">
  <meta name="theme-color" content="#0b5d7a">
  <link rel="icon" href="/icon.png">
  <link rel="stylesheet" href="/site.css">
  <style>.hero{background:url(/bg.jpg);color:#333333}</style>
  <script type="application/ld+json">{"@graph":[{"@type":"SportsTeam","logo":{"url":"https://cdn.example.com/ld-logo.png"}}]}</script>
  <script>var hidden = "Call 555 0100 now";</script>
</head><body>
  <header><a href="/"><img src="/small.png" srcset="/logo.png 1x, /logo@2x.png 2x" alt="Harbor"></a>
    <nav><a href="/girls">Girls Teams</a> <a href="/staff">Our Coaches</a> <a href="/guide.pdf">Guide</a></nav></header>
  <video autoplay poster="/still.jpg"><source src="/film.mp4" type="video/mp4"></video>
  <h1>Indoor volleyball</h1><p>By   the <b>harbor</b>.</p>
  <ul><li>16 Gold</li><li>15 Gold</li></ul>
  <div style="background-image:url('/team.jpg')"></div>
  <img data-src="/lazy.jpg" src="data:image/gif;base64,R0lGOD" alt="Match night">
  <footer><a href="tel:+18015550142">Call us</a> <a href="https://instagram.com/harborvb">Instagram</a></footer>
</body></html>`;

describe("reading a page's HTML", () => {
  const read = readHtml(home, `${site}/`);
  const urls = (as: string) =>
    read.media.pictures.filter((p) => p.as === as).map((p) => p.url);

  it("keeps the words and leaves out scripts", () => {
    expect(read.title).toBe("Harbor Volleyball");
    expect(read.markdown).toContain("# Indoor volleyball");
    expect(read.markdown).toContain("By the harbor.");
    expect(read.markdown).toContain("- 16 Gold\n- 15 Gold");
    expect(read.markdown).toContain("+18015550142");
    expect(read.markdown).toContain("(https://instagram.com/harborvb)");
    expect(read.markdown).not.toContain("555 0100");
  });

  it("finds the pictures, the video and the links with their words", () => {
    expect(urls("logo")).toEqual([
      "https://cdn.example.com/ld-logo.png",
      `${site}/logo@2x.png`,
    ]);
    expect(urls("icon")).toEqual([`${site}/icon.png`]);
    expect(urls("share")).toEqual([`${site}/share.jpg`]);
    expect(urls("photo")).toEqual([
      `${site}/still.jpg`,
      `${site}/team.jpg`,
      `${site}/lazy.jpg`,
    ]);
    expect(read.media.videos).toEqual([`${site}/film.mp4`]);
    expect(read.links).toContainEqual({
      url: `${site}/girls`,
      label: "Girls Teams",
    });
  });

  it("puts the site's named colour first and leaves greys out", () => {
    expect(
      cssColors(
        "a{color:#ff0000}b{color:#f00}:root{--brand-primary:#0B5D7A;--x:#777}c{background:rgb(242, 193, 78)}",
      ),
    ).toEqual(["#0B5D7A", "#FF0000", "#F2C14E"]);
  });

  it("offers only the site's own pages, one topic each without a planner", () => {
    const pages = readablePages(`${site}/`, [
      ...read.links,
      { url: "https://other.example.org/teams", label: "Teams" },
    ]);
    expect(pages.map((page) => page.url)).toEqual([
      `${site}/girls`,
      `${site}/staff`,
    ]);
    expect(
      planPages(`${site}/`, ["/teams", "/our-team", "/rosters"]).map(
        ({ url, topic }) => [new URL(url).pathname, topic],
      ),
    ).toEqual([
      ["/teams", "teams"],
      ["/our-team", "staff"],
    ]);
  });
});

describe("Duna's own reader", () => {
  const files: Record<string, string> = {
    "/": home,
    "/site.css": ":root{--accent-color:#F2C14E}",
    "/robots.txt": "<html>Not found</html>",
    "/sitemap.xml": `<sitemapindex><loc>${site}/posts.xml</loc><loc>${site}/pages.xml</loc></sitemapindex>`,
    "/pages.xml": `<urlset><loc>${site}/tryouts?a=1&amp;b=2</loc></urlset>`,
  };
  const reader = createOwnSetupReader(async (url): Promise<PublicFile> => {
    const { pathname } = new URL(url);
    if (pathname === "/down") return { ok: false, reason: "no-response" };
    const text = files[pathname];
    return {
      ok: true,
      status: text ? 200 : 403,
      url,
      contentType: "text/html; charset=utf-8",
      bytes: new TextEncoder().encode(text ?? "Forbidden"),
    };
  });

  it("asks a page builder for the picture, not its blurred stand-in", () => {
    const media = "https://static.wixstatic.com/media";
    const { markdown, media: found } = readHtml(
      `<ul><li><p>Teams</p></li></ul><img src="${media}/ab_1~mv2.jpg/v1/fill/w_49,h_74,al_c,blur_2,enc_avif/Team.jpg">`,
      `${site}/`,
    );
    expect(markdown).toBe("- Teams");
    expect(found.pictures[0]!.url).toBe(
      `${media}/ab_1~mv2.jpg/v1/fit/w_1600,h_1600,q_85/file.jpg`,
    );
  });

  it("asks for the whole picture where the hosted reader names a thumbnail", () => {
    const media = "https://static.wixstatic.com/media/ab_1~mv2.png";
    expect(
      hostedBranding({
        logo: `${media}/v1/fill/w_103,h_99,al_c,q_85,enc_avif/Logo%20one.png`,
        images: { ogImage: `${site}/share.jpg`, favicon: `${site}/icon.png` },
      }),
    ).toMatchObject({
      logo: `${media}/v1/fit/w_1600,h_1600,q_85/file.png`,
      photo: `${site}/share.jpg`,
      icon: `${site}/icon.png`,
    });
  });

  it("tells the club's mark from a sponsor's and the site host's", () => {
    const { media: found } = readHtml(
      `<link rel="icon" sizes="32x32" href="/i32.png"><link rel="apple-touch-icon" sizes="180x180" href="/i180.png">
       <div style="background:url('/club_logo_small.png')"></div>
       <header><img src="/gms_logo.png" alt="Sponsored by Example"><img src="/white_logo.png" alt="Powered by Example"></header>`,
      `${site}/`,
    );
    expect(found.pictures.map(({ url, as }) => [url, as])).toEqual([
      [`${site}/club_logo_small.png`, "logo"],
      [`${site}/i180.png`, "icon"],
    ]);
  });

  it("reads a page with its look, and passes a refusal on", async () => {
    const page = await reader.read(`${site}/`, { discover: true });
    expect(page.branding).toMatchObject({
      logo: "https://cdn.example.com/ld-logo.png",
      photo: `${site}/share.jpg`,
      colors: { primary: "#0B5D7A", accent: "#F2C14E" },
    });
    expect(
      await reader.read(`${site}/private`, { discover: false }),
    ).toMatchObject({ statusCode: 403, markdown: "" });
    await expect(
      reader.read(`${site}/down`, { discover: false }),
    ).rejects.toMatchObject({ reason: "no-response" });
  });

  it("takes a 404 page for no rules, and the sitemap's pages", async () => {
    expect(await reader.readRobots(site)).toBeUndefined();
    expect(await reader.readSitemap!(site)).toEqual([
      `${site}/tryouts?a=1&b=2`,
    ]);
  });
});
