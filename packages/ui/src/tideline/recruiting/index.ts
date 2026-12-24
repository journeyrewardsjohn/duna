/** The recruiting family: what a college may do, the season's calendar and the college search. */
export {
  CollegeMark,
  type CollegeMarkProps,
  collegeMarkPath,
} from "./college-mark";
export { CollegeSearch, collegeLine, collegePlace } from "./college-search";
export type { CollegeOption, CollegeSearchProps } from "./college-search";
export { ContactActions, type ContactActionsProps } from "./contact-actions";
export {
  actionWords,
  calendarDay,
  feetInches,
  parseLength,
  recruitingPeriods,
  seasonMonths,
  seasonParts,
  seasonPlace,
  type SeasonPart,
  type TimelineSeason,
} from "./recruiting-core";
export { FilmTile, type FilmTileProps } from "./film-tile";
export {
  RulesExplorer,
  type RulesAnswer,
  type RulesExplorerProps,
  type RulesQuestion,
} from "./rules-explorer";
export {
  type SeasonMilestone,
  SeasonTimeline,
  type SeasonTimelineProps,
} from "./season-timeline";
