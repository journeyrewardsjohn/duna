/**
 * Service seam: club player profiles, called from
 * ../../routers/club-profiles.ts. See docs/product/club-profiles.md.
 */
export {
  listFields,
  orderFields,
  retireField,
  saveField,
} from "./fields-service";
export {
  answerSharing,
  fillMine,
  myProfile,
  myProfiles,
  publicProfiles,
  stopSharing,
} from "./player-service";
export {
  askToShare,
  saveProfile,
  setLeft,
  staffProfile,
} from "./staff-service";
