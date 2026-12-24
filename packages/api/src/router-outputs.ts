/*
 * Named outputs for the largest procedures. Written out, each of these shapes
 * was repeated inside the app router's declaration (and its caller's);
 * named, the declaration refers to the interface by name. The schema is the
 * same schema: only its type is annotated, so the resolver's return is still
 * checked against the schema's input type and clients see the same fields.
 */
/* eslint-disable @typescript-eslint/no-empty-object-type */
import type { z } from "zod";
import {
  clubProfileFieldsSchema,
  clubProfileMineSchema,
  clubProfilePublicListSchema,
  clubProfileSchema,
} from "./contracts/club-profiles";
import {
  recruitingAccountSchema,
  recruitingAdminSchema,
  recruitingClubBoardSchema,
  recruitingCollegeAccountsSchema,
  recruitingCollegeResultsSchema,
  recruitingContactSchema,
  recruitingDoneSchema,
  recruitingFilmPlaybackSchema,
  recruitingListsSchema,
  recruitingMineSchema,
  recruitingPlayerSchema,
  recruitingPublicPlayersSchema,
  recruitingRulesSchema,
  recruitingSearchResultsSchema,
  recruitingTournamentsSchema,
  recruitingVideosSchema,
} from "./contracts/recruiting";
import {
  adminOverviewSchema,
  adminVideoOverviewSchema,
  adminVisionOverviewSchema,
  catalogCheckoutResultSchema,
  courtAvailabilitySchema,
  courtCheckoutResultSchema,
  eventCheckoutResultSchema,
  eventDraftEditorSchema,
  eventSummarySchema,
  healthDashboardSchema,
  healthProfileSchema,
  liveVideoSessionSchema,
  matchJournalWorkspaceSchema,
  matchScoringStateSchema,
  matchSummarySchema,
  operatorDashboardSchema,
  operatorDivisionDetailSchema,
  operatorMemberProfileSchema,
  operatorMutationResultSchema,
  operatorPaymentWorkspaceSchema,
  operatorSessionDetailSchema,
  operatorWorkspaceSchema,
  organizationMoneyWorkspaceSchema,
  organizationSummarySchema,
  playerDashboardSchema,
  playerSettingsSchema,
  predictionDiscoverySchema,
  predictionMarketSchema,
  predictionWalletSchema,
  pricingSchema,
  publicCoachSchema,
  publicOrganizationStorefrontSchema,
  tournamentCompetitionSnapshotSchema,
  venueLayoutWorkspaceSchema,
  videoAnalysisReportSchema,
  videoPlaybackSchema,
  videoStudioSchema,
  videoSummarySchema,
  videoUploadSessionSchema,
  visionSessionSchema,
} from "./contracts";
import { addScoreDiscardResultSchema } from "./contracts/add-score";
import { brandStudioSchema } from "./contracts/brand";
import {
  checkInSearchSchema,
  checkInSettingsSchema,
} from "./contracts/check-in";
import { conciergeHandoffSchema } from "./contracts/concierge";
import { conditionsVenueDaySchema } from "./contracts/conditions";
import { facilityListingSchema } from "./contracts/facility";
import { feesQuoteSchema } from "./contracts/fees";
import { householdsHouseholdSchema } from "./contracts/households";
import { lessonBookingSchema } from "./contracts/lessons";
import {
  liveEventDaySchema,
  livePlayerEventDaySchema,
  liveSettingsSchema,
} from "./contracts/live";
import {
  liveCorrectionPreviewSchema,
  liveEndMatchPreviewSchema,
  liveScoringWriteSchema,
} from "./contracts/live-event";
import { liveOperatorStreamsSchema } from "./contracts/live-streams";
import { participationQuoteSchema } from "./contracts/participation";
import {
  payObligationDetailSchema,
  payObligationsPageSchema,
} from "./contracts/pay";
import { peopleNoteSchema } from "./contracts/people";
import { videoServiceSaveResultSchema } from "./contracts/platform-secrets";
import { reportsOverviewSchema } from "./contracts/reports";
import { searchResultsSchema, searchSessionSchema } from "./contracts/search";
import { streamHostChangeSchema } from "./contracts/stream-hosts";
import {
  teamPayRunSchema,
  teamPayRunsSchema,
  teamPayStaffCompensationSchema,
} from "./contracts/team-pay";
import {
  trainingDrillsDetailSchema,
  trainingDrillsListingSchema,
  trainingDrillsStoreSchema,
} from "./contracts/training-drills";
import {
  trainingProgramsComingSchema,
  trainingProgramsComingSessionSchema,
  trainingProgramsPracticePlanSchema,
  trainingProgramsProgramSchema,
  trainingProgramsSessionAnswersSchema,
  trainingProgramsSessionSchema,
  trainingProgramsSessionsSchema,
} from "./contracts/training-programs";
import { websiteWorkspaceChangeSchema } from "./contracts/website-workspace";
import {
  playerTrainingWorkspaceSchema,
  trainingDrillSchema,
  trainingWorkspaceSchema,
} from "./training-contracts";

