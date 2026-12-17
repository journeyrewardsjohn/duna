import { beforeEach, describe, expect, it, vi } from "vitest";

const scrape = vi.hoisted(() => ({
  pages: new Map<string, string>(),
  requested: [] as string[],
  failing: new Set<string>(),
}));

vi.mock("./http", () => ({
  scrapeJson: vi.fn(),
  scrapeHtml: vi.fn(async (_source: string, url: string) => {
    scrape.requested.push(url);
    if (scrape.failing.has(url)) throw new Error("timeout");
    const html = scrape.pages.get(url);
    if (html === undefined) throw new Error(`no fixture for ${url}`);
    return { html, engine: "native" };
  }),
}));

import { importBvbInfoPlayer } from "./sources";

const origin = "http://www.bvbinfo.com/player.asp";

function profile(input: {
  readonly name: string;
  readonly partner: [string, string];
  readonly opponents: [[string, string], [string, string]];
  readonly result: "w" | "l";
  readonly score: string;
  readonly extraPages?: boolean;
}): string {
  const link = ([id, name]: [string, string]) =>
    `<a href="player.asp?ID=${id}">${name}</a>`;
  return `<html><body>
<td class="clsPlayerName">${input.name}</td>
${input.extraPages ? `<select><option value="2">2019 - 2022</option></select>` : ""}
<h1>Season Summaries</h1>
<a name="2024"></a>
<table>
<tr><td><a href="Tournament.asp?ID=9">AVP Manhattan Beach Open</a></td><td align="center">8/18</td><td>${link(input.partner)}</td></tr>
<tr><td align="right">Final:</td><td>${input.result}. ${link(input.opponents[0])} / ${link(input.opponents[1])} (1) &nbsp;&nbsp;${input.score}</td></tr>
</table></body></html>`;
}

const players = {
  one: ["1", "Alex One"] as [string, string],
  two: ["2", "Blake Two"] as [string, string],
  three: ["3", "Casey Three"] as [string, string],
  four: ["4", "Drew Four"] as [string, string],
};

async function matchIdsFor(
  html: string,
  playerId: string,
): Promise<readonly string[]> {
  scrape.pages.clear();
  scrape.pages.set(`${origin}?ID=${playerId}&Page=1`, html);
  const result = await importBvbInfoPlayer(playerId, undefined, {
    incremental: true,
  });
  return result.matches.map((match) => match.externalMatchId);
}

describe("BVBInfo importer match ids", () => {
  beforeEach(() => {
    scrape.pages.clear();
    scrape.requested.length = 0;
    scrape.failing.clear();
  });

  it("gives the same match the same id from both partners and the opponents", async () => {
    const [fromOne] = await matchIdsFor(
      profile({
        name: "Alex One",
        partner: players.two,
        opponents: [players.three, players.four],
        result: "w",
        score: "21-19, 21-18",
      }),
      "1",
    );
    const [fromPartner] = await matchIdsFor(
      profile({
        name: "Blake Two",
        partner: players.one,
        opponents: [players.four, players.three],
        result: "w",
        score: "21-19, 21-18",
      }),
      "2",
    );
    const [fromOpponent] = await matchIdsFor(
      profile({
        name: "Casey Three",
        partner: players.four,
        opponents: [players.one, players.two],
        result: "l",
        score: "21-19, 21-18",
      }),
      "3",
    );
    expect(fromOne).toBeTruthy();
    expect(fromPartner).toBe(fromOne);
    expect(fromOpponent).toBe(fromOne);
  });

  it("keeps the id when the score is corrected", async () => {
    const original = await matchIdsFor(
      profile({
        name: "Alex One",
        partner: players.two,
        opponents: [players.three, players.four],
        result: "w",
        score: "21-19, 21-18",
      }),
      "1",
    );
    const corrected = await matchIdsFor(
      profile({
        name: "Alex One",
        partner: players.two,
        opponents: [players.three, players.four],
        result: "w",
        score: "21-19, 18-21, 15-12",
      }),
      "1",
    );
    expect(corrected).toEqual(original);
    expect(corrected).toHaveLength(1);
  });
});

describe("BVBInfo failed history pages", () => {
  beforeEach(() => {
    scrape.pages.clear();
    scrape.requested.length = 0;
    scrape.failing.clear();
  });

  const html = profile({
    name: "Alex One",
    partner: players.two,
    opponents: [players.three, players.four],
    result: "w",
    score: "21-19, 21-18",
    extraPages: true,
  });

  it("records failed pages on the checkpoint", async () => {
    scrape.pages.set(`${origin}?ID=1&Page=1`, html);
    scrape.failing.add(`${origin}?ID=1&Page=2`);
    const result = await importBvbInfoPlayer("1");
    expect(result.checkpoint).toMatchObject({ failedPages: [2] });
  });

  it("fetches previously failed pages first, even on an incremental refresh", async () => {
    scrape.pages.set(`${origin}?ID=1&Page=1`, html);
    scrape.pages.set(`${origin}?ID=1&Page=2`, html);
    const result = await importBvbInfoPlayer("1", undefined, {
      incremental: true,
      retryPages: [2],
    });
    expect(scrape.requested).toEqual([
      `${origin}?ID=1&Page=1`,
      `${origin}?ID=1&Page=2`,
    ]);
    expect(result.checkpoint).toMatchObject({ failedPages: [] });
  });
});
