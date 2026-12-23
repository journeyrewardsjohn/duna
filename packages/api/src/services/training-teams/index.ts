/**
 * Tryouts and teams (TEAMS-A) service. See docs/plan/tryouts-teams.md.
 */
export * from "./tryouts-service";
export {
  buildDraft,
  createTeam,
  deleteTeam,
  getDraft,
  listChanges,
  movePlayer,
  placePlayer,
  recolourTeam,
  removeCoach,
  renameTeam,
  setCoach,
  setInvitation,
  setStepDownTeam,
  setTeamLimit,
  unplacePlayer,
  type Draft,
  type DraftWrite,
} from "./draft-service";
export {
  publishCheck,
  publishNow,
  runScheduledTeamPublishes,
  schedulePublish,
  unschedulePublish,
  type ScheduledPublishSummary,
} from "./publish-service";
export { deliverTeamNotices, RESULTS_TITLE, teamNoticeCopy } from "./notices";
export * from "./player-service";
export {
  acceptInvitation,
  declineInvitation,
  readStepDown,
} from "./invitation-service";
export { registerForTryout } from "./registration-service";
export type { TrainingContext } from "./shared";