export interface AdminOverviewOutput extends z.infer<
  typeof adminOverviewSchema
> {}
export const adminOverviewOutput: z.ZodType<
  AdminOverviewOutput,
  z.input<typeof adminOverviewSchema>
> = adminOverviewSchema;

export interface AdminVideoOverviewOutput extends z.infer<
  typeof adminVideoOverviewSchema
> {}
export const adminVideoOverviewOutput: z.ZodType<
  AdminVideoOverviewOutput,
  z.input<typeof adminVideoOverviewSchema>
> = adminVideoOverviewSchema;

export interface AdminVisionOverviewOutput extends z.infer<
  typeof adminVisionOverviewSchema
> {}
export const adminVisionOverviewOutput: z.ZodType<
  AdminVisionOverviewOutput,
  z.input<typeof adminVisionOverviewSchema>
> = adminVisionOverviewSchema;

export interface CatalogCheckoutResultOutput extends z.infer<
  typeof catalogCheckoutResultSchema
> {}
export const catalogCheckoutResultOutput: z.ZodType<
  CatalogCheckoutResultOutput,
  z.input<typeof catalogCheckoutResultSchema>
> = catalogCheckoutResultSchema;

export interface CourtAvailabilityOutput extends z.infer<
  typeof courtAvailabilitySchema
> {}
export const courtAvailabilityOutput: z.ZodType<
  CourtAvailabilityOutput,
  z.input<typeof courtAvailabilitySchema>
> = courtAvailabilitySchema;

export interface CourtCheckoutResultOutput extends z.infer<
  typeof courtCheckoutResultSchema
> {}
export const courtCheckoutResultOutput: z.ZodType<
  CourtCheckoutResultOutput,
  z.input<typeof courtCheckoutResultSchema>
> = courtCheckoutResultSchema;

export interface EventCheckoutResultOutput extends z.infer<
  typeof eventCheckoutResultSchema
> {}
export const eventCheckoutResultOutput: z.ZodType<
  EventCheckoutResultOutput,
  z.input<typeof eventCheckoutResultSchema>
> = eventCheckoutResultSchema;

export interface EventDraftEditorOutput extends z.infer<
  typeof eventDraftEditorSchema
> {}
export const eventDraftEditorOutput: z.ZodType<
  EventDraftEditorOutput,
  z.input<typeof eventDraftEditorSchema>
> = eventDraftEditorSchema;

export interface EventSummaryOutput extends z.infer<
  typeof eventSummarySchema
> {}
export const eventSummaryOutput: z.ZodType<
  EventSummaryOutput,
  z.input<typeof eventSummarySchema>
> = eventSummarySchema;

export interface HealthDashboardOutput extends z.infer<
  typeof healthDashboardSchema
> {}
export const healthDashboardOutput: z.ZodType<
  HealthDashboardOutput,
  z.input<typeof healthDashboardSchema>
> = healthDashboardSchema;

export interface HealthProfileOutput extends z.infer<
  typeof healthProfileSchema
> {}
export const healthProfileOutput: z.ZodType<
  HealthProfileOutput,
  z.input<typeof healthProfileSchema>
> = healthProfileSchema;

export interface LiveVideoSessionOutput extends z.infer<
  typeof liveVideoSessionSchema
> {}
export const liveVideoSessionOutput: z.ZodType<
  LiveVideoSessionOutput,
  z.input<typeof liveVideoSessionSchema>
> = liveVideoSessionSchema;

export interface MatchJournalWorkspaceOutput extends z.infer<
  typeof matchJournalWorkspaceSchema
> {}
export const matchJournalWorkspaceOutput: z.ZodType<
  MatchJournalWorkspaceOutput,
  z.input<typeof matchJournalWorkspaceSchema>
> = matchJournalWorkspaceSchema;

