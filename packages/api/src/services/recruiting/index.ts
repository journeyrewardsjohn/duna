/**
 * Service seam: recruiting, called from ../../routers/recruiting.ts. See
 * docs/product/recruiting.md.
 */
export {
  adminOverview,
  checkRulesNow,
  confirmProgram,
  reviewRules,
} from "./admin-service";
export { hasResearchCredential } from "./ai";
export { checkAffiliation, checkStaleAffiliations } from "./affiliation-check";
export { clubBoard, saveClubContact } from "./club-service";
export {
  account,
  answerJoin,
  askToJoin,
  collegeAccountsOf,
  reviewAccount,
  saveAccount,
  startCollege,
} from "./college-service";
export { loadCollege, loadColleges, searchColleges } from "./colleges";
export {
  mine,
  type PlayerContext,
  saveColleges,
  saveProfile,
  saveSharing,
  setStatus,
  videos,
} from "./player-service";
export { publicPlayers } from "./public-service";
export { rulesView } from "./rulebooks";
export { runRecruitingRuleChecks } from "./rules-check";
export {
  contact,
  deleteList,
  favorite,
  player,
  playFilm,
  saveList,
  search,
  setListPlayer,
  tournaments,
} from "./search-service";
export { findAccount, type RecruitingContext } from "./shared";
