/**
 * Demo leagues, kept in this one module on purpose: Duna has no season model
 * yet (a league is an event of kind `league` with a weekly schedule, its
 * divisions play in pools and the standings are computed from the pool
 * matches). When the owner decides how real seasons work, replace this file.
 *
 * - Tuesday Night Coed League: in its third week. Eight teams in two pools,
 *   a round a week, the first two rounds played, so the standings are real.
 * - Thursday Winter League: registration open, the first teams in.
 */
import type { DemoSeedContext } from "./context";
import { count } from "./context";
import {
  closeAndDraw,
  createTournament,
  days,
  divisionMatches,
  enter,
  goLive,
  minutes,
  publish,
  recordResult,
  SCORES,
} from "./tournaments";

const WEEK_MINUTES = 7 * 1_440;

export async function seedLeagues(context: DemoSeedContext): Promise<void> {
  const { clock } = context;
  // The season's first Tuesday, 15 days ago at the latest.
  const today = new Date(`${clock.today}T12:00:00Z`).getUTCDay();
  const sinceTuesday = (today - 2 + 7) % 7;
  const firstNight = clock.day(-(sinceTuesday + 14), 18);
  {
    const created = days(firstNight.at, -21);
    const ids = await createTournament(
      context,
      {
        title: "Tuesday Night Coed League",
        summary: "Coed doubles league, Tuesdays 6–9 pm. Week 3 of 6.",
        start: firstNight,
        hours: 3,
        division: "Coed league",
        gender: "coed",
        maximumTeams: 8,
        priceMinor: 12_000,
        teams: [],
        recurrence: { day: "tuesday", startsAt: "18:00", endsAt: "21:00" },
        poolSize: 4,
      },
      created,
    );
    await publish(context, ids.sessionId, minutes(created, 30));
    await enter(
      context,
      ids.divisionId,
      [
        ["sam", "camila"],
        ["kai", "grace"],
        ["luca", "hana"],
        ["theo", "sofia-g"],
        ["nate", "ivy"],
        ["diego", "mei"],
        ["owen", "tessa"],
        ["andre", "noor"],
      ],
      days(created, 2),
    );
    await closeAndDraw(context, ids, days(firstNight.at, -2), {
      poolCount: 2,
      roundMinutes: WEEK_MINUTES,
    });
    await goLive(context, ids.sessionId, minutes(firstNight.at, -30));
    // Rounds one and two (two weeks of play) are in.
    const rows = await divisionMatches(ids.divisionId);
    const played = rows.filter((row) => row.seated).slice(0, 8);
    for (const [index, row] of played.entries()) {
      const week = index < 4 ? 0 : 1;
      await recordResult(
        context,
        row.id,
        SCORES[index % SCORES.length]!,
        minutes(firstNight.at, week * WEEK_MINUTES + 60 + (index % 4) * 30),
      );
    }
    count(context, "leagues");
  }
  {
    const created = clock.day(-6, 10).at;
    const ids = await createTournament(
      context,
      {
        title: "Thursday Winter League",
        summary: "Men's and women's doubles, Thursdays 6–9 pm. Starts soon.",
        start: clock.day(14 + ((4 - today + 7) % 7), 18),
        hours: 3,
        division: "Open league",
        gender: "open",
        maximumTeams: 10,
        priceMinor: 12_000,
        teams: [],
        recurrence: { day: "thursday", startsAt: "18:00", endsAt: "21:00" },
        poolSize: 5,
      },
      created,
    );
    await publish(context, ids.sessionId, minutes(created, 30));
    await enter(
      context,
      ids.divisionId,
      [
        ["sam", "jordan"],
        ["felix", "ben"],
        ["ruth", "tessa"],
      ],
      days(created, 1),
    );
    count(context, "leagues");
  }
}