export interface MatchScoringStateOutput extends z.infer<
  typeof matchScoringStateSchema
> {}
export const matchScoringStateOutput: z.ZodType<
  MatchScoringStateOutput,
  z.input<typeof matchScoringStateSchema>
> = matchScoringStateSchema;

export interface MatchSummaryOutput extends z.infer<
  typeof matchSummarySchema
> {}
export const matchSummaryOutput: z.ZodType<
  MatchSummaryOutput,
  z.input<typeof matchSummarySchema>
> = matchSummarySchema;

export interface OperatorDashboardOutput extends z.infer<
  typeof operatorDashboardSchema
> {}
export const operatorDashboardOutput: z.ZodType<
  OperatorDashboardOutput,
  z.input<typeof operatorDashboardSchema>
> = operatorDashboardSchema;

export interface OperatorDivisionDetailOutput extends z.infer<
  typeof operatorDivisionDetailSchema
> {}
export const operatorDivisionDetailOutput: z.ZodType<
  OperatorDivisionDetailOutput,
  z.input<typeof operatorDivisionDetailSchema>
> = operatorDivisionDetailSchema;

export interface OperatorMemberProfileOutput extends z.infer<
  typeof operatorMemberProfileSchema
> {}
export const operatorMemberProfileOutput: z.ZodType<
  OperatorMemberProfileOutput,
  z.input<typeof operatorMemberProfileSchema>
> = operatorMemberProfileSchema;

export interface OperatorMutationResultOutput extends z.infer<
  typeof operatorMutationResultSchema
> {}
export const operatorMutationResultOutput: z.ZodType<
  OperatorMutationResultOutput,
  z.input<typeof operatorMutationResultSchema>
> = operatorMutationResultSchema;

export interface OperatorPaymentWorkspaceOutput extends z.infer<
  typeof operatorPaymentWorkspaceSchema
> {}
export const operatorPaymentWorkspaceOutput: z.ZodType<
  OperatorPaymentWorkspaceOutput,
  z.input<typeof operatorPaymentWorkspaceSchema>
> = operatorPaymentWorkspaceSchema;

export interface OperatorSessionDetailOutput extends z.infer<
  typeof operatorSessionDetailSchema
> {}
export const operatorSessionDetailOutput: z.ZodType<
  OperatorSessionDetailOutput,
  z.input<typeof operatorSessionDetailSchema>
> = operatorSessionDetailSchema;

export interface OperatorWorkspaceOutput extends z.infer<
  typeof operatorWorkspaceSchema
> {}
export const operatorWorkspaceOutput: z.ZodType<
  OperatorWorkspaceOutput,
  z.input<typeof operatorWorkspaceSchema>
> = operatorWorkspaceSchema;

export interface OrganizationMoneyWorkspaceOutput extends z.infer<
  typeof organizationMoneyWorkspaceSchema
> {}
export const organizationMoneyWorkspaceOutput: z.ZodType<
  OrganizationMoneyWorkspaceOutput,
  z.input<typeof organizationMoneyWorkspaceSchema>
> = organizationMoneyWorkspaceSchema;

export interface OrganizationSummaryOutput extends z.infer<
  typeof organizationSummarySchema
> {}
export const organizationSummaryOutput: z.ZodType<
  OrganizationSummaryOutput,
  z.input<typeof organizationSummarySchema>
> = organizationSummarySchema;

export interface PlayerDashboardOutput extends z.infer<
  typeof playerDashboardSchema
> {}
export const playerDashboardOutput: z.ZodType<
  PlayerDashboardOutput,
  z.input<typeof playerDashboardSchema>
> = playerDashboardSchema;

export interface PlayerSettingsOutput extends z.infer<
  typeof playerSettingsSchema
> {}
export const playerSettingsOutput: z.ZodType<
  PlayerSettingsOutput,
  z.input<typeof playerSettingsSchema>
> = playerSettingsSchema;

export interface PredictionDiscoveryOutput extends z.infer<
  typeof predictionDiscoverySchema
> {}
export const predictionDiscoveryOutput: z.ZodType<
  PredictionDiscoveryOutput,
  z.input<typeof predictionDiscoverySchema>
> = predictionDiscoverySchema;

export interface PredictionMarketOutput extends z.infer<
  typeof predictionMarketSchema
> {}
export const predictionMarketOutput: z.ZodType<
  PredictionMarketOutput,
  z.input<typeof predictionMarketSchema>
