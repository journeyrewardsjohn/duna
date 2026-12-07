/** Demo clubs (PR 2): each HQ user's own resettable sample club. */
export { DEMO_SEED_JOB, openDemoClub, resetDemoClub } from "./jobs";
export {
  type DemoPersonaKey,
  demoPersonaKeys,
  demoPersonaLabels,
} from "./roster";
export {
  DEMO_CLUB_NAME,
  DEMO_IDLE_DAYS,
  type DemoClubState,
  type DemoClubSummary,
  type DemoClubPersona,
  demoClubStatus,
  deleteDemoClub,
  listDemoPersonas,
  reapExpiredDemoClubs,
} from "./workspace";
