/**
 * League seasons (docs/product/leagues.md). The router in ../../routers/
 * leagues.ts calls these; the demo seeder calls `seedDemoLeagueSeasons`, and
 * a stage control can call `replaySeasonTo`.
 */
export {
  createSeason,
  loadSeasonForContext,
  previewSchedule,
  replaySeasonTo,
  seasonDetail,
  transitionSeason,
  updateSeason,
  type TransitionResult,
} from "./lifecycle";
export { joinSeason, payRegistration } from "./registration";
export { enterLeagueResult, playerLeagueResult } from "./results";
export {
  addLeagueTeam,
  formLeagueTeamsFromSignups,
  promoteLeagueTeam,
  withdrawLeagueTeam,
} from "./teams";
export {
  decideLeagueSub,
  rainOutWeek,
  requestLeagueSub,
  rescheduleFixture,
  sendWeekReminder,
} from "./weeks";
export {
  listSeasons,
  myLeagueSeason,
  mySeasons,
  publicClubSeasons,
  publicSeason,
  seasonForLegacyEvent,
} from "./reads";
export {
  seedDemoLeagueSeasons,
  type LeagueSeedContext,
  type SeededLeagueSeasons,
} from "./demo-seed";
export type { LeagueContext } from "./shared";