> = predictionMarketSchema;

export interface PredictionWalletOutput extends z.infer<
  typeof predictionWalletSchema
> {}
export const predictionWalletOutput: z.ZodType<
  PredictionWalletOutput,
  z.input<typeof predictionWalletSchema>
> = predictionWalletSchema;

export interface PricingOutput extends z.infer<typeof pricingSchema> {}
export const pricingOutput: z.ZodType<
  PricingOutput,
  z.input<typeof pricingSchema>
> = pricingSchema;

export interface PublicCoachOutput extends z.infer<typeof publicCoachSchema> {}
export const publicCoachOutput: z.ZodType<
  PublicCoachOutput,
  z.input<typeof publicCoachSchema>
> = publicCoachSchema;

export interface PublicOrganizationStorefrontOutput extends z.infer<
  typeof publicOrganizationStorefrontSchema
> {}
export const publicOrganizationStorefrontOutput: z.ZodType<
  PublicOrganizationStorefrontOutput,
  z.input<typeof publicOrganizationStorefrontSchema>
> = publicOrganizationStorefrontSchema;

export interface TournamentCompetitionSnapshotOutput extends z.infer<
  typeof tournamentCompetitionSnapshotSchema
> {}
export const tournamentCompetitionSnapshotOutput: z.ZodType<
  TournamentCompetitionSnapshotOutput,
  z.input<typeof tournamentCompetitionSnapshotSchema>
> = tournamentCompetitionSnapshotSchema;

export interface VenueLayoutWorkspaceOutput extends z.infer<
  typeof venueLayoutWorkspaceSchema
> {}
export const venueLayoutWorkspaceOutput: z.ZodType<
  VenueLayoutWorkspaceOutput,
  z.input<typeof venueLayoutWorkspaceSchema>
> = venueLayoutWorkspaceSchema;

export interface VideoAnalysisReportOutput extends z.infer<
  typeof videoAnalysisReportSchema
> {}
export const videoAnalysisReportOutput: z.ZodType<
  VideoAnalysisReportOutput,
  z.input<typeof videoAnalysisReportSchema>
> = videoAnalysisReportSchema;

export interface VideoPlaybackOutput extends z.infer<
  typeof videoPlaybackSchema
> {}
export const videoPlaybackOutput: z.ZodType<
  VideoPlaybackOutput,
  z.input<typeof videoPlaybackSchema>
> = videoPlaybackSchema;

export interface VideoStudioOutput extends z.infer<typeof videoStudioSchema> {}
export const videoStudioOutput: z.ZodType<
  VideoStudioOutput,
  z.input<typeof videoStudioSchema>
> = videoStudioSchema;

export interface VideoSummaryOutput extends z.infer<
  typeof videoSummarySchema
> {}
export const videoSummaryOutput: z.ZodType<
  VideoSummaryOutput,
  z.input<typeof videoSummarySchema>
> = videoSummarySchema;

export interface VideoUploadSessionOutput extends z.infer<
  typeof videoUploadSessionSchema
> {}
export const videoUploadSessionOutput: z.ZodType<
  VideoUploadSessionOutput,
  z.input<typeof videoUploadSessionSchema>
> = videoUploadSessionSchema;

export interface VisionSessionOutput extends z.infer<
  typeof visionSessionSchema
> {}
export const visionSessionOutput: z.ZodType<
  VisionSessionOutput,
  z.input<typeof visionSessionSchema>
> = visionSessionSchema;

export interface AddScoreDiscardResultOutput extends z.infer<
  typeof addScoreDiscardResultSchema
> {}
export const addScoreDiscardResultOutput: z.ZodType<
  AddScoreDiscardResultOutput,
  z.input<typeof addScoreDiscardResultSchema>
> = addScoreDiscardResultSchema;

export interface BrandStudioOutput extends z.infer<typeof brandStudioSchema> {}
export const brandStudioOutput: z.ZodType<
  BrandStudioOutput,
  z.input<typeof brandStudioSchema>
> = brandStudioSchema;

export interface CheckInSearchOutput extends z.infer<
  typeof checkInSearchSchema
> {}
export const checkInSearchOutput: z.ZodType<
  CheckInSearchOutput,
  z.input<typeof checkInSearchSchema>
> = checkInSearchSchema;

export interface CheckInSettingsOutput extends z.infer<
  typeof checkInSettingsSchema
> {}
export const checkInSettingsOutput: z.ZodType<
  CheckInSettingsOutput,
  z.input<typeof checkInSettingsSchema>
