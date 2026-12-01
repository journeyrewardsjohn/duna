import { chromium } from "@playwright/test";
const out = "/private/tmp/claude-501/-Users-journeysuttonm5max-Duna-Project-Worktrees/7cb5482b-02d4-46e1-b178-5a4bc1fb1b90/scratchpad/site-live";
const base = process.env.BASE ?? "http://127.0.0.1:3417";
const only = process.argv[2];
const browser = await chromium.launch({ channel: "chrome" });
const probe = await browser.newPage();
const hits = await (await probe.request.get(`${base}/api/live/golden-hour-open/players?q=ana`)).json();
const junior = await (await probe.request.get(`${base}/api/live/golden-hour-open/players?q=ju`)).json();
await probe.close();
const adultKey = hits.results[0].playerKey;
const juniorKey = junior.results[0].playerKey;
const pages = [
  ["event", "/events/golden-hour-open"],
  ["bracket", "/events/golden-hour-open/bracket?division=d0230000-0000-4000-8000-000000001003"],
  ["pools", "/events/golden-hour-open/pools"],
  ["courts", "/events/golden-hour-open/courts"],
  ["schedule", "/events/golden-hour-open/schedule"],
  ["players", "/events/golden-hour-open/players?q=ma"],
  ["player", `/events/golden-hour-open/players/${adultKey}`],
  ["player-junior", `/events/golden-hour-open/players/${juniorKey}`],
  ["my-day", "/app/events/golden-hour-open"],
  ["home", "/app"],
  ["event-final", "/events/sunset-open-qualifier"],
];
for (const [width, height] of [[390, 844], [1440, 900]]) {
  for (const scheme of ["light", "dark"]) {
    const context = await browser.newContext({ viewport: { width, height }, colorScheme: scheme, deviceScaleFactor: 1 });
    for (const [name, path] of pages) {
      if (only && !only.split(",").includes(name)) continue;
      const page = await context.newPage();
      await page.goto(base + path, { waitUntil: "domcontentloaded" });
      await page.locator("h1").first().waitFor();
      await page.waitForTimeout(900);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      await page.screenshot({ path: `${out}/${name}-${width}-${scheme}.png`, fullPage: true });
      console.log(name, width, scheme, "overflow", overflow);
      await page.close();
    }
    await context.close();
  }
}
await browser.close();