> = checkInSettingsSchema;

export interface ConciergeHandoffOutput extends z.infer<
  typeof conciergeHandoffSchema
> {}
export const conciergeHandoffOutput: z.ZodType<
  ConciergeHandoffOutput,
  z.input<typeof conciergeHandoffSchema>
> = conciergeHandoffSchema;

export interface ConditionsVenueDayOutput extends z.infer<
  typeof conditionsVenueDaySchema
> {}
export const conditionsVenueDayOutput: z.ZodType<
  ConditionsVenueDayOutput,
  z.input<typeof conditionsVenueDaySchema>
> = conditionsVenueDaySchema;

export interface FacilityListingOutput extends z.infer<
  typeof facilityListingSchema
> {}
export const facilityListingOutput: z.ZodType<
  FacilityListingOutput,
  z.input<typeof facilityListingSchema>
> = facilityListingSchema;

export interface FeesQuoteOutput extends z.infer<typeof feesQuoteSchema> {}
export const feesQuoteOutput: z.ZodType<
  FeesQuoteOutput,
  z.input<typeof feesQuoteSchema>
> = feesQuoteSchema;

export interface HouseholdsHouseholdOutput extends z.infer<
  typeof householdsHouseholdSchema
> {}
export const householdsHouseholdOutput: z.ZodType<
  HouseholdsHouseholdOutput,
  z.input<typeof householdsHouseholdSchema>
> = householdsHouseholdSchema;

export interface LessonBookingOutput extends z.infer<
  typeof lessonBookingSchema
> {}
export const lessonBookingOutput: z.ZodType<
  LessonBookingOutput,
  z.input<typeof lessonBookingSchema>
> = lessonBookingSchema;

export interface LiveEventDayOutput extends z.infer<
  typeof liveEventDaySchema
> {}
export const liveEventDayOutput: z.ZodType<
  LiveEventDayOutput,
  z.input<typeof liveEventDaySchema>
> = liveEventDaySchema;

export interface LivePlayerEventDayOutput extends z.infer<
  typeof livePlayerEventDaySchema
> {}
export const livePlayerEventDayOutput: z.ZodType<
  LivePlayerEventDayOutput,
  z.input<typeof livePlayerEventDaySchema>
> = livePlayerEventDaySchema;

export interface LiveSettingsOutput extends z.infer<
  typeof liveSettingsSchema
> {}
export const liveSettingsOutput: z.ZodType<
  LiveSettingsOutput,
  z.input<typeof liveSettingsSchema>
> = liveSettingsSchema;

export interface LiveCorrectionPreviewOutput extends z.infer<
  typeof liveCorrectionPreviewSchema
> {}
export const liveCorrectionPreviewOutput: z.ZodType<
  LiveCorrectionPreviewOutput,
  z.input<typeof liveCorrectionPreviewSchema>
> = liveCorrectionPreviewSchema;

export interface LiveEndMatchPreviewOutput extends z.infer<
  typeof liveEndMatchPreviewSchema
> {}
export const liveEndMatchPreviewOutput: z.ZodType<
  LiveEndMatchPreviewOutput,
  z.input<typeof liveEndMatchPreviewSchema>
> = liveEndMatchPreviewSchema;

export interface LiveScoringWriteOutput extends z.infer<
  typeof liveScoringWriteSchema
> {}
export const liveScoringWriteOutput: z.ZodType<
  LiveScoringWriteOutput,
  z.input<typeof liveScoringWriteSchema>
> = liveScoringWriteSchema;

export interface LiveOperatorStreamsOutput extends z.infer<
  typeof liveOperatorStreamsSchema
> {}
export const liveOperatorStreamsOutput: z.ZodType<
  LiveOperatorStreamsOutput,
  z.input<typeof liveOperatorStreamsSchema>
> = liveOperatorStreamsSchema;

export interface ParticipationQuoteOutput extends z.infer<
  typeof participationQuoteSchema
> {}
export const participationQuoteOutput: z.ZodType<
  ParticipationQuoteOutput,
  z.input<typeof participationQuoteSchema>
> = participationQuoteSchema;

export interface PayObligationDetailOutput extends z.infer<
  typeof payObligationDetailSchema
> {}
export const payObligationDetailOutput: z.ZodType<
  PayObligationDetailOutput,
  z.input<typeof payObligationDetailSchema>
> = payObligationDetailSchema;

export interface PayObligationsPageOutput extends z.infer<
  typeof payObligationsPageSchema
> {}
export const payObligationsPageOutput: z.ZodType<
  PayObligationsPageOutput,
  z.input<typeof payObligationsPageSchema>
> = payObligationsPageSchema;

export interface PeopleNoteOutput extends z.infer<typeof peopleNoteSchema> {}
export const peopleNoteOutput: z.ZodType<
  PeopleNoteOutput,
  z.input<typeof peopleNoteSchema>
> = peopleNoteSchema;

export interface VideoServiceSaveResultOutput extends z.infer<
  typeof videoServiceSaveResultSchema
> {}
export const videoServiceSaveResultOutput: z.ZodType<
  VideoServiceSaveResultOutput,
  z.input<typeof videoServiceSaveResultSchema>
> = videoServiceSaveResultSchema;

export interface ReportsOverviewOutput extends z.infer<
  typeof reportsOverviewSchema
> {}
export const reportsOverviewOutput: z.ZodType<
  ReportsOverviewOutput,
  z.input<typeof reportsOverviewSchema>
> = reportsOverviewSchema;

export interface SearchResultsOutput extends z.infer<
  typeof searchResultsSchema
> {}
export const searchResultsOutput: z.ZodType<
  SearchResultsOutput,
  z.input<typeof searchResultsSchema>
> = searchResultsSchema;

export interface SearchSessionOutput extends z.infer<
  typeof searchSessionSchema
> {}
export const searchSessionOutput: z.ZodType<
  SearchSessionOutput,
  z.input<typeof searchSessionSchema>
> = searchSessionSchema;

export interface StreamHostChangeOutput extends z.infer<
  typeof streamHostChangeSchema
> {}
export const streamHostChangeOutput: z.ZodType<
  StreamHostChangeOutput,
  z.input<typeof streamHostChangeSchema>
> = streamHostChangeSchema;

export interface TeamPayRunOutput extends z.infer<typeof teamPayRunSchema> {}
export const teamPayRunOutput: z.ZodType<
  TeamPayRunOutput,
  z.input<typeof teamPayRunSchema>
> = teamPayRunSchema;

export interface TeamPayRunsOutput extends z.infer<typeof teamPayRunsSchema> {}
export const teamPayRunsOutput: z.ZodType<
  TeamPayRunsOutput,
  z.input<typeof teamPayRunsSchema>
> = teamPayRunsSchema;

export interface TeamPayStaffCompensationOutput extends z.infer<
  typeof teamPayStaffCompensationSchema
> {}
export const teamPayStaffCompensationOutput: z.ZodType<
  TeamPayStaffCompensationOutput,
  z.input<typeof teamPayStaffCompensationSchema>
> = teamPayStaffCompensationSchema;

export interface TrainingDrillsDetailOutput extends z.infer<
  typeof trainingDrillsDetailSchema
> {}
export const trainingDrillsDetailOutput: z.ZodType<
  TrainingDrillsDetailOutput,
  z.input<typeof trainingDrillsDetailSchema>
> = trainingDrillsDetailSchema;

export interface TrainingDrillsListingOutput extends z.infer<
  typeof trainingDrillsListingSchema
> {}
export const trainingDrillsListingOutput: z.ZodType<
  TrainingDrillsListingOutput,
  z.input<typeof trainingDrillsListingSchema>
> = trainingDrillsListingSchema;

export interface TrainingDrillsStoreOutput extends z.infer<
  typeof trainingDrillsStoreSchema
> {}
export const trainingDrillsStoreOutput: z.ZodType<
  TrainingDrillsStoreOutput,
  z.input<typeof trainingDrillsStoreSchema>
> = trainingDrillsStoreSchema;

export interface TrainingProgramsPracticePlanOutput extends z.infer<
  typeof trainingProgramsPracticePlanSchema
> {}
export const trainingProgramsPracticePlanOutput: z.ZodType<
  TrainingProgramsPracticePlanOutput,
  z.input<typeof trainingProgramsPracticePlanSchema>
> = trainingProgramsPracticePlanSchema;

export interface TrainingProgramsProgramOutput extends z.infer<
  typeof trainingProgramsProgramSchema
> {}
export const trainingProgramsProgramOutput: z.ZodType<
  TrainingProgramsProgramOutput,
  z.input<typeof trainingProgramsProgramSchema>
> = trainingProgramsProgramSchema;

export interface TrainingProgramsSessionOutput extends z.infer<
  typeof trainingProgramsSessionSchema
> {}
export const trainingProgramsSessionOutput: z.ZodType<
  TrainingProgramsSessionOutput,
  z.input<typeof trainingProgramsSessionSchema>
> = trainingProgramsSessionSchema;

export interface TrainingProgramsComingSessionOutput extends z.infer<
  typeof trainingProgramsComingSessionSchema
> {}
export const trainingProgramsComingSessionOutput: z.ZodType<
  TrainingProgramsComingSessionOutput,
  z.input<typeof trainingProgramsComingSessionSchema>
> = trainingProgramsComingSessionSchema;

export interface TrainingProgramsComingOutput extends z.infer<
  typeof trainingProgramsComingSchema
> {}
export const trainingProgramsComingOutput: z.ZodType<
  TrainingProgramsComingOutput,
  z.input<typeof trainingProgramsComingSchema>
> = trainingProgramsComingSchema;

export interface TrainingProgramsSessionAnswersOutput extends z.infer<
  typeof trainingProgramsSessionAnswersSchema
> {}
export const trainingProgramsSessionAnswersOutput: z.ZodType<
  TrainingProgramsSessionAnswersOutput,
  z.input<typeof trainingProgramsSessionAnswersSchema>
> = trainingProgramsSessionAnswersSchema;

export interface TrainingProgramsSessionsOutput extends z.infer<
  typeof trainingProgramsSessionsSchema
> {}
export const trainingProgramsSessionsOutput: z.ZodType<
  TrainingProgramsSessionsOutput,
  z.input<typeof trainingProgramsSessionsSchema>
> = trainingProgramsSessionsSchema;

export interface WebsiteWorkspaceChangeOutput extends z.infer<
  typeof websiteWorkspaceChangeSchema
> {}
export const websiteWorkspaceChangeOutput: z.ZodType<
  WebsiteWorkspaceChangeOutput,
  z.input<typeof websiteWorkspaceChangeSchema>
> = websiteWorkspaceChangeSchema;

export interface PlayerTrainingWorkspaceOutput extends z.infer<
  typeof playerTrainingWorkspaceSchema
> {}
export const playerTrainingWorkspaceOutput: z.ZodType<
  PlayerTrainingWorkspaceOutput,
  z.input<typeof playerTrainingWorkspaceSchema>
> = playerTrainingWorkspaceSchema;

export interface TrainingDrillOutput extends z.infer<
  typeof trainingDrillSchema
> {}
export const trainingDrillOutput: z.ZodType<
  TrainingDrillOutput,
  z.input<typeof trainingDrillSchema>
> = trainingDrillSchema;

export interface TrainingWorkspaceOutput extends z.infer<
  typeof trainingWorkspaceSchema
> {}
export const trainingWorkspaceOutput: z.ZodType<
  TrainingWorkspaceOutput,
  z.input<typeof trainingWorkspaceSchema>
> = trainingWorkspaceSchema;

export interface ClubProfileFieldsOutput extends z.infer<
  typeof clubProfileFieldsSchema
> {}
export const clubProfileFieldsOutput: z.ZodType<
  ClubProfileFieldsOutput,
  z.input<typeof clubProfileFieldsSchema>
> = clubProfileFieldsSchema;

export type ClubProfileMineOutput = z.infer<typeof clubProfileMineSchema>;
export const clubProfileMineOutput: z.ZodType<
  ClubProfileMineOutput,
  z.input<typeof clubProfileMineSchema>
> = clubProfileMineSchema;

export interface ClubProfilePublicListOutput extends z.infer<
  typeof clubProfilePublicListSchema
> {}
export const clubProfilePublicListOutput: z.ZodType<
  ClubProfilePublicListOutput,
  z.input<typeof clubProfilePublicListSchema>
> = clubProfilePublicListSchema;

export interface ClubProfileOutput extends z.infer<typeof clubProfileSchema> {}
export const clubProfileOutput: z.ZodType<
  ClubProfileOutput,
  z.input<typeof clubProfileSchema>
> = clubProfileSchema;

export interface RecruitingAccountOutput extends z.infer<
  typeof recruitingAccountSchema
> {}
export const recruitingAccountOutput: z.ZodType<
  RecruitingAccountOutput,
  z.input<typeof recruitingAccountSchema>
> = recruitingAccountSchema;

export interface RecruitingAdminOutput extends z.infer<
  typeof recruitingAdminSchema
> {}
export const recruitingAdminOutput: z.ZodType<
  RecruitingAdminOutput,
  z.input<typeof recruitingAdminSchema>
> = recruitingAdminSchema;

export interface RecruitingClubBoardOutput extends z.infer<
  typeof recruitingClubBoardSchema
> {}
export const recruitingClubBoardOutput: z.ZodType<
  RecruitingClubBoardOutput,
  z.input<typeof recruitingClubBoardSchema>
> = recruitingClubBoardSchema;

export interface RecruitingCollegeAccountsOutput extends z.infer<
  typeof recruitingCollegeAccountsSchema
> {}
export const recruitingCollegeAccountsOutput: z.ZodType<
  RecruitingCollegeAccountsOutput,
  z.input<typeof recruitingCollegeAccountsSchema>
> = recruitingCollegeAccountsSchema;

export interface RecruitingCollegeResultsOutput extends z.infer<
  typeof recruitingCollegeResultsSchema
> {}
export const recruitingCollegeResultsOutput: z.ZodType<
  RecruitingCollegeResultsOutput,
  z.input<typeof recruitingCollegeResultsSchema>
> = recruitingCollegeResultsSchema;

export interface RecruitingContactOutput extends z.infer<
  typeof recruitingContactSchema
> {}
export const recruitingContactOutput: z.ZodType<
  RecruitingContactOutput,
  z.input<typeof recruitingContactSchema>
> = recruitingContactSchema;

export interface RecruitingDoneOutput extends z.infer<
  typeof recruitingDoneSchema
> {}
export const recruitingDoneOutput: z.ZodType<
  RecruitingDoneOutput,
  z.input<typeof recruitingDoneSchema>
> = recruitingDoneSchema;

export interface RecruitingListsOutput extends z.infer<
  typeof recruitingListsSchema
> {}
export const recruitingListsOutput: z.ZodType<
  RecruitingListsOutput,
  z.input<typeof recruitingListsSchema>
> = recruitingListsSchema;

export interface RecruitingMineOutput extends z.infer<
  typeof recruitingMineSchema
> {}
export const recruitingMineOutput: z.ZodType<
  RecruitingMineOutput,
  z.input<typeof recruitingMineSchema>
> = recruitingMineSchema;

export interface RecruitingPlayerOutput extends z.infer<
  typeof recruitingPlayerSchema
> {}
export const recruitingPlayerOutput: z.ZodType<
  RecruitingPlayerOutput,
  z.input<typeof recruitingPlayerSchema>
> = recruitingPlayerSchema;

export interface RecruitingPublicPlayersOutput extends z.infer<
  typeof recruitingPublicPlayersSchema
> {}
export const recruitingPublicPlayersOutput: z.ZodType<
  RecruitingPublicPlayersOutput,
  z.input<typeof recruitingPublicPlayersSchema>
> = recruitingPublicPlayersSchema;

export interface RecruitingRulesOutput extends z.infer<
  typeof recruitingRulesSchema
> {}
export const recruitingRulesOutput: z.ZodType<
  RecruitingRulesOutput,
  z.input<typeof recruitingRulesSchema>
> = recruitingRulesSchema;

export interface RecruitingSearchResultsOutput extends z.infer<
  typeof recruitingSearchResultsSchema
> {}
export const recruitingSearchResultsOutput: z.ZodType<
  RecruitingSearchResultsOutput,
  z.input<typeof recruitingSearchResultsSchema>
> = recruitingSearchResultsSchema;

export interface RecruitingTournamentsOutput extends z.infer<
  typeof recruitingTournamentsSchema
> {}
export const recruitingTournamentsOutput: z.ZodType<
  RecruitingTournamentsOutput,
  z.input<typeof recruitingTournamentsSchema>
> = recruitingTournamentsSchema;

type RecruitingFilmPlaybackOutput = z.output<
  typeof recruitingFilmPlaybackSchema
>;
export const recruitingFilmPlaybackOutput: z.ZodType<
  RecruitingFilmPlaybackOutput,
  z.input<typeof recruitingFilmPlaybackSchema>
> = recruitingFilmPlaybackSchema;

type RecruitingVideosOutput = z.output<typeof recruitingVideosSchema>;
export const recruitingVideosOutput: z.ZodType<
  RecruitingVideosOutput,
  z.input<typeof recruitingVideosSchema>
> = recruitingVideosSchema;
