import {
  adminOverviewOutput,
  adminVideoOverviewOutput,
  adminVisionOverviewOutput,
  catalogCheckoutResultOutput,
  courtAvailabilityOutput,
  courtCheckoutResultOutput,
  eventCheckoutResultOutput,
  eventDraftEditorOutput,
  eventSummaryOutput,
  healthDashboardOutput,
  healthProfileOutput,
  liveVideoSessionOutput,
  matchJournalWorkspaceOutput,
  matchScoringStateOutput,
  matchSummaryOutput,
  operatorDashboardOutput,
  operatorDivisionDetailOutput,
  operatorMemberProfileOutput,
  operatorMutationResultOutput,
  operatorPaymentWorkspaceOutput,
  operatorSessionDetailOutput,
  operatorWorkspaceOutput,
  organizationMoneyWorkspaceOutput,
  organizationSummaryOutput,
  playerDashboardOutput,
  playerSettingsOutput,
  playerTrainingWorkspaceOutput,
  predictionDiscoveryOutput,
  predictionMarketOutput,
  predictionWalletOutput,
  pricingOutput,
  publicCoachOutput,
  publicOrganizationStorefrontOutput,
  tournamentCompetitionSnapshotOutput,
  trainingDrillOutput,
  trainingWorkspaceOutput,
  venueLayoutWorkspaceOutput,
  videoAnalysisReportOutput,
  videoPlaybackOutput,
  videoStudioOutput,
  videoSummaryOutput,
  videoUploadSessionOutput,
  visionSessionOutput,
} from "./router-outputs";
import { participationDemo } from "@duna/core/demo/participation";
import { redactMoney, redactMoneyMetrics } from "./money-visibility";
import {
  TRPCError,
  type TRPCBuiltRouter,
  type TRPCDecorateCreateRouterOptions,
  type TRPCRouterCaller,
} from "@trpc/server";
import { attendeeInputSchema } from "./services/attendees";
import { demoOrganizationStorefront } from "@duna/core/demo/storefront";
import { demoTournamentCompetition } from "@duna/core/demo/tournament";
import {
  COURT_SURFACE_IDS,
  attendeeNamePolicies,
  ticketSalesWindowProblem,
  withEventLifecycle,
  type EventSummary,
} from "@duna/core";
import { priceConsumerOrder } from "@duna/pricing";
import { scheduleTournament, solveAvailableSlots } from "@duna/scheduling";
import {
  createUndoEvent,
  foldScore,
  generateDoubleElimination,
  generatePoolPlay,
  generateRoundRobin,
  generateSingleElimination,
  standardBeachFormat,
  type ScoreEvent,
  type SeededTeam,
} from "@duna/league-engine";
import { z } from "zod";
import {
  courtScheduleChangesSchema,
  courtScheduleWindowSchema,
} from "./court-schedule-changes";
import {
  adultProcedure,
  adminProcedure,
  createCallerFactory,
  organizationProcedure,
  protectedProcedure,
  publicProcedure,
  rateLimitMiddleware,
  requireScope,
  router,
  superAdminProcedure,
} from "./auth";
import type { ApiContext } from "./context";
import {
  trainingTeamsDemoIds,
  trainingTeamsDemoWaiver,
} from "@duna/core/demo/training-teams";
import { usesDemoData } from "./services/data-source";
import {
  demoCourtAvailability,
  demoCourtBookingInventory,
  demoCourtBookingInvite,
  demoCourtCheckoutQuote,
  demoCourtCheckoutStatus,
  demoStartCourtCheckout,
  demoStartParticipantShareCheckout,
} from "@duna/core/demo/court-booking";
import { messagingRouter } from "./messaging-router";
import { demoRouter } from "./routers/demo";
import { flagsPublicRouter } from "./routers/flags";
import { readinessAdminRouter } from "./routers/readiness";
import { videoServiceAdminRouter } from "./routers/platform-secrets";
import { adminMatchesRouter } from "./routers/admin-matches";
import {
  profileClaimIdentityAdminRouter,
  profileClaimIdentityPlayerRouter,
} from "./routers/profile-claim-identity";
import { streamHostsAdminRouter } from "./routers/stream-hosts";
import { premiumIapPlayerRouter } from "./routers/premium-iap";
import {
  closePartnerPost,
  decidePartnerRequest,
  joinPartnerPost,
  listPartnerRequests,
  partnerJuniors,
  postForPartner,
  requestPartnerPost,
  searchPartnerPosts,
  withdrawPartnerRequest,
} from "./services/partner-board";
import { loadAppleEntitlementSafely } from "./services/premium-iap";
import { appleSubscriptionCanStillBill } from "./services/premium-iap/double-billing";
import { setupOperatorRouter } from "./routers/setup";
import { brandOperatorRouter, brandPlayerRouter } from "./routers/brand";
import { assertBrandEditor } from "./services/brand/shared";
import { payOperatorRouter } from "./routers/pay";
import { teamAvailabilityOperatorRouter } from "./routers/team-availability";
import { scheduleOperatorRouter } from "./routers/schedule";
import { assertMayRecordSessionAttendance } from "./services/schedule";
import { teamPayOperatorRouter } from "./routers/team-pay";
import { peopleOperatorRouter } from "./routers/people";
import { teamBoardRouter } from "./routers/team-board";
import { guestCoachesRouter } from "./routers/guest-coaches";
import { reportsOperatorRouter } from "./routers/reports";
import { marketingOperatorRouter } from "./routers/marketing";
import { teamPayoutsOperatorRouter } from "./routers/team-payouts";
import {
  trainingProgramsOperatorRouter,
  trainingProgramsPlayerRouter,
} from "./routers/training-programs";
import {
  trainingDrillsOperatorRouter,
  trainingDrillsPlayerRouter,
  trainingDrillsPublicRouter,
} from "./routers/training-drills";
import { trainingSceneAiOperatorRouter } from "./routers/training-scene-ai";
import {
  conciergeOperatorRouter,
  conciergePlayerRouter,
} from "./routers/concierge";
import {
  websiteWorkspaceAdminRouter,
  websiteWorkspaceOperatorRouter,
} from "./routers/website-workspace";
import {
  facilityOperatorRouter,
  facilityPlayerRouter,
  facilityPublicRouter,
} from "./routers/facility";
import { searchPlayerRouter, searchPublicRouter } from "./routers/search";
import {
  addScoreAdminRouter,
  addScorePlayerRouter,
  addScorePublicRouter,
} from "./routers/add-score";
import { checkInOperatorRouter, checkInPlayerRouter } from "./routers/check-in";
import { arrivalOperatorRouter, arrivalPlayerRouter } from "./routers/arrival";
import {
  trainingTeamsOperatorRouter,
  trainingTeamsPlayerRouter,
} from "./routers/training-teams";
import {
  leaguesOperatorRouter,
  leaguesPlayerRouter,
  leaguesPublicRouter,
} from "./routers/leagues";
import {
  sharedBookingTrpcError,
  sharedBookingsOperatorRouter,
  whoStillOwesProcedure,
  sharedBookingsPlayerRouter,
} from "./routers/shared-bookings";
import { SharedBookingError } from "./services/shared-bookings/errors";
import {
  momentsOperatorRouter,
  momentsPlayerRouter,
  momentsPublicRouter,
} from "./routers/moments";
import { invitesPlayerRouter } from "./routers/invites";
import {
  connectOperatorRouter,
  connectPlayerRouter,
  siteProfileProcedure,
} from "./routers/connect";
import { lessonsPlayerRouter } from "./routers/lessons";
import {
  liveOperatorRouter,
  livePlayerRouter,
  livePublicRouter,
} from "./routers/live";
import { healthPlayerRouter } from "./routers/health";
import {
  clubEntriesOperatorRouter,
  clubEntriesPlayerRouter,
  clubEntriesPublicRouter,
} from "./routers/club-entries";
import {
  clubProfilesOperatorRouter,
  clubProfilesPlayerRouter,
  clubProfilesPublicRouter,
} from "./routers/club-profiles";
import { clubTeamsOperatorRouter } from "./routers/club-teams";
import {
  recruitingAdminRouter,
  recruitingOperatorRouter,
  recruitingPlayerRouter,
  recruitingPublicRouter,
} from "./routers/recruiting";
import {
  conditionsOperatorRouter,
  conditionsPublicRouter,
} from "./routers/conditions";
import { feesOperatorRouter, feesPlayerRouter } from "./routers/fees";
import { householdsPlayerRouter } from "./routers/households";
import {
  ratingOnboardingPlayerRouter,
  ratingOnboardingPublicRouter,
} from "./routers/rating-onboarding";
import { demoViewAsRouter } from "./routers/demo-view-as";
import {
  legalOperatorRouter,
  legalPlayerRouter,
  legalPublicRouter,
} from "./routers/legal";
import {
  participationOperatorRouter,
  participationPlayerRouter,
  participationPublicRouter,
} from "./routers/participation";
import {
  accountDeletionReadinessSchema,
  adminOrganizationDetailSchema,
  clubWebsitePlanSchema,
  adminQueueSchema,
  superAdminMutationResultSchema,
  superAdminPeopleOverviewSchema,
  superAdminPersonProfileSchema,
  superAdminRefundReviewSchema,
  agentDraftSchema,
  auditEventSchema,
  availableSlotSchema,
  bracketSchema,
  bookingCancellationResultSchema,
  billingAddressSchema,
  creditPacksSchema,
  paymentOutcomeSchema,
  catalogCheckoutStatusSchema,
  catalogSessionBookingResultSchema,
  catalogSessionCancellationResultSchema,
  soloPrivateOfferAnswerResultSchema,
  operatorCatalogSessionOccurrenceSchema,
  playerCatalogSessionBookingSchema,
  participationEvaluationSchema,
  customerPaymentScheduleSchema,
  catalogOfferEligibilitySchema,
  consentRecordResultSchema,
  courtScheduleProposalSchema,
  discoveryMapSchema,
  availabilityAlertResultSchema,
  audienceRuleAstSchema,
  audienceSummarySchema,
  transactionSummarySchema,
  courtBookingMatchSchema,
  courtBookingInviteSummarySchema,
  courtBookingInventorySchema,
  courtCheckoutQuoteSchema,
  courtCheckoutStatusSchema,
  courtHoldResultSchema,
  eventSummarySchema,
  kobCompetitionConfigSchema,
  eventCheckoutStatusSchema,
  featureFlagCollectionSchema,
  featureFlagSummarySchema,
  catalogItemVersionSummarySchema,
  variantPriceInputSchema,
  formSubmissionResultSchema,
  guardianReviewItemSchema,
  guardianReviewResultSchema,
  healthCategorySchema,
  healthCheckInInputSchema,
  healthSampleInputSchema,
  healthSharingScopeSchema,
  healthStorefrontCountrySchema,
  matchSummarySchema,
  matchJournalNoteSchema,
  communityAccessSchema,
  communityCommentSchema,
  communitySubjectSchema,
  matchScoringStateSchema,
  matchAvailabilityCandidateSchema,
  matchAvailabilityPostSchema,
  memberCheckInResultSchema,
  operatorActivityDetailSchema,
  operatorMutationResultSchema,
  operatorPaymentCollectionSchema,
  operatorPaymentStartSchema,
  operatorScorableMatchSchema,
  publicVenueLayoutSchema,
  publicCatalogRecommendationsSchema,
  organizationCommissionPolicySchema,
  organizationPlanPolicySchema,
  organizationWalletSummarySchema,
  organizationSummarySchema,
  personSummarySchema,
  playerInvitationClaimResultSchema,
  playerInvitationSchema,
  playerCoachingNoteSchema,
  playerAdmissionPassesSchema,
  playerVirtualSessionRecordsSchema,
  playerMemberCardSchema,
  playerRegistrationScanResultSchema,
  playerOrganizationAccessSchema,
  playerWalletSchema,
  adminPredictionOverviewSchema,
  predictionMarketSchema,
  publicCoachSchema,
  registrationResultSchema,
  scoreStateSchema,
  stripeAccountReadinessResultSchema,
  stripeOnboardingResultSchema,
  scoreEventSchema,
  sessionArrivalBoardSchema,
  sessionArrivalSignalSchema,
  teamClaimSummarySchema,
  teamClaimTokenSchema,
  teammateSearchResultSchema,
  ticketApprovalResultSchema,
  ticketApprovalSummarySchema,
  ticketScanResultSchema,
  tournamentScheduleSchema,
  venueSummarySchema,
  venueLayoutAssetSchema,
  venueLayoutCourtAssignmentPlanSchema,
  venueLayoutGeometrySchema,
  waiverWorkspaceSchema,
  waiverRequirementSchema,
  courtCalibrationSchema,
  dunaPlusGrantSchema,
  videoAssociationOptionSchema,
  videoAllowanceGrantSchema,
  videoMetricsSchema,
  videoAnalysisMarkerInputSchema,
  videoAnalysisRunSchema,
  videoPerformanceReviewSchema,
  visionImprovementProposalQueueSchema,
  videoSummarySchema,
  videoUploadPartUrlSchema,
  matchCameraJoinInputSchema,
  matchCameraJoinSchema,
  visionSessionSchema,
  visionSessionSettingsSchema,
  visionTimelineEventSchema,
  visionLearningConsentInputSchema,
  partnerBoardContextSchema,
  partnerPostJoinResultSchema,
  partnerPostSchema,
  partnerRequestStatusSchema,
} from "./contracts";
import {
  archiveAudience,
  AudienceServiceError,
  createAudience,
  getAudience,
  getAudienceBuilderWorkspace,
  getAudienceDetail,
  listAudiences,
  previewAudienceRule,
  reviseAudience,
} from "./audience-service";
import {
  getTransaction,
  listTransactions,
  TransactionServiceError,
} from "./transaction-service";
import { cancelPlayerBooking } from "./player-bookings";
import {
  loadSessionArrivalBoard,
  publishCoachArrivalSignal,
  publishPlayerArrivalSignal,
  stopArrivalSharing,
} from "./arrival-service";
import { loadPlayerAdmissionPasses } from "./admission-service";
import {
  loadOperatorActivityDetail,
  recordActivityAttendance,
  scanDunaMember,
} from "./attendance-service";
import { loadPlayerMemberCard } from "./member-card-service";
import {
  cancelMatchAvailabilityPost,
  createMatchAvailabilityPost,
  loadMatchAvailabilityCandidates,
  loadOwnMatchAvailability,
} from "./match-availability-service";
import {
  ensureCourtBookingMatch,
  loadPublicImportedMatchSummary,
} from "./database-repository";
import { loadDiscoveryMap } from "./discovery-service";
import {
  createOperatorTerminalConnectionToken,
  finalizeOperatorPaymentCollection,
  loadOperatorPaymentWorkspace,
  OperatorPaymentError,
  recordOperatorPaymentEvent,
  setOperatorEarningsGoal,
  startOperatorPaymentCollection,
} from "./operator-payments";
import {
  createSessionNote,
  loadDemoOperatorMemberProfile,
  loadDemoOperatorSessionDetail,
  loadOperatorMemberHealthProfile,
  loadOperatorMemberProfile,
  loadOperatorSessionDetail,
  loadPlayerCoachingNotes,
  publishSessionNote,
  recordSessionAttendance,
  scanPlayerRegistration,
  updateOperatorMemberProfile,
} from "./people-service";
import {
  CatalogCheckoutError,
  getCatalogOfferEligibility,
  getCatalogCheckoutStatus,
  startCatalogCheckout,
} from "./catalog-checkout";
import {
  CatalogParticipationError,
  evaluateCatalogSessionParticipation,
  loadOperatorCatalogSessionOccurrences,
} from "./catalog-participation";
import { ParticipationError } from "./services/participation/catalog";
import { answerSoloPrivateOffer } from "./services/participation/solo-private";
import {
  bookCatalogSessions,
  cancelCatalogSessionBooking,
  CatalogSessionBookingError,
  loadPlayerCatalogSessionBookings,
  MAX_CATALOG_SESSIONS_PER_BOOKING,
} from "./catalog-session-bookings";
import {
  approveTicketOrder,
  claimTeamEntry,
  CheckoutError,
  getEventCheckoutStatus,
  loadPendingTicketApprovals,
  loadTeamClaim,
  searchEventTeammates,
  startEventCheckout,
  updateTeamEntryRoster,
} from "./checkout";
import {
  CourtCheckoutError,
  createAvailabilityAlert,
  getCourtCheckoutStatus,
  loadCourtAvailability,
  loadCourtBookingInvite,
  loadCourtBookingInventory,
  quoteCourtCheckout,
  resumeCourtBookingCheckout,
  startCourtCheckout,
  startParticipantShareCheckout,
  venueWallTimeToUtc,
} from "./court-checkout";
import {
  openOrganizationBillingPortal,
  startOrganizationPlanCheckout,
  updateOrganizationCommissionOverride,
  updateOrganizationPlanPolicy,
} from "./organization-billing";
import { setClubWebsiteComp } from "./website-billing";
import {
  grantOrganizationAccess,
  OrganizationAccessError,
} from "./organization-access-service";
import {
  CommerceError,
  createCourtHold,
  registerForSession,
  scanTicketConnected,
} from "./commerce";
import {
  cancelPickup,
  invitePickupPlayers,
  leavePickup,
  loadPickupManagement,
  replacePickupPlayer,
  requestPickupJoin,
  reviewPickupJoinRequest,
  updatePickup,
} from "./pickup-service";
import {
  createPromoCode,
  deactivatePromoCode,
  duplicatePromoCode,
  loadDemoPromoCodeWorkspace,
  loadPromoCodeWorkspace,
  revisePromoCode,
} from "./promo-codes";
import {
  createPlayerEventNote,
  loadPlayerEventNotes,
} from "./player-event-notes-service";
import {
  claimMatchNoteShare,
  createCommunityComment,
  createMatchJournalNote,
  createMatchNoteShare,
  deleteCommunityComment,
  loadCommunityAccess,
  loadCommunityComments,
  loadMatchJournal,
  MatchSocialError,
  refreshMatchJournalSummary,
  revokeMatchNoteShare,
} from "./match-social-service";
import {
  addOrganizationBrandKnowledgeSource,
  addCalendarEquipment,
  addCalendarParticipant,
  archiveOrganizationBrandKnowledgeSource,
  confirmCalendarChange,
  createCalendarBlock,
  createRecurringCalendarBlocks,
  createCatalogItem,
  createInventoryStock,
  enableInventoryGoodSales,
  issueOrganizationCredits,
  loadPlayerOrganizationWallets,
  loadPublicCoach,
  loadPublicCoaches,
  loadPublicCatalogRecommendations,
  loadPublicOrganizationStorefront,
  proposeCalendarChange,
  loadCatalogItemVersions,
  replaceCatalogItem,
  revertCatalogItemVersion,
  refundOrganizationOrder,
  removeCalendarEquipment,
  removeCalendarParticipant,
  setCatalogItemStatus,
  updateCatalogItem,
  updateOrganizationCommerceSettings,
  updateOrganizationProfileSettings,
  updateOrganizationTheme,
} from "./catalog-service";
import { CatalogSessionFitError } from "./catalog-session-fit";
import {
  addEventPlayerEntry,
  addManualDivisionEntry,
  adjustKobHeatScore,
  advanceIndividualKobStage,
  cancelEventWithRefunds,
  closeEventRegistration,
  completeKobHeat,
  expandDivisionField,
  finalizeDivisionDraw,
  finalizeDivisionSeeding,
  launchDivisionTournament,
  loadOperatorDivisionDetail,
  loadTournamentCompetitionSnapshot,
  persistDivisionBracket,
  publishTournamentLive,
  reconcileDivisionSelection,
  reconcileRegistrationDivisionSelection,
  refundEventRegistration,
  searchEventPlayers,
  setTeamSelection,
  swapDivisionPoolTeams,
  updateDivisionMatchSchedule,
  updateEventSession,
} from "./event-operations-service";
import {
  FormSubmissionError,
  recordConsent,
  submitFormResponse,
} from "./forms-service";
import {
  createHealthSharingGrant,
  disconnectHealth,
  HealthServiceError,
  loadHealthDashboard,
  loadHealthProfile,
  revokeHealthSharingGrant,
  saveHealthCheckIn,
  syncHealthSamples,
} from "./health-service";
import {
  FamilyWalletError,
  loadFamilyWallets,
  transferFamilyCredits,
} from "./family-wallet";
import {
  createFeatureFlag,
  FeatureFlagError,
  loadFeatureFlags,
  updateFeatureFlag,
} from "./feature-flags";
import {
  executeIdempotent,
  IdempotencyConflictError,
  IdempotencyInProgressError,
} from "./idempotency";
import {
  createWaiver,
  executeWaiver,
  loadWaiverRequirements,
  loadWaiverWorkspace,
} from "./waiver-service";
import {
  addDependent,
  checkOwnHandleAvailability,
  IdentityError,
  loadGuardianReviewQueue,
  recordOwnBirthDate,
  reviewGuardianship,
  updateOwnProfile,
  updateOwnProfileAccent,
} from "./identity";
import {
  IdentityVerificationError,
  startStripeIdentityVerification,
} from "./identity-verification";
import {
  changeOrganizationMembership,
  changeDunaPlusMembership,
  MembershipError,
  openDunaPlusPortal,
  openPlayerBillingPortal,
} from "./membership";
import {
  abortVideoUpload,
  beginVideoUpload,
  joinMatchAsCamera,
  leaveMatchCamera,
  touchMatchCamera,
  completeVideoUpload,
  createLiveVideo,
  createVideoShareLink,
  finishLiveVideo,
  grantComplimentaryDunaPlus,
  grantVideoAllowance,
  hydrateLiveVideoSessionReplay,
  loadAdminVideoOverview,
  loadOwnedVideoMetrics,
  loadMatchVideosForActor,
  loadPublicVideos,
  loadVideoPlayback,
  loadVideoStudio,
  presignVideoUploadPart,
  recordVideoUploadPart,
  recordVideoViewHeartbeat,
  resumeVideoUpload,
  requestVideoMusicRemoval,
  saveVideoPrivateNote,
  revokeVideoVisionLearningConsent,
  reviewVisionCalibrationSample,
  revokeComplimentaryDunaPlus,
  revokeVideoAllowance,
  searchVideoAssociations,
  updateVideoParticipantProfile,
  updateVideoPrivacy,
  updateVideoQuotaPolicy,
  VideoServiceError,
} from "./video-service";
import { guardedLive } from "./services/live/types";
import {
  beginYoutubeChannelConnection,
  disconnectYoutubeChannel,
  YoutubeConnectionError,
} from "./video-youtube-service";
import { loadPlayerVirtualSessionRecords } from "./virtual-session-service";
import {
  archiveTrainingPracticePlanInputSchema,
  archiveTrainingProgramInputSchema,
  assignTrainingPracticePlanInputSchema,
  createTrainingDrillInputSchema,
  createTrainingPracticePlanInputSchema,
  createTrainingProgramEventInputSchema,
  createTrainingProgramInputSchema,
  draftTrainingDrillInputSchema,
  draftTrainingProgramInputSchema,
  importTrainingTournamentInputSchema,
  recordTrainingOutcomeInputSchema,
  removeTrainingProgramEventInputSchema,
  submitTrainingAthleteResponseInputSchema,
  trainingEventSchema,
  trainingPracticePlanVersionsInputSchema,
  trainingProgramEventsInputSchema,
  trainingProgramDraftSchema,
  trainingProgramVersionsInputSchema,
  trainingVersionHistoryEntrySchema,
  trainingTournamentImportSchema,
  restoreTrainingPracticePlanArchiveInputSchema,
  restoreTrainingPracticePlanVersionInputSchema,
  restoreTrainingProgramArchiveInputSchema,
  restoreTrainingProgramVersionInputSchema,
  updateTrainingProgramEventInputSchema,
  updateTrainingPracticePlanInputSchema,
} from "./training-contracts";
import {
  archiveTrainingPracticePlan,
  archiveTrainingProgram,
  assignTrainingPracticePlan,
  createTrainingDrill,
  createTrainingPracticePlan,
  createTrainingProgramEvent,
  createTrainingProgram,
  draftTrainingDrill,
  draftTrainingProgram,
  importTrainingTournamentDetails,
  loadTrainingPracticePlanVersions,
  loadTrainingProgramEvents,
  loadTrainingProgramVersions,
  loadTrainingWorkspace,
  loadPlayerTrainingWorkspace,
  recordTrainingOutcome,
  removeTrainingProgramEvent,
  restoreTrainingPracticePlanArchive,
  restoreTrainingPracticePlanVersion,
  restoreTrainingProgramArchive,
  restoreTrainingProgramVersion,
  submitTrainingAthleteResponse,
  TrainingServiceError,
  updateTrainingProgramEvent,
  updateTrainingPracticePlan,
} from "./training-service";
import {
  createVideoAnalysisMarker,
  loadVideoAnalysisReport,
  loadVisionImprovementProposalQueue,
  processQueuedVisionImprovementProposals,
  reviewVisionImprovementProposal,
  requestOwnerVideoPerformanceReview,
  requestVideoAnalysis,
  reviewVideoAnalysisEvent,
  VideoAnalysisError,
} from "./video-analysis-service";
import {
  appendVisionTimelineEvents,
  attachVisionSessionToVideo,
  createVisionSession,
  loadOwnedVisionSession,
  loadRemoteVisionSession,
  revokeVisionRemote,
  updateOwnedVisionSession,
  updateRemoteVisionSession,
  updateVisionPreview,
  VisionServiceError,
} from "./vision-service";
import {
  loadAdminVisionOverview,
  registerVisionModel,
  requestVisionBenchmark,
  requestVisionTraining,
  reviewVisionModel,
  VisionModelError,
} from "./vision-model-service";
import {
  assignPersonToEvent,
  confirmSuperAdminRefund,
  grantPersonOrganizationRole,
  loadSuperAdminPeopleOverview,
  loadSuperAdminPersonProfile,
  prepareSuperAdminRefund,
  setPersonSuperAdmin,
  SuperAdminPeopleError,
} from "./super-admin-people-service";
import {
  activateCourt,
  blockCourtTime,
  claimPlayerInvitation,
  claimStaffInvitation,
  createCourt,
  createEventDraft,
  createMarketingCampaignDraft,
  createMarketingFlow,
  createPlayerInvitation,
  createStaffInvitation,
  createProgramSession,
  createRatePlan,
  createVenue,
  draftCourtScheduleFromPrompt,
  previewCourtScheduleChange,
  changeCourtSchedule,
  loadDemoOperatorWorkspace,
  loadEventDraft,
  loadOperatorWorkspace,
  loadPlayerInvitation,
  loadStaffInvitation,
  OperatorServiceError,
  publishSession,
  publishVenue,
  refreshStripeOnboarding,
  saveMessageDraft,
  startStripeOnboarding,
  replaceCourtSchedule,
  transferOrganizationOwnership,
  updateCourtBookingConfiguration,
  updateStaffProfile,
  updateEventDraft,
  updateVenueProfile,
} from "./operator-service";
import {
  applyVenueLayoutCourtAssignments,
  createCourtFromVenueLayout,
  createVenueLayout,
  deleteVenueLayoutDraft,
  loadPublicVenueLayout,
  loadVenueLayoutWorkspace,
  planVenueLayoutCourtAssignments,
  publishVenueLayout,
  saveVenueLayout,
  saveVenueLayoutEventSettings,
  unpublishVenueLayout,
} from "./venue-layout-service";
import {
  loadPlayerOrganizationAccess,
  PlayerOrganizationError,
  selfEnrollOrganizationStaff,
  validatePlayerOrganizationSelection,
} from "./player-organization";
import {
  appendMatchEvents,
  appendOperatorMatchEvents,
  claimMatchParticipantInvitation,
  confirmMatchResult,
  flagMatchHistoryInaccurate,
  loadOperatorMatchScoringState,
  loadOperatorScorableMatches,
  loadMatchScoringState,
  loadMatchParticipantInvitation,
  loadPublicMatchScoringState,
  MatchServiceError,
  recordCompletedMatch,
  removeSelfReportedMatch,
  reviewMatchHistoryDispute,
  startOperatorMatchScoring,
  startSelfReportedMatch,
} from "./match-service";
import {
  canRegisterLiveActivity,
  loadProfessionalEventFollowState,
  publishCoachArrivalLiveActivity,
  publishLiveActivity,
  publishPlayerArrivalLiveActivity,
  registerLiveActivitySubscription,
  revokeLiveActivitySubscription,
  setProfessionalEventFollow,
} from "./live-activities";
import {
  claimGuardianInvitation,
  createGuardianInvitation,
  loadGuardianInvitation,
  ProfileOnboardingError,
  updatePlayingProfile,
} from "./profile-onboarding";
import {
  createPlayerMediaWorkflow,
  loadOwnPlayerMediaStudio,
  loadPlayerFollowState,
  loadPlayerIntelligenceAdmin,
  loadPlayerIntelligenceDetail,
  loadPublicPlayerIntelligenceByHandle,
  playerMediaUploadContext,
  PlayerIntelligenceError,
  researchPlayerProfile,
  researchRankedPlayers,
  resolvePublicPlayerRoute,
  reviewPlayerMediaWorkflow,
  approveOwnPlayerMediaWorkflow,
  savePlayerPublicProfile,
  setPlayerFollow,
  updatePlayerIdentity,
} from "./player-intelligence";
import {
  approveImportedMatch,
  applyProfessionalEventResearch,
  approveReadyImportedMatches,
  createRatingConfiguration,
  evaluateCurrentRating,
  importSandSource,
  linkExternalPlayer,
  loadPublicPlayerPerformanceByHandle,
  loadPublicProfessionalTeam,
  loadPublicProfessionalTeamIndex,
  loadPublicRatingLab,
  loadPublicProEvent,
  loadPublicProMatch,
  loadPublicProCoverage,
  loadPublicWorldRankingPlayer,
  loadPublicWorldRankings,
  professionalEventTitleMatch,
  loadProfessionalEventMediaUploadContext,
  loadPlayerMergePreview,
  loadSandDataOverview,
  mergeUnclaimedProfile,
  queuePlayerSourceConnection,
  retryPlayerSourceConnection,
  refreshAvpLeague,
  refreshAvpTournaments,
  refreshActiveFivbEvents,
  refreshFivbEventIndex,
  refreshWorldRankings,
  researchProfessionalEvent,
  rejectImportedMatch,
  requestProfileClaim,
  reviewProfileClaim,
  reviewPlayerSourceConnection,
  SandDataServiceError,
  saveAvpRosterAssignment,
  saveProfessionalEventEditorial,
  saveProfessionalEventMedia,
  saveProfessionalEventPrediction,
  saveProfessionalMatchPrediction,
  saveProfessionalMatchSchedule,
  saveProfessionalWatchOption,
  searchPublicPlayers,
  searchDunaPlayers,
  smokeTestScraper,
  updateScraperControl,
  removeProfessionalEventMedia,
  removeProfessionalWatchOption,
} from "./sand-data/service";
import {
  acceptIdentitySuggestion,
  bulkAcceptIdentitySuggestions,
  linkImportedMatchSeat,
  loadProResultsReview,
  rejectIdentitySuggestion,
  runProAutomationBackfill,
  undoAutoApproval,
} from "./sand-data/pro-automation";
import {
  ensurePredictionMarket,
  loadAdminPredictionOverview,
  loadPredictionDiscovery,
  loadPublicEventTeamPredictionDefinitions,
  loadPublicMatchPredictionDefinition,
  loadPredictionMarket,
  loadPredictionWallet,
  placePredictionOrder,
  placePredictionSellOrder,
  predictionMarketLabelsMatchDefinition,
  PredictionMarketError,
  recordManualProMatchResult,
  setPredictionMarketTradingStatus,
  settleDeterminedMatchPredictionMarket,
  settlePredictionMarket,
  settleResolvedPredictionMarkets,
  updatePredictionMarketRules,
} from "./prediction-market";
import {
  buildPersonDataExport,
  cancelAccountDeletion,
  getAccountDeletionReadiness,
  PrivacyError,
  requestAccountDeletion,
} from "./privacy";
import {
  BillingAddressRequiredError,
  createDunaPlusCheckout,
  isStripeConfigured,
} from "./payments";
import { loadCreditPacks } from "./credit-packs";
import {
  cancelUnpaidCheckout,
  PaymentOutcomeError,
  readPaymentOutcome,
} from "./native-checkout";
import { loadCustomerPaymentSchedules } from "./payment-schedules";
import { getRepository } from "./repository";
import {
  confirmAgentAction,
  proposeAgentAction,
  toolRiskRegistry,
} from "./risk";
import {
  createManualOrganizationPayout,
  createOrganizationRefundPolicy,
  loadDemoOrganizationMoneyWorkspace,
  loadOrganizationMoneyWorkspace,
  updateOrganizationMoneySettings,
} from "./money-service";
import { loadWeatherForecast, resolveWeatherCoordinates } from "./weather";

async function attachEventWeather(
  event: EventSummary,
  now = new Date(),
): Promise<EventSummary> {
  const lifecycleEvent = withEventLifecycle(event, now);
  if (
    lifecycleEvent.location?.mode === "online" ||
    Date.parse(lifecycleEvent.endsAt) < now.getTime() - 6 * 60 * 60_000
  ) {
    return lifecycleEvent;
  }
  const coordinates = await resolveWeatherCoordinates({
    latitude: lifecycleEvent.location?.latitude,
    longitude: lifecycleEvent.location?.longitude,
    googlePlaceId: lifecycleEvent.location?.googlePlaceId,
    query: [
      lifecycleEvent.location?.venueName,
      lifecycleEvent.location?.address,
    ]
      .filter(Boolean)
      .join(", "),
    now,
  });
  if (!coordinates) return lifecycleEvent;
  return {
    ...lifecycleEvent,
    location: lifecycleEvent.location
      ? {
          ...lifecycleEvent.location,
          ...coordinates,
          confidence: lifecycleEvent.location.confidence ?? "approximate",
        }
      : event.location,
    weather: await loadWeatherForecast({
      latitude: coordinates.latitude,
      longitude: coordinates.longitude,
      timezone: lifecycleEvent.timezone,
      startsAt: new Date(
        Math.max(
          now.getTime(),
          Date.parse(lifecycleEvent.startsAt) - 6 * 60 * 60_000,
        ),
      ),
      endsAt: new Date(Date.parse(lifecycleEvent.endsAt) + 6 * 60 * 60_000),
      now,
    }),
  };
}

const publicHttpUrlSchema = z.url().refine(
  (value) => {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  },
  { message: "Use a public HTTP or HTTPS URL." },
);

const publicHttpsUrlSchema = z
  .url()
  .refine((value) => new URL(value).protocol === "https:", {
    message: "Use a secure HTTPS URL.",
  });

const moneyItemSchema = z.object({
  id: z.string().min(1),
  kind: z.enum([
    "booking",
    "registration",
    "membership",
    "package",
    "ticket",
    "merchandise",
    "wallet-load",
  ]),
  description: z.string().min(1),
  quantity: z.number().int().positive(),
  unitAmountMinor: z.number().int().nonnegative(),
});

const availabilityModeSchema = z.enum([
  "open",
  "private-lessons-only",
  "group-only",
  "league-reserved",
  "rentals-only",
  "members-only",
  "maintenance",
  "blocked",
]);

const timeRangeSchema = z.object({
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
});

const availabilityBlockSchema = timeRangeSchema.extend({
  id: z.string().min(1),
  resourceId: z.string().min(1),
  mode: availabilityModeSchema,
});

const busyRangeSchema = timeRangeSchema.extend({
  id: z.string().min(1),
  resourceId: z.string().min(1),
  kind: z.enum(["booking", "buffer", "blackout", "hold"]),
});

const tournamentMatchRequestSchema = z.object({
  id: z.string().min(1),
  divisionId: z.string().min(1),
  teamIds: z.tuple([z.string().min(1), z.string().min(1)]),
  durationMinutes: z.number().int().positive(),
  earliestStart: z.iso.datetime().optional(),
  dependsOnMatchIds: z.array(z.string().min(1)).optional(),
});

const courtWindowSchema = timeRangeSchema.extend({
  courtId: z.string().min(1),
  divisionIds: z.array(z.string().min(1)).min(1),
});

const eventDraftDivisionSchema = z
  .object({
    id: z.string().uuid().optional(),
    name: z.string().trim().min(1).max(80),
    description: z.string().trim().max(1_000).optional(),
    minimumTeams: z.number().int().min(1).max(512),
    maximumTeams: z.number().int().min(1).max(512),
    teamFormat: z.enum([
      "solo",
      "doubles",
      "three-person",
      "four-person",
      "six-person",
    ]),
    surface: z.enum(["sand", "grass", "water", "indoor-sand"]),
    gender: z.enum(["mens", "womens", "coed", "open"]),
    priceBasis: z.enum(["per-person", "per-team"]),
    priceMinor: z.number().int().min(0).max(100_000_000),
    ratingEnabled: z.boolean(),
    ratingMinimum: z.number().min(0).max(10).optional(),
    ratingMaximum: z.number().min(0).max(10).optional(),
    ageEnabled: z.boolean(),
    ageMinimum: z.number().int().min(0).max(120).optional(),
    ageMaximum: z.number().int().min(1).max(120).optional(),
    tournamentFormat: z.enum([
      "kob-qob",
      "single-elimination",
      "double-elimination-true",
      "double-elimination-crossover",
    ]),
    kobConfig: kobCompetitionConfigSchema.optional(),
    /** Entry given free by the club (fee 0). Left out: unchanged. */
    complimentaryEntry: z.boolean().optional(),
    poolPlay: z.object({
      enabled: z.boolean(),
      teamsPerPool: z.number().int().min(2).max(64),
      format: z.enum(["full", "olympic-crossover"]),
      teamsAdvancing: z.number().int().min(1).max(64),
    }),
    seeding: z.enum([
      "first-come",
      "duna-rating-score",
      "duna-rating-best-8",
      "duna-rating-ttm",
      "manual",
    ]),
  })
  .superRefine((division, context) => {
    if (division.maximumTeams < division.minimumTeams) {
      context.addIssue({
        code: "custom",
        path: ["maximumTeams"],
        message: "Maximum teams must be at least the minimum.",
      });
    }
    if (
      division.ratingEnabled &&
      (division.ratingMinimum === undefined ||
        division.ratingMaximum === undefined ||
        division.ratingMaximum < division.ratingMinimum)
    ) {
      context.addIssue({
        code: "custom",
        path: ["ratingMaximum"],
        message: "Complete a valid rating range.",
      });
    }
    if (
      division.ageEnabled &&
      (division.ageMinimum === undefined ||
        division.ageMaximum === undefined ||
        division.ageMaximum < division.ageMinimum)
    ) {
      context.addIssue({
        code: "custom",
        path: ["ageMaximum"],
        message: "Complete a valid age range.",
      });
    }
    if (
      division.poolPlay.enabled &&
      division.poolPlay.teamsAdvancing > division.poolPlay.teamsPerPool
    ) {
      context.addIssue({
        code: "custom",
        path: ["poolPlay", "teamsAdvancing"],
        message: "Advancing teams cannot exceed teams per pool.",
      });
    }
    if (division.tournamentFormat === "kob-qob" && !division.kobConfig) {
      context.addIssue({
        code: "custom",
        path: ["kobConfig"],
        message:
          "Configure how KOB/QOB registration, rounds, and advancement work.",
      });
    }
    if (
      division.kobConfig?.entryMode === "individual" &&
      division.teamFormat !== "solo"
    ) {
      context.addIssue({
        code: "custom",
        path: ["teamFormat"],
        message: "Individual KOB/QOB entries must register as solo players.",
      });
    }
    if (
      division.kobConfig?.entryMode === "team" &&
      division.teamFormat !== "doubles"
    ) {
      context.addIssue({
        code: "custom",
        path: ["teamFormat"],
        message: "Team KOB/QOB entries register with one teammate.",
      });
    }
    for (const [index, stage] of (division.kobConfig?.stages ?? []).entries()) {
      const entryMode = division.kobConfig?.entryMode;
      if (entryMode === "individual" && stage.format !== "partner-rotation") {
        context.addIssue({
          code: "custom",
          path: ["kobConfig", "stages", index, "format"],
          message: "Individual KOB/QOB rounds use rotating-partner pools.",
        });
      }
      if (entryMode === "team" && stage.format !== "timed-elimination") {
        context.addIssue({
          code: "custom",
          path: ["kobConfig", "stages", index, "format"],
          message: "Team KOB/QOB rounds use timed survival heats.",
        });
      }
      if (stage.format === "partner-rotation" && stage.poolSize < 4) {
        context.addIssue({
          code: "custom",
          path: ["kobConfig", "stages", index, "poolSize"],
          message: "Partner rotation needs at least four players per pool.",
        });
      }
      if (stage.format === "timed-elimination" && !stage.durationMinutes) {
        context.addIssue({
          code: "custom",
          path: ["kobConfig", "stages", index, "durationMinutes"],
          message: "Timed elimination rounds need a duration.",
        });
      }
      if (stage.advanceCount > division.maximumTeams) {
        context.addIssue({
          code: "custom",
          path: ["kobConfig", "stages", index, "advanceCount"],
          message: "Advancement cannot exceed the division field.",
        });
      }
      if (
        entryMode === "individual" &&
        index < (division.kobConfig?.stages.length ?? 0) - 1 &&
        stage.advanceCount < 4
      ) {
        context.addIssue({
          code: "custom",
          path: ["kobConfig", "stages", index, "advanceCount"],
          message: "At least four players must advance into another rotation.",
        });
      }
      if (
        entryMode === "team" &&
        index < (division.kobConfig?.stages.length ?? 0) - 1 &&
        stage.advanceCount < 2
      ) {
        context.addIssue({
          code: "custom",
          path: ["kobConfig", "stages", index, "advanceCount"],
          message: "At least two teams must advance into another heat.",
        });
      }
      const previousField =
        index === 0
          ? division.maximumTeams
          : division.kobConfig!.stages[index - 1]!.advanceCount;
      if (stage.advanceCount > previousField) {
        context.addIssue({
          code: "custom",
          path: ["kobConfig", "stages", index, "advanceCount"],
          message: "A round cannot advance more entries than it receives.",
        });
      }
      if (entryMode === "individual" && stage.poolSize > previousField) {
        context.addIssue({
          code: "custom",
          path: ["kobConfig", "stages", index, "poolSize"],
          message:
            "Pool size cannot exceed the players or teams in this round.",
        });
      }
    }
  });

const eventDraftTicketSchema = z
  .object({
    id: z.string().uuid().optional(),
    name: z.string().trim().min(1).max(80),
    description: z.string().trim().max(1_000).optional(),
    priceMinor: z.number().int().min(0).max(100_000_000),
    quantity: z.number().int().min(1).max(1_000_000).optional(),
    waitlistEnabled: z.boolean(),
    approvalRequired: z.boolean(),
    availableOnline: z.boolean(),
    availableInPerson: z.boolean(),
    /** Ask who each ticket is for. Left out: unchanged, or off when new. */
    attendeeNames: z.enum(attendeeNamePolicies).optional(),
    /** Wall times in the event's zone ("2026-08-01T09:00"); both optional. */
    localSalesStartsAt: z.string().min(16).max(16).optional(),
    localSalesEndsAt: z.string().min(16).max(16).optional(),
  })
  .refine(
    (ticket) => ticket.availableOnline || ticket.availableInPerson,
    "Choose at least one ticket channel.",
  )
  .refine(
    (ticket) => !ticketSalesWindowProblem(ticket),
    "Ticket sales must end after they start.",
  );

const eventDraftFeatureSchema = z.object({
  id: z.string().min(1).max(80),
  kind: z.enum(["guest", "activity", "sponsor"]),
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).optional(),
  personId: z.string().uuid().optional(),
  personHandle: z.string().max(80).optional(),
  personInitials: z.string().max(8).optional(),
  imageUrl: z.string().max(2_000).optional(),
});

const eventDraftPolicySchema = z.object({
  id: z.string().min(1).max(80),
  kind: z.enum(["policy", "waiver"]),
  title: z.string().trim().min(1).max(120),
  markdown: z.string().trim().min(1).max(50_000),
  required: z.boolean(),
  requireFullScroll: z.boolean(),
  waiverDocumentId: z.string().uuid().optional(),
  waiverVersionId: z.string().uuid().optional(),
  waiverContentHash: z.string().min(16).max(160).optional(),
});

const courtCheckoutParticipantsSchema = z
  .array(
    z
      .object({
        personId: z.string().uuid().optional(),
        name: z.string().trim().min(1).max(120).optional(),
        email: z.email().optional(),
        phoneE164: z
          .string()
          .regex(/^\+[1-9]\d{7,14}$/)
          .optional(),
      })
      .refine(
        (value) => Boolean(value.personId || value.email || value.phoneE164),
        "Choose a Duna player or provide an email or phone number.",
      ),
  )
  .default([]);

const pickupRequestStatusSchema = z.enum([
  "requested",
  "approved",
  "rejected",
  "cancelled",
  "expired",
]);

const pickupManagementSchema = z.object({
  pickupSessionId: z.string().uuid(),
  status: z.enum(["active", "cancelled", "completed"]),
  approvalRequired: z.boolean(),
  isCourtBookingMatch: z.boolean(),
  isHost: z.boolean(),
  isParticipant: z.boolean(),
  canEdit: z.boolean(),
  canCancel: z.boolean(),
  canLeave: z.boolean(),
  canAddPlayers: z.boolean(),
  capacity: z.number().int().min(2),
  spotsRemaining: z.number().int().nonnegative(),
  waitlistEnabled: z.boolean(),
  confirmedParticipantCount: z.number().int().nonnegative(),
  invitedParticipantCount: z.number().int().nonnegative(),
  ownRequestStatus: pickupRequestStatusSchema.optional(),
  participants: z
    .array(
      z.object({
        id: z.string().uuid(),
        personId: z.string().uuid(),
        displayName: z.string(),
        avatarUrl: z.string().optional(),
        status: z.enum([
          "invited",
          "pending",
          "confirmed",
          "checked-in",
          "waitlisted",
        ]),
        isHost: z.boolean(),
        canReplace: z.boolean(),
      }),
    )
    .readonly(),
  requests: z
    .array(
      z.object({
        id: z.string().uuid(),
        personId: z.string().uuid(),
        displayName: z.string(),
        avatarUrl: z.string().optional(),
        note: z.string().optional(),
        status: pickupRequestStatusSchema,
        createdAt: z.iso.datetime(),
      }),
    )
    .readonly(),
});

const clubScopeInput = z
  .object({ organizationSlug: z.string().trim().min(1).max(64).optional() })
  .optional();

const createEventDraftInputSchema = z
  .object({
    title: z.string().trim().min(3).max(140),
    shortSummary: z.string().trim().max(180).optional(),
    description: z.string().trim().max(10_000).optional(),
    kind: z.literal("tournament"),
    media: z
      .array(
        z.object({
          id: z.string().min(1).max(80),
          kind: z.enum(["image", "video"]),
          url: z.string().min(1).max(2_000),
          alt: z.string().max(240).optional(),
          posterUrl: z.string().max(2_000).optional(),
        }),
      )
      .max(12),
    location: z.object({
      mode: z.enum(["venue", "address", "online"]),
      venueId: z.string().uuid().optional(),
      venueName: z.string().trim().min(1).max(160),
      address: z.string().trim().max(500).optional(),
      googlePlaceId: z.string().trim().max(256).optional(),
      latitude: z.number().min(-90).max(90).optional(),
      longitude: z.number().min(-180).max(180).optional(),
      onlineUrl: z.string().url().max(2_000).optional(),
      courtIds: z.array(z.string().uuid()).max(64),
      courtNames: z.array(z.string().trim().min(1).max(80)).max(64),
    }),
    timezone: z.string().trim().min(1).max(64),
    localStartsAt: z.string().min(16).max(16),
    localEndsAt: z.string().min(16).max(16),
    localRegistrationClosesAt: z.string().min(16).max(16).optional(),
    divisions: z.array(eventDraftDivisionSchema).min(1).max(64),
    tickets: z.array(eventDraftTicketSchema).max(64),
    features: z.array(eventDraftFeatureSchema).max(64),
    policies: z.array(eventDraftPolicySchema).max(32),
    smartRules: z.object({
      waitlistEnabled: z.boolean(),
      refundPolicyMode: z.enum(["refundable", "non-refundable"]),
      allowLateCancellation: z.boolean(),
      freeCancellationHours: z.number().int().min(0).max(8_760),
      bookingOpensDays: z.number().int().min(0).max(730),
      bookingClosesMinutes: z.number().int().min(0).max(43_200),
      autoCancelLowAttendance: z.boolean(),
      minimumAttendance: z.number().int().min(1).max(10_000),
      approvalRequired: z.boolean(),
    }),
    confirmedPrice: z.literal(true),
    idempotencyKey: z.string().uuid(),
  })
  .superRefine((event, context) => {
    if (event.location.mode === "venue" && !event.location.venueId) {
      context.addIssue({
        code: "custom",
        path: ["location", "venueId"],
        message: "Choose a connected venue.",
      });
    }
    if (event.location.mode === "address" && !event.location.address) {
      context.addIssue({
        code: "custom",
        path: ["location", "address"],
        message: "Add the event address.",
      });
    }
    if (event.location.mode === "online" && !event.location.onlineUrl) {
      context.addIssue({
        code: "custom",
        path: ["location", "onlineUrl"],
        message: "Add the online event URL.",
      });
    }
  });

async function runIdempotentMutation<T extends object>(input: {
  readonly key: string;
  readonly procedure: string;
  readonly request: Readonly<Record<string, unknown>>;
  readonly ctx: ApiContext;
  readonly execute: () => Promise<T>;
  readonly serializeResult?: (result: T) => Readonly<Record<string, unknown>>;
  readonly hydrateReplay?: (
    storedResult: Readonly<Record<string, unknown>>,
  ) => Promise<T>;
}): Promise<T> {
  try {
    return (
      await executeIdempotent({
        key: input.key,
        procedure: input.procedure,
        personId: input.ctx.actor?.personId,
        organizationId: input.ctx.actor?.organizationId,
        request: input.request,
        now: input.ctx.now,
        execute: input.execute,
        serializeResult: input.serializeResult,
        hydrateReplay: input.hydrateReplay,
      })
    ).result;
  } catch (error) {
    if (error instanceof IdempotencyConflictError) {
      throw new TRPCError({ code: "CONFLICT", message: error.message });
    }
    if (error instanceof IdempotencyInProgressError) {
      throw new TRPCError({
        code: "TOO_MANY_REQUESTS",
        message: error.message,
      });
    }
    throw error;
  }
}

const checkoutReferenceSchema = z
  .object({
    orderId: z.string().uuid().optional(),
    paymentIntentId: z.string().startsWith("pi_").max(255).optional(),
  })
  .refine(
    (input) => Boolean(input.orderId) !== Boolean(input.paymentIntentId),
    "Provide exactly one checkout reference.",
  );

function throwDomainError(error: unknown): never {
  if (error instanceof BillingAddressRequiredError) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: error.message,
      cause: error,
    });
  }
  if (error instanceof PaymentOutcomeError) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: error.message,
      cause: error,
    });
  }
  if (error instanceof TrainingServiceError) {
    const code =
      error.code === "RESOURCE_NOT_FOUND" ||
      error.code === "ORGANIZATION_NOT_FOUND"
        ? "NOT_FOUND"
        : error.code === "FORBIDDEN" ||
            error.code === "RESOURCE_WRONG_ORGANIZATION"
          ? "FORBIDDEN"
          : error.code === "INVALID_SCHEDULE" ||
              error.code === "INVALID_CONFIGURATION"
            ? "BAD_REQUEST"
            : "INTERNAL_SERVER_ERROR";
    throw new TRPCError({ code, message: error.message, cause: error });
  }
  if (error instanceof PredictionMarketError) {
    const code =
      error.code === "MARKET_NOT_FOUND"
        ? "NOT_FOUND"
        : error.code === "INVALID_ORDER"
          ? "BAD_REQUEST"
          : error.code === "INSUFFICIENT_CREDITS" ||
              error.code === "INSUFFICIENT_SHARES" ||
              error.code === "MARKET_CLOSED"
            ? "PRECONDITION_FAILED"
            : error.code === "ALREADY_SETTLED"
              ? "CONFLICT"
              : "INTERNAL_SERVER_ERROR";
    throw new TRPCError({ code, message: error.message, cause: error });
  }
  if (error instanceof CommerceError) {
    const code =
      error.code.endsWith("_NOT_FOUND") || error.code === "TICKET_NOT_FOUND"
        ? "NOT_FOUND"
        : error.code === "TICKET_WRONG_ORGANIZATION"
          ? "FORBIDDEN"
          : error.code === "DATABASE_REQUIRED"
            ? "INTERNAL_SERVER_ERROR"
            : error.code === "INVALID_BOOKING_TIME"
              ? "BAD_REQUEST"
              : "PRECONDITION_FAILED";
    throw new TRPCError({ code, message: error.message, cause: error });
  }
  if (error instanceof FormSubmissionError) {
    const code =
      error.code === "FORM_NOT_FOUND"
        ? "NOT_FOUND"
        : error.code === "FORM_VERSION_MISMATCH"
          ? "CONFLICT"
          : error.code === "DATABASE_REQUIRED"
            ? "INTERNAL_SERVER_ERROR"
            : "BAD_REQUEST";
    throw new TRPCError({ code, message: error.message, cause: error });
  }
  if (error instanceof FeatureFlagError) {
    const code =
      error.code === "FLAG_NOT_FOUND" || error.code === "ORGANIZATION_NOT_FOUND"
        ? "NOT_FOUND"
        : error.code === "SUPER_ADMIN_REQUIRED"
          ? "FORBIDDEN"
          : error.code === "FLAG_ALREADY_EXISTS"
            ? "CONFLICT"
            : "INTERNAL_SERVER_ERROR";
    throw new TRPCError({ code, message: error.message, cause: error });
  }
  if (error instanceof CheckoutError) {
    const code =
      error.code === "EVENT_NOT_FOUND"
        ? "NOT_FOUND"
        : error.code === "CHECKOUT_UNAVAILABLE"
          ? "CONFLICT"
          : error.code === "DATABASE_REQUIRED" ||
              error.code === "STRIPE_REQUIRED"
            ? "INTERNAL_SERVER_ERROR"
            : "PRECONDITION_FAILED";
    throw new TRPCError({ code, message: error.message, cause: error });
  }
  if (error instanceof SharedBookingError) {
    throw sharedBookingTrpcError(error);
  }
  if (error instanceof CourtCheckoutError) {
    const code =
      error.code === "COURT_NOT_FOUND"
        ? "NOT_FOUND"
        : error.code === "DATABASE_REQUIRED"
          ? "INTERNAL_SERVER_ERROR"
          : error.code === "INVALID_LOCAL_TIME"
            ? "BAD_REQUEST"
            : "PRECONDITION_FAILED";
    throw new TRPCError({ code, message: error.message, cause: error });
  }
  if (error instanceof MembershipError) {
    const code =
      error.code === "MEMBERSHIP_NOT_FOUND"
        ? "NOT_FOUND"
        : error.code === "MEMBERSHIP_NOT_MANAGEABLE" ||
            error.code === "PAUSE_LIMIT_REACHED"
          ? "PRECONDITION_FAILED"
          : "INTERNAL_SERVER_ERROR";
    throw new TRPCError({ code, message: error.message, cause: error });
  }
  if (error instanceof MatchSocialError) {
    const code =
      error.code === "MATCH_NOT_FOUND" ||
      error.code === "SUBJECT_NOT_FOUND" ||
      error.code === "NOTE_NOT_FOUND" ||
      error.code === "SHARE_NOT_FOUND" ||
      error.code === "COMMENT_NOT_FOUND"
        ? "NOT_FOUND"
        : error.code === "SHARE_ALREADY_CLAIMED"
          ? "CONFLICT"
          : error.code === "PARTICIPANT_REQUIRED" ||
              error.code === "VERIFIED_ACCOUNT_REQUIRED" ||
              error.code === "PAID_PREMIUM_REQUIRED" ||
              error.code === "COMMENT_FORBIDDEN"
            ? "FORBIDDEN"
            : "PRECONDITION_FAILED";
    throw new TRPCError({ code, message: error.message, cause: error });
  }
  if (error instanceof VideoServiceError) {
    const code =
      error.code === "VIDEO_NOT_FOUND" ||
      error.code === "ASSOCIATION_NOT_FOUND" ||
      error.code === "GRANT_NOT_FOUND" ||
      error.code === "ALLOWANCE_GRANT_NOT_FOUND" ||
      error.code === "CALIBRATION_SAMPLE_NOT_FOUND"
        ? "NOT_FOUND"
        : error.code === "PLAYBACK_FORBIDDEN"
          ? "FORBIDDEN"
          : error.code === "DATABASE_REQUIRED" ||
              error.code === "R2_REQUIRED" ||
              error.code === "LIVE_PROVIDER_FAILED" ||
              error.code === "UPLOAD_PROVIDER_FAILED"
            ? "INTERNAL_SERVER_ERROR"
            : error.code === "INVALID_ASSOCIATION" ||
                error.code === "UPLOAD_PART_INVALID" ||
                error.code === "INVALID_ALLOWANCE_GRANT" ||
                error.code === "INVALID_GRANT_WINDOW"
              ? "BAD_REQUEST"
              : "PRECONDITION_FAILED";
    throw new TRPCError({ code, message: error.message, cause: error });
  }
  if (error instanceof YoutubeConnectionError) {
    const code =
      error.code === "YOUTUBE_CONNECTION_NOT_FOUND"
        ? "NOT_FOUND"
        : error.code === "YOUTUBE_FORBIDDEN"
          ? "FORBIDDEN"
          : "PRECONDITION_FAILED";
    throw new TRPCError({ code, message: error.message, cause: error });
  }
  if (error instanceof VisionServiceError) {
    const code =
      error.code === "SESSION_NOT_FOUND" ||
      error.code === "VIDEO_NOT_FOUND" ||
      error.code === "MATCH_NOT_FOUND"
        ? "NOT_FOUND"
        : error.code === "VERSION_CONFLICT"
          ? "CONFLICT"
          : error.code === "INVALID_EVENT"
            ? "BAD_REQUEST"
            : error.code === "REMOTE_EXPIRED"
              ? "FORBIDDEN"
              : "INTERNAL_SERVER_ERROR";
    throw new TRPCError({ code, message: error.message, cause: error });
  }
  if (error instanceof VideoAnalysisError) {
    const code =
      error.code === "VIDEO_NOT_FOUND" ||
      error.code === "ANALYSIS_EVENT_NOT_FOUND"
        ? "NOT_FOUND"
        : error.code === "ANALYSIS_NOT_ALLOWED" ||
            error.code === "ANALYSIS_EVENT_WRONG_VIDEO" ||
            error.code === "OWNER_REQUIRED" ||
            error.code === "ADULT_REQUIRED"
          ? "FORBIDDEN"
          : error.code === "INVALID_REVIEW"
            ? "BAD_REQUEST"
            : error.code === "ANALYSIS_NOT_READY"
              ? "PRECONDITION_FAILED"
              : "INTERNAL_SERVER_ERROR";
    throw new TRPCError({ code, message: error.message, cause: error });
  }
  if (error instanceof VisionModelError) {
    const code =
      error.code === "MODEL_NOT_FOUND"
        ? "NOT_FOUND"
        : error.code === "MODEL_ALREADY_EXISTS"
          ? "CONFLICT"
          : error.code === "MODEL_STAGE_INVALID" ||
              error.code === "INDEPENDENT_APPROVER_REQUIRED"
            ? "PRECONDITION_FAILED"
            : error.code === "DATABASE_REQUIRED" ||
                error.code === "OPERATIONS_UNAVAILABLE"
              ? "INTERNAL_SERVER_ERROR"
              : "PRECONDITION_FAILED";
    throw new TRPCError({ code, message: error.message, cause: error });
  }
  if (error instanceof SuperAdminPeopleError) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: error.message,
      cause: error,
    });
  }
  if (error instanceof HealthServiceError) {
    const code =
      error.code === "HEALTH_NOT_FOUND" || error.code === "GRANT_NOT_FOUND"
        ? "NOT_FOUND"
        : error.code === "ACCESS_DENIED" || error.code === "NOT_ELIGIBLE"
          ? "FORBIDDEN"
          : error.code === "INVALID_GRANT"
            ? "BAD_REQUEST"
            : error.code === "POLICY_VERSION_MISMATCH"
              ? "CONFLICT"
              : "INTERNAL_SERVER_ERROR";
    throw new TRPCError({ code, message: error.message, cause: error });
  }
  if (error instanceof PrivacyError) {
    const code =
      error.code === "REQUEST_NOT_FOUND"
        ? "NOT_FOUND"
        : error.code === "REQUEST_NOT_CANCELLABLE"
          ? "PRECONDITION_FAILED"
          : error.code === "DATABASE_REQUIRED"
            ? "INTERNAL_SERVER_ERROR"
            : "PRECONDITION_FAILED";
    throw new TRPCError({ code, message: error.message, cause: error });
  }
  if (error instanceof FamilyWalletError) {
    const code =
      error.code === "DEPENDENT_NOT_FOUND"
        ? "NOT_FOUND"
        : error.code === "DATABASE_REQUIRED"
          ? "INTERNAL_SERVER_ERROR"
          : error.code === "TRANSFER_CONFLICT"
            ? "CONFLICT"
            : "PRECONDITION_FAILED";
    throw new TRPCError({ code, message: error.message, cause: error });
  }
  if (error instanceof IdentityVerificationError) {
    const code =
      error.code === "VERIFICATION_NOT_FOUND"
        ? "NOT_FOUND"
        : error.code === "DATABASE_REQUIRED" || error.code === "STRIPE_REQUIRED"
          ? "INTERNAL_SERVER_ERROR"
          : "PRECONDITION_FAILED";
    throw new TRPCError({ code, message: error.message, cause: error });
  }
  if (error instanceof ProfileOnboardingError) {
    const code =
      error.code === "PERSON_NOT_FOUND" || error.code === "INVITATION_NOT_FOUND"
        ? "NOT_FOUND"
        : error.code === "SUBJECT_NOT_ALLOWED"
          ? "FORBIDDEN"
          : error.code === "INVITATION_ALREADY_CLAIMED"
            ? "CONFLICT"
            : error.code === "DATABASE_REQUIRED"
              ? "INTERNAL_SERVER_ERROR"
              : "PRECONDITION_FAILED";
    throw new TRPCError({ code, message: error.message, cause: error });
  }
  if (error instanceof PlayerIntelligenceError) {
    const code =
      error.code === "PLAYER_NOT_FOUND" || error.code === "WORKFLOW_NOT_FOUND"
        ? "NOT_FOUND"
        : error.code === "HANDLE_UNAVAILABLE"
          ? "CONFLICT"
          : error.code === "FOLLOW_SELF"
            ? "CONFLICT"
            : error.code === "DATABASE_REQUIRED"
              ? "INTERNAL_SERVER_ERROR"
              : "PRECONDITION_FAILED";
    throw new TRPCError({ code, message: error.message, cause: error });
  }
  if (error instanceof IdentityError) {
    const code =
      error.code === "PERSON_NOT_FOUND" ||
      error.code === "GUARDIANSHIP_NOT_FOUND"
        ? "NOT_FOUND"
        : error.code === "HANDLE_UNAVAILABLE" ||
            error.code === "PHONE_UNAVAILABLE" ||
            error.code === "GUARDIANSHIP_ALREADY_REVIEWED"
          ? "CONFLICT"
          : error.code === "DATABASE_REQUIRED"
            ? "INTERNAL_SERVER_ERROR"
            : error.code === "ADULT_REQUIRED" ||
                error.code === "PUBLIC_MINOR_PROFILE_BLOCKED" ||
                error.code === "GUARDIAN_CONSENT_REQUIRED" ||
                error.code === "INVALID_GUARDIANSHIP"
              ? "PRECONDITION_FAILED"
              : "BAD_REQUEST";
    throw new TRPCError({ code, message: error.message, cause: error });
  }
  if (error instanceof OperatorPaymentError) {
    const code =
      error.code === "ORGANIZATION_NOT_FOUND" ||
      error.code === "PAYER_NOT_FOUND" ||
      error.code === "REFERENCE_NOT_FOUND" ||
      error.code === "COLLECTION_NOT_FOUND"
        ? "NOT_FOUND"
        : error.code === "DATABASE_REQUIRED"
          ? "INTERNAL_SERVER_ERROR"
          : error.code === "COLLECTION_CONFLICT"
            ? "CONFLICT"
            : "PRECONDITION_FAILED";
    throw new TRPCError({ code, message: error.message, cause: error });
  }
  if (error instanceof OperatorServiceError) {
    const code =
      error.code === "RESOURCE_NOT_FOUND" ||
      error.code === "ORGANIZATION_NOT_FOUND" ||
      error.code === "RECIPIENT_NOT_FOUND"
        ? "NOT_FOUND"
        : error.code === "FORBIDDEN" ||
            error.code === "RESOURCE_WRONG_ORGANIZATION" ||
            error.code === "RECIPIENT_NOT_ELIGIBLE"
          ? "FORBIDDEN"
          : error.code === "DATABASE_REQUIRED"
            ? "INTERNAL_SERVER_ERROR"
            : error.code === "INVALID_TIMEZONE" ||
                error.code === "INVALID_SCHEDULE" ||
                error.code === "INVALID_CONFIGURATION" ||
                error.code === "DELIVERY_DESTINATION_MISSING"
              ? "BAD_REQUEST"
              : "PRECONDITION_FAILED";
    throw new TRPCError({ code, message: error.message, cause: error });
  }
  if (error instanceof OrganizationAccessError) {
    throw new TRPCError({
      code:
        error.code === "NOT_FOUND"
          ? "NOT_FOUND"
          : error.code === "CONFIGURATION"
            ? "PRECONDITION_FAILED"
            : "BAD_GATEWAY",
      message: error.message,
      cause: error,
    });
  }
  if (error instanceof PlayerOrganizationError) {
    const code =
      error.code === "MEMBERSHIP_REQUIRED" || error.code === "ADMIN_REQUIRED"
        ? "FORBIDDEN"
        : error.code === "DATABASE_REQUIRED"
          ? "INTERNAL_SERVER_ERROR"
          : "PRECONDITION_FAILED";
    throw new TRPCError({ code, message: error.message, cause: error });
  }
  if (error instanceof MatchServiceError) {
    const code =
      error.code === "MATCH_NOT_FOUND" || error.code === "PARTICIPANT_NOT_FOUND"
        ? "NOT_FOUND"
        : error.code === "PARTICIPANT_REQUIRED" ||
            error.code === "DEVICE_MISMATCH"
          ? "FORBIDDEN"
          : error.code === "DATABASE_REQUIRED"
            ? "INTERNAL_SERVER_ERROR"
            : error.code === "EVENT_SEQUENCE_CONFLICT"
              ? "CONFLICT"
              : "PRECONDITION_FAILED";
    throw new TRPCError({ code, message: error.message, cause: error });
  }
  if (error instanceof CatalogParticipationError) {
    const code =
      error.code === "OCCURRENCE_NOT_FOUND"
        ? "NOT_FOUND"
        : error.code === "DATABASE_REQUIRED"
          ? "INTERNAL_SERVER_ERROR"
          : error.code === "INVALID_ATTENDANCE"
            ? "BAD_REQUEST"
            : "PRECONDITION_FAILED";
    throw new TRPCError({ code, message: error.message, cause: error });
  }
  if (error instanceof ParticipationError) {
    const code =
      error.code === "NOT_FOUND"
        ? "NOT_FOUND"
        : error.code === "FORBIDDEN"
          ? "FORBIDDEN"
          : error.code === "ALREADY_DECIDED" || error.code === "CONFLICT"
            ? "CONFLICT"
            : error.code === "DATABASE_REQUIRED"
              ? "INTERNAL_SERVER_ERROR"
              : "PRECONDITION_FAILED";
    throw new TRPCError({ code, message: error.message, cause: error });
  }
  if (error instanceof CatalogSessionBookingError) {
    const code =
      error.code === "BOOKING_NOT_FOUND"
        ? "NOT_FOUND"
        : error.code === "NOT_ALLOWED"
          ? "FORBIDDEN"
          : error.code === "INVALID_REQUEST"
            ? "BAD_REQUEST"
            : error.code === "DATABASE_REQUIRED"
              ? "INTERNAL_SERVER_ERROR"
              : "PRECONDITION_FAILED";
    throw new TRPCError({ code, message: error.message, cause: error });
  }
  if (error instanceof CatalogSessionFitError) {
    // The club's own settings, not a fault: said plainly.
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: error.message,
      cause: error,
    });
  }
  if (error instanceof CatalogCheckoutError) {
    const code =
      error.code === "CATALOG_ITEM_NOT_FOUND"
        ? "NOT_FOUND"
        : error.code === "MEMBERSHIP_REQUIRED" ||
            error.code === "PARTICIPANT_NOT_ALLOWED"
          ? "FORBIDDEN"
          : error.code === "CHECKOUT_UNAVAILABLE" ||
              error.code === "ALREADY_BOOKED"
            ? "CONFLICT"
            : error.code === "ATTENDEES_INVALID"
              ? "BAD_REQUEST"
              : "PRECONDITION_FAILED";
    throw new TRPCError({ code, message: error.message, cause: error });
  }
  if (error instanceof SandDataServiceError) {
    const code =
      error.code === "MATCH_NOT_FOUND" || error.code === "PLAYER_NOT_FOUND"
        ? "NOT_FOUND"
        : error.code === "MAPPING_CONFLICT" ||
            error.code === "MERGE_CONFLICT" ||
            error.code === "CLAIM_CONFLICT"
          ? "CONFLICT"
          : error.code === "SUPER_ADMIN_REQUIRED"
            ? "FORBIDDEN"
            : error.code === "DATABASE_REQUIRED" ||
                error.code === "SOURCE_UNAVAILABLE"
              ? "INTERNAL_SERVER_ERROR"
              : "PRECONDITION_FAILED";
    throw new TRPCError({ code, message: error.message, cause: error });
  }
  throw error;
}

const videoVenueInputSchema = z
  .object({
    venueId: z.string().uuid().optional(),
    name: z.string().trim().min(1).max(180),
    address: z.string().trim().max(500).optional(),
    googlePlaceId: z.string().trim().max(255).optional(),
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
  })
  .refine(
    (venue) =>
      (venue.latitude === undefined) === (venue.longitude === undefined),
    {
      message: "Venue latitude and longitude must be supplied together.",
      path: ["latitude"],
    },
  );

/*
 * Two large public outputs the services return as inferred types. Named, the
 * router's declaration refers to them instead of writing each shape out.
 */
/* eslint-disable @typescript-eslint/no-empty-object-type */
export interface PublicProEventOutput extends NonNullable<
  Awaited<ReturnType<typeof loadPublicProEvent>>
> {}
export interface PublicProMatchOutput extends NonNullable<
  Awaited<ReturnType<typeof loadPublicProMatch>>
> {}
/* eslint-enable @typescript-eslint/no-empty-object-type */

const publicRouter = router({
  health: publicProcedure
    .output(
      z.object({
        status: z.literal("ok"),
        service: z.literal("duna-api"),
        time: z.iso.datetime(),
        databaseConfigured: z.boolean(),
        stripeConfigured: z.boolean(),
      }),
    )
    .query(() => ({
      status: "ok" as const,
      service: "duna-api" as const,
      time: new Date().toISOString(),
      databaseConfigured: Boolean(process.env.DATABASE_URL),
      stripeConfigured: isStripeConfigured(),
    })),
  videos: publicProcedure
    .input(
      z
        .object({
          eventId: z.string().uuid().optional(),
          matchId: z.string().uuid().optional(),
          ownerHandle: z.string().trim().min(2).max(48).optional(),
          liveOnly: z.boolean().optional(),
        })
        .optional(),
    )
    .output(z.array(videoSummarySchema).readonly())
    .query(async ({ input, ctx }) => {
      try {
        return await loadPublicVideos({ ...input, now: ctx.now });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  videoPlayback: publicProcedure
    .input(
      z.object({
        videoId: z.string().uuid(),
        accessToken: z.string().trim().min(32).max(160).optional(),
        platform: z.enum(["ios", "web"]),
      }),
    )
    .output(videoPlaybackOutput)
    .query(async ({ input, ctx }) => {
      try {
        return await loadVideoPlayback({
          ...input,
          actor: ctx.actor,
          requestId: ctx.requestId,
          ipAddress: ctx.ipAddress,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  videoViewHeartbeat: publicProcedure
    .use(
      rateLimitMiddleware({
        id: "video-view-heartbeat",
        capacity: 180,
        refillPerMinute: 120,
        scope: "ip",
      }),
    )
    .input(
      z.object({
        videoId: z.string().uuid(),
        viewSessionId: z.string().uuid(),
        watchedSeconds: z
          .number()
          .int()
          .min(0)
          .max(12 * 60 * 60),
        completed: z.boolean(),
      }),
    )
    .output(z.object({ recorded: z.literal(true) }))
    .mutation(async ({ input, ctx }) => {
      try {
        return await recordVideoViewHeartbeat({ ...input, now: ctx.now });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  liveMatch: publicProcedure
    .input(z.object({ matchId: z.string().uuid() }))
    .output(matchScoringStateOutput)
    .query(async ({ input }) => {
      try {
        return await loadPublicMatchScoringState(input.matchId);
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  matchDetails: publicProcedure
    .input(z.object({ matchId: z.string().uuid() }))
    .output(matchSummaryOutput)
    .query(async ({ input }) => {
      const match = await loadPublicImportedMatchSummary(input.matchId);
      if (!match) throw new TRPCError({ code: "NOT_FOUND" });
      return match;
    }),
  communityComments: publicProcedure
    .input(z.object({ subject: communitySubjectSchema }))
    .output(z.array(communityCommentSchema).readonly())
    .query(async ({ input, ctx }) => {
      try {
        return await loadCommunityComments({
          subject: input.subject,
          actor: ctx.actor,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  visionRemoteSession: publicProcedure
    .use(
      rateLimitMiddleware({
        id: "vision-remote-read",
        capacity: 180,
        refillPerMinute: 120,
        scope: "ip",
      }),
    )
    .input(z.object({ token: z.string().trim().min(32).max(160) }))
    .output(visionSessionOutput)
    .query(async ({ input, ctx }) => {
      try {
        return await loadRemoteVisionSession({
          token: input.token,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  updateVisionRemoteSession: publicProcedure
    .use(
      rateLimitMiddleware({
        id: "vision-remote-update",
        capacity: 90,
        refillPerMinute: 60,
        scope: "ip",
      }),
    )
    .input(
      z.object({
        token: z.string().trim().min(32).max(160),
        settings: visionSessionSettingsSchema.optional(),
        status: z.enum(["setup", "ready", "recording", "ended"]).optional(),
        expectedVersion: z.number().int().positive().optional(),
      }),
    )
    .output(visionSessionOutput)
    .mutation(async ({ input, ctx }) => {
      try {
        return await updateRemoteVisionSession({ ...input, now: ctx.now });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  events: publicProcedure
    .input(
      z
        .object({
          kind: z
            .enum([
              "tournament",
              "league",
              "clinic",
              "open-play",
              "private-lesson",
              "court-rental",
              "pickup",
            ])
            .optional(),
          rating: z.number().min(1).max(8).optional(),
          /** That club's own events (a demo club's included). */
          organizationSlug: z.string().trim().min(1).max(64).optional(),
        })
        .optional(),
    )
    .output(z.array(eventSummarySchema).readonly())
    .query(async ({ input, ctx }) => {
      const club = input?.organizationSlug
        ? await getRepository().public.organizationBySlug(
            input.organizationSlug,
          )
        : undefined;
      const listed = club
        ? await getRepository().operator.events(club.id)
        : await getRepository().public.events();
      const events = listed.filter((event) => {
        if (input?.kind && event.kind !== input.kind) return false;
        if (
          input?.rating !== undefined &&
          event.ratingRange &&
          (input.rating < event.ratingRange[0] ||
            input.rating > event.ratingRange[1])
        ) {
          return false;
        }
        return true;
      });
      return Promise.all(
        events.map((event) => attachEventWeather(event, ctx.now)),
      );
    }),
  eventBySlug: publicProcedure
    .input(z.object({ slug: z.string().min(1) }))
    .output(eventSummaryOutput)
    .query(async ({ input, ctx }) => {
      const event = await getRepository().public.eventBySlug(input.slug);
      if (!event) throw new TRPCError({ code: "NOT_FOUND" });
      return attachEventWeather(event, ctx.now);
    }),
  tournamentCompetition: publicProcedure
    .input(z.object({ slug: z.string().min(1) }))
    .output(tournamentCompetitionSnapshotOutput)
    .query(async ({ input }) => {
      // Demo mode: the demo tournament's published draw (SITE-5).
      if (usesDemoData()) {
        const demo = demoTournamentCompetition(input.slug);
        if (!demo) throw new TRPCError({ code: "NOT_FOUND" });
        return demo;
      }
      const event = await getRepository().public.eventBySlug(input.slug);
      if (!event) throw new TRPCError({ code: "NOT_FOUND" });
      try {
        return await loadTournamentCompetitionSnapshot({ sessionId: event.id });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  venues: publicProcedure
    .input(clubScopeInput)
    .output(z.array(venueSummarySchema).readonly())
    .query(async ({ input }) => {
      // A club's own page lists its venues, a demo club's included; every
      // other list is discovery, which leaves demo clubs out.
      if (!input?.organizationSlug) return getRepository().public.venues();
      const club = await getRepository().public.organizationBySlug(
        input.organizationSlug,
      );
      return club
        ? getRepository().public.venues(club.id)
        : getRepository().public.venues();
    }),
  venueLayout: publicProcedure
    .input(z.object({ venueId: z.string().uuid() }))
    .output(publicVenueLayoutSchema.optional())
    .query(({ input }) => loadPublicVenueLayout(input.venueId)),
  discoveryMap: publicProcedure
    .output(discoveryMapSchema)
    .query(() => loadDiscoveryMap()),
  courtBookingInventory: publicProcedure
    .input(z.object({ venueId: z.string().uuid() }))
    .output(courtBookingInventorySchema)
    .query(async ({ input }) => {
      // Demo mode: the demo club's bookable courts.
      if (usesDemoData()) {
        const demo = demoCourtBookingInventory(input.venueId);
        if (!demo) throw new TRPCError({ code: "NOT_FOUND" });
        return demo;
      }
      try {
        return await loadCourtBookingInventory(input.venueId);
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  courtAvailability: publicProcedure
    .input(
      z.object({
        venueId: z.string().uuid(),
        date: z.iso.date(),
        durationMinutes: z.number().int().min(15).max(480),
      }),
    )
    .output(courtAvailabilityOutput)
    .query(async ({ input, ctx }) => {
      if (usesDemoData()) {
        const demo = demoCourtAvailability(input, ctx.now);
        if (!demo) throw new TRPCError({ code: "NOT_FOUND" });
        return demo;
      }
      try {
        return await loadCourtAvailability({
          ...input,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  courtBookingInvite: publicProcedure
    .input(z.object({ inviteToken: z.string().uuid() }))
    .output(courtBookingInviteSummarySchema)
    .query(async ({ input, ctx }) => {
      if (usesDemoData()) {
        const demo = demoCourtBookingInvite(input.inviteToken, ctx.now);
        if (!demo) throw new TRPCError({ code: "NOT_FOUND" });
        return demo;
      }
      try {
        return await loadCourtBookingInvite(input.inviteToken);
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  guardianInvitation: publicProcedure
    .input(z.object({ token: z.string().min(32).max(96) }))
    .output(
      z
        .object({
          invitationId: z.string().uuid(),
          childDisplayName: z.string(),
          relationship: z.string(),
          status: z.enum(["pending", "claimed", "expired", "cancelled"]),
          expiresAt: z.iso.datetime(),
        })
        .optional(),
    )
    .query(async ({ input, ctx }) => {
      try {
        return await loadGuardianInvitation(input.token, ctx.now);
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  playerInvitation: publicProcedure
    .input(z.object({ inviteToken: z.string().min(32).max(96) }))
    .output(playerInvitationSchema)
    .query(async ({ input, ctx }) => {
      try {
        return await loadPlayerInvitation(input.inviteToken, ctx.now);
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  matchParticipantInvitation: publicProcedure
    .input(z.object({ inviteToken: z.string().min(32).max(96) }))
    .output(
      z.object({
        matchId: z.string().uuid(),
        invitedName: z.string(),
        reporterName: z.string(),
        opponentNames: z.array(z.string()).max(6).readonly(),
        playedAt: z.iso.datetime(),
        venueName: z.string(),
        sets: z
          .array(
            z.object({
              a: z.number().int().nonnegative(),
              b: z.number().int().nonnegative(),
            }),
          )
          .max(5)
          .readonly(),
        status: z.enum(["pending", "claimed", "expired", "cancelled"]),
        expiresAt: z.iso.datetime(),
        appDeepLink: z.string(),
        availablePlayers: z
          .array(
            z.object({
              personId: z.string().uuid(),
              displayName: z.string(),
              side: z.enum(["A", "B"]),
            }),
          )
          .max(12)
          .readonly(),
      }),
    )
    .query(async ({ input, ctx }) => {
      try {
        return await loadMatchParticipantInvitation(input.inviteToken, ctx.now);
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  staffInvitation: publicProcedure
    .input(z.object({ inviteToken: z.string().min(32).max(128) }))
    .output(
      z.object({
        id: z.string().uuid(),
        organizationName: z.string(),
        invitedName: z.string(),
        role: z.enum([
          "coach",
          "director",
          "manager",
          "front-desk",
          "accountant",
        ]),
        workerClassification: z.enum(["1099-contractor", "w2-employee"]),
        status: z.enum(["pending", "claimed", "expired", "cancelled"]),
        expiresAt: z.iso.datetime(),
      }),
    )
    .query(async ({ input, ctx }) => {
      try {
        return await loadStaffInvitation(input.inviteToken, ctx.now);
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  players: publicProcedure
    .input(
      z
        .object({ limit: z.number().int().min(1).max(50).default(12) })
        .optional(),
    )
    .output(z.array(personSummarySchema).readonly())
    .query(({ input }) => getRepository().public.players(input?.limit ?? 12)),
  searchPlayers: publicProcedure
    .input(
      z.object({
        query: z.string().trim().min(2).max(100),
        limit: z.number().int().min(1).max(50).default(20),
      }),
    )
    .query(({ input }) => searchPublicPlayers(input)),
  playerProfile: publicProcedure
    .input(z.object({ handle: z.string().min(1) }))
    .output(personSummarySchema)
    .query(async ({ input }) => {
      const player = await getRepository().public.playerByHandle(input.handle);
      if (!player) throw new TRPCError({ code: "NOT_FOUND" });
      return player;
    }),
  playerRoute: publicProcedure
    .input(z.object({ identifier: z.string().trim().min(1).max(240) }))
    .output(
      z.object({
        player: personSummarySchema,
        canonicalPath: z.string().startsWith("/players/"),
      }),
    )
    .query(async ({ input }) => {
      if (!process.env.DATABASE_URL) {
        const player = await getRepository().public.playerByHandle(
          input.identifier,
        );
        if (!player) throw new TRPCError({ code: "NOT_FOUND" });
        return { player, canonicalPath: `/players/${player.handle}` };
      }
      const route = await resolvePublicPlayerRoute(input.identifier);
      if (!route) throw new TRPCError({ code: "NOT_FOUND" });
      const player = await getRepository().public.playerByHandle(route.handle);
      if (!player) throw new TRPCError({ code: "NOT_FOUND" });
      return { player, canonicalPath: route.canonicalPath };
    }),
  playerPerformance: publicProcedure
    .input(z.object({ handle: z.string().trim().min(1).max(48) }))
    .query(async ({ input }) => {
      const performance = await loadPublicPlayerPerformanceByHandle(
        input.handle,
      );
      if (!performance) throw new TRPCError({ code: "NOT_FOUND" });
      return performance;
    }),
  playerIntelligence: publicProcedure
    .input(z.object({ handle: z.string().trim().min(1).max(48) }))
    .query(async ({ input }) => {
      try {
        const intelligence = await loadPublicPlayerIntelligenceByHandle(
          input.handle,
        );
        if (!intelligence) throw new TRPCError({ code: "NOT_FOUND" });
        return intelligence;
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  ratingLab: publicProcedure.query(() => loadPublicRatingLab()),
  worldRankings: publicProcedure.query(() => loadPublicWorldRankings()),
  worldRankingPlayer: publicProcedure
    .input(z.object({ identifier: z.string().trim().min(1).max(240) }))
    .query(async ({ input }) => {
      const player = await loadPublicWorldRankingPlayer(input.identifier);
      if (!player) throw new TRPCError({ code: "NOT_FOUND" });
      return player;
    }),
  proCoverage: publicProcedure.query(({ ctx }) =>
    loadPublicProCoverage(ctx.now),
  ),
  predictionDiscovery: publicProcedure
    .input(
      z
        .object({ limit: z.number().int().min(1).max(20).default(8) })
        .optional(),
    )
    .output(predictionDiscoveryOutput)
    .query(({ input, ctx }) =>
      loadPredictionDiscovery({
        viewerPersonId: ctx.actor?.personId,
        limit: input?.limit,
        now: ctx.now,
      }),
    ),
  proEvent: publicProcedure
    .input(z.object({ slug: z.string().trim().min(1).max(180) }))
    .query(async ({ input, ctx }): Promise<PublicProEventOutput> => {
      const event = await loadPublicProEvent(
        input.slug,
        ctx.actor?.personId,
        ctx.now,
      );
      if (!event) throw new TRPCError({ code: "NOT_FOUND" });
      return event;
    }),
  proTeam: publicProcedure
    .input(z.object({ teamNo: z.number().int().positive() }))
    .query(async ({ input }) => {
      const team = await loadPublicProfessionalTeam(input.teamNo);
      if (!team) throw new TRPCError({ code: "NOT_FOUND" });
      return team;
    }),
  proTeams: publicProcedure.query(() => loadPublicProfessionalTeamIndex()),
  proMatch: publicProcedure
    .input(
      z.object({
        eventSlug: z.string().trim().min(1).max(180),
        matchId: z.string().uuid(),
      }),
    )
    .query(async ({ input, ctx }): Promise<PublicProMatchOutput> => {
      const match = await loadPublicProMatch(
        input.eventSlug,
        input.matchId,
        ctx.actor?.personId,
        ctx.now,
      );
      if (!match) throw new TRPCError({ code: "NOT_FOUND" });
      return match;
    }),
  proMatchPredictionMarket: publicProcedure
    .input(
      z.object({
        eventSlug: z.string().trim().min(1).max(180),
        matchId: z.string().uuid(),
      }),
    )
    .output(predictionMarketOutput)
    .query(async ({ input, ctx }) => {
      const event = await loadPublicProEvent(
        input.eventSlug,
        ctx.actor?.personId,
        ctx.now,
      );
      const match = event?.matches.find(
        (candidate) => candidate.id === input.matchId,
      );
      if (!event || !match) throw new TRPCError({ code: "NOT_FOUND" });
      const definition = {
        subjectType: "pro-match" as const,
        subjectId: match.id,
        groupKey: `pro-event:${event.id}`,
        title: `${match.teamA.label} vs ${match.teamB.label}`,
        yesLabel: match.teamA.label,
        noLabel: match.teamB.label,
        initialYesPriceBps: Math.max(
          100,
          Math.min(9_900, Math.round(match.prediction.teamA * 100)),
        ),
        resolvedSide:
          match.status === "completed" && match.winnerSide
            ? match.winnerSide === "A"
              ? ("yes" as const)
              : ("no" as const)
            : undefined,
        locksAt: match.scheduledAt ? new Date(match.scheduledAt) : undefined,
        sourceSnapshot: {
          eventId: event.id,
          eventSlug: event.slug,
          canonicalPath: match.canonicalPath,
          roundLabel: match.roundLabel,
          modelBasis: match.prediction.basis,
          modelTeamA: match.prediction.teamA,
          modelTeamB: match.prediction.teamB,
        },
      };
      const storedMarket = await ensurePredictionMarket(definition);
      if (
        !predictionMarketLabelsMatchDefinition({
          market: storedMarket,
          definition,
        })
      ) {
        throw new TRPCError({ code: "NOT_FOUND" });
      }
      if (definition.resolvedSide) {
        await settlePredictionMarket({
          marketId: storedMarket.id,
          resolvedSide: definition.resolvedSide,
          now: ctx.now,
        });
      }
      const market = await loadPredictionMarket({
        subjectType: definition.subjectType,
        subjectId: definition.subjectId,
        viewerPersonId: ctx.actor?.personId,
        now: ctx.now,
      });
      if (!market) throw new TRPCError({ code: "NOT_FOUND" });
      return market;
    }),
  proMatchPredictionMarkets: publicProcedure
    .input(
      z.object({
        matches: z
          .array(
            z.object({
              eventSlug: z.string().trim().min(1).max(180),
              matchId: z.string().uuid(),
            }),
          )
          .max(40),
      }),
    )
    .output(z.record(z.string().uuid(), predictionMarketSchema))
    .query(async ({ input, ctx }) => {
      const eventSlugs = [
        ...new Set(input.matches.map((match) => match.eventSlug)),
      ];
      const eventRows = await Promise.all(
        eventSlugs.map(
          async (eventSlug) =>
            [
              eventSlug,
              await loadPublicProEvent(eventSlug, ctx.actor?.personId, ctx.now),
            ] as const,
        ),
      );
      const eventsBySlug = new Map(eventRows);
      const rows = await Promise.all(
        input.matches.map(async (requested) => {
          const event = eventsBySlug.get(requested.eventSlug);
          const match = event?.matches.find(
            (candidate) => candidate.id === requested.matchId,
          );
          if (!event || !match) return undefined;
          const definition = {
            subjectType: "pro-match" as const,
            subjectId: match.id,
            groupKey: `pro-event:${event.id}`,
            title: `${match.teamA.label} vs ${match.teamB.label}`,
            yesLabel: match.teamA.label,
            noLabel: match.teamB.label,
            initialYesPriceBps: Math.max(
              100,
              Math.min(9_900, Math.round(match.prediction.teamA * 100)),
            ),
            resolvedSide:
              match.status === "completed" && match.winnerSide
                ? match.winnerSide === "A"
                  ? ("yes" as const)
                  : ("no" as const)
                : undefined,
            locksAt: match.scheduledAt
              ? new Date(match.scheduledAt)
              : undefined,
            sourceSnapshot: {
              eventId: event.id,
              eventSlug: event.slug,
              canonicalPath: match.canonicalPath,
              roundLabel: match.roundLabel,
              modelBasis: match.prediction.basis,
              modelTeamA: match.prediction.teamA,
              modelTeamB: match.prediction.teamB,
            },
          };
          const storedMarket = await ensurePredictionMarket(definition);
          if (
            !predictionMarketLabelsMatchDefinition({
              market: storedMarket,
              definition,
            })
          ) {
            return undefined;
          }
          if (definition.resolvedSide) {
            await settlePredictionMarket({
              marketId: storedMarket.id,
              resolvedSide: definition.resolvedSide,
              now: ctx.now,
            });
          }
          const market = await loadPredictionMarket({
            subjectType: definition.subjectType,
            subjectId: definition.subjectId,
            viewerPersonId: ctx.actor?.personId,
            now: ctx.now,
          });
          return market ? ([match.id, market] as const) : undefined;
        }),
      );
      return Object.fromEntries(
        rows.filter((row): row is NonNullable<(typeof rows)[number]> =>
          Boolean(row),
        ),
      );
    }),
  proEventPredictionMarkets: publicProcedure
    .input(z.object({ eventSlug: z.string().trim().min(1).max(180) }))
    .output(z.array(predictionMarketSchema).readonly())
    .query(async ({ input, ctx }) => {
      const event = await loadPublicProEvent(
        input.eventSlug,
        ctx.actor?.personId,
        ctx.now,
      );
      if (!event) throw new TRPCError({ code: "NOT_FOUND" });
      const fallbackPercentage =
        100 / Math.max(1, event.winnerPrediction.entries.length);
      const champion = event.podium.champion;
      const titleMatch = professionalEventTitleMatch(event.matches);
      const championLeagueTeamName =
        titleMatch?.winnerSide === "A"
          ? titleMatch.leagueTeamAName
          : titleMatch?.winnerSide === "B"
            ? titleMatch.leagueTeamBName
            : undefined;
      const normalizedRoster = (
        players: readonly { readonly name: string }[],
      ) =>
        players
          .map((player) => player.name.trim().toLocaleLowerCase())
          .sort()
          .join("|");
      const championEntry = champion
        ? event.winnerPrediction.entries.find(
            (entry) =>
              (championLeagueTeamName !== undefined &&
                entry.label.trim().toLocaleLowerCase() ===
                  championLeagueTeamName.trim().toLocaleLowerCase()) ||
              entry.label === champion.label ||
              normalizedRoster(
                event.teamEntries.find(
                  (candidate) =>
                    candidate.externalTeamId === entry.externalTeamId,
                )?.players ?? [],
              ) === normalizedRoster(champion.players),
          )
        : undefined;
      return Promise.all(
        event.winnerPrediction.entries.map(async (entry) => {
          const definition = {
            subjectType: "pro-event-team" as const,
            subjectId: `${event.id}:${entry.externalTeamId}`,
            groupKey: `pro-event:${event.id}`,
            title: `Will ${entry.label} win ${event.name}?`,
            yesLabel: `${entry.label} wins`,
            noLabel: `${entry.label} does not win`,
            initialYesPriceBps: Math.max(
              100,
              Math.min(
                9_900,
                Math.round(
                  (entry.percentage > 0
                    ? entry.percentage
                    : fallbackPercentage) * 100,
                ),
              ),
            ),
            locksAt: event.endsOn
              ? new Date(`${event.endsOn}T23:59:59.999Z`)
              : undefined,
            sourceSnapshot: {
              eventId: event.id,
              eventSlug: event.slug,
              externalTeamId: entry.externalTeamId,
              seed: entry.seed,
              modelRating: entry.averageRating,
            },
          };
          const storedMarket = await ensurePredictionMarket(definition);
          if (event.status === "completed" && championEntry) {
            await settlePredictionMarket({
              marketId: storedMarket.id,
              resolvedSide:
                entry.externalTeamId === championEntry.externalTeamId
                  ? "yes"
                  : "no",
              now: ctx.now,
            });
          }
          const market = await loadPredictionMarket({
            subjectType: definition.subjectType,
            subjectId: definition.subjectId,
            viewerPersonId: ctx.actor?.personId,
            now: ctx.now,
          });
          if (!market) throw new TRPCError({ code: "NOT_FOUND" });
          return market;
        }),
      );
    }),
  eventPredictionMarkets: publicProcedure
    .input(z.object({ eventSlug: z.string().trim().min(1).max(180) }))
    .output(
      z.object({
        entries: z
          .array(
            z.object({
              externalTeamId: z.string().uuid(),
              label: z.string(),
            }),
          )
          .readonly(),
        markets: z.array(predictionMarketSchema).readonly(),
      }),
    )
    .query(async ({ input, ctx }) => {
      const result = await loadPublicEventTeamPredictionDefinitions(
        input.eventSlug,
      );
      if (!result) throw new TRPCError({ code: "NOT_FOUND" });
      const markets = await Promise.all(
        result.entries.map(async (entry) => {
          await ensurePredictionMarket(entry.definition);
          const market = await loadPredictionMarket({
            subjectType: entry.definition.subjectType,
            subjectId: entry.definition.subjectId,
            viewerPersonId: ctx.actor?.personId,
            now: ctx.now,
          });
          if (!market) throw new TRPCError({ code: "NOT_FOUND" });
          return market;
        }),
      );
      return {
        entries: result.entries.map((entry) => ({
          externalTeamId: entry.externalTeamId,
          label: entry.label,
        })),
        markets,
      };
    }),
  predictionMarket: publicProcedure
    .input(
      z.object({
        subjectType: z.enum([
          "match",
          "event-team",
          "pro-match",
          "pro-event-team",
        ]),
        subjectId: z.string().trim().min(1).max(320),
      }),
    )
    .output(predictionMarketSchema.optional())
    .query(({ input, ctx }) =>
      loadPredictionMarket({
        ...input,
        viewerPersonId: ctx.actor?.personId,
        now: ctx.now,
      }),
    ),
  /**
   * Whether a pick is offered on a match of a Duna event: a competitive
   * event (not a clinic, open play, lesson, rental or pickup game), outside
   * a junior division and with no junior on either team. Yes or
   * no only, the same for every reader, so it never says a player is a
   * junior. `matchPredictionMarket` and `placeMatchPredictionOrder` apply
   * the same rule.
   */
  matchPicks: publicProcedure
    .input(z.object({ matchId: z.string().uuid() }))
    .output(z.object({ allowed: z.boolean() }))
    .query(async ({ input }) => ({
      allowed: Boolean(
        await loadPublicMatchPredictionDefinition(input.matchId),
      ),
    })),
  matchPredictionMarket: publicProcedure
    .input(z.object({ matchId: z.string().uuid() }))
    .output(predictionMarketOutput)
    .query(async ({ input, ctx }) => {
      const definition = await loadPublicMatchPredictionDefinition(
        input.matchId,
      );
      if (!definition) throw new TRPCError({ code: "NOT_FOUND" });
      const storedMarket = await ensurePredictionMarket(definition);
      if (definition.resolvedSide) {
        await settlePredictionMarket({
          marketId: storedMarket.id,
          resolvedSide: definition.resolvedSide,
          now: ctx.now,
        });
      }
      const market = await loadPredictionMarket({
        subjectType: definition.subjectType,
        subjectId: definition.subjectId,
        viewerPersonId: ctx.actor?.personId,
        now: ctx.now,
      });
      if (!market) throw new TRPCError({ code: "NOT_FOUND" });
      return market;
    }),
  organizationBySlug: publicProcedure
    .input(z.object({ slug: z.string().min(1) }))
    .output(organizationSummaryOutput)
    .query(async ({ input }) => {
      const organization = await getRepository().public.organizationBySlug(
        input.slug,
      );
      if (!organization) throw new TRPCError({ code: "NOT_FOUND" });
      return organization;
    }),
  organizationStorefront: publicProcedure
    .input(z.object({ slug: z.string().trim().min(1).max(64) }))
    .output(publicOrganizationStorefrontOutput)
    .query(async ({ input, ctx }) => {
      // Demo mode (no database): the demo clubs' storefronts (SITE-5).
      if (usesDemoData()) {
        const demo = demoOrganizationStorefront(input.slug, ctx.now);
        if (!demo) throw new TRPCError({ code: "NOT_FOUND" });
        return demo;
      }
      const storefront = await loadPublicOrganizationStorefront(input.slug);
      if (!storefront) throw new TRPCError({ code: "NOT_FOUND" });
      return storefront;
    }),
  catalogRecommendations: publicProcedure
    .input(
      z.object({
        organizationSlug: z.string().trim().min(1).max(64),
        catalogItemId: z.string().uuid().optional(),
        title: z.string().trim().min(1).max(180),
        type: z.enum(["event", "service", "good", "plan"]),
        subtype: z.string().trim().min(1).max(64).optional(),
        latitude: z.number().min(-90).max(90).optional(),
        longitude: z.number().min(-180).max(180).optional(),
      }),
    )
    .output(publicCatalogRecommendationsSchema)
    .query(({ input }) => loadPublicCatalogRecommendations(input)),
  coaches: publicProcedure
    .input(
      z
        .object({
          organizationSlug: z.string().trim().min(1).max(64).optional(),
        })
        .optional(),
    )
    .output(z.array(publicCoachSchema).readonly())
    .query(({ input }) =>
      loadPublicCoaches({
        organizationSlug: input?.organizationSlug,
      }),
    ),
  coach: publicProcedure
    .input(
      z.object({
        handle: z.string().trim().min(2).max(48),
        organizationSlug: z.string().trim().min(1).max(64).optional(),
      }),
    )
    .output(publicCoachOutput)
    .query(async ({ input }) => {
      const coach = await loadPublicCoach(input.handle, input.organizationSlug);
      if (!coach) throw new TRPCError({ code: "NOT_FOUND" });
      return coach;
    }),
  // R3 domain seams: code lives in ./routers/<domain>.ts (see ./routers/README.md).
  flags: flagsPublicRouter,
  trainingDrills: trainingDrillsPublicRouter,
  facility: facilityPublicRouter,
  search: searchPublicRouter,
  conditions: conditionsPublicRouter,
  clubProfiles: clubProfilesPublicRouter,
  recruiting: recruitingPublicRouter,
  clubEntries: clubEntriesPublicRouter,
  // W3-0 seams (schema steward): legal document versions.
  legal: legalPublicRouter,
  participation: participationPublicRouter,
  // SITE-3: add a score without an account (./routers/add-score.ts).
  addScore: addScorePublicRouter,
  // LIVE-API: Duna Live snapshot, player search and a player's day.
  live: livePublicRouter,
  // MOMENTS: a share link's stored card, by its token.
  moments: momentsPublicRouter,
  leagues: leaguesPublicRouter,
  // RATING-ONBOARDING: competition background on a public profile.
  ratingOnboarding: ratingOnboardingPublicRouter,
});

const playerRouter = router({
  matchVideos: protectedProcedure
    .use(requireScope("matches:read"))
    .input(z.object({ matchId: z.string().uuid() }))
    .output(z.array(videoSummarySchema).readonly())
    .query(async ({ input, ctx }) => {
      try {
        return await loadMatchVideosForActor({
          actor: ctx.actor!,
          matchId: input.matchId,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  communityAccess: protectedProcedure
    .use(requireScope("profile:read"))
    .output(communityAccessSchema)
    .query(async ({ ctx }) => {
      try {
        return await loadCommunityAccess({ actor: ctx.actor!, now: ctx.now });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  matchJournal: protectedProcedure
    .use(requireScope("matches:read"))
    .input(z.object({ matchId: z.string().uuid() }))
    .output(matchJournalWorkspaceOutput)
    .query(async ({ input, ctx }) => {
      try {
        return await loadMatchJournal({
          actor: ctx.actor!,
          matchId: input.matchId,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  createMatchJournalNote: protectedProcedure
    .use(requireScope("matches:read"))
    .use(
      rateLimitMiddleware({
        id: "player-match-journal-create",
        capacity: 20,
        refillPerMinute: 6,
      }),
    )
    .input(
      z.object({
        matchId: z.string().uuid(),
        body: z.string().trim().min(1).max(5_000),
        source: z.enum(["typed", "voice"]),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(matchJournalNoteSchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.createMatchJournalNote",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await createMatchJournalNote({
              actor: ctx.actor!,
              matchId: input.matchId,
              body: input.body,
              source: input.source,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  refreshMatchJournalSummary: protectedProcedure
    .use(requireScope("matches:read"))
    .use(
      rateLimitMiddleware({
        id: "player-match-journal-summary",
        capacity: 12,
        refillPerMinute: 4,
      }),
    )
    .input(z.object({ noteId: z.string().uuid() }))
    .output(matchJournalNoteSchema)
    .mutation(async ({ input, ctx }) => {
      try {
        return await refreshMatchJournalSummary({
          actor: ctx.actor!,
          noteId: input.noteId,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  createMatchNoteShare: protectedProcedure
    .use(requireScope("matches:read"))
    .use(
      rateLimitMiddleware({
        id: "player-match-note-share",
        capacity: 8,
        refillPerMinute: 2,
      }),
    )
    .input(z.object({ matchId: z.string().uuid() }))
    .output(
      z.object({
        id: z.string().uuid(),
        token: z.string().min(32),
        path: z.string().startsWith("/matches/"),
        expiresAt: z.iso.datetime(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      try {
        return await createMatchNoteShare({
          actor: ctx.actor!,
          matchId: input.matchId,
          requestId: ctx.requestId,
          ipAddress: ctx.ipAddress,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  claimMatchNoteShare: protectedProcedure
    .use(requireScope("profile:read"))
    .input(z.object({ token: z.string().trim().min(32).max(160) }))
    .output(z.object({ matchId: z.string().uuid(), claimed: z.literal(true) }))
    .mutation(async ({ input, ctx }) => {
      try {
        return await claimMatchNoteShare({
          actor: ctx.actor!,
          token: input.token,
          requestId: ctx.requestId,
          ipAddress: ctx.ipAddress,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  revokeMatchNoteShare: protectedProcedure
    .use(requireScope("matches:read"))
    .input(z.object({ shareId: z.string().uuid() }))
    .output(z.object({ revoked: z.literal(true) }))
    .mutation(async ({ input, ctx }) => {
      try {
        return await revokeMatchNoteShare({
          actor: ctx.actor!,
          shareId: input.shareId,
          requestId: ctx.requestId,
          ipAddress: ctx.ipAddress,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  createCommunityComment: protectedProcedure
    .use(requireScope("social:write"))
    .use(
      rateLimitMiddleware({
        id: "community-comment-create",
        capacity: 12,
        refillPerMinute: 4,
      }),
    )
    .input(
      z.object({
        subject: communitySubjectSchema,
        body: z.string().trim().min(1).max(1_500),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(communityCommentSchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.createCommunityComment",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await createCommunityComment({
              actor: ctx.actor!,
              subject: input.subject,
              body: input.body,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  deleteCommunityComment: protectedProcedure
    .use(requireScope("social:write"))
    .input(z.object({ commentId: z.string().uuid() }))
    .output(z.object({ removed: z.literal(true) }))
    .mutation(async ({ input, ctx }) => {
      try {
        return await deleteCommunityComment({
          actor: ctx.actor!,
          commentId: input.commentId,
          requestId: ctx.requestId,
          ipAddress: ctx.ipAddress,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  trainingWorkspace: protectedProcedure
    .use(requireScope("profile:read"))
    .output(playerTrainingWorkspaceOutput)
    .query(async ({ ctx }) => {
      try {
        return await loadPlayerTrainingWorkspace({
          actor: ctx.actor!,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  submitTrainingResponse: protectedProcedure
    .use(requireScope("profile:write"))
    .use(
      rateLimitMiddleware({
        id: "player-training-response",
        capacity: 20,
        refillPerMinute: 5,
      }),
    )
    .input(submitTrainingAthleteResponseInputSchema)
    .output(
      z.object({
        eventId: z.string().uuid(),
        submittedAt: z.iso.datetime(),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.submitTrainingResponse",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await submitTrainingAthleteResponse({
              actor: ctx.actor!,
              response: input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  virtualSessions: protectedProcedure
    .use(requireScope("profile:read"))
    .output(playerVirtualSessionRecordsSchema)
    .query(({ ctx }) => loadPlayerVirtualSessionRecords(ctx.actor!.personId)),
  memberCard: protectedProcedure
    .use(requireScope("profile:read"))
    .output(playerMemberCardSchema)
    .query(async ({ ctx }) => {
      try {
        return await loadPlayerMemberCard({
          actor: ctx.actor!,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  eventNotes: protectedProcedure
    .input(
      z.object({
        activityType: z.enum(["pickup", "session"]),
        activityId: z.string().uuid(),
      }),
    )
    .output(
      z
        .array(
          z.object({
            id: z.string().uuid(),
            body: z.string(),
            visibility: z.enum(["private", "shared-with-host"]),
            source: z.enum(["typed", "voice"]),
            audioUrl: z.string().url().optional(),
            createdAt: z.iso.datetime(),
          }),
        )
        .readonly(),
    )
    .query(async ({ input, ctx }) => {
      try {
        return await loadPlayerEventNotes({ actor: ctx.actor!, ...input });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  createEventNote: protectedProcedure
    .input(
      z
        .object({
          activityType: z.enum(["pickup", "session"]),
          activityId: z.string().uuid(),
          body: z.string().trim().min(1).max(5_000),
          visibility: z.enum(["private", "shared-with-host"]),
          source: z.enum(["typed", "voice"]),
          audioUrl: z.string().url().optional(),
          idempotencyKey: z.string().uuid(),
        })
        .refine(
          (value) => value.source !== "voice" || Boolean(value.audioUrl),
          "Voice reflections require an audio recording.",
        ),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.createEventNote",
        request: input,
        ctx,
        execute: () =>
          createPlayerEventNote({
            actor: ctx.actor!,
            activityType: input.activityType,
            activityId: input.activityId,
            body: input.body,
            visibility: input.visibility,
            source: input.source,
            audioUrl: input.audioUrl,
            requestId: ctx.requestId,
            ipAddress: ctx.ipAddress,
            now: ctx.now,
          }),
      }),
    ),
  matchAvailability: adultProcedure
    .output(z.array(matchAvailabilityPostSchema).readonly())
    .query(({ ctx }) =>
      loadOwnMatchAvailability({ actor: ctx.actor!, now: ctx.now }),
    ),
  createMatchAvailability: adultProcedure
    .use(
      rateLimitMiddleware({
        id: "match-availability-create",
        capacity: 12,
        refillPerMinute: 4,
      }),
    )
    .input(
      z
        .object({
          venueId: z.string().uuid().optional(),
          startsAt: z.iso.datetime(),
          endsAt: z.iso.datetime(),
          matchType: z.enum(["either", "competitive", "casual"]),
          genderPreference: z.enum(["open", "mens", "womens", "mixed"]),
          formatPreferences: z
            .array(z.enum(["2s", "3s", "4s", "6s", "king-queen"]))
            .max(5),
          ratingMinimum: z.number().min(1).max(8).optional(),
          ratingMaximum: z.number().min(1).max(8).optional(),
          note: z.string().trim().max(500).optional(),
          idempotencyKey: z.string().uuid(),
        })
        .refine((value) => new Date(value.endsAt) > new Date(value.startsAt), {
          message: "Availability must end after it starts.",
          path: ["endsAt"],
        }),
    )
    .output(matchAvailabilityPostSchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.createMatchAvailability",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await createMatchAvailabilityPost({
              actor: ctx.actor!,
              venueId: input.venueId,
              startsAt: new Date(input.startsAt),
              endsAt: new Date(input.endsAt),
              matchType: input.matchType,
              genderPreference: input.genderPreference,
              formatPreferences: input.formatPreferences,
              ratingMinimum: input.ratingMinimum,
              ratingMaximum: input.ratingMaximum,
              note: input.note,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  cancelMatchAvailability: adultProcedure
    .input(
      z.object({
        postId: z.string().uuid(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(matchAvailabilityPostSchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.cancelMatchAvailability",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await cancelMatchAvailabilityPost({
              actor: ctx.actor!,
              postId: input.postId,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  matchAvailabilityCandidates: adultProcedure
    .use(
      rateLimitMiddleware({
        id: "match-availability-candidates",
        capacity: 60,
        refillPerMinute: 30,
      }),
    )
    .input(
      z
        .object({
          venueId: z.string().uuid().optional(),
          startsAt: z.iso.datetime(),
          endsAt: z.iso.datetime(),
          matchType: z.enum(["competitive", "casual"]),
          genderPreference: z.enum(["open", "mens", "womens", "mixed"]),
          format: z.enum(["2s", "3s", "4s", "6s", "king-queen"]),
        })
        .refine((value) => new Date(value.endsAt) > new Date(value.startsAt)),
    )
    .output(z.array(matchAvailabilityCandidateSchema).readonly())
    .query(async ({ input, ctx }) => {
      try {
        return await loadMatchAvailabilityCandidates({
          actor: ctx.actor!,
          venueId: input.venueId,
          startsAt: new Date(input.startsAt),
          endsAt: new Date(input.endsAt),
          matchType: input.matchType,
          genderPreference: input.genderPreference,
          format: input.format,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  coachingNotes: protectedProcedure
    .use(requireScope("profile:read"))
    .input(
      z.object({ subjectPersonId: z.string().uuid().optional() }).default({}),
    )
    .output(z.array(playerCoachingNoteSchema).readonly())
    .query(async ({ input, ctx }) => {
      if (ctx.actor!.isDemo && !process.env.DATABASE_URL) return [];
      try {
        return await loadPlayerCoachingNotes({
          actor: ctx.actor!,
          subjectPersonId: input.subjectPersonId,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  // H1: age, consent and region are enforced in the Health service
  // (services/health/policy.ts), not by the retired adult-only gate.
  healthDashboard: protectedProcedure
    .output(healthDashboardOutput)
    .query(async ({ ctx }) => {
      try {
        return await loadHealthDashboard({
          actor: ctx.actor!,
          requestId: ctx.requestId,
          ipAddress: ctx.ipAddress,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  // H1: age, consent and region are enforced in the Health service
  // (services/health/policy.ts), not by the retired adult-only gate.
  healthProfile: protectedProcedure
    .input(z.object({ personId: z.string().uuid() }))
    .output(healthProfileOutput)
    .query(async ({ input, ctx }) => {
      try {
        return await loadHealthProfile({
          actor: ctx.actor!,
          subjectPersonId: input.personId,
          requestId: ctx.requestId,
          ipAddress: ctx.ipAddress,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  // H1: age, consent and region are enforced in the Health service
  // (services/health/policy.ts), not by the retired adult-only gate.
  syncHealthSamples: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "health-sync",
        // A first-time HealthKit backfill is deliberately paged and encrypted
        // in small requests. Allow one bounded import session without treating
        // it like interactive API abuse.
        capacity: 75,
        refillPerMinute: 15,
      }),
    )
    .input(
      z.object({
        categories: z.array(healthCategorySchema).min(1).max(4),
        timezone: z.string().trim().min(1).max(64),
        earliestAuthorizedAt: z.iso.datetime().optional(),
        samples: z.array(healthSampleInputSchema).max(500),
        deletedExternalIds: z.array(z.string().uuid()).max(500),
        storefrontCountry: healthStorefrontCountrySchema,
      }),
    )
    .output(
      z.object({
        imported: z.number().int().nonnegative(),
        deleted: z.number().int().nonnegative(),
        dropped: z.number().int().nonnegative().optional(),
        protocolVersion: z.literal(2),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      try {
        return await syncHealthSamples({
          actor: ctx.actor!,
          categories: input.categories,
          timezone: input.timezone,
          earliestAuthorizedAt: input.earliestAuthorizedAt
            ? new Date(input.earliestAuthorizedAt)
            : undefined,
          samples: input.samples,
          deletedExternalIds: input.deletedExternalIds,
          storefront: input.storefrontCountry,
          syncedAt: ctx.now,
          requestId: ctx.requestId,
          ipAddress: ctx.ipAddress,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  // H1: age, consent and region are enforced in the Health service
  // (services/health/policy.ts), not by the retired adult-only gate.
  saveHealthCheckIn: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "health-check-in",
        capacity: 12,
        refillPerMinute: 4,
      }),
    )
    .input(
      z.object({
        checkIn: healthCheckInInputSchema,
        storefrontCountry: healthStorefrontCountrySchema,
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(z.object({ saved: z.literal(true) }))
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.saveHealthCheckIn",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await saveHealthCheckIn({
              actor: ctx.actor!,
              checkIn: input.checkIn,
              storefront: input.storefrontCountry,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  // H1: age, consent and region are enforced in the Health service
  // (services/health/policy.ts), not by the retired adult-only gate.
  createHealthSharingGrant: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "health-sharing-grant",
        capacity: 20,
        refillPerMinute: 5,
      }),
    )
    .input(
      z
        .object({
          kind: z.enum(["player", "coach", "organization"]),
          personId: z.string().uuid().optional(),
          organizationId: z.string().uuid().optional(),
          categories: z.array(healthCategorySchema).min(1).max(4),
          scopes: z.array(healthSharingScopeSchema).min(1).max(3),
          expiresAt: z.iso.datetime(),
          storefrontCountry: healthStorefrontCountrySchema,
          idempotencyKey: z.string().uuid(),
        })
        .refine(
          (value) =>
            value.kind === "organization"
              ? Boolean(value.organizationId && !value.personId)
              : Boolean(value.personId && !value.organizationId),
          {
            message: "Choose exactly one eligible Health recipient.",
            path: ["kind"],
          },
        ),
    )
    .output(
      z.object({
        id: z.string().uuid(),
        approvalStatus: z
          .enum(["not-required", "pending", "approved", "denied"])
          .optional(),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.createHealthSharingGrant",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await createHealthSharingGrant({
              actor: ctx.actor!,
              candidate: {
                kind: input.kind,
                personId: input.personId,
                organizationId: input.organizationId,
              },
              categories: input.categories,
              scopes: input.scopes,
              expiresAt: new Date(input.expiresAt),
              storefront: input.storefrontCountry,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  // H1: age, consent and region are enforced in the Health service
  // (services/health/policy.ts), not by the retired adult-only gate.
  revokeHealthSharingGrant: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "health-sharing-revoke",
        capacity: 30,
        refillPerMinute: 10,
      }),
    )
    .input(
      z.object({
        grantId: z.string().uuid(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(z.object({ revoked: z.literal(true) }))
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.revokeHealthSharingGrant",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await revokeHealthSharingGrant({
              actor: ctx.actor!,
              grantId: input.grantId,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  // H1: age, consent and region are enforced in the Health service
  // (services/health/policy.ts), not by the retired adult-only gate.
  disconnectHealth: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "health-disconnect",
        capacity: 5,
        refillPerMinute: 1,
      }),
    )
    .input(z.object({ idempotencyKey: z.string().uuid() }))
    .output(
      z.object({
        deletedSamples: z.number().int().nonnegative(),
        deletedCheckIns: z.number().int().nonnegative(),
        revokedGrants: z.number().int().nonnegative(),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.disconnectHealth",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await disconnectHealth({
              actor: ctx.actor!,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  videoStudio: protectedProcedure
    .output(videoStudioOutput)
    .query(async ({ ctx }) => {
      try {
        return await loadVideoStudio(ctx.actor!, ctx.now);
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  beginYoutubeChannelConnection: protectedProcedure
    .use(requireScope("social:write"))
    .use(
      rateLimitMiddleware({
        id: "video-youtube-connect",
        capacity: 6,
        refillPerMinute: 1,
      }),
    )
    .input(
      z.object({
        scope: z.enum(["personal", "organization"]).default("personal"),
        returnUrl: z.url(),
      }),
    )
    .output(
      z.object({
        authorizationUrl: z.url(),
        expiresAt: z.iso.datetime(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      try {
        return await beginYoutubeChannelConnection({
          actor: ctx.actor!,
          scope: input.scope,
          returnUrl: input.returnUrl,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  disconnectYoutubeChannel: protectedProcedure
    .use(requireScope("social:write"))
    .input(
      z.object({
        connectionId: z.string().uuid(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(z.object({ disconnected: z.literal(true) }))
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.disconnectYoutubeChannel",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await disconnectYoutubeChannel({
              actor: ctx.actor!,
              connectionId: input.connectionId,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  videoAnalysisReport: protectedProcedure
    .input(z.object({ videoId: z.string().uuid() }))
    .output(videoAnalysisReportOutput)
    .query(async ({ input, ctx }) => {
      try {
        return await loadVideoAnalysisReport({
          actor: ctx.actor!,
          videoId: input.videoId,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  requestVideoAnalysis: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "video-analysis-request",
        capacity: 12,
        refillPerMinute: 4,
      }),
    )
    .input(
      z.object({
        videoId: z.string().uuid(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(videoAnalysisRunSchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.requestVideoAnalysis",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await requestVideoAnalysis({
              actor: ctx.actor!,
              videoId: input.videoId,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  requestOwnerVideoPerformanceReview: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "video-performance-review-request",
        capacity: 6,
        refillPerMinute: 2,
      }),
    )
    .input(
      z.object({
        videoId: z.string().uuid(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(videoPerformanceReviewSchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.requestOwnerVideoPerformanceReview",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await requestOwnerVideoPerformanceReview({
              actor: ctx.actor!,
              videoId: input.videoId,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  createVideoAnalysisMarker: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "video-analysis-marker",
        capacity: 90,
        refillPerMinute: 60,
      }),
    )
    .input(videoAnalysisMarkerInputSchema)
    .output(videoAnalysisReportOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.createVideoAnalysisMarker",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await createVideoAnalysisMarker({
              actor: ctx.actor!,
              marker: input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  reviewVideoAnalysisEvent: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "video-analysis-review",
        capacity: 60,
        refillPerMinute: 30,
      }),
    )
    .input(
      z.object({
        videoId: z.string().uuid(),
        eventId: z.string().uuid(),
        decision: z.enum(["confirmed", "corrected", "rejected"]),
        correction: z.record(z.string(), z.unknown()).optional(),
        note: z.string().trim().max(600).optional(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(videoAnalysisReportOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.reviewVideoAnalysisEvent",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await reviewVideoAnalysisEvent({
              actor: ctx.actor!,
              videoId: input.videoId,
              eventId: input.eventId,
              decision: input.decision,
              correction: input.correction,
              note: input.note,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  videoAssociations: protectedProcedure
    .input(
      z.object({
        query: z.string().trim().max(120).default(""),
        // One match by id: its film details for a second camera.
        matchId: z.uuid().optional(),
      }),
    )
    .output(z.array(videoAssociationOptionSchema).readonly())
    .query(async ({ input, ctx }) => {
      try {
        return await searchVideoAssociations(
          ctx.actor!.personId,
          input.matchId ? "" : input.query,
          ctx.now,
          input.matchId,
        );
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  createVisionSession: protectedProcedure
    .use(requireScope("social:write"))
    .use(
      rateLimitMiddleware({
        id: "vision-session-create",
        capacity: 12,
        refillPerMinute: 4,
      }),
    )
    .input(
      z.object({
        title: z.string().trim().min(2).max(180),
        matchId: z.string().uuid().optional(),
        settings: visionSessionSettingsSchema,
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        session: visionSessionSchema,
        remoteUrl: z.url(),
        appUrl: z.url(),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.createVisionSession",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await createVisionSession({
              ...input,
              actor: ctx.actor!,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  visionSession: protectedProcedure
    .input(z.object({ sessionId: z.string().uuid() }))
    .output(visionSessionOutput)
    .query(async ({ input, ctx }) => {
      try {
        return await loadOwnedVisionSession({
          actor: ctx.actor!,
          sessionId: input.sessionId,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  updateVisionSession: protectedProcedure
    .use(requireScope("social:write"))
    .input(
      z.object({
        sessionId: z.string().uuid(),
        settings: visionSessionSettingsSchema.optional(),
        status: z.enum(["setup", "ready", "recording", "ended"]).optional(),
        expectedVersion: z.number().int().positive().optional(),
      }),
    )
    .output(visionSessionOutput)
    .mutation(async ({ input, ctx }) => {
      try {
        return await updateOwnedVisionSession({
          ...input,
          actor: ctx.actor!,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  updateVisionPreview: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "vision-preview",
        capacity: 90,
        refillPerMinute: 45,
      }),
    )
    .input(
      z.object({
        sessionId: z.string().uuid(),
        jpegBase64: z
          .string()
          .min(32)
          .max(280_000)
          .regex(/^[A-Za-z0-9+/]+={0,2}$/),
        capturedAt: z.iso.datetime(),
      }),
    )
    .output(z.object({ accepted: z.literal(true) }))
    .mutation(async ({ input, ctx }) => {
      try {
        return await updateVisionPreview({
          actor: ctx.actor!,
          sessionId: input.sessionId,
          jpegBase64: input.jpegBase64,
          capturedAt: new Date(input.capturedAt),
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  appendVisionTimelineEvents: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "vision-timeline",
        capacity: 300,
        refillPerMinute: 240,
      }),
    )
    .input(
      z.object({
        sessionId: z.string().uuid(),
        events: z.array(visionTimelineEventSchema).min(1).max(100),
      }),
    )
    .output(z.object({ accepted: z.number().int().nonnegative() }))
    .mutation(async ({ input, ctx }) => {
      try {
        return await appendVisionTimelineEvents({
          actor: ctx.actor!,
          sessionId: input.sessionId,
          events: input.events,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  attachVisionSessionToVideo: protectedProcedure
    .use(requireScope("social:write"))
    .input(
      z.object({
        sessionId: z.string().uuid(),
        videoId: z.string().uuid(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(visionSessionOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.attachVisionSessionToVideo",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await attachVisionSessionToVideo({
              ...input,
              actor: ctx.actor!,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  revokeVisionRemote: protectedProcedure
    .use(requireScope("social:write"))
    .input(
      z.object({
        sessionId: z.string().uuid(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(z.object({ revoked: z.literal(true) }))
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.revokeVisionRemote",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await revokeVisionRemote({
              actor: ctx.actor!,
              sessionId: input.sessionId,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  videoMetrics: protectedProcedure
    .output(z.array(videoMetricsSchema).readonly())
    .query(async ({ ctx }) => {
      try {
        return await loadOwnedVideoMetrics(ctx.actor!.personId);
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  createLiveVideo: adultProcedure
    .use(requireScope("social:write"))
    .use(
      rateLimitMiddleware({
        id: "video-live-create",
        capacity: 4,
        refillPerMinute: 1,
      }),
    )
    .input(
      z.object({
        title: z.string().trim().min(2).max(180),
        category: z.enum(["practice", "event", "match", "social"]),
        eventId: z.string().uuid().optional(),
        matchId: z.string().uuid().optional(),
        venue: videoVenueInputSchema.optional(),
        liveVisibility: z.enum(["public", "link-only"]),
        recordingVisibility: z.enum(["public", "private"]),
        hasAudio: z.boolean(),
        simulcastToDunaYoutube: z.boolean().default(false),
        youtubeConnectionIds: z.array(z.string().uuid()).max(8).default([]),
        visionLearningConsent: visionLearningConsentInputSchema,
        courtCalibration: courtCalibrationSchema.optional(),
        /** Put this broadcast on its match as a camera angle. */
        matchCamera: z
          .object({
            joinToken: z.string().trim().min(16).max(128).optional(),
          })
          .optional(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(liveVideoSessionOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.createLiveVideo",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await createLiveVideo({
              ...input,
              actor: ctx.actor!,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
        // Ingest keys and private share URLs are deliberately excluded from
        // the durable idempotency record. An authenticated retry re-reads
        // provider credentials and issues a fresh share URL instead.
        serializeResult: (result) => ({
          videoId: result.video.id,
          maximumDurationSeconds: result.maximumDurationSeconds,
        }),
        hydrateReplay: async (storedResult) => {
          const videoId = storedResult.videoId;
          const maximumDurationSeconds = storedResult.maximumDurationSeconds;
          if (
            typeof videoId !== "string" ||
            typeof maximumDurationSeconds !== "number" ||
            !Number.isInteger(maximumDurationSeconds) ||
            maximumDurationSeconds <= 0
          ) {
            throw new TRPCError({
              code: "INTERNAL_SERVER_ERROR",
              message: "The saved live-stream retry is invalid.",
            });
          }
          try {
            return await hydrateLiveVideoSessionReplay({
              actor: ctx.actor!,
              videoId,
              maximumDurationSeconds,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  finishLiveVideo: protectedProcedure
    .input(
      z.object({
        videoId: z.string().uuid(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(videoSummaryOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.finishLiveVideo",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await finishLiveVideo({
              actor: ctx.actor!,
              videoId: input.videoId,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  updateVideoPrivacy: protectedProcedure
    .input(
      z.object({
        videoId: z.string().uuid(),
        liveVisibility: z.enum(["public", "link-only"]),
        recordingVisibility: z.enum(["public", "private"]),
        publishedToProfile: z.boolean(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(videoSummaryOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.updateVideoPrivacy",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await updateVideoPrivacy({
              ...input,
              actor: ctx.actor!,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  updateVideoParticipantProfile: protectedProcedure
    .input(
      z.object({
        videoId: z.string().uuid(),
        status: z.enum(["included", "hidden"]),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        videoId: z.string().uuid(),
        status: z.enum(["included", "hidden"]),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.updateVideoParticipantProfile",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await updateVideoParticipantProfile({
              actor: ctx.actor!,
              videoId: input.videoId,
              status: input.status,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  saveVideoPrivateNote: protectedProcedure
    .input(
      z.object({
        videoId: z.string().uuid(),
        body: z.string().trim().min(1).max(5_000),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        body: z.string(),
        updatedAt: z.iso.datetime(),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.saveVideoPrivateNote",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await saveVideoPrivateNote({
              actor: ctx.actor!,
              videoId: input.videoId,
              body: input.body,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  createVideoShareLink: protectedProcedure
    .input(
      z.object({
        videoId: z.string().uuid(),
        expiresAt: z.iso.datetime().optional(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        shareUrl: z.url(),
        expiresAt: z.iso.datetime().optional(),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.createVideoShareLink",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await createVideoShareLink({
              actor: ctx.actor!,
              videoId: input.videoId,
              expiresAt: input.expiresAt
                ? new Date(input.expiresAt)
                : undefined,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  requestVideoMusicRemoval: protectedProcedure
    .input(
      z.object({
        videoId: z.string().uuid(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(videoSummaryOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.requestVideoMusicRemoval",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await requestVideoMusicRemoval({
              actor: ctx.actor!,
              videoId: input.videoId,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  joinMatchAsCamera: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "video-match-camera-join",
        capacity: 6,
        refillPerMinute: 2,
      }),
    )
    .input(matchCameraJoinInputSchema)
    .output(matchCameraJoinSchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.joinMatchAsCamera",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await guardedLive(() =>
              joinMatchAsCamera({
                actor: ctx.actor!,
                matchId: input.matchId,
                title: input.title,
                joinToken: input.joinToken,
                deviceLabel: input.deviceLabel,
                requestId: ctx.requestId,
                ipAddress: ctx.ipAddress,
                now: ctx.now,
              }),
            );
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  touchMatchCamera: protectedProcedure
    .use(
      rateLimitMiddleware({
        // One a minute for each camera; a person may run a few at once.
        id: "video-match-camera-touch",
        capacity: 12,
        refillPerMinute: 8,
      }),
    )
    .input(z.object({ videoId: z.string().uuid() }))
    .output(
      z.object({
        touched: z.boolean(),
        status: z.enum(["live", "ended", "removed", "none"]),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      try {
        return await guardedLive(() =>
          touchMatchCamera({
            actor: ctx.actor!,
            videoId: input.videoId,
            now: ctx.now,
          }),
        );
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  leaveMatchCamera: protectedProcedure
    .input(z.object({ videoId: z.string().uuid() }))
    .output(z.object({ left: z.boolean() }))
    .mutation(async ({ input, ctx }) => {
      try {
        return await guardedLive(() =>
          leaveMatchCamera({
            actor: ctx.actor!,
            videoId: input.videoId,
            requestId: ctx.requestId,
            ipAddress: ctx.ipAddress,
            now: ctx.now,
          }),
        );
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  beginVideoUpload: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "video-upload-begin",
        capacity: 12,
        refillPerMinute: 4,
      }),
    )
    .input(
      z.object({
        title: z.string().trim().min(2).max(180),
        category: z.enum(["practice", "event", "match", "social"]),
        eventId: z.string().uuid().optional(),
        matchId: z.string().uuid().optional(),
        venue: videoVenueInputSchema.optional(),
        recordingVisibility: z.enum(["public", "private"]),
        publishedToProfile: z.boolean(),
        hasAudio: z.boolean(),
        visionLearningConsent: visionLearningConsentInputSchema,
        originalFileName: z.string().trim().min(1).max(255),
        mimeType: z.enum(["video/mp4", "video/quicktime"]),
        bytes: z
          .number()
          .int()
          .positive()
          .max(5 * 1024 ** 4),
        durationSeconds: z
          .number()
          .int()
          .positive()
          .max(24 * 60 * 60),
        courtCalibration: courtCalibrationSchema.optional(),
        /** From `joinMatchAsCamera`, when this phone filmed as a camera. */
        videoId: z.string().uuid().optional(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(videoUploadSessionOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.beginVideoUpload",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await beginVideoUpload({
              ...input,
              actor: ctx.actor!,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  revokeVideoVisionLearningConsent: protectedProcedure
    .input(
      z
        .object({
          videoId: z.string().uuid().optional(),
          beginIdempotencyKey: z.string().uuid().optional(),
        })
        .refine((value) => value.videoId || value.beginIdempotencyKey, {
          message: "A video or upload identity is required.",
        }),
    )
    .output(
      z.object({
        revoked: z.boolean(),
        videoId: z.string().uuid().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      try {
        return await revokeVideoVisionLearningConsent({
          ...input,
          actor: ctx.actor!,
          requestId: ctx.requestId,
          ipAddress: ctx.ipAddress,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  resumeVideoUpload: protectedProcedure
    .input(z.object({ videoId: z.string().uuid() }))
    .output(videoUploadSessionOutput)
    .query(async ({ input, ctx }) => {
      try {
        return await resumeVideoUpload({ actor: ctx.actor!, ...input });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  videoUploadPartUrl: protectedProcedure
    .input(
      z.object({
        videoId: z.string().uuid(),
        partNumber: z.number().int().min(1).max(10_000),
      }),
    )
    .output(videoUploadPartUrlSchema)
    .mutation(async ({ input, ctx }) => {
      try {
        return await presignVideoUploadPart({
          actor: ctx.actor!,
          ...input,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  recordVideoUploadPart: protectedProcedure
    .input(
      z.object({
        videoId: z.string().uuid(),
        partNumber: z.number().int().min(1).max(10_000),
        etag: z.string().trim().min(1).max(512),
        sizeBytes: z
          .number()
          .int()
          .positive()
          .max(64 * 1024 * 1024),
      }),
    )
    .output(
      z.object({
        uploadedParts: z.array(z.number().int().min(1).max(10_000)).readonly(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      try {
        return await recordVideoUploadPart({
          actor: ctx.actor!,
          ...input,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  completeVideoUpload: protectedProcedure
    .input(
      z.object({
        videoId: z.string().uuid(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(videoSummaryOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.completeVideoUpload",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await completeVideoUpload({
              actor: ctx.actor!,
              videoId: input.videoId,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  abortVideoUpload: protectedProcedure
    .input(
      z.object({
        videoId: z.string().uuid(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(z.object({ aborted: z.literal(true) }))
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.abortVideoUpload",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await abortVideoUpload({
              actor: ctx.actor!,
              videoId: input.videoId,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  predictionWallet: protectedProcedure
    .output(predictionWalletOutput)
    .query(({ ctx }) =>
      loadPredictionWallet({ personId: ctx.actor!.personId, now: ctx.now }),
    ),
  placePredictionSellOrder: adultProcedure
    .use(requireScope("wallet:write"))
    .use(
      rateLimitMiddleware({
        id: "prediction-sell-order",
        capacity: 30,
        refillPerMinute: 20,
      }),
    )
    .input(
      z.object({
        marketId: z.string().uuid(),
        side: z.enum(["yes", "no"]),
        shares: z.number().positive().max(1_000_000_000),
        limitPriceBps: z.number().int().min(100).max(9_900),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        orderId: z.string().uuid(),
        marketId: z.string().uuid(),
        status: z.enum(["open", "partially-filled", "filled"]),
        filledShares: z.number().nonnegative(),
        openShares: z.number().nonnegative(),
        proceedsCredits: z.number().nonnegative(),
        availableCredits: z.number().nonnegative(),
        immutable: z.literal(true),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.placePredictionSellOrder",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await placePredictionSellOrder({
              ...input,
              personId: ctx.actor!.personId,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  placeMatchPredictionOrder: adultProcedure
    .use(requireScope("wallet:write"))
    .use(
      rateLimitMiddleware({
        id: "public-match-prediction-order",
        capacity: 30,
        refillPerMinute: 20,
      }),
    )
    .input(
      z.object({
        matchId: z.string().uuid(),
        side: z.enum(["A", "B"]),
        credits: z.number().int().min(1).max(1_000_000_000),
        limitPriceBps: z.number().int().min(100).max(9_900),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        orderId: z.string().uuid(),
        marketId: z.string().uuid(),
        status: z.enum(["open", "partially-filled", "filled"]),
        filledShares: z.number().nonnegative(),
        openShares: z.number().nonnegative(),
        allocatedCredits: z.number().int().positive(),
        availableCredits: z.number().nonnegative(),
        immutable: z.literal(true),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.placeMatchPredictionOrder",
        request: input,
        ctx,
        execute: async () => {
          try {
            const market = await loadPublicMatchPredictionDefinition(
              input.matchId,
            );
            if (!market) {
              throw new PredictionMarketError(
                "MARKET_NOT_FOUND",
                "This public match is not available for prediction.",
              );
            }
            return await placePredictionOrder({
              personId: ctx.actor!.personId,
              market,
              side: input.side === "A" ? "yes" : "no",
              credits: input.credits,
              limitPriceBps: input.limitPriceBps,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  placeProMatchPredictionOrder: adultProcedure
    .use(requireScope("wallet:write"))
    .use(
      rateLimitMiddleware({
        id: "professional-match-prediction-order",
        capacity: 30,
        refillPerMinute: 20,
      }),
    )
    .input(
      z.object({
        eventSlug: z.string().trim().min(1).max(180),
        matchId: z.string().uuid(),
        side: z.enum(["A", "B"]),
        credits: z.number().int().min(1).max(1_000_000_000),
        limitPriceBps: z.number().int().min(100).max(9_900),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        orderId: z.string().uuid(),
        marketId: z.string().uuid(),
        status: z.enum(["open", "partially-filled", "filled"]),
        filledShares: z.number().nonnegative(),
        openShares: z.number().nonnegative(),
        allocatedCredits: z.number().int().positive(),
        availableCredits: z.number().nonnegative(),
        immutable: z.literal(true),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.placeProMatchPredictionOrder",
        request: input,
        ctx,
        execute: async () => {
          try {
            const event = await loadPublicProEvent(
              input.eventSlug,
              ctx.actor!.personId,
              ctx.now,
            );
            const match = event?.matches.find(
              (candidate) => candidate.id === input.matchId,
            );
            if (!event || !match) {
              throw new PredictionMarketError(
                "MARKET_NOT_FOUND",
                "This match is not available for prediction.",
              );
            }
            if (match.communityPrediction.closed) {
              throw new PredictionMarketError(
                "MARKET_CLOSED",
                "Positions closed when this match began.",
              );
            }
            const initialYesPriceBps = Math.max(
              100,
              Math.min(9_900, Math.round(match.prediction.teamA * 100)),
            );
            return await placePredictionOrder({
              personId: ctx.actor!.personId,
              market: {
                subjectType: "pro-match",
                subjectId: match.id,
                groupKey: `pro-event:${event.id}`,
                title: `${match.teamA.label} vs ${match.teamB.label}`,
                yesLabel: match.teamA.label,
                noLabel: match.teamB.label,
                initialYesPriceBps,
                locksAt: match.scheduledAt
                  ? new Date(match.scheduledAt)
                  : undefined,
                sourceSnapshot: {
                  eventId: event.id,
                  eventSlug: event.slug,
                  canonicalPath: match.canonicalPath,
                  roundLabel: match.roundLabel,
                  modelBasis: match.prediction.basis,
                  modelTeamA: match.prediction.teamA,
                  modelTeamB: match.prediction.teamB,
                },
              },
              side: input.side === "A" ? "yes" : "no",
              credits: input.credits,
              limitPriceBps: input.limitPriceBps,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  placeProEventTeamPredictionOrder: adultProcedure
    .use(requireScope("wallet:write"))
    .use(
      rateLimitMiddleware({
        id: "professional-event-prediction-order",
        capacity: 30,
        refillPerMinute: 20,
      }),
    )
    .input(
      z.object({
        eventSlug: z.string().trim().min(1).max(180),
        externalTeamId: z.string().trim().min(1).max(180),
        side: z.enum(["yes", "no"]),
        credits: z.number().int().min(1).max(1_000_000_000),
        limitPriceBps: z.number().int().min(100).max(9_900),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        orderId: z.string().uuid(),
        marketId: z.string().uuid(),
        status: z.enum(["open", "partially-filled", "filled"]),
        filledShares: z.number().nonnegative(),
        openShares: z.number().nonnegative(),
        allocatedCredits: z.number().int().positive(),
        availableCredits: z.number().nonnegative(),
        immutable: z.literal(true),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.placeProEventTeamPredictionOrder",
        request: input,
        ctx,
        execute: async () => {
          try {
            const event = await loadPublicProEvent(
              input.eventSlug,
              ctx.actor!.personId,
              ctx.now,
            );
            const entry = event?.winnerPrediction.entries.find(
              (candidate) => candidate.externalTeamId === input.externalTeamId,
            );
            if (!event || !entry) {
              throw new PredictionMarketError(
                "MARKET_NOT_FOUND",
                "This team is not in the active tournament draw.",
              );
            }
            if (event.status === "completed") {
              throw new PredictionMarketError(
                "MARKET_CLOSED",
                "Tournament positions are closed after the final result.",
              );
            }
            const fallbackPercentage =
              100 / Math.max(1, event.winnerPrediction.entries.length);
            const initialYesPriceBps = Math.max(
              100,
              Math.min(
                9_900,
                Math.round(
                  (entry.percentage > 0
                    ? entry.percentage
                    : fallbackPercentage) * 100,
                ),
              ),
            );
            return await placePredictionOrder({
              personId: ctx.actor!.personId,
              market: {
                subjectType: "pro-event-team",
                subjectId: `${event.id}:${entry.externalTeamId}`,
                groupKey: `pro-event:${event.id}`,
                title: `Will ${entry.label} win ${event.name}?`,
                yesLabel: `${entry.label} wins`,
                noLabel: `${entry.label} does not win`,
                initialYesPriceBps,
                locksAt: event.endsOn
                  ? new Date(`${event.endsOn}T23:59:59.999Z`)
                  : undefined,
                sourceSnapshot: {
                  eventId: event.id,
                  eventSlug: event.slug,
                  externalTeamId: entry.externalTeamId,
                  seed: entry.seed,
                  modelRating: entry.averageRating,
                },
              },
              side: input.side,
              credits: input.credits,
              limitPriceBps: input.limitPriceBps,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  placeEventTeamPredictionOrder: adultProcedure
    .use(requireScope("wallet:write"))
    .use(
      rateLimitMiddleware({
        id: "public-event-prediction-order",
        capacity: 30,
        refillPerMinute: 20,
      }),
    )
    .input(
      z.object({
        eventSlug: z.string().trim().min(1).max(180),
        externalTeamId: z.string().uuid(),
        side: z.enum(["yes", "no"]),
        credits: z.number().int().min(1).max(1_000_000_000),
        limitPriceBps: z.number().int().min(100).max(9_900),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        orderId: z.string().uuid(),
        marketId: z.string().uuid(),
        status: z.enum(["open", "partially-filled", "filled"]),
        filledShares: z.number().nonnegative(),
        openShares: z.number().nonnegative(),
        allocatedCredits: z.number().int().positive(),
        availableCredits: z.number().nonnegative(),
        immutable: z.literal(true),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.placeEventTeamPredictionOrder",
        request: input,
        ctx,
        execute: async () => {
          try {
            const result = await loadPublicEventTeamPredictionDefinitions(
              input.eventSlug,
            );
            const entry = result?.entries.find(
              (candidate) => candidate.externalTeamId === input.externalTeamId,
            );
            if (!result || !entry) {
              throw new PredictionMarketError(
                "MARKET_NOT_FOUND",
                "This team is not in the confirmed event draw.",
              );
            }
            if (result.event.status === "completed") {
              throw new PredictionMarketError(
                "MARKET_CLOSED",
                "Tournament positions are closed after the final result.",
              );
            }
            return await placePredictionOrder({
              personId: ctx.actor!.personId,
              market: entry.definition,
              side: input.side,
              credits: input.credits,
              limitPriceBps: input.limitPriceBps,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  predictProEvent: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "professional-event-prediction",
        capacity: 30,
        refillPerMinute: 20,
      }),
    )
    .input(
      z.object({
        eventSlug: z.string().trim().min(1).max(180),
        externalTeamId: z.string().trim().min(1).max(180),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        eventId: z.string().uuid(),
        externalTeamId: z.string(),
        changed: z.boolean(),
        updatedAt: z.iso.datetime(),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.predictProEvent",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await saveProfessionalEventPrediction({
              actor: ctx.actor!,
              eventSlug: input.eventSlug,
              externalTeamId: input.externalTeamId,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  predictProMatch: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "professional-match-prediction",
        capacity: 60,
        refillPerMinute: 30,
      }),
    )
    .input(
      z.object({
        eventSlug: z.string().trim().min(1).max(180),
        matchId: z.string().uuid(),
        predictedSide: z.enum(["A", "B"]),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        matchId: z.string().uuid(),
        predictedSide: z.enum(["A", "B"]),
        changed: z.boolean(),
        updatedAt: z.iso.datetime(),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.predictProMatch",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await saveProfessionalMatchPrediction({
              actor: ctx.actor!,
              eventSlug: input.eventSlug,
              matchId: input.matchId,
              predictedSide: input.predictedSide,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  dashboard: protectedProcedure
    .output(playerDashboardOutput)
    .query(({ ctx }) => getRepository().player.dashboard(ctx.actor!.personId)),
  tournamentCompetition: protectedProcedure
    .input(z.object({ sessionId: z.string().uuid() }))
    .output(tournamentCompetitionSnapshotOutput)
    .query(async ({ input, ctx }) => {
      try {
        return await loadTournamentCompetitionSnapshot({
          sessionId: input.sessionId,
          personId: ctx.actor!.personId,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  admissionPasses: protectedProcedure
    .output(playerAdmissionPassesSchema)
    .query(({ ctx }) =>
      loadPlayerAdmissionPasses({
        personId: ctx.actor!.personId,
        now: ctx.now,
      }),
    ),
  organizationAccess: protectedProcedure
    .output(playerOrganizationAccessSchema)
    .query(({ ctx }) => loadPlayerOrganizationAccess(ctx.actor!)),
  validateOrganizationSelection: protectedProcedure
    .input(z.object({ organizationId: z.string().uuid() }))
    .output(z.object({ organizationId: z.string().uuid() }))
    .query(async ({ input, ctx }) => {
      try {
        return await validatePlayerOrganizationSelection({
          actor: ctx.actor!,
          organizationId: input.organizationId,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  selfEnrollOrganizationStaff: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "organization-self-enrollment",
        capacity: 6,
        refillPerMinute: 2,
      }),
    )
    .input(
      z.object({
        staffRole: z.enum(["coach", "director"]),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.selfEnrollOrganizationStaff",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await selfEnrollOrganizationStaff({
              actor: ctx.actor!,
              staffRole: input.staffRole,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  professionalEventFollowState: protectedProcedure
    .input(z.object({ eventId: z.string().uuid() }))
    .output(
      z.object({
        eventId: z.string().uuid(),
        available: z.boolean(),
        following: z.boolean(),
      }),
    )
    .query(({ input, ctx }) =>
      loadProfessionalEventFollowState({
        personId: ctx.actor!.personId,
        eventId: input.eventId,
      }),
    ),
  setProfessionalEventFollow: protectedProcedure
    .use(requireScope("social:write"))
    .use(
      rateLimitMiddleware({
        id: "professional-event-follow-update",
        capacity: 30,
        refillPerMinute: 10,
      }),
    )
    .input(
      z.object({
        eventId: z.string().uuid(),
        following: z.boolean(),
      }),
    )
    .output(
      z.object({
        eventId: z.string().uuid(),
        available: z.literal(true),
        following: z.boolean(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const result = await setProfessionalEventFollow({
        personId: ctx.actor!.personId,
        ...input,
        now: ctx.now,
      });
      if (!result.available) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "This professional event is no longer available.",
        });
      }
      return { ...result, available: true as const };
    }),
  registerLiveActivity: protectedProcedure
    .use(requireScope("social:write"))
    .use(
      rateLimitMiddleware({
        id: "live-activity-register",
        capacity: 30,
        refillPerMinute: 20,
      }),
    )
    .input(
      z.object({
        kind: z.enum(["upcoming", "match", "event", "player"]),
        subjectId: z.string().uuid(),
        activityId: z.string().trim().min(1).max(128),
        pushToken: z
          .string()
          .trim()
          .min(32)
          .max(512)
          .regex(/^[a-fA-F0-9]+$/, "Invalid APNs Live Activity token."),
        environment: z.enum(["sandbox", "production"]),
      }),
    )
    .output(
      z.object({
        registered: z.literal(true),
        deliveryConfigured: z.boolean(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const allowed = await canRegisterLiveActivity({
        personId: ctx.actor!.personId,
        kind: input.kind,
        subjectId: input.subjectId,
      });
      if (!allowed) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message:
            "This Live Activity is available only to its participant or to signed-in followers of public Duna competition.",
        });
      }
      return registerLiveActivitySubscription({
        personId: ctx.actor!.personId,
        app: "player",
        ...input,
        now: ctx.now,
      });
    }),
  unregisterLiveActivity: protectedProcedure
    .use(requireScope("social:write"))
    .input(
      z.object({
        pushToken: z
          .string()
          .trim()
          .min(32)
          .max(512)
          .regex(/^[a-fA-F0-9]+$/, "Invalid APNs Live Activity token."),
      }),
    )
    .output(z.object({ revoked: z.boolean() }))
    .mutation(({ input, ctx }) =>
      revokeLiveActivitySubscription({
        personId: ctx.actor!.personId,
        pushToken: input.pushToken,
        now: ctx.now,
      }),
    ),
  publishSessionArrival: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "player-session-arrival",
        capacity: 40,
        refillPerMinute: 12,
      }),
    )
    .input(
      z.object({
        registrationId: z.string().uuid(),
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
        accuracyMeters: z.number().nonnegative().max(10_000).optional(),
        consentedAt: z.iso.datetime(),
      }),
    )
    .output(sessionArrivalSignalSchema)
    .mutation(async ({ input, ctx }) => {
      const signal = await publishPlayerArrivalSignal({
        actor: ctx.actor!,
        ...input,
        consentedAt: new Date(input.consentedAt),
        now: ctx.now,
      });
      const board = await loadSessionArrivalBoard({
        organizationId: signal.organizationId,
        sessionId: signal.sessionId,
        now: ctx.now,
      });
      const visibleSignal = board.signals.find(
        (candidate) => candidate.personId === ctx.actor!.personId,
      );
      if (!visibleSignal) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "The arrival was saved but could not be displayed.",
        });
      }
      await Promise.all([
        signal.registrationId
          ? publishPlayerArrivalLiveActivity({
              organizationId: signal.organizationId,
              registrationId: signal.registrationId,
              title: signal.title,
              venueName: signal.venueName,
              startsAt: signal.startsAt,
              status: signal.status,
              distanceMeters: signal.distanceMeters,
              travelDurationSeconds: signal.travelDurationSeconds,
              leaveBy: signal.leaveBy,
              timezone: signal.timezone,
              now: ctx.now,
            })
          : Promise.resolve(),
        publishCoachArrivalLiveActivity({
          organizationId: signal.organizationId,
          sessionId: signal.sessionId,
          title: signal.title,
          venueName: signal.venueName,
          startsAt: signal.startsAt,
          signals: board.signals,
          expectedPlayers: board.expectedPlayers,
          now: ctx.now,
        }),
      ]);
      return visibleSignal;
    }),
  stopSessionArrival: protectedProcedure
    .input(z.object({ sessionId: z.string().uuid() }))
    .output(z.object({ stopped: z.boolean() }))
    .mutation(async ({ input, ctx }) => {
      const stopped = await stopArrivalSharing({
        actor: ctx.actor!,
        sessionId: input.sessionId,
      });
      if (stopped.stopped && stopped.registrationId) {
        await publishLiveActivity({
          kind: "upcoming",
          subjectId: stopped.registrationId,
          contentState: {
            title: "Arrival sharing ended",
            subtitle: "Duna",
            status: "Ended",
            phase: "final",
          },
          now: ctx.now,
          end: true,
        });
      }
      return { stopped: stopped.stopped };
    }),
  catalogOfferEligibility: protectedProcedure
    .input(
      z.object({
        catalogItemId: z.string().uuid(),
        // A child the caller may book for: membership follows who attends.
        participantPersonId: z.string().uuid().optional(),
      }),
    )
    .output(catalogOfferEligibilitySchema)
    .query(({ input, ctx }) =>
      getCatalogOfferEligibility({
        actor: ctx.actor!,
        catalogItemId: input.catalogItemId,
        participantPersonId: input.participantPersonId,
        now: ctx.now,
      }),
    ),
  startCatalogCheckout: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "catalog-checkout",
        capacity: 12,
        refillPerMinute: 6,
      }),
    )
    .input(
      z.object({
        catalogItemId: z.string().uuid(),
        catalogVariantId: z.string().uuid(),
        catalogPriceId: z.string().uuid().optional(),
        paymentMethod: z.enum(["card", "credit", "cash"]),
        paymentOption: z.enum(["upfront", "installments"]).optional(),
        paymentSurface: z.enum(["hosted", "native"]).default("hosted"),
        promoCode: z.string().trim().min(3).max(48).optional(),
        quantity: z.number().int().min(1).max(50),
        catalogSessionOccurrenceId: z.string().uuid().optional(),
        // Book for a dependent as their verified guardian.
        participantPersonId: z.string().uuid().optional(),
        // Who each place is for: the caller, a child they are the verified
        // guardian of, or a typed name. The item's `attendeeNames` setting
        // (off, optional, required) decides what is needed.
        attendees: z.array(attendeeInputSchema).max(50).optional(),
        creditSource: z.enum(["self", "participant"]).optional(),
        recordingConsentAccepted: z.boolean().optional(),
        successUrl: z.url(),
        cancelUrl: z.url(),
        idempotencyKey: z.string().uuid(),
        membershipPolicyAccepted: z.boolean().optional(),
        billingAddress: billingAddressSchema.optional(),
        // Buy the membership this purchase requires in one confirmation.
        requiredMembership: z
          .object({
            catalogItemId: z.string().uuid(),
            catalogVariantId: z.string().uuid(),
            catalogPriceId: z.string().uuid().optional(),
            membershipPolicyAccepted: z.boolean(),
          })
          .optional(),
      }),
    )
    .output(catalogCheckoutResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.startCatalogCheckout",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await startCatalogCheckout({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              userAgent: ctx.userAgent,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  // Book several session occurrences with organization credits in one call,
  // for the caller or for dependents they are the verified guardian of.
  bookCatalogSessions: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "catalog-session-booking",
        capacity: 6,
        refillPerMinute: 3,
      }),
    )
    .input(
      z.object({
        bookings: z
          .array(
            z.object({
              catalogItemId: z.string().uuid(),
              catalogVariantId: z.string().uuid(),
              catalogSessionOccurrenceId: z.string().uuid(),
              participantPersonId: z.string().uuid().optional(),
              quantity: z.number().int().min(1).max(50).default(1),
              attendees: z.array(attendeeInputSchema).max(50).optional(),
            }),
          )
          .min(1)
          .max(MAX_CATALOG_SESSIONS_PER_BOOKING),
        // Whose wallet pays for a dependent's sessions. Defaults to the
        // caller's own wallet.
        creditSource: z.enum(["self", "participant"]).optional(),
        // True (default): every session is booked, or none remain booked.
        atomic: z.boolean().default(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(catalogSessionBookingResultSchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.bookCatalogSessions",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await bookCatalogSessions({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              userAgent: ctx.userAgent,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  // The caller's session schedule, including sessions booked for verified
  // dependents.
  catalogSessionBookings: protectedProcedure
    .input(
      z
        .object({
          scope: z.enum(["upcoming", "past", "all"]).default("upcoming"),
          includeDependents: z.boolean().default(true),
          limit: z.number().int().min(1).max(200).default(50),
        })
        .default({ scope: "upcoming", includeDependents: true, limit: 50 }),
    )
    .output(z.array(playerCatalogSessionBookingSchema).readonly())
    .query(({ input, ctx }) =>
      ctx.actor!.isDemo && !process.env.DATABASE_URL
        ? []
        : loadPlayerCatalogSessionBookings({
            actor: ctx.actor!,
            ...input,
            now: ctx.now,
          }),
    ),
  cancelCatalogSessionBooking: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "catalog-session-cancel",
        capacity: 8,
        refillPerMinute: 4,
      }),
    )
    .input(
      z.object({
        bookingId: z.string().uuid(),
        // Required to cancel after the refund window, when nothing returns.
        acknowledgeNoRefund: z.boolean().default(false),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(catalogSessionCancellationResultSchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.cancelCatalogSessionBooking",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await cancelCatalogSessionBooking({
              actor: ctx.actor!,
              bookingId: input.bookingId,
              acknowledgeNoRefund: input.acknowledgeNoRefund,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  // The solo private offer: the only booked player of a group lesson that
  // would be called off answers "run it as a private lesson?" (the booker,
  // payer, participant or a verified guardian). The server decides the
  // price; accepting checks the paying wallet covers the difference.
  answerSoloPrivateOffer: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "catalog-session-solo-private",
        capacity: 8,
        refillPerMinute: 4,
      }),
    )
    .input(
      z.object({
        bookingId: z.string().uuid(),
        answer: z.enum(["accept", "decline"]),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(soloPrivateOfferAnswerResultSchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.answerSoloPrivateOffer",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await answerSoloPrivateOffer({
              actor: ctx.actor!,
              bookingId: input.bookingId,
              answer: input.answer,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  // "Add credits": the club's credit packs and the caller's balance there.
  creditPacks: protectedProcedure
    .input(z.object({ organizationSlug: z.string().min(1).max(120) }))
    .output(creditPacksSchema.nullable())
    .query(async ({ ctx, input }) =>
      ctx.actor!.isDemo && !process.env.DATABASE_URL
        ? null
        : ((await loadCreditPacks({
            actor: ctx.actor!,
            organizationSlug: input.organizationSlug,
            now: ctx.now,
          })) ?? null),
    ),
  // After a payment sheet closes: the buyer's own order outcome and
  // receipt, for any kind of order. Reads the payment processor directly
  // when the webhook has not landed yet.
  paymentOutcome: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "payment-outcome",
        capacity: 40,
        refillPerMinute: 40,
      }),
    )
    .input(checkoutReferenceSchema)
    .output(paymentOutcomeSchema)
    .query(async ({ ctx, input }) => {
      try {
        return await readPaymentOutcome({
          actor: ctx.actor!,
          ...input,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  // The buyer closed the sheet without paying: the payment is made
  // unpayable, then the order and everything it held are released.
  cancelCheckout: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "checkout-cancel",
        capacity: 12,
        refillPerMinute: 6,
      }),
    )
    .input(checkoutReferenceSchema)
    .output(paymentOutcomeSchema)
    .mutation(async ({ ctx, input }) => {
      try {
        return await cancelUnpaidCheckout({
          actor: ctx.actor!,
          ...input,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  catalogCheckoutStatus: protectedProcedure
    .input(
      z
        .object({
          checkoutSessionId: z.string().min(1).max(255).optional(),
          orderId: z.string().uuid().optional(),
        })
        .refine(
          (input) =>
            Boolean(input.checkoutSessionId) !== Boolean(input.orderId),
          "Provide exactly one catalog checkout reference.",
        ),
    )
    .output(catalogCheckoutStatusSchema)
    .query(({ ctx, input }) =>
      getCatalogCheckoutStatus(input, ctx.actor!.personId),
    ),
  paymentSchedules: protectedProcedure
    .output(z.array(customerPaymentScheduleSchema).readonly())
    .query(({ ctx }) =>
      ctx.actor!.isDemo && !process.env.DATABASE_URL
        ? []
        : loadCustomerPaymentSchedules(ctx.actor!.personId),
    ),
  organizationWallets: protectedProcedure
    .output(z.array(organizationWalletSummarySchema).readonly())
    .query(({ ctx }) =>
      ctx.actor!.isDemo && !process.env.DATABASE_URL
        ? []
        : loadPlayerOrganizationWallets(ctx.actor!.personId, ctx.now),
    ),
  executeWaiver: protectedProcedure
    .use(requireScope("bookings:write"))
    .input(
      z.object({
        organizationId: z.string().uuid(),
        waiverDocumentId: z.string().uuid(),
        subjectPersonId: z.string().uuid(),
        typedLegalName: z.string().trim().max(240).optional(),
        acknowledgedSectionIds: z.array(z.string().min(1).max(80)).max(20),
        displayedInline: z.literal(true),
        scrolledToEnd: z.literal(true),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        executionId: z.string().uuid(),
        expiresAt: z.iso.datetime(),
        signerRole: z.enum([
          "adult-player",
          "parent-or-guardian",
          "player-acknowledgement",
        ]),
        remainingSignerRoles: z
          .array(
            z.enum([
              "adult-player",
              "parent-or-guardian",
              "player-acknowledgement",
            ]),
          )
          .readonly(),
      }),
    )
    .mutation(({ input, ctx }) => {
      if (
        usesDemoData() &&
        input.waiverDocumentId === trainingTeamsDemoIds.seasonWaiver
      ) {
        return {
          executionId: input.idempotencyKey,
          expiresAt: new Date(
            ctx.now.getTime() + 365 * 86_400_000,
          ).toISOString(),
          signerRole: "adult-player" as const,
          remainingSignerRoles: [],
        };
      }
      return runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.executeWaiver",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await executeWaiver({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              userAgent: ctx.userAgent,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      });
    }),
  waiverRequirements: protectedProcedure
    .input(
      z.object({
        organizationId: z.string().uuid(),
        catalogItemId: z.string().uuid().optional(),
        waiverDocumentIds: z.array(z.string().uuid()).max(20).optional(),
        subjectPersonId: z.string().uuid().optional(),
      }),
    )
    .output(z.array(waiverRequirementSchema).readonly())
    .query(({ input, ctx }) => {
      if (
        usesDemoData() &&
        input.waiverDocumentIds?.includes(trainingTeamsDemoIds.seasonWaiver)
      ) {
        return [
          {
            ...trainingTeamsDemoWaiver,
            subjectPersonId: input.subjectPersonId ?? ctx.actor!.personId,
          },
        ];
      }
      return loadWaiverRequirements({
        actor: ctx.actor!,
        ...input,
        now: ctx.now,
      });
    }),
  familyWallets: protectedProcedure
    .output(
      z
        .array(
          z.object({
            dependentPersonId: z.string().uuid(),
            dependentName: z.string(),
            dependentAvatarUrl: z.string().optional(),
            organizationId: z.string().uuid(),
            organizationName: z.string(),
            organizationSlug: z.string(),
            guardianCredits: z.number().int().nonnegative(),
            dependentCredits: z.number().int().nonnegative(),
            fundingEnabled: z.boolean(),
            relationshipStatus: z.enum(["pending", "verified", "rejected"]),
          }),
        )
        .readonly(),
    )
    .query(({ ctx }) =>
      ctx.actor!.isDemo && !process.env.DATABASE_URL
        ? []
        : loadFamilyWallets(ctx.actor!),
    ),
  transferFamilyCredits: adultProcedure
    .use(requireScope("wallet:write"))
    .use(
      rateLimitMiddleware({
        id: "family-credit-transfer",
        capacity: 8,
        refillPerMinute: 2,
      }),
    )
    .input(
      z.object({
        dependentPersonId: z.string().uuid(),
        organizationId: z.string().uuid(),
        credits: z.number().int().min(1).max(100_000),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        transferId: z.string().uuid(),
        journalId: z.string().uuid(),
        status: z.literal("posted"),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.transferFamilyCredits",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await transferFamilyCredits({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  claimOrganizationInvitation: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "organization-invitation-claim",
        capacity: 8,
        refillPerMinute: 4,
      }),
    )
    .input(
      z.object({
        inviteToken: z.string().min(32).max(96),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(playerInvitationClaimResultSchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.claimOrganizationInvitation",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await claimPlayerInvitation({
              actor: ctx.actor!,
              inviteToken: input.inviteToken,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  claimMatchParticipantInvitation: protectedProcedure
    .use(requireScope("matches:write"))
    .use(
      rateLimitMiddleware({
        id: "match-participant-invitation-claim",
        capacity: 8,
        refillPerMinute: 4,
      }),
    )
    .input(
      z.object({
        inviteToken: z.string().min(32).max(96),
        provisionalPersonId: z.string().uuid().optional(),
        correctedDisplayName: z.string().trim().min(2).max(160).optional(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        matchId: z.string().uuid(),
        status: z.literal("claimed"),
        appDeepLink: z.string(),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.claimMatchParticipantInvitation",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await claimMatchParticipantInvitation({
              actor: ctx.actor!,
              inviteToken: input.inviteToken,
              provisionalPersonId: input.provisionalPersonId,
              correctedDisplayName: input.correctedDisplayName,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  claimStaffInvitation: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "staff-invitation-claim",
        capacity: 8,
        refillPerMinute: 4,
      }),
    )
    .input(
      z.object({
        inviteToken: z.string().min(32).max(128),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.claimStaffInvitation",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await claimStaffInvitation({
              actor: ctx.actor!,
              inviteToken: input.inviteToken,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  matches: protectedProcedure
    .output(z.array(matchSummarySchema).readonly())
    .query(({ ctx }) =>
      getRepository().player.matchHistory(ctx.actor!.personId),
    ),
  matchById: protectedProcedure
    .input(z.object({ matchId: z.string().uuid() }))
    .output(matchSummaryOutput)
    .query(async ({ input, ctx }) => {
      const match = (
        await getRepository().player.matchHistory(ctx.actor!.personId)
      ).find((candidate) => candidate.id === input.matchId);
      if (!match) throw new TRPCError({ code: "NOT_FOUND" });
      return match;
    }),
  matchScoringState: protectedProcedure
    .input(z.object({ matchId: z.string().uuid() }))
    .output(matchScoringStateOutput)
    .query(async ({ input, ctx }) => {
      try {
        return await loadMatchScoringState({
          actor: ctx.actor!,
          matchId: input.matchId,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  startMatch: protectedProcedure
    .use(requireScope("matches:write"))
    .use(
      rateLimitMiddleware({
        id: "match-start",
        capacity: 10,
        refillPerMinute: 5,
      }),
    )
    .input(
      z
        .object({
          teamAIds: z.array(z.string().uuid()).max(6),
          teamBIds: z.array(z.string().uuid()).max(6),
          provisionalParticipants: z
            .array(
              z.object({
                side: z.enum(["A", "B"]),
                givenName: z.string().trim().min(1).max(80),
                familyName: z.string().trim().min(1).max(80),
                email: z.string().trim().email().max(320).optional(),
                phoneE164: z
                  .string()
                  .trim()
                  .regex(/^\+[1-9]\d{7,14}$/)
                  .optional(),
              }),
            )
            .max(11)
            .default([]),
          venueId: z.string().uuid().optional(),
          scoringSystem: z.enum(["rally", "sideout"]),
          matchType: z.enum(["competitive", "friendly"]),
          allPlayersAgreedToRecord: z.literal(true),
          serviceOrder: z.object({
            A: z.array(z.string().uuid()).max(6),
            B: z.array(z.string().uuid()).max(6),
          }),
          initialServerPersonId: z.string().uuid().optional(),
          initialServerSide: z.enum(["A", "B"]).default("A"),
          deviceId: z.string().trim().min(8).max(128),
          idempotencyKey: z.string().uuid(),
        })
        .refine(
          (value) => {
            const teamASize =
              value.teamAIds.length +
              value.provisionalParticipants.filter(
                (participant) => participant.side === "A",
              ).length;
            const teamBSize =
              value.teamBIds.length +
              value.provisionalParticipants.filter(
                (participant) => participant.side === "B",
              ).length;
            return teamASize >= 1 && teamASize === teamBSize;
          },
          {
            message: "Both teams must have the same number of players.",
            path: ["teamBIds"],
          },
        ),
    )
    .output(matchScoringStateOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.startMatch",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await startSelfReportedMatch({
              actor: ctx.actor!,
              teamAIds: input.teamAIds,
              teamBIds: input.teamBIds,
              provisionalParticipants: input.provisionalParticipants,
              venueId: input.venueId,
              scoringSystem: input.scoringSystem,
              matchType: input.matchType,
              allPlayersAgreedToRecord: input.allPlayersAgreedToRecord,
              serviceOrder: input.serviceOrder,
              initialServerPersonId: input.initialServerPersonId,
              initialServerSide: input.initialServerSide,
              deviceId: input.deviceId,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  recordCompletedMatch: protectedProcedure
    .use(requireScope("matches:write"))
    .use(
      rateLimitMiddleware({
        id: "match-record",
        capacity: 20,
        refillPerMinute: 10,
      }),
    )
    .input(
      z
        .object({
          teamAIds: z.array(z.string().uuid()).max(6),
          teamBIds: z.array(z.string().uuid()).max(6),
          provisionalParticipants: z
            .array(
              z.object({
                side: z.enum(["A", "B"]),
                givenName: z.string().trim().min(1).max(80),
                familyName: z.string().trim().min(1).max(80),
                email: z.string().trim().email().max(320).optional(),
                phoneE164: z
                  .string()
                  .trim()
                  .regex(/^\+[1-9]\d{7,14}$/)
                  .optional(),
              }),
            )
            .max(11)
            .default([]),
          venueId: z.string().uuid().optional(),
          location: z
            .object({
              label: z.string().trim().min(1).max(500),
              googlePlaceId: z.string().trim().min(1).max(255).optional(),
              name: z.string().trim().min(1).max(255).optional(),
              address: z.string().trim().min(1).max(500).optional(),
              latitude: z.number().min(-90).max(90).optional(),
              longitude: z.number().min(-180).max(180).optional(),
            })
            .optional(),
          playedAt: z.iso.datetime(),
          setsToWin: z.union([z.literal(1), z.literal(2), z.literal(3)]),
          setScores: z
            .array(
              z.object({
                a: z.number().int().nonnegative().max(99),
                b: z.number().int().nonnegative().max(99),
              }),
            )
            .min(1)
            .max(5),
          matchType: z.enum(["competitive", "friendly"]),
          allPlayersAgreedToRecord: z.literal(true),
          deviceId: z.string().trim().min(8).max(128),
          idempotencyKey: z.string().uuid(),
        })
        .superRefine((value, ctx) => {
          const teamASize =
            value.teamAIds.length +
            value.provisionalParticipants.filter(
              (participant) => participant.side === "A",
            ).length;
          const teamBSize =
            value.teamBIds.length +
            value.provisionalParticipants.filter(
              (participant) => participant.side === "B",
            ).length;
          if (![2, 3, 4, 6].includes(teamASize) || teamASize !== teamBSize) {
            ctx.addIssue({
              code: "custom",
              message:
                "Both teams must be the same supported size: 2v2, 3v3, 4v4, or 6v6.",
              path: ["teamBIds"],
            });
          }
        }),
    )
    .output(matchScoringStateOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.recordCompletedMatch",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await recordCompletedMatch({
              actor: ctx.actor!,
              teamAIds: input.teamAIds,
              teamBIds: input.teamBIds,
              provisionalParticipants: input.provisionalParticipants,
              venueId: input.venueId,
              location: input.location,
              playedAt: new Date(input.playedAt),
              setsToWin: input.setsToWin,
              setScores: input.setScores,
              matchType: input.matchType,
              allPlayersAgreedToRecord: input.allPlayersAgreedToRecord,
              deviceId: input.deviceId,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  appendMatchEvents: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "match-score",
        capacity: 240,
        refillPerMinute: 240,
      }),
    )
    .input(
      z.object({
        matchId: z.string().uuid(),
        deviceId: z.string().trim().min(8).max(128),
        events: z
          .array(
            z.object({
              sequence: z.number().int().positive(),
              monotonicCounter: z.number().int().positive(),
              event: scoreEventSchema,
            }),
          )
          .min(1)
          .max(100),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        accepted: z.number().int().nonnegative(),
        scoring: matchScoringStateSchema,
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.appendMatchEvents",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await appendMatchEvents({
              actor: ctx.actor!,
              matchId: input.matchId,
              deviceId: input.deviceId,
              events: input.events,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  confirmMatch: protectedProcedure
    .use(requireScope("matches:write"))
    .use(
      rateLimitMiddleware({
        id: "match-confirm",
        capacity: 20,
        refillPerMinute: 10,
      }),
    )
    .input(
      z
        .object({
          matchId: z.string().uuid(),
          decision: z.enum(["confirmed", "disputed"]),
          reason: z.string().trim().max(1_000).optional(),
          idempotencyKey: z.string().uuid(),
        })
        .refine(
          (value) =>
            value.decision !== "disputed" ||
            Boolean(value.reason && value.reason.length >= 5),
          {
            message: "Explain what is wrong with the submitted result.",
            path: ["reason"],
          },
        ),
    )
    .output(
      z.object({
        status: z.enum(["pending-verification", "verified", "disputed"]),
        ratingApplied: z.boolean(),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.confirmMatch",
        request: input,
        ctx,
        execute: async () => {
          try {
            const result = await confirmMatchResult({
              actor: ctx.actor!,
              matchId: input.matchId,
              decision: input.decision,
              reason: input.reason,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
            if (result.status === "verified") {
              await settleDeterminedMatchPredictionMarket({
                matchId: input.matchId,
                now: ctx.now,
              });
            }
            return result;
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  flagMatchHistory: protectedProcedure
    .use(requireScope("matches:write"))
    .input(
      z.object({
        matchId: z.string().uuid(),
        reasonCode: z.enum([
          "not-me",
          "wrong-score",
          "wrong-opponents",
          "duplicate",
          "other",
        ]),
        details: z.string().trim().max(1_000).optional(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        matchId: z.string().uuid(),
        status: z.literal("pending"),
        ratingEligibility: z.literal("held"),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.flagMatchHistory",
        request: input,
        ctx,
        execute: () =>
          flagMatchHistoryInaccurate({
            actor: ctx.actor!,
            ...input,
            requestId: ctx.requestId,
            ipAddress: ctx.ipAddress,
            now: ctx.now,
          }),
      }),
    ),
  removeSelfReportedMatch: protectedProcedure
    .use(requireScope("matches:write"))
    .input(
      z.object({
        matchId: z.string().uuid(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        matchId: z.string().uuid(),
        removed: z.literal(true),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.removeSelfReportedMatch",
        request: input,
        ctx,
        execute: () =>
          removeSelfReportedMatch({
            actor: ctx.actor!,
            matchId: input.matchId,
            requestId: ctx.requestId,
            ipAddress: ctx.ipAddress,
            now: ctx.now,
          }),
      }),
    ),
  wallet: protectedProcedure
    .output(playerWalletSchema)
    .query(({ ctx }) => getRepository().player.wallet(ctx.actor!.personId)),
  settings: protectedProcedure
    .output(playerSettingsOutput)
    .query(({ ctx }) => getRepository().player.settings(ctx.actor!.personId)),
  playerFollowState: protectedProcedure
    .input(z.object({ playerPersonId: z.string().uuid() }))
    .query(async ({ input, ctx }) => {
      try {
        return await loadPlayerFollowState({
          followerPersonId: ctx.actor!.personId,
          playerPersonId: input.playerPersonId,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  setPlayerFollow: protectedProcedure
    .use(requireScope("social:write"))
    .use(
      rateLimitMiddleware({
        id: "player-follow-update",
        capacity: 30,
        refillPerMinute: 10,
      }),
    )
    .input(
      z.object({
        playerPersonId: z.string().uuid(),
        following: z.boolean(),
        notifyRegistrations: z.boolean(),
        notifyWatch: z.boolean(),
        notifyResults: z.boolean(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.setPlayerFollow",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await setPlayerFollow({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  playerMediaStudio: protectedProcedure
    .input(
      z.object({ subjectPersonId: z.string().uuid().optional() }).optional(),
    )
    .query(async ({ input, ctx }) => {
      try {
        return await loadOwnPlayerMediaStudio({
          actor: ctx.actor!,
          subjectPersonId: input?.subjectPersonId,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  playerMediaUploadContext: protectedProcedure
    .use(requireScope("profile:write"))
    .input(
      z.object({ subjectPersonId: z.string().uuid().optional() }).optional(),
    )
    .query(async ({ input, ctx }) => {
      try {
        return await playerMediaUploadContext({
          actor: ctx.actor!,
          subjectPersonId: input?.subjectPersonId,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  createPlayerMediaWorkflow: protectedProcedure
    .use(requireScope("profile:write"))
    .use(
      rateLimitMiddleware({
        id: "player-media-workflow-create",
        capacity: 6,
        refillPerMinute: 1,
      }),
    )
    .input(
      z.object({
        subjectPersonId: z.string().uuid().optional(),
        referenceImages: z
          .array(
            z.object({
              url: publicHttpsUrlSchema,
              kind: z.literal("action"),
              width: z.number().int().min(1_080).max(20_000),
              height: z.number().int().min(1_080).max(20_000),
            }),
          )
          .min(2)
          .max(5),
        brief: z.string().trim().max(1_000).optional(),
        rightsConfirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.createPlayerMediaWorkflow",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await createPlayerMediaWorkflow({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  approveOwnPlayerMediaWorkflow: protectedProcedure
    .use(requireScope("profile:write"))
    .input(
      z.object({
        workflowId: z.string().uuid(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.approveOwnPlayerMediaWorkflow",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await approveOwnPlayerMediaWorkflow({
              actor: ctx.actor!,
              workflowId: input.workflowId,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  updatePlayingProfile: protectedProcedure
    .use(requireScope("profile:write"))
    .use(
      rateLimitMiddleware({
        id: "playing-profile-update",
        capacity: 12,
        refillPerMinute: 6,
      }),
    )
    .input(
      z.object({
        subjectPersonId: z.string().uuid().optional(),
        legalGivenName: z.string().trim().min(1).max(80),
        legalMiddleName: z.string().trim().max(80).nullable().optional(),
        legalFamilyName: z.string().trim().min(1).max(80),
        heightMillimeters: z
          .number()
          .int()
          .min(600)
          .max(2600)
          .nullable()
          .optional(),
        experienceSummary: z.string().trim().max(1_500).nullable().optional(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(z.object({ personId: z.string().uuid() }))
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.updatePlayingProfile",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await updatePlayingProfile({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  createGuardianInvitation: protectedProcedure
    .use(requireScope("profile:write"))
    .use(
      rateLimitMiddleware({
        id: "guardian-invitation-create",
        capacity: 6,
        refillPerMinute: 1,
      }),
    )
    .input(
      z.object({
        subjectPersonId: z.string().uuid().optional(),
        relationship: z.string().trim().min(2).max(48),
        applicationOrigin: z.url(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        invitationId: z.string().uuid(),
        minorId: z.string().uuid(),
        inviteUrl: z.url(),
        expiresAt: z.iso.datetime(),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.createGuardianInvitation",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await createGuardianInvitation({
              actor: ctx.actor!,
              subjectPersonId: input.subjectPersonId,
              relationship: input.relationship,
              applicationOrigin: input.applicationOrigin,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  claimGuardianInvitation: adultProcedure
    .use(
      rateLimitMiddleware({
        id: "guardian-invitation-claim",
        capacity: 6,
        refillPerMinute: 1,
      }),
    )
    .input(
      z.object({
        token: z.string().min(32).max(96),
        consentConfirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        guardianId: z.string().uuid(),
        minorId: z.string().uuid(),
        status: z.literal("pending-review"),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.claimGuardianInvitation",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await claimGuardianInvitation({
              actor: ctx.actor!,
              token: input.token,
              consentConfirmed: input.consentConfirmed,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              userAgent: ctx.userAgent,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  startIdentityVerification: adultProcedure
    .use(
      rateLimitMiddleware({
        id: "identity-verification-start",
        capacity: 4,
        refillPerMinute: 1,
      }),
    )
    .input(z.object({ idempotencyKey: z.string().uuid() }))
    .output(
      z.object({
        verificationId: z.string().uuid(),
        status: z.enum([
          "requires-input",
          "processing",
          "verified",
          "canceled",
          "redacted",
        ]),
        url: z.url().optional(),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.startIdentityVerification",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await startStripeIdentityVerification({
              actor: ctx.actor!,
              idempotencyKey: input.idempotencyKey,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  connectPlayerSource: protectedProcedure
    .use(requireScope("profile:write"))
    .use(
      rateLimitMiddleware({
        id: "player-source-connect",
        capacity: 6,
        refillPerMinute: 1,
      }),
    )
    .input(
      z.object({
        subjectPersonId: z.string().uuid().optional(),
        source: z.enum(["volleyball-life", "bvbinfo"]),
        profileUrl: z.string().trim().min(1).max(500),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        connectionId: z.string().uuid(),
        jobId: z.string().uuid(),
        status: z.literal("queued"),
        source: z.enum(["volleyball-life", "bvbinfo"]),
        profileUrl: z.url(),
        apiProfileUrl: z.url().optional(),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.connectPlayerSource",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await queuePlayerSourceConnection({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  requestProfileClaim: protectedProcedure
    .use(requireScope("profile:write"))
    .use(
      rateLimitMiddleware({
        id: "player-profile-claim",
        capacity: 4,
        refillPerMinute: 0.5,
      }),
    )
    .input(
      z.object({
        subjectPersonId: z.string().uuid().optional(),
        targetHandle: z.string().trim().min(2).max(48),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        jobId: z.string().uuid(),
        status: z.enum(["review-required", "identity-required"]),
        targetPersonId: z.string().uuid(),
        targetHandle: z.string(),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.requestProfileClaim",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await requestProfileClaim({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  reviewPlayerSource: protectedProcedure
    .use(requireScope("profile:write"))
    .use(
      rateLimitMiddleware({
        id: "player-source-review",
        capacity: 10,
        refillPerMinute: 4,
      }),
    )
    .input(
      z.object({
        connectionId: z.string().uuid(),
        decision: z.enum(["confirmed", "rejected"]),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        connectionId: z.string().uuid(),
        status: z.enum(["queued", "disconnected"]),
        jobId: z.string().uuid().optional(),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.reviewPlayerSource",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await reviewPlayerSourceConnection({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  retryPlayerSource: protectedProcedure
    .use(requireScope("profile:write"))
    .use(
      rateLimitMiddleware({
        id: "player-source-retry",
        capacity: 4,
        refillPerMinute: 1,
      }),
    )
    .input(
      z.object({
        connectionId: z.string().uuid(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        connectionId: z.string().uuid(),
        status: z.literal("queued"),
        jobId: z.string().uuid(),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.retryPlayerSource",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await retryPlayerSourceConnection({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  handleAvailability: protectedProcedure
    .use(requireScope("profile:write"))
    .use(
      rateLimitMiddleware({
        id: "handle-availability",
        capacity: 30,
        refillPerMinute: 15,
      }),
    )
    .input(
      z.object({
        handle: z
          .string()
          .trim()
          .toLowerCase()
          .min(3)
          .max(48)
          .regex(
            /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
            "Handle can use lowercase letters, numbers, and single hyphens.",
          ),
      }),
    )
    .output(
      z.object({
        handle: z.string(),
        available: z.boolean(),
        isCurrent: z.boolean(),
        message: z.string(),
      }),
    )
    .query(async ({ input, ctx }) => {
      try {
        return await checkOwnHandleAvailability({
          actor: ctx.actor!,
          handle: input.handle,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  updateProfile: protectedProcedure
    .use(requireScope("profile:write"))
    .use(
      rateLimitMiddleware({
        id: "profile-update",
        capacity: 12,
        refillPerMinute: 6,
      }),
    )
    .input(
      z.object({
        displayName: z.string().trim().min(2).max(80),
        handle: z
          .string()
          .trim()
          .toLowerCase()
          .min(3)
          .max(48)
          .regex(
            /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
            "Handle can use lowercase letters, numbers, and single hyphens.",
          ),
        email: z.email().nullable().optional(),
        phoneE164: z
          .string()
          .regex(/^\+[1-9]\d{7,14}$/, "Phone must use international format.")
          .nullable()
          .optional(),
        homeMarket: z.string().trim().max(120).nullable().optional(),
        visibility: z.enum(["public", "members", "private"]),
        locale: z
          .string()
          .trim()
          .min(2)
          .max(16)
          .regex(/^[a-z]{2,3}(?:-[A-Z]{2})?$/),
        measurementSystem: z.enum(["imperial", "metric"]),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        personId: z.string().uuid(),
        displayName: z.string(),
        handle: z.string(),
        visibility: z.enum(["public", "members", "private"]),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.updateProfile",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await updateOwnProfile({
              actor: ctx.actor!,
              displayName: input.displayName,
              handle: input.handle,
              email: input.email,
              phoneE164: input.phoneE164,
              homeMarket: input.homeMarket,
              visibility: input.visibility,
              locale: input.locale,
              measurementSystem: input.measurementSystem,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  updateProfileAccent: protectedProcedure
    .use(requireScope("profile:write"))
    .use(
      rateLimitMiddleware({
        id: "profile-accent-update",
        capacity: 12,
        refillPerMinute: 6,
      }),
    )
    .input(
      z.object({
        accentId: z.enum([
          "dune-gold",
          "marine",
          "deep-coral",
          "moss",
          "terracotta",
          "slate-blue",
          "ochre",
          "plum",
          "sea-green",
          "ink",
        ]),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        personId: z.string().uuid(),
        accentId: z.enum([
          "dune-gold",
          "marine",
          "deep-coral",
          "moss",
          "terracotta",
          "slate-blue",
          "ochre",
          "plum",
          "sea-green",
          "ink",
        ]),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.updateProfileAccent",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await updateOwnProfileAccent({
              actor: ctx.actor!,
              accentId: input.accentId,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  recordBirthDate: protectedProcedure
    .use(requireScope("profile:write"))
    .use(
      rateLimitMiddleware({
        id: "birth-date",
        capacity: 4,
        refillPerMinute: 1,
      }),
    )
    .input(
      z.object({
        birthDate: z.iso.date(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        personId: z.string().uuid(),
        ageBand: z.enum(["unknown", "under-13", "teen", "adult"]),
        isMinor: z.boolean(),
        requiresGuardian: z.boolean(),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.recordBirthDate",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await recordOwnBirthDate({
              actor: ctx.actor!,
              birthDate: input.birthDate,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  addDependent: adultProcedure
    .use(requireScope("profile:write"))
    .use(
      rateLimitMiddleware({
        id: "dependent-create",
        capacity: 6,
        refillPerMinute: 1,
      }),
    )
    .input(
      z.object({
        displayName: z.string().trim().min(2).max(80),
        birthDate: z.iso.date(),
        relationship: z.string().trim().min(2).max(48),
        emergencyContact: z.boolean(),
        canApproveSpending: z.boolean(),
        consentConfirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        personId: z.string().uuid(),
        handle: z.string(),
        ageBand: z.enum(["under-13", "teen"]),
        relationshipVerified: z.literal(false),
        parentalConsentRecorded: z.literal(true),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.addDependent",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await addDependent({
              actor: ctx.actor!,
              displayName: input.displayName,
              birthDate: input.birthDate,
              relationship: input.relationship,
              emergencyContact: input.emergencyContact,
              canApproveSpending: input.canApproveSpending,
              consentConfirmed: input.consentConfirmed,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              userAgent: ctx.userAgent,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  dataExport: protectedProcedure.output(z.unknown()).query(async ({ ctx }) => {
    try {
      return await buildPersonDataExport({
        actor: ctx.actor!,
        now: ctx.now,
      });
    } catch (error) {
      return throwDomainError(error);
    }
  }),
  accountDeletionReadiness: protectedProcedure
    .output(accountDeletionReadinessSchema)
    .query(async ({ ctx }) => {
      try {
        return await getAccountDeletionReadiness(ctx.actor!.personId);
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  requestAccountDeletion: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "privacy-request",
        capacity: 4,
        refillPerMinute: 1,
      }),
    )
    .input(
      z.object({
        reason: z.string().trim().max(1_000).optional(),
        forfeitOrganizationCredits: z.boolean(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        id: z.string().uuid(),
        status: z.enum(["queued", "identity-review", "legal-hold"]),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.requestAccountDeletion",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await requestAccountDeletion({
              actor: ctx.actor!,
              reason: input.reason,
              forfeitOrganizationCredits: input.forfeitOrganizationCredits,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  cancelAccountDeletion: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "privacy-request",
        capacity: 4,
        refillPerMinute: 1,
      }),
    )
    .input(z.object({ idempotencyKey: z.string().uuid() }))
    .output(
      z.object({
        id: z.string().uuid(),
        status: z.literal("cancelled"),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.cancelAccountDeletion",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await cancelAccountDeletion({
              actor: ctx.actor!,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  quote: protectedProcedure
    .input(
      z.object({
        items: z.array(moneyItemSchema).min(1),
        isDunaPlus: z.boolean(),
      }),
    )
    .output(pricingOutput)
    .query(({ input }) =>
      priceConsumerOrder({
        items: input.items,
        currency: "USD",
        isDunaPlus: input.isDunaPlus,
      }),
    ),
  createPickup: adultProcedure
    .use(
      rateLimitMiddleware({
        id: "pickup-create",
        capacity: 12,
        refillPerMinute: 6,
      }),
    )
    .input(
      z
        .object({
          title: z.string().min(3).max(80),
          startsAt: z.iso.datetime(),
          endsAt: z.iso.datetime(),
          venueName: z.string().min(2),
          venueId: z.string().uuid().optional(),
          courtBookingId: z.string().uuid().optional(),
          address: z.string().trim().max(500).optional(),
          googlePlaceId: z.string().trim().max(256).optional(),
          latitude: z.number().min(-90).max(90).optional(),
          longitude: z.number().min(-180).max(180).optional(),
          locationConfidence: z
            .enum(["confirmed", "approximate"])
            .default("approximate"),
          capacity: z.number().int().min(2).max(48),
          format: z.enum(["2s", "3s", "4s", "6s", "king-queen"]),
          matchType: z.enum(["competitive", "casual"]).default("competitive"),
          genderPreference: z
            .enum(["open", "mens", "womens", "mixed"])
            .default("open"),
          note: z.string().trim().max(1_000).optional(),
          visibility: z.enum(["public", "unlisted"]),
          approvalRequired: z.boolean().default(false),
          smartRules: z
            .object({
              waitlistEnabled: z.boolean(),
              allowLateCancellation: z.boolean(),
              minimumNoticeMinutes: z.number().int().min(0).max(43_200),
              autoCancelLowAttendance: z.boolean(),
              minimumAttendance: z.number().int().min(2).max(48),
            })
            .default({
              waitlistEnabled: true,
              allowLateCancellation: false,
              minimumNoticeMinutes: 60,
              autoCancelLowAttendance: false,
              minimumAttendance: 2,
            }),
          costMinor: z.number().int().min(0).max(100_000),
          currency: z.literal("USD"),
          recordMatches: z.boolean(),
          ratingMinimum: z.number().min(1).max(8).optional(),
          ratingMaximum: z.number().min(1).max(8).optional(),
          participantPersonIds: z.array(z.string().uuid()).max(47).default([]),
          provisionalParticipants: z
            .array(
              z.object({
                givenName: z.string().trim().min(1).max(80),
                familyName: z.string().trim().min(1).max(80),
              }),
            )
            .max(47)
            .default([]),
          idempotencyKey: z.string().uuid(),
        })
        .refine(
          (value) => new Date(value.endsAt) > new Date(value.startsAt),
          "Pickup must end after it begins",
        )
        .refine(
          (value) => value.costMinor === 0 || Boolean(value.courtBookingId),
          "Paid hosted matches require a confirmed Duna court reservation",
        )
        .refine(
          (value) =>
            new Set(value.participantPersonIds).size ===
              value.participantPersonIds.length &&
            value.participantPersonIds.length +
              value.provisionalParticipants.length <
              value.capacity,
          "Added players must be distinct and fit within the match capacity",
        ),
    )
    .output(eventSummaryOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.createPickup",
        request: input,
        ctx,
        execute: async () =>
          getRepository().player.createPickup({
            title: input.title,
            startsAt: input.startsAt,
            endsAt: input.endsAt,
            venueName: input.venueName,
            venueId: input.venueId,
            courtBookingId: input.courtBookingId,
            address: input.address,
            googlePlaceId: input.googlePlaceId,
            latitude: input.latitude,
            longitude: input.longitude,
            locationConfidence: input.locationConfidence,
            capacity: input.capacity,
            format: input.format,
            matchType: input.matchType,
            genderPreference: input.genderPreference,
            note: input.note,
            visibility: input.visibility,
            approvalRequired: input.approvalRequired,
            smartRules: input.smartRules,
            costMinor: input.costMinor,
            currency: input.currency,
            recordMatches: input.recordMatches,
            ratingMinimum: input.ratingMinimum,
            ratingMaximum: input.ratingMaximum,
            participantPersonIds: input.participantPersonIds,
            provisionalParticipants: input.provisionalParticipants,
            hostPersonId: ctx.actor!.personId,
            organizationId: ctx.actor!.organizationId,
            requestId: ctx.requestId,
            ipAddress: ctx.ipAddress,
          }),
      }),
    ),
  pickupManagement: protectedProcedure
    .input(z.object({ pickupSessionId: z.string().uuid() }))
    .output(pickupManagementSchema)
    .query(async ({ input, ctx }) => {
      try {
        return await loadPickupManagement({
          actor: ctx.actor!,
          pickupSessionId: input.pickupSessionId,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  invitePickupPlayers: adultProcedure
    .use(
      rateLimitMiddleware({
        id: "pickup-player-invite",
        capacity: 20,
        refillPerMinute: 8,
      }),
    )
    .input(
      z.object({
        pickupSessionId: z.string().uuid(),
        personIds: z.array(z.string().uuid()).min(1).max(10),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        invitedPersonIds: z.array(z.string().uuid()).readonly(),
        alreadyActivePersonIds: z.array(z.string().uuid()).readonly(),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.invitePickupPlayers",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await invitePickupPlayers({
              actor: ctx.actor!,
              pickupSessionId: input.pickupSessionId,
              personIds: input.personIds,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  replacePickupPlayer: adultProcedure
    .use(
      rateLimitMiddleware({
        id: "pickup-player-replace",
        capacity: 12,
        refillPerMinute: 6,
      }),
    )
    .input(
      z.object({
        pickupSessionId: z.string().uuid(),
        participantId: z.string().uuid(),
        replacementPersonId: z.string().uuid(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        replacedParticipantId: z.string().uuid(),
        invitedPersonId: z.string().uuid(),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.replacePickupPlayer",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await replacePickupPlayer({
              actor: ctx.actor!,
              pickupSessionId: input.pickupSessionId,
              participantId: input.participantId,
              replacementPersonId: input.replacementPersonId,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  requestPickupJoin: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "pickup-join-request",
        capacity: 12,
        refillPerMinute: 4,
      }),
    )
    .input(
      z.object({
        pickupSessionId: z.string().uuid(),
        note: z.string().trim().max(500).optional(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        id: z.string().uuid(),
        status: z.literal("requested"),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.requestPickupJoin",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await requestPickupJoin({
              actor: ctx.actor!,
              pickupSessionId: input.pickupSessionId,
              note: input.note,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  reviewPickupJoinRequest: protectedProcedure
    .input(
      z.object({
        requestId: z.string().uuid(),
        decision: z.enum(["approved", "rejected"]),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        id: z.string().uuid(),
        status: z.enum(["approved", "rejected"]),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.reviewPickupJoinRequest",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await reviewPickupJoinRequest({
              actor: ctx.actor!,
              requestId: input.requestId,
              decision: input.decision,
              traceId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  updatePickup: protectedProcedure
    .input(
      z.object({
        pickupSessionId: z.string().uuid(),
        title: z.string().trim().min(2).max(140),
        startsAt: z.iso.datetime(),
        endsAt: z.iso.datetime(),
        venueName: z.string().trim().min(2).max(180),
        address: z.string().trim().max(500).optional(),
        googlePlaceId: z.string().trim().max(256).optional(),
        latitude: z.number().min(-90).max(90).optional(),
        longitude: z.number().min(-180).max(180).optional(),
        locationConfidence: z.enum(["confirmed", "approximate"]).optional(),
        capacity: z.number().int().min(2).max(100),
        note: z.string().trim().max(2_000).optional(),
        approvalRequired: z.boolean(),
        waitlistEnabled: z.boolean(),
        visibility: z.enum(["public", "unlisted"]),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        id: z.string().uuid(),
        status: z.literal("active"),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.updatePickup",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await updatePickup({
              actor: ctx.actor!,
              ...input,
              startsAt: new Date(input.startsAt),
              endsAt: new Date(input.endsAt),
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  cancelPickup: protectedProcedure
    .input(
      z.object({
        pickupSessionId: z.string().uuid(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        id: z.string().uuid(),
        status: z.literal("cancelled"),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.cancelPickup",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await cancelPickup({
              actor: ctx.actor!,
              pickupSessionId: input.pickupSessionId,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  leavePickup: protectedProcedure
    .input(
      z.object({
        pickupSessionId: z.string().uuid(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        id: z.string().uuid(),
        status: z.literal("cancelled"),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.leavePickup",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await leavePickup({
              actor: ctx.actor!,
              pickupSessionId: input.pickupSessionId,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  registerForSession: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "session-registration",
        capacity: 12,
        refillPerMinute: 6,
      }),
    )
    .input(
      z.object({
        sessionId: z.string().uuid(),
        divisionId: z.string().uuid().optional(),
        subjectPersonId: z.string().uuid().optional(),
        inviteCodes: z.array(z.string().min(2).max(64)).max(5).optional(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(registrationResultSchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.registerForSession",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await registerForSession({
              actor: ctx.actor!,
              sessionId: input.sessionId,
              divisionId: input.divisionId,
              subjectPersonId: input.subjectPersonId,
              inviteCodes: input.inviteCodes,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  createCourtHold: adultProcedure
    .use(
      rateLimitMiddleware({
        id: "court-hold",
        capacity: 12,
        refillPerMinute: 6,
      }),
    )
    .input(
      z
        .object({
          courtId: z.string().uuid(),
          subjectPersonId: z.string().uuid().optional(),
          startsAt: z.iso.datetime(),
          endsAt: z.iso.datetime(),
          idempotencyKey: z.string().uuid(),
        })
        .refine(
          (value) => Date.parse(value.endsAt) > Date.parse(value.startsAt),
          "Court hold must end after it begins",
        ),
    )
    .output(courtHoldResultSchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.createCourtHold",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await createCourtHold({
              actor: ctx.actor!,
              subjectPersonId: input.subjectPersonId,
              courtId: input.courtId,
              startsAt: input.startsAt,
              endsAt: input.endsAt,
              idempotencyKey: input.idempotencyKey,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  startCourtCheckout: adultProcedure
    .use(
      rateLimitMiddleware({
        id: "court-checkout",
        capacity: 8,
        refillPerMinute: 4,
      }),
    )
    .input(
      z.object({
        courtId: z.string().uuid(),
        subjectPersonId: z.string().uuid().optional(),
        localStartsAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/),
        durationMinutes: z.number().int().min(15).max(480),
        paymentMode: z.enum(["full", "split"]).default("full"),
        paymentSurface: z.enum(["hosted", "native"]).default("hosted"),
        billingAddress: billingAddressSchema.optional(),
        createMatch: z.boolean().default(false),
        participants: courtCheckoutParticipantsSchema,
        inviteDelivery: z.enum(["duna", "self"]).default("duna"),
        expectedPayNowMinor: z.number().int().nonnegative(),
        expectedTotalMinor: z.number().int().nonnegative(),
        ownerGuarantee: z
          .object({
            accepted: z.boolean(),
            capMinor: z.number().int().nonnegative(),
          })
          .optional(),
        policyAccepted: z.boolean(),
        policyFullScrollConfirmed: z.boolean(),
        successUrl: z.url(),
        cancelUrl: z.url(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(courtCheckoutResultOutput)
    .mutation(({ input, ctx }) => {
      // Demo mode: the server's consent rule, then a confirmed court with
      // no payment provider and no charge.
      if (usesDemoData()) {
        const demo = demoStartCourtCheckout(input);
        if (demo.ok) return demo.result;
        if (demo.code === "NOT_FOUND") {
          throw new TRPCError({ code: "NOT_FOUND", message: demo.message });
        }
        throw sharedBookingTrpcError(
          new SharedBookingError(demo.code, demo.message),
        );
      }
      return runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.startCourtCheckout",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await startCourtCheckout({
              actor: ctx.actor!,
              subjectPersonId: input.subjectPersonId,
              courtId: input.courtId,
              localStartsAt: input.localStartsAt,
              durationMinutes: input.durationMinutes,
              paymentMode: input.paymentMode,
              paymentSurface: input.paymentSurface,
              createMatch: input.createMatch,
              participants: input.participants,
              inviteDelivery: input.inviteDelivery,
              expectedPayNowMinor: input.expectedPayNowMinor,
              expectedTotalMinor: input.expectedTotalMinor,
              ownerGuarantee: input.ownerGuarantee,
              billingAddress: input.billingAddress,
              policyAccepted: input.policyAccepted,
              policyFullScrollConfirmed: input.policyFullScrollConfirmed,
              successUrl: input.successUrl,
              cancelUrl: input.cancelUrl,
              idempotencyKey: input.idempotencyKey,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              userAgent: ctx.userAgent,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      });
    }),
  courtCheckoutQuote: adultProcedure
    .use(
      rateLimitMiddleware({
        id: "court-checkout-quote",
        capacity: 40,
        refillPerMinute: 20,
      }),
    )
    .input(
      z.object({
        courtId: z.string().uuid(),
        subjectPersonId: z.string().uuid().optional(),
        localStartsAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/),
        durationMinutes: z.number().int().min(15).max(480),
        paymentMode: z.enum(["full", "split"]).default("full"),
        participants: courtCheckoutParticipantsSchema,
      }),
    )
    .output(courtCheckoutQuoteSchema)
    .query(async ({ input, ctx }) => {
      if (usesDemoData()) {
        const demo = demoCourtCheckoutQuote(input);
        if (!demo) throw new TRPCError({ code: "NOT_FOUND" });
        return demo;
      }
      try {
        return await quoteCourtCheckout({
          actor: ctx.actor!,
          subjectPersonId: input.subjectPersonId,
          courtId: input.courtId,
          localStartsAt: input.localStartsAt,
          durationMinutes: input.durationMinutes,
          paymentMode: input.paymentMode,
          participants: input.participants,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  courtCheckoutStatus: protectedProcedure
    .input(
      z
        .object({
          checkoutSessionId: z.string().min(1).max(192).optional(),
          paymentIntentId: z.string().startsWith("pi_").max(192).optional(),
        })
        .refine(
          (value) =>
            Number(Boolean(value.checkoutSessionId)) +
              Number(Boolean(value.paymentIntentId)) ===
            1,
          "Choose exactly one checkout identifier.",
        ),
    )
    .output(courtCheckoutStatusSchema)
    .query(async ({ input, ctx }) => {
      if (usesDemoData()) {
        const demo = demoCourtCheckoutStatus(
          input.checkoutSessionId ?? "",
          ctx.now,
        );
        if (!demo) throw new TRPCError({ code: "NOT_FOUND" });
        return demo;
      }
      try {
        return await getCourtCheckoutStatus({
          actor: ctx.actor!,
          checkoutSessionId: input.checkoutSessionId,
          paymentIntentId: input.paymentIntentId,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  ensureCourtBookingMatch: adultProcedure
    .input(
      z.object({
        bookingId: z.string().uuid(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        ready: z.boolean(),
        match: courtBookingMatchSchema.optional(),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.ensureCourtBookingMatch",
        request: input,
        ctx,
        execute: async () => {
          try {
            const match = await ensureCourtBookingMatch({
              bookingId: input.bookingId,
              hostPersonId: ctx.actor!.personId,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
            return { ready: Boolean(match), match };
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  createAvailabilityAlert: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "availability-alert-create",
        capacity: 8,
        refillPerMinute: 4,
      }),
    )
    .input(
      z
        .object({
          venueId: z.string().uuid(),
          courtId: z.string().uuid().optional(),
          targetDate: z.iso.date(),
          earliestMinute: z.number().int().min(0).max(1_439).default(0),
          latestMinute: z.number().int().min(1).max(1_440).default(1_440),
          durationMinutes: z.number().int().min(15).max(480),
          channel: z.enum(["sms", "push", "in-app"]).default("push"),
        })
        .refine(
          (value) => value.latestMinute > value.earliestMinute,
          "Alert end time must be later than its start time.",
        ),
    )
    .output(availabilityAlertResultSchema)
    .mutation(async ({ input, ctx }) => {
      try {
        return await createAvailabilityAlert({
          actor: ctx.actor!,
          venueId: input.venueId,
          courtId: input.courtId,
          targetDate: input.targetDate,
          earliestMinute: input.earliestMinute,
          latestMinute: input.latestMinute,
          durationMinutes: input.durationMinutes,
          channel: input.channel,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  startParticipantShareCheckout: adultProcedure
    .use(
      rateLimitMiddleware({
        id: "court-share-checkout",
        capacity: 8,
        refillPerMinute: 4,
      }),
    )
    .input(
      z.object({
        inviteToken: z.string().uuid(),
        paymentSurface: z.enum(["hosted", "native"]).default("hosted"),
        billingAddress: billingAddressSchema.optional(),
        policyAccepted: z.boolean(),
        policyFullScrollConfirmed: z.boolean(),
        successUrl: z.url(),
        cancelUrl: z.url(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(courtCheckoutResultOutput)
    .mutation(({ input, ctx }) => {
      // Demo mode: the share is "paid" at once; nothing is charged.
      if (usesDemoData()) {
        const demo = demoStartParticipantShareCheckout(
          input.inviteToken,
          ctx.now,
        );
        if (!demo) throw new TRPCError({ code: "NOT_FOUND" });
        return demo;
      }
      return runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.startParticipantShareCheckout",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await startParticipantShareCheckout({
              actor: ctx.actor!,
              inviteToken: input.inviteToken,
              paymentSurface: input.paymentSurface,
              billingAddress: input.billingAddress,
              policyAccepted: input.policyAccepted,
              policyFullScrollConfirmed: input.policyFullScrollConfirmed,
              successUrl: input.successUrl,
              cancelUrl: input.cancelUrl,
              idempotencyKey: input.idempotencyKey,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              userAgent: ctx.userAgent,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      });
    }),
  resumeCourtBookingCheckout: adultProcedure
    .use(
      rateLimitMiddleware({
        id: "court-booking-payment-resume",
        capacity: 8,
        refillPerMinute: 4,
      }),
    )
    .input(
      z.object({
        bookingId: z.string().uuid(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(courtCheckoutResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.resumeCourtBookingCheckout",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await resumeCourtBookingCheckout({
              actor: ctx.actor!,
              bookingId: input.bookingId,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  startEventCheckout: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "event-checkout",
        capacity: 10,
        refillPerMinute: 5,
      }),
    )
    .input(
      z.object({
        sessionId: z.string().uuid(),
        divisionId: z.string().uuid().optional(),
        ticketTypeId: z.string().uuid().optional(),
        ticketQuantity: z.number().int().min(1).max(10).optional(),
        // Who each ticket is for, following the ticket's `attendeeNames`.
        ticketHolders: z.array(attendeeInputSchema).max(10).optional(),
        teamPaymentMode: z.enum(["self", "team"]).optional(),
        teamClaimToken: teamClaimTokenSchema.optional(),
        teamRoster: z
          .array(
            z
              .object({
                personId: z.string().uuid().optional(),
                inviteTarget: z.string().trim().min(3).max(320).optional(),
                displayName: z.string().trim().min(1).max(120).optional(),
              })
              .refine(
                (member) =>
                  Boolean(
                    member.personId ||
                    member.inviteTarget ||
                    member.displayName,
                  ),
                "Each team member needs a Duna player or invite.",
              ),
          )
          .max(10)
          .optional(),
        subjectPersonId: z.string().uuid().optional(),
        acceptedPolicyIds: z
          .array(z.string().trim().min(1).max(128))
          .max(64)
          .default([]),
        readPolicyIds: z
          .array(z.string().trim().min(1).max(128))
          .max(64)
          .default([]),
        isDunaPlus: z.boolean(),
        paymentSurface: z.enum(["hosted", "native"]).default("hosted"),
        billingAddress: billingAddressSchema.optional(),
        successUrl: z.url(),
        cancelUrl: z.url(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(eventCheckoutResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.startEventCheckout",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await startEventCheckout({
              actor: ctx.actor!,
              sessionId: input.sessionId,
              divisionId: input.divisionId,
              ticketTypeId: input.ticketTypeId,
              ticketQuantity: input.ticketQuantity,
              ticketHolders: input.ticketHolders,
              teamPaymentMode: input.teamPaymentMode,
              teamClaimToken: input.teamClaimToken,
              teamRoster: input.teamRoster,
              subjectPersonId: input.subjectPersonId,
              acceptedPolicyIds: input.acceptedPolicyIds,
              readPolicyIds: input.readPolicyIds,
              isDunaPlus: input.isDunaPlus,
              paymentSurface: input.paymentSurface,
              successUrl: input.successUrl,
              cancelUrl: input.cancelUrl,
              idempotencyKey: input.idempotencyKey,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              userAgent: ctx.userAgent,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  checkoutStatus: protectedProcedure
    .input(
      z
        .object({
          checkoutSessionId: z.string().min(1).max(255).optional(),
          paymentIntentId: z.string().min(1).max(255).optional(),
        })
        .refine(
          (input) =>
            Boolean(input.checkoutSessionId) !== Boolean(input.paymentIntentId),
          "Provide exactly one Stripe checkout reference.",
        ),
    )
    .output(eventCheckoutStatusSchema)
    .query(async ({ input, ctx }) => {
      try {
        return await getEventCheckoutStatus({
          actor: ctx.actor!,
          checkoutSessionId: input.checkoutSessionId,
          paymentIntentId: input.paymentIntentId,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  cancelBooking: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "player-booking-cancel",
        capacity: 6,
        refillPerMinute: 3,
      }),
    )
    .input(
      z.object({
        bookingId: z.string().uuid(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(bookingCancellationResultSchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.cancelBooking",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await cancelPlayerBooking({
              actor: ctx.actor!,
              bookingId: input.bookingId,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  reportPickupAttendance: adultProcedure
    .use(
      rateLimitMiddleware({
        id: "pickup-attendance-report",
        capacity: 30,
        refillPerMinute: 15,
      }),
    )
    .input(
      z.object({
        pickupSessionId: z.string().uuid(),
        participantId: z.string().uuid(),
        status: z.enum(["attended", "no-show"]),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.reportPickupAttendance",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await recordActivityAttendance({
              actor: ctx.actor!,
              activityType: "pickup",
              activityId: input.pickupSessionId,
              participantId: input.participantId,
              status: input.status,
              source: "player-report",
              allowPickupHost: true,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  partnerBoard: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "partner-board-search",
        capacity: 40,
        refillPerMinute: 30,
      }),
    )
    .input(
      z.object({
        query: z.string().trim().max(80).optional(),
        forPersonId: z.string().uuid().optional(),
        sessionId: z.string().uuid().optional(),
        divisionId: z.string().uuid().optional(),
        mine: z.boolean().optional(),
        fitsMe: z.boolean().optional(),
        limit: z.number().int().min(1).max(50).default(24),
      }),
    )
    .output(z.array(partnerPostSchema).readonly())
    .query(async ({ input, ctx }) => {
      try {
        return await searchPartnerPosts({
          actor: ctx.actor!,
          ...input,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  postForPartner: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "partner-board-post",
        capacity: 10,
        refillPerMinute: 4,
      }),
    )
    .input(
      z.object({
        divisionId: z.string().uuid(),
        subjectPersonId: z.string().uuid().optional(),
        ratingMinimum: z.number().min(0).max(10).optional(),
        ratingMaximum: z.number().min(0).max(10).optional(),
        note: z.string().trim().max(140).optional(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({ id: z.string().uuid(), kind: z.enum(["team", "player"]) }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.postForPartner",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await postForPartner({
              actor: ctx.actor!,
              divisionId: input.divisionId,
              subjectPersonId: input.subjectPersonId,
              ratingMinimum: input.ratingMinimum,
              ratingMaximum: input.ratingMaximum,
              note: input.note,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  closePartnerPost: protectedProcedure
    .input(
      z.object({
        postId: z.string().uuid(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(z.object({ closed: z.boolean() }))
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.closePartnerPost",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await closePartnerPost({
              actor: ctx.actor!,
              postId: input.postId,
              requestId: ctx.requestId,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  joinPartnerPost: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "partner-board-join",
        capacity: 8,
        refillPerMinute: 4,
      }),
    )
    .input(
      z.object({
        postId: z.string().uuid(),
        subjectPersonId: z.string().uuid().optional(),
        confirmed: z.literal(true),
        applicationOrigin: z.string().url().max(200),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(partnerPostJoinResultSchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.joinPartnerPost",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await joinPartnerPost({
              actor: ctx.actor!,
              postId: input.postId,
              subjectPersonId: input.subjectPersonId,
              applicationOrigin: input.applicationOrigin,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  partnerBoardContext: protectedProcedure
    .output(partnerBoardContextSchema)
    .query(async ({ ctx }) => {
      try {
        const [juniors, requests] = await Promise.all([
          partnerJuniors(ctx.actor!),
          listPartnerRequests({ actor: ctx.actor!, now: ctx.now }),
        ]);
        return {
          viewerIsJunior:
            ctx.actor!.ageBand === "teen" || ctx.actor!.ageBand === "under-13",
          juniors,
          ...requests,
        };
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  requestPartnerPost: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "partner-board-request",
        capacity: 8,
        refillPerMinute: 4,
      }),
    )
    .input(
      z.object({
        postId: z.string().uuid(),
        subjectPersonId: z.string().uuid().optional(),
        note: z.string().trim().max(140).optional(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({ id: z.string().uuid(), status: partnerRequestStatusSchema }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.requestPartnerPost",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await requestPartnerPost({
              actor: ctx.actor!,
              postId: input.postId,
              subjectPersonId: input.subjectPersonId,
              note: input.note,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  decidePartnerRequest: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "partner-board-decide",
        capacity: 20,
        refillPerMinute: 10,
      }),
    )
    .input(
      z.object({
        requestId: z.string().uuid(),
        approve: z.boolean(),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(z.object({ status: partnerRequestStatusSchema }))
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.decidePartnerRequest",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await decidePartnerRequest({
              actor: ctx.actor!,
              requestId: input.requestId,
              approve: input.approve,
              traceId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  withdrawPartnerRequest: protectedProcedure
    .input(
      z.object({
        requestId: z.string().uuid(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(z.object({ withdrawn: z.boolean() }))
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.withdrawPartnerRequest",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await withdrawPartnerRequest({
              actor: ctx.actor!,
              requestId: input.requestId,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  teammateSearch: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "event-teammate-search",
        capacity: 40,
        refillPerMinute: 30,
      }),
    )
    .input(
      z.object({
        query: z.string().trim().max(80).optional(),
        divisionId: z.string().uuid().optional(),
        limit: z.number().int().min(1).max(20).default(12),
      }),
    )
    .output(z.array(teammateSearchResultSchema).readonly())
    .query(async ({ input, ctx }) => {
      try {
        return await searchEventTeammates({
          actor: ctx.actor!,
          query: input.query,
          divisionId: input.divisionId,
          limit: input.limit,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  teamClaim: protectedProcedure
    .input(z.object({ claimToken: teamClaimTokenSchema }))
    .output(teamClaimSummarySchema)
    .query(async ({ input, ctx }) => {
      try {
        return await loadTeamClaim({
          actor: ctx.actor!,
          claimToken: input.claimToken,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  claimTeamEntry: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "team-entry-claim",
        capacity: 8,
        refillPerMinute: 4,
      }),
    )
    .input(
      z.object({
        claimToken: teamClaimTokenSchema,
        subjectPersonId: z.string().uuid().optional(),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(teamClaimSummarySchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.claimTeamEntry",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await claimTeamEntry({
              actor: ctx.actor!,
              claimToken: input.claimToken,
              subjectPersonId: input.subjectPersonId,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  updateTeamEntryRoster: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "team-entry-roster-update",
        capacity: 12,
        refillPerMinute: 6,
      }),
    )
    .input(
      z.object({
        claimToken: teamClaimTokenSchema,
        roster: z
          .array(
            z
              .object({
                personId: z.string().uuid().optional(),
                inviteTarget: z.string().trim().min(3).max(320).optional(),
                displayName: z.string().trim().min(1).max(120).optional(),
              })
              .refine(
                (member) => Boolean(member.personId || member.inviteTarget),
                "Each team member needs a Duna profile, email, or phone.",
              ),
          )
          .max(5),
        applicationOrigin: z.url(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(teamClaimSummarySchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.updateTeamEntryRoster",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await updateTeamEntryRoster({
              actor: ctx.actor!,
              claimToken: input.claimToken,
              roster: input.roster,
              applicationOrigin: input.applicationOrigin,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  submitForm: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "form-submission",
        capacity: 20,
        refillPerMinute: 10,
      }),
    )
    .input(
      z.object({
        formId: z.string().uuid(),
        formVersion: z.number().int().positive(),
        subjectPersonId: z.string().uuid().optional(),
        answers: z.record(z.string().min(1), z.unknown()),
        signatureValue: z.string().trim().min(2).max(160).optional(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(formSubmissionResultSchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.submitForm",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await submitFormResponse({
              actor: ctx.actor!,
              formId: input.formId,
              formVersion: input.formVersion,
              subjectPersonId: input.subjectPersonId,
              answers: input.answers,
              signatureValue: input.signatureValue,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  recordConsent: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "consent-write",
        capacity: 20,
        refillPerMinute: 10,
      }),
    )
    .input(
      z.object({
        scope: z.enum([
          "transactional",
          "marketing-email",
          "marketing-sms",
          "marketing-push",
        ]),
        granted: z.boolean(),
        disclosureText: z.string().trim().min(10).max(4_000),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(consentRecordResultSchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.recordConsent",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await recordConsent({
              actor: ctx.actor!,
              scope: input.scope,
              granted: input.granted,
              disclosureText: input.disclosureText,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              userAgent: ctx.userAgent,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  foldScore: protectedProcedure
    .input(
      z.object({
        events: z.array(z.record(z.string(), z.unknown())),
        scoringSystem: z.enum(["rally", "sideout"]).default("rally"),
      }),
    )
    .output(scoreStateSchema)
    .query(({ input }) =>
      foldScore(input.events as unknown as ScoreEvent[], {
        ...standardBeachFormat,
        scoringSystem: input.scoringSystem,
      }),
    ),
  startDunaPlusCheckout: adultProcedure
    .use(
      rateLimitMiddleware({
        id: "checkout",
        capacity: 10,
        refillPerMinute: 5,
      }),
    )
    .input(
      z.object({
        plan: z.enum(["premium", "premium-plus"]).default("premium"),
        interval: z.enum(["month", "year"]),
        successUrl: z.url(),
        cancelUrl: z.url(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        id: z.string(),
        url: z.string().nullable(),
        demo: z.boolean(),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.startDunaPlusCheckout",
        request: input,
        ctx,
        execute: async () => {
          if (!isStripeConfigured()) {
            throw new TRPCError({
              code: "INTERNAL_SERVER_ERROR",
              message: "Premium checkout is not configured.",
            });
          }
          const settings = await getRepository().player.settings(
            ctx.actor!.personId,
          );
          if (
            settings.membership &&
            !["cancelled", "canceled", "incomplete_expired"].includes(
              settings.membership.status,
            )
          ) {
            throw new TRPCError({
              code: "CONFLICT",
              message:
                "A Premium membership already exists. Use billing management to change plans.",
            });
          }
          // PREMIUM-IAP: never sell a second subscription to someone who
          // already has Premium through the App Store.
          if (await loadAppleEntitlementSafely(ctx.actor!.personId, ctx.now)) {
            throw new TRPCError({
              code: "CONFLICT",
              message:
                "You already have Premium through the App Store. Change or cancel it in your Apple Account's subscriptions on your iPhone.",
            });
          }
          // Nor while Apple can still bill: in its grace period or retrying
          // a failed renewal, the App Store subscription recovers by itself
          // and would then bill alongside the web one (F9).
          if (await appleSubscriptionCanStillBill(ctx.actor!.personId)) {
            throw new TRPCError({
              code: "CONFLICT",
              message:
                "Your App Store subscription to Premium is still set up to bill you (Apple is retrying a payment). Subscribing here as well would charge you twice: update your payment method or cancel it in your Apple Account's subscriptions on your iPhone first.",
            });
          }
          return {
            ...(await createDunaPlusCheckout({
              personId: ctx.actor!.personId,
              email: settings.profile.email,
              plan: input.plan,
              interval: input.interval,
              successUrl: input.successUrl,
              cancelUrl: input.cancelUrl,
              idempotencyKey: input.idempotencyKey,
            })),
            demo: false,
          };
        },
      }),
    ),
  openDunaPlusPortal: adultProcedure
    .use(
      rateLimitMiddleware({
        id: "billing-portal",
        capacity: 10,
        refillPerMinute: 5,
      }),
    )
    .input(z.object({ returnUrl: z.url() }))
    .output(z.object({ url: z.url() }))
    .mutation(async ({ input, ctx }) => {
      try {
        return await openDunaPlusPortal({
          actor: ctx.actor!,
          returnUrl: input.returnUrl,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  openPlayerBillingPortal: adultProcedure
    .use(
      rateLimitMiddleware({
        id: "player-billing-portal",
        capacity: 10,
        refillPerMinute: 5,
      }),
    )
    .input(z.object({ returnUrl: publicHttpsUrlSchema }))
    .output(z.object({ url: z.url() }))
    .mutation(async ({ input, ctx }) => {
      try {
        return await openPlayerBillingPortal({
          actor: ctx.actor!,
          returnUrl: input.returnUrl,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  changeOrganizationMembership: adultProcedure
    .use(
      rateLimitMiddleware({
        id: "organization-membership-change",
        capacity: 8,
        refillPerMinute: 4,
      }),
    )
    .input(
      z.object({
        membershipId: z.string().uuid(),
        action: z.enum(["cancel", "resume"]),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        membershipId: z.string().uuid(),
        action: z.enum(["cancel", "resume"]),
        effectiveAt: z.iso.datetime().optional(),
        cancelAtPeriodEnd: z.boolean(),
        refundAmountMinor: z.number().int().nonnegative().optional(),
        refundId: z.string().startsWith("re_").optional(),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.changeOrganizationMembership",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await changeOrganizationMembership({
              actor: ctx.actor!,
              membershipId: input.membershipId,
              action: input.action,
              idempotencyKey: input.idempotencyKey,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  changeDunaPlusMembership: adultProcedure
    .use(
      rateLimitMiddleware({
        id: "membership-change",
        capacity: 8,
        refillPerMinute: 4,
      }),
    )
    .input(
      z.object({
        action: z.enum(["cancel", "pause", "resume"]),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        action: z.enum(["cancel", "pause", "resume"]),
        effectiveAt: z.iso.datetime().optional(),
        pauseMonthsUsed: z.number().int().min(0).max(4),
        cancelAtPeriodEnd: z.boolean(),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "player.changeDunaPlusMembership",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await changeDunaPlusMembership({
              actor: ctx.actor!,
              action: input.action,
              idempotencyKey: input.idempotencyKey,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  // R3 domain seams: code lives in ./routers/<domain>.ts (see ./routers/README.md).
  trainingPrograms: trainingProgramsPlayerRouter,
  clubProfiles: clubProfilesPlayerRouter,
  recruiting: recruitingPlayerRouter,
  // A club enters its teams in a tournament (./routers/club-entries.ts).
  clubEntries: clubEntriesPlayerRouter,
  trainingDrills: trainingDrillsPlayerRouter,
  concierge: conciergePlayerRouter,
  facility: facilityPlayerRouter,
  search: searchPlayerRouter,
  // H1: Duna Health eligibility, teen opt-in and guardian approval.
  health: healthPlayerRouter,
  // W3-0 seams (schema steward): fees and Premium, households, terms.
  fees: feesPlayerRouter,
  households: householdsPlayerRouter,
  // BRAND: published membership card backgrounds for a member's cards.
  brand: brandPlayerRouter,
  legal: legalPlayerRouter,
  participation: participationPlayerRouter,
  lessons: lessonsPlayerRouter,
  // SITE-3: claim an anonymous score draft after sign-in.
  addScore: addScorePlayerRouter,
  // INVITE-SMS: invitations by text message (preview, send, status).
  invites: invitesPlayerRouter,
  // LIVE-API: my event day, follows, call opened, hide from event search.
  live: livePlayerRouter,
  // CHECKIN: a member checks themselves in (the arrival seam).
  checkIn: checkInPlayerRouter,
  // ARRIVAL: location switches, today's commitments, ETA, nearby area.
  arrival: arrivalPlayerRouter,
  // TEAMS-A: tryout sign-up, results (the reveal), team page, notices.
  trainingTeams: trainingTeamsPlayerRouter,
  sharedBookings: sharedBookingsPlayerRouter,
  // MOMENTS: celebrations shown once, the medal shelf, share links.
  moments: momentsPlayerRouter,
  leagues: leaguesPlayerRouter,
  // PREMIUM-IAP: Duna Premium bought through Apple's in-app purchase.
  premium: premiumIapPlayerRouter,
  // CONNECT: club websites the member is signed in to, and what a club
  // website may read about its member (./routers/connect.ts).
  connect: connectPlayerRouter,
  siteProfile: siteProfileProcedure,
  // RATING-ONBOARDING: the answers that set a starting Duna Rating.
  ratingOnboarding: ratingOnboardingPlayerRouter,
  // CLAIM-ID: Stripe Identity checks on professional profile claims
  // (./routers/profile-claim-identity.ts).
  profileClaimIdentity: profileClaimIdentityPlayerRouter,
});

const operatorRouter = router({
  transactions: organizationProcedure("payments:read")
    .output(z.array(transactionSummarySchema).readonly())
    .query(({ ctx }) => listTransactions(ctx.actor!)),
  transaction: organizationProcedure("payments:read")
    .input(z.object({ transactionId: z.string().min(1).max(160) }))
    .output(
      transactionSummarySchema.extend({
        orderId: z.string().uuid().optional(),
        people: z
          .array(
            z.object({
              personId: z.string().uuid(),
              name: z.string(),
              email: z.string().optional(),
              role: z.string(),
              profileHref: z.string(),
            }),
          )
          .readonly(),
        items: z
          .array(
            z.object({
              id: z.string().uuid(),
              kind: z.string(),
              description: z.string(),
              quantity: z.number().int().positive(),
              unitAmountMinor: z.number().int(),
              totalAmountMinor: z.number().int(),
              href: z.string().optional(),
            }),
          )
          .readonly(),
        processor: z.object({
          connectedAccountId: z.string().optional(),
          paymentId: z.string().uuid().optional(),
          paymentStatus: z.string().optional(),
          paymentMethod: z.string().optional(),
          stripePaymentIntentId: z.string().optional(),
          stripeChargeId: z.string().optional(),
          stripeTransferId: z.string().optional(),
          stripeBalanceTransactionId: z.string().optional(),
          stripeCheckoutSessionId: z.string().optional(),
          livemode: z.boolean(),
          dashboardUrl: z.url().optional(),
          accountUrl: z.url().optional(),
        }),
        evidence: z.object({
          ipAddress: z.string().optional(),
          userAgent: z.string().optional(),
          surface: z.string().optional(),
          capturedAt: z.iso.datetime(),
        }),
        timeline: z
          .array(
            z.object({
              at: z.iso.datetime(),
              kind: z.enum([
                "order",
                "policy",
                "payment",
                "refund",
                "collection",
                "payout",
              ]),
              status: z.string(),
              label: z.string(),
              detail: z.string(),
            }),
          )
          .readonly(),
      }),
    )
    .query(async ({ input, ctx }) => {
      try {
        return await getTransaction(ctx.actor!, input.transactionId);
      } catch (error) {
        if (error instanceof TransactionServiceError) {
          throw new TRPCError({
            code: error.code === "NOT_FOUND" ? "NOT_FOUND" : "FORBIDDEN",
            message: error.message,
          });
        }
        throw error;
      }
    }),
  audiences: organizationProcedure("audiences:read")
    .output(z.array(audienceSummarySchema).readonly())
    .query(({ ctx }) => listAudiences(ctx.actor!)),
  audienceBuilder: organizationProcedure("audiences:read")
    .output(
      z.object({
        candidateCount: z.number().int().nonnegative(),
        people: z
          .array(
            z.object({
              id: z.string().uuid(),
              displayName: z.string(),
              initials: z.string(),
              avatarUrl: z.string().optional(),
              homeMarket: z.string().optional(),
              isMinor: z.boolean(),
              roles: z.array(z.enum(["player", "member", "parent"])).readonly(),
              dunaRating: z.number().optional(),
            }),
          )
          .readonly(),
      }),
    )
    .query(({ ctx }) => getAudienceBuilderWorkspace(ctx.actor!)),
  audience: organizationProcedure("audiences:read")
    .input(z.object({ audienceId: z.string().uuid() }))
    .output(audienceSummarySchema)
    .query(async ({ input, ctx }) => {
      try {
        return await getAudience(ctx.actor!, input.audienceId);
      } catch (error) {
        if (error instanceof AudienceServiceError) {
          throw new TRPCError({
            code: error.code === "NOT_FOUND" ? "NOT_FOUND" : "FORBIDDEN",
            message: error.message,
          });
        }
        throw error;
      }
    }),
  audienceDetail: organizationProcedure("audiences:read")
    .input(z.object({ audienceId: z.string().uuid() }))
    .output(
      audienceSummarySchema.extend({
        ruleAst: z.unknown(),
        includePersonIds: z.array(z.string().uuid()).readonly(),
        excludePersonIds: z.array(z.string().uuid()).readonly(),
        history: z
          .array(
            z.object({
              revision: z.number().int(),
              createdAt: z.iso.datetime(),
              current: z.boolean(),
            }),
          )
          .readonly(),
      }),
    )
    .query(async ({ input, ctx }) =>
      getAudienceDetail(ctx.actor!, input.audienceId),
    ),
  previewAudience: organizationProcedure("audiences:write")
    .input(
      z.object({
        mode: z.enum(["static", "dynamic", "hybrid"]),
        ruleAst: audienceRuleAstSchema,
        includePersonIds: z.array(z.string().uuid()).max(5_000),
        excludePersonIds: z.array(z.string().uuid()).max(5_000),
      }),
    )
    .output(
      z.object({
        ruleHash: z.string(),
        candidateCount: z.number().int().nonnegative(),
        estimatedSize: z.number().int(),
        unavailableFactKeys: z.array(z.string()).readonly(),
        members: z
          .array(
            z.object({
              personId: z.string().uuid(),
              included: z.boolean(),
              reasonCode: z.string(),
              reasons: z.array(z.string()).readonly(),
            }),
          )
          .readonly(),
        exclusions: z
          .array(
            z.object({
              personId: z.string().uuid(),
              included: z.boolean(),
              reasonCode: z.string(),
              reasons: z.array(z.string()).readonly(),
            }),
          )
          .readonly(),
      }),
    )
    .query(({ input, ctx }) =>
      previewAudienceRule(ctx.actor!, {
        ...input,
        ruleAst: input.ruleAst as never,
      }),
    ),
  createAudience: organizationProcedure("audiences:write")
    .input(
      z.object({
        name: z.string().trim().min(2).max(140),
        mode: z.enum(["static", "dynamic", "hybrid"]),
        ruleAst: audienceRuleAstSchema,
        includePersonIds: z.array(z.string().uuid()).max(5_000),
        excludePersonIds: z.array(z.string().uuid()).max(5_000),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(audienceSummarySchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.createAudience",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await createAudience({
              ...input,
              ruleAst: input.ruleAst as never,
              actor: ctx.actor!,
              now: ctx.now,
            });
          } catch (error) {
            if (error instanceof AudienceServiceError) {
              throw new TRPCError({
                code:
                  error.code === "NOT_FOUND"
                    ? "NOT_FOUND"
                    : error.code === "FORBIDDEN"
                      ? "FORBIDDEN"
                      : "PRECONDITION_FAILED",
                message: error.message,
              });
            }
            throw error;
          }
        },
      }),
    ),
  reviseAudience: organizationProcedure("audiences:write")
    .input(
      z.object({
        audienceId: z.string().uuid(),
        ruleAst: audienceRuleAstSchema,
        includePersonIds: z.array(z.string().uuid()).max(5_000),
        excludePersonIds: z.array(z.string().uuid()).max(5_000),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(audienceSummarySchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.reviseAudience",
        request: input,
        ctx,
        execute: () =>
          reviseAudience({
            ...input,
            ruleAst: input.ruleAst as never,
            actor: ctx.actor!,
            now: ctx.now,
          }),
      }),
    ),
  archiveAudience: organizationProcedure("audiences:write")
    .input(
      z.object({
        audienceId: z.string().uuid(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(audienceSummarySchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.archiveAudience",
        request: input,
        ctx,
        execute: () => archiveAudience(ctx.actor!, input.audienceId, ctx.now),
      }),
    ),
  dashboard: organizationProcedure("reports:read")
    .output(operatorDashboardOutput)
    .query(async ({ ctx }) =>
      redactMoneyMetrics(
        await getRepository().operator.dashboard(ctx.actor!.organizationId!),
        ctx.actor!,
      ),
    ),
  workspace: organizationProcedure("sessions:read")
    .output(operatorWorkspaceOutput)
    .query(async ({ ctx }) =>
      redactMoney(
        "workspace",
        ctx.actor!.isDemo && !process.env.DATABASE_URL
          ? loadDemoOperatorWorkspace(ctx.actor!.organizationId!)
          : await loadOperatorWorkspace(
              ctx.actor!.organizationId!,
              ctx.actor!.personId,
            ),
        ctx.actor!,
      ),
    ),
  promoCodeWorkspace: organizationProcedure("payments:read").query(
    async ({ ctx }) =>
      ctx.actor!.isDemo && !process.env.DATABASE_URL
        ? loadDemoPromoCodeWorkspace(
            (
              await getRepository().operator.dashboard(
                ctx.actor!.organizationId!,
              )
            ).organization,
          )
        : loadPromoCodeWorkspace({ actor: ctx.actor!, now: ctx.now }),
  ),
  createPromoCode: organizationProcedure("payments:write")
    .input(
      z.object({
        name: z.string().trim().min(1).max(120),
        code: z.string().trim().min(3).max(48),
        discountType: z.enum(["percent", "amount"]),
        discountValue: z.number().int().positive().max(100_000_000),
        currency: z.string().trim().length(3),
        minimumPurchaseMinor: z.number().int().positive().optional(),
        maximumDiscountMinor: z.number().int().positive().optional(),
        redemptionCap: z.number().int().positive().optional(),
        perPersonLimit: z.number().int().positive().optional(),
        startsAt: z.iso.datetime().optional(),
        endsAt: z.iso.datetime().optional(),
        appliesToAllPlans: z.boolean(),
        appliesToAllProducts: z.boolean(),
        appliesToAllServices: z.boolean(),
        catalogItemIds: z.array(z.string().uuid()).max(500),
        memberPersonIds: z.array(z.string().uuid()).max(5_000),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        id: z.string().uuid(),
        code: z.string(),
        stripeSyncStatus: z.enum([
          "pending",
          "synced",
          "failed",
          "not-applicable",
        ]),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.createPromoCode",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await createPromoCode({
              actor: ctx.actor!,
              promotion: {
                ...input,
                startsAt: input.startsAt ? new Date(input.startsAt) : undefined,
                endsAt: input.endsAt ? new Date(input.endsAt) : undefined,
              },
              requestId: ctx.requestId,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  revisePromoCode: organizationProcedure("payments:write")
    .input(
      z.object({
        promoCodeId: z.string().uuid(),
        name: z.string().trim().min(1).max(120),
        code: z.string().trim().min(3).max(48),
        discountType: z.enum(["percent", "amount"]),
        discountValue: z.number().int().positive().max(100_000_000),
        currency: z.string().trim().length(3),
        minimumPurchaseMinor: z.number().int().positive().optional(),
        maximumDiscountMinor: z.number().int().positive().optional(),
        redemptionCap: z.number().int().positive().optional(),
        perPersonLimit: z.number().int().positive().optional(),
        startsAt: z.iso.datetime().optional(),
        endsAt: z.iso.datetime().optional(),
        appliesToAllPlans: z.boolean(),
        appliesToAllProducts: z.boolean(),
        appliesToAllServices: z.boolean(),
        catalogItemIds: z.array(z.string().uuid()).max(500),
        memberPersonIds: z.array(z.string().uuid()).max(5_000),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        id: z.string().uuid(),
        code: z.string(),
        predecessorRetired: z.boolean(),
        stripeSyncStatus: z.enum([
          "pending",
          "synced",
          "failed",
          "not-applicable",
        ]),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.revisePromoCode",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await revisePromoCode({
              actor: ctx.actor!,
              promoCodeId: input.promoCodeId,
              promotion: {
                ...input,
                startsAt: input.startsAt ? new Date(input.startsAt) : undefined,
                endsAt: input.endsAt ? new Date(input.endsAt) : undefined,
              },
              requestId: ctx.requestId,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  deactivatePromoCode: organizationProcedure("payments:write")
    .input(
      z.object({
        promoCodeId: z.string().uuid(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(z.object({ id: z.string().uuid(), active: z.literal(false) }))
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.deactivatePromoCode",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await deactivatePromoCode({
              actor: ctx.actor!,
              promoCodeId: input.promoCodeId,
              requestId: ctx.requestId,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  duplicatePromoCode: organizationProcedure("payments:write")
    .input(
      z.object({
        promoCodeId: z.string().uuid(),
        code: z.string().trim().min(3).max(48),
        name: z.string().trim().min(1).max(120).optional(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        id: z.string().uuid(),
        code: z.string(),
        stripeSyncStatus: z.enum([
          "pending",
          "synced",
          "failed",
          "not-applicable",
        ]),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.duplicatePromoCode",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await duplicatePromoCode({
              actor: ctx.actor!,
              promoCodeId: input.promoCodeId,
              code: input.code,
              name: input.name,
              requestId: ctx.requestId,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  moneyWorkspace: organizationProcedure("payments:read")
    .output(organizationMoneyWorkspaceOutput)
    .query(({ ctx }) =>
      ctx.actor!.isDemo && !process.env.DATABASE_URL
        ? loadDemoOrganizationMoneyWorkspace(ctx.now)
        : loadOrganizationMoneyWorkspace(ctx.actor!.organizationId!, ctx.now),
    ),
  updateMoneySettings: organizationProcedure("payments:write")
    .input(
      z.object({
        payoutInterval: z.enum(["manual", "daily", "weekly", "monthly"]),
        weeklyPayoutDay: z.enum([
          "monday",
          "tuesday",
          "wednesday",
          "thursday",
          "friday",
        ]),
        monthlyPayoutDay: z.number().int().min(1).max(28),
        minimumPayoutMinor: z.number().int().nonnegative(),
        statementDescriptor: z.string().trim().max(22).optional(),
        payoutStatementDescriptor: z.string().trim().max(22).optional(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(z.object({ status: z.literal("saved") }))
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.updateMoneySettings",
        request: input,
        ctx,
        execute: async () => {
          await updateOrganizationMoneySettings({
            actor: ctx.actor!,
            payoutInterval: input.payoutInterval,
            weeklyPayoutDay: input.weeklyPayoutDay,
            monthlyPayoutDay: input.monthlyPayoutDay,
            minimumPayoutMinor: input.minimumPayoutMinor,
            statementDescriptor: input.statementDescriptor,
            payoutStatementDescriptor: input.payoutStatementDescriptor,
            now: ctx.now,
          });
          return { status: "saved" as const };
        },
      }),
    ),
  createRefundPolicy: organizationProcedure("payments:write")
    .input(
      z.object({
        name: z.string().trim().min(2).max(120),
        mode: z.enum(["refundable", "non-refundable"]),
        refundBeforeMinutes: z.number().int().min(0).max(525_600).optional(),
        terms: z.string().trim().max(10_000),
        makeDefault: z.boolean(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(z.object({ id: z.string().uuid(), status: z.literal("active") }))
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.createRefundPolicy",
        request: input,
        ctx,
        execute: async () => ({
          id: await createOrganizationRefundPolicy({
            actor: ctx.actor!,
            name: input.name,
            mode: input.mode,
            refundBeforeMinutes: input.refundBeforeMinutes,
            terms: input.terms,
            makeDefault: input.makeDefault,
            now: ctx.now,
          }),
          status: "active" as const,
        }),
      }),
    ),
  createManualPayout: organizationProcedure("payments:write")
    .input(
      z.object({
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        id: z.string().uuid(),
        amountMinor: z.number().int().positive(),
        status: z.literal("submitted"),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.createManualPayout",
        request: input,
        ctx,
        execute: async () => ({
          ...(await createManualOrganizationPayout({
            actor: ctx.actor!,
            idempotencyKey: input.idempotencyKey,
            now: ctx.now,
          })),
          status: "submitted" as const,
        }),
      }),
    ),
  trainingWorkspace: organizationProcedure("training:read")
    .output(trainingWorkspaceOutput)
    .query(async ({ ctx }) => {
      try {
        return await loadTrainingWorkspace({
          organizationId: ctx.actor!.organizationId!,
          now: ctx.now,
          demo: Boolean(ctx.actor!.isDemo && !process.env.DATABASE_URL),
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  trainingProgramEvents: organizationProcedure("training:read")
    .input(trainingProgramEventsInputSchema)
    .output(z.array(trainingEventSchema))
    .query(async ({ input, ctx }) => {
      try {
        return await loadTrainingProgramEvents({
          organizationId: ctx.actor!.organizationId!,
          programId: input.programId,
          now: ctx.now,
          demo: Boolean(ctx.actor!.isDemo && !process.env.DATABASE_URL),
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  trainingProgramVersions: organizationProcedure("training:read")
    .input(trainingProgramVersionsInputSchema)
    .output(z.array(trainingVersionHistoryEntrySchema))
    .query(async ({ input, ctx }) => {
      try {
        return await loadTrainingProgramVersions({
          organizationId: ctx.actor!.organizationId!,
          programId: input.programId,
          now: ctx.now,
          demo: Boolean(ctx.actor!.isDemo && !process.env.DATABASE_URL),
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  trainingPracticePlanVersions: organizationProcedure("training:read")
    .input(trainingPracticePlanVersionsInputSchema)
    .output(z.array(trainingVersionHistoryEntrySchema))
    .query(async ({ input, ctx }) => {
      try {
        return await loadTrainingPracticePlanVersions({
          organizationId: ctx.actor!.organizationId!,
          practicePlanId: input.practicePlanId,
          now: ctx.now,
          demo: Boolean(ctx.actor!.isDemo && !process.env.DATABASE_URL),
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  draftTrainingDrill: organizationProcedure("training:write")
    .use(
      rateLimitMiddleware({
        id: "training-drill-draft",
        capacity: 18,
        refillPerMinute: 6,
        scope: "organization",
      }),
    )
    .input(draftTrainingDrillInputSchema)
    .output(trainingDrillOutput)
    .mutation(async ({ input, ctx }) => {
      try {
        return await draftTrainingDrill(input, ctx.now);
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  createTrainingDrill: organizationProcedure("training:write")
    .use(
      rateLimitMiddleware({
        id: "training-drill-create",
        capacity: 30,
        refillPerMinute: 10,
        scope: "organization",
      }),
    )
    .input(createTrainingDrillInputSchema)
    .output(
      z.object({
        id: z.string().uuid(),
        versionId: z.string().uuid(),
        status: z.string(),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.createTrainingDrill",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await createTrainingDrill({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  draftTrainingProgram: organizationProcedure("training:write")
    .use(
      rateLimitMiddleware({
        id: "training-program-draft",
        capacity: 10,
        refillPerMinute: 3,
        scope: "organization",
      }),
    )
    .input(draftTrainingProgramInputSchema)
    .output(trainingProgramDraftSchema)
    .mutation(async ({ input }) => {
      try {
        return await draftTrainingProgram(input);
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  createTrainingProgram: organizationProcedure("training:write")
    .use(
      rateLimitMiddleware({
        id: "training-program-create",
        capacity: 12,
        refillPerMinute: 4,
        scope: "organization",
      }),
    )
    .input(createTrainingProgramInputSchema)
    .output(
      z.object({
        id: z.string().uuid(),
        sessionCount: z.number().int().nonnegative(),
        status: z.literal("draft"),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.createTrainingProgram",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await createTrainingProgram({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  importTrainingTournament: organizationProcedure("training:write")
    .use(
      rateLimitMiddleware({
        id: "training-tournament-import",
        capacity: 12,
        refillPerMinute: 3,
        scope: "organization",
      }),
    )
    .input(importTrainingTournamentInputSchema)
    .output(trainingTournamentImportSchema)
    .mutation(async ({ input }) => {
      try {
        return await importTrainingTournamentDetails(input);
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  createTrainingProgramEvent: organizationProcedure("training:write")
    .use(
      rateLimitMiddleware({
        id: "training-program-event-create",
        capacity: 36,
        refillPerMinute: 12,
        scope: "organization",
      }),
    )
    .input(createTrainingProgramEventInputSchema)
    .output(z.object({ id: z.string().uuid(), programId: z.string().uuid() }))
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.createTrainingProgramEvent",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await createTrainingProgramEvent({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  updateTrainingProgramEvent: organizationProcedure("training:write")
    .use(
      rateLimitMiddleware({
        id: "training-program-event-update",
        capacity: 36,
        refillPerMinute: 12,
        scope: "organization",
      }),
    )
    .input(updateTrainingProgramEventInputSchema)
    .output(z.object({ id: z.string().uuid(), programId: z.string().uuid() }))
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.updateTrainingProgramEvent",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await updateTrainingProgramEvent({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  removeTrainingProgramEvent: organizationProcedure("training:write")
    .use(
      rateLimitMiddleware({
        id: "training-program-event-remove",
        capacity: 24,
        refillPerMinute: 8,
        scope: "organization",
      }),
    )
    .input(removeTrainingProgramEventInputSchema)
    .output(z.object({ id: z.string().uuid(), programId: z.string().uuid() }))
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.removeTrainingProgramEvent",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await removeTrainingProgramEvent({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  archiveTrainingProgram: organizationProcedure("training:write")
    .input(archiveTrainingProgramInputSchema)
    .output(z.object({ id: z.string().uuid(), status: z.literal("archived") }))
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.archiveTrainingProgram",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await archiveTrainingProgram({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  restoreTrainingProgramArchive: organizationProcedure("training:write")
    .input(restoreTrainingProgramArchiveInputSchema)
    .output(
      z.object({
        id: z.string().uuid(),
        status: z.enum(["draft", "active", "completed"]),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.restoreTrainingProgramArchive",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await restoreTrainingProgramArchive({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  restoreTrainingProgramVersion: organizationProcedure("training:write")
    .input(restoreTrainingProgramVersionInputSchema)
    .output(z.object({ id: z.string().uuid(), versionId: z.string().uuid() }))
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.restoreTrainingProgramVersion",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await restoreTrainingProgramVersion({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  createTrainingPracticePlan: organizationProcedure("training:write")
    .use(
      rateLimitMiddleware({
        id: "training-plan-create",
        capacity: 24,
        refillPerMinute: 8,
        scope: "organization",
      }),
    )
    .input(createTrainingPracticePlanInputSchema)
    .output(
      z.object({
        id: z.string().uuid(),
        versionId: z.string().uuid(),
        status: z.literal("draft"),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.createTrainingPracticePlan",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await createTrainingPracticePlan({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  updateTrainingPracticePlan: organizationProcedure("training:write")
    .input(updateTrainingPracticePlanInputSchema)
    .output(
      z.object({
        id: z.string().uuid(),
        versionId: z.string().uuid(),
        status: z.enum(["draft", "review", "published"]),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.updateTrainingPracticePlan",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await updateTrainingPracticePlan({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  archiveTrainingPracticePlan: organizationProcedure("training:write")
    .input(archiveTrainingPracticePlanInputSchema)
    .output(z.object({ id: z.string().uuid(), status: z.literal("archived") }))
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.archiveTrainingPracticePlan",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await archiveTrainingPracticePlan({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  restoreTrainingPracticePlanArchive: organizationProcedure("training:write")
    .input(restoreTrainingPracticePlanArchiveInputSchema)
    .output(
      z.object({
        id: z.string().uuid(),
        status: z.enum(["draft", "review", "published"]),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.restoreTrainingPracticePlanArchive",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await restoreTrainingPracticePlanArchive({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  restoreTrainingPracticePlanVersion: organizationProcedure("training:write")
    .input(restoreTrainingPracticePlanVersionInputSchema)
    .output(z.object({ id: z.string().uuid(), versionId: z.string().uuid() }))
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.restoreTrainingPracticePlanVersion",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await restoreTrainingPracticePlanVersion({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  assignTrainingPracticePlan: organizationProcedure("training:write")
    .input(assignTrainingPracticePlanInputSchema)
    .output(z.object({ id: z.string().uuid(), status: z.literal("assigned") }))
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.assignTrainingPracticePlan",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await assignTrainingPracticePlan({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  recordTrainingOutcome: organizationProcedure("training:write")
    .input(recordTrainingOutcomeInputSchema)
    .output(z.object({ id: z.string().uuid(), status: z.literal("completed") }))
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.recordTrainingOutcome",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await recordTrainingOutcome({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  waiverWorkspace: organizationProcedure("sessions:read")
    .output(waiverWorkspaceSchema)
    .query(({ ctx }) =>
      ctx.actor!.isDemo && !process.env.DATABASE_URL
        ? { documents: [] }
        : loadWaiverWorkspace(ctx.actor!.organizationId!),
    ),
  createWaiver: organizationProcedure("sessions:write")
    .use(
      rateLimitMiddleware({
        id: "operator-waiver-create",
        capacity: 12,
        refillPerMinute: 4,
        scope: "organization",
      }),
    )
    .input(
      z.object({
        waiverDocumentId: z.string().uuid().optional(),
        title: z.string().trim().min(2).max(180),
        markdown: z.string().trim().min(20).max(100_000),
        sourceFilename: z.string().trim().max(255).optional(),
        sourceMimeType: z.string().trim().max(120).optional(),
        requiresSignature: z.boolean(),
        signatureValidityDays: z.number().int().min(1).max(3650),
        requiresParentForMinors: z.boolean(),
        playerAcknowledgementMinimumAge: z
          .number()
          .int()
          .min(13)
          .max(17)
          .optional(),
        keySections: z
          .array(
            z.object({
              id: z.string().trim().min(1).max(80),
              title: z.string().trim().min(1).max(160),
              markdown: z.string().trim().min(1).max(100_000),
              acknowledgementRequired: z.boolean(),
            }),
          )
          .max(20),
        appliesToMembers: z.boolean(),
        appliesToBookings: z.boolean(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(z.object({ id: z.string().uuid(), versionId: z.string().uuid() }))
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.createWaiver",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await createWaiver({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  venueLayoutWorkspace: organizationProcedure("sessions:read")
    .input(z.object({ venueId: z.string().uuid() }))
    .output(venueLayoutWorkspaceOutput)
    .query(async ({ input, ctx }) => {
      try {
        return await loadVenueLayoutWorkspace({
          organizationId: ctx.actor!.organizationId!,
          venueId: input.venueId,
          demo: Boolean(ctx.actor!.isDemo && !process.env.DATABASE_URL),
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  venueLayoutCourtAssignmentPlan: organizationProcedure("sessions:read")
    .input(z.object({ sessionId: z.string().uuid() }))
    .output(venueLayoutCourtAssignmentPlanSchema)
    .query(async ({ input, ctx }) => {
      try {
        return await planVenueLayoutCourtAssignments({
          organizationId: ctx.actor!.organizationId!,
          sessionId: input.sessionId,
          now: ctx.now,
          demo: Boolean(ctx.actor!.isDemo && !process.env.DATABASE_URL),
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  paymentWorkspace: organizationProcedure("payments:read")
    .output(operatorPaymentWorkspaceOutput)
    .query(async ({ ctx }) => {
      try {
        return await loadOperatorPaymentWorkspace({
          actor: ctx.actor!,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  terminalConnectionToken: organizationProcedure("payments:collect")
    .use(
      rateLimitMiddleware({
        id: "operator-terminal-token",
        capacity: 20,
        refillPerMinute: 10,
        scope: "organization",
      }),
    )
    .output(
      z.object({
        secret: z.string().min(1),
        locationId: z.string().min(1),
        merchantDisplayName: z.string().min(1),
      }),
    )
    .mutation(async ({ ctx }) => {
      try {
        return await createOperatorTerminalConnectionToken({
          actor: ctx.actor!,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  startPaymentCollection: organizationProcedure("payments:collect")
    .use(
      rateLimitMiddleware({
        id: "operator-payment-start",
        capacity: 30,
        refillPerMinute: 15,
        scope: "organization",
      }),
    )
    .input(
      z
        .object({
          amountMinor: z.number().int().positive().max(100_000_000),
          payerPersonId: z.string().uuid(),
          referenceType: z.enum(["session", "catalog-item", "custom"]),
          referenceId: z.string().uuid().optional(),
          referenceLabel: z.string().trim().min(2).max(160).optional(),
          tender: z.enum([
            "card-present",
            "organization-credit",
            "wallet-cash",
          ]),
          creditsApplied: z.number().int().positive().max(100_000).optional(),
          idempotencyKey: z.string().uuid(),
        })
        .refine(
          (value) =>
            value.referenceType === "custom" || Boolean(value.referenceId),
          {
            message: "Choose the session or product for this payment.",
            path: ["referenceId"],
          },
        )
        .refine(
          (value) =>
            value.tender !== "organization-credit" ||
            Boolean(value.creditsApplied),
          {
            message: "Choose the number of organization credits to redeem.",
            path: ["creditsApplied"],
          },
        ),
    )
    .output(operatorPaymentStartSchema)
    .mutation(async ({ input, ctx }) => {
      try {
        return await startOperatorPaymentCollection({
          actor: ctx.actor!,
          ...input,
          requestId: ctx.requestId,
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  recordPaymentEvent: organizationProcedure("payments:collect")
    .use(
      rateLimitMiddleware({
        id: "operator-payment-event",
        capacity: 120,
        refillPerMinute: 60,
        scope: "organization",
      }),
    )
    .input(
      z.object({
        collectionId: z.string().uuid(),
        eventType: z.enum([
          "reader.initialized",
          "reader.discovered",
          "reader.connected",
          "reader.input",
          "reader.message",
          "payment.processing",
          "terminal.declined",
          "terminal.error",
          "payment.cancelled",
        ]),
        status: z.enum([
          "created",
          "awaiting-reader",
          "processing",
          "succeeded",
          "declined",
          "failed",
          "cancelled",
        ]),
        processorCode: z.string().trim().max(96).optional(),
        message: z.string().trim().max(1_000).optional(),
        details: z
          .record(
            z.string().max(64),
            z.union([z.string().max(300), z.number(), z.boolean()]),
          )
          .default({}),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorPaymentCollectionSchema)
    .mutation(async ({ input, ctx }) => {
      try {
        return await recordOperatorPaymentEvent({
          actor: ctx.actor!,
          ...input,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  finalizePaymentCollection: organizationProcedure("payments:collect")
    .use(
      rateLimitMiddleware({
        id: "operator-payment-finalize",
        capacity: 30,
        refillPerMinute: 15,
        scope: "organization",
      }),
    )
    .input(z.object({ collectionId: z.string().uuid() }))
    .output(operatorPaymentCollectionSchema)
    .mutation(async ({ input, ctx }) => {
      try {
        return await finalizeOperatorPaymentCollection({
          actor: ctx.actor!,
          collectionId: input.collectionId,
          requestId: ctx.requestId,
          ipAddress: ctx.ipAddress,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  setEarningsGoal: organizationProcedure("payments:write")
    .input(
      z.object({
        targetMinor: z.number().int().positive().max(1_000_000_000),
        period: z.enum(["week", "month", "quarter", "year"]),
      }),
    )
    .output(operatorPaymentWorkspaceOutput)
    .mutation(async ({ input, ctx }) => {
      try {
        return await setOperatorEarningsGoal({
          actor: ctx.actor!,
          ...input,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  memberProfile: organizationProcedure("members:read")
    .input(z.object({ personId: z.string().uuid() }))
    .output(operatorMemberProfileOutput)
    .query(async ({ input, ctx }) =>
      redactMoney(
        "memberProfile",
        ctx.actor!.isDemo && !process.env.DATABASE_URL
          ? await loadDemoOperatorMemberProfile(
              ctx.actor!.organizationId!,
              input.personId,
              ctx.actor!,
            )
          : await loadOperatorMemberProfile({
              actor: ctx.actor!,
              organizationId: ctx.actor!.organizationId!,
              personId: input.personId,
              now: ctx.now,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
            }),
        ctx.actor!,
      ),
    ),
  memberHealthProfile: organizationProcedure("members:read")
    .input(z.object({ personId: z.string().uuid() }))
    .output(healthProfileOutput)
    .query(async ({ input, ctx }) => {
      try {
        return await loadOperatorMemberHealthProfile({
          actor: ctx.actor!,
          organizationId: ctx.actor!.organizationId!,
          personId: input.personId,
          now: ctx.now,
          requestId: ctx.requestId,
          ipAddress: ctx.ipAddress,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  sessionArrivalBoard: organizationProcedure("sessions:read")
    .input(z.object({ sessionId: z.string().uuid() }))
    .output(sessionArrivalBoardSchema)
    .query(({ input, ctx }) =>
      loadSessionArrivalBoard({
        organizationId: ctx.actor!.organizationId!,
        sessionId: input.sessionId,
        now: ctx.now,
      }),
    ),
  registerCoachLiveActivity: organizationProcedure("sessions:read")
    .use(
      rateLimitMiddleware({
        id: "coach-live-activity-register",
        capacity: 30,
        refillPerMinute: 20,
        scope: "organization",
      }),
    )
    .input(
      z.object({
        sessionId: z.string().uuid(),
        activityId: z.string().trim().min(1).max(128),
        pushToken: z
          .string()
          .trim()
          .min(32)
          .max(512)
          .regex(/^[a-fA-F0-9]+$/, "Invalid APNs Live Activity token."),
        environment: z.enum(["sandbox", "production"]),
      }),
    )
    .output(
      z.object({
        registered: z.literal(true),
        deliveryConfigured: z.boolean(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await loadSessionArrivalBoard({
        organizationId: ctx.actor!.organizationId!,
        sessionId: input.sessionId,
        now: ctx.now,
      });
      return registerLiveActivitySubscription({
        personId: ctx.actor!.personId,
        kind: "coach",
        subjectId: input.sessionId,
        activityId: input.activityId,
        pushToken: input.pushToken,
        environment: input.environment,
        app: "pro",
        now: ctx.now,
      });
    }),
  publishCoachSessionArrival: organizationProcedure("sessions:write")
    .use(
      rateLimitMiddleware({
        id: "coach-session-arrival",
        capacity: 40,
        refillPerMinute: 12,
        scope: "organization",
      }),
    )
    .input(
      z.object({
        sessionId: z.string().uuid(),
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
        accuracyMeters: z.number().nonnegative().max(10_000).optional(),
        consentedAt: z.iso.datetime(),
      }),
    )
    .output(sessionArrivalSignalSchema)
    .mutation(async ({ input, ctx }) => {
      const signal = await publishCoachArrivalSignal({
        actor: ctx.actor!,
        ...input,
        consentedAt: new Date(input.consentedAt),
        now: ctx.now,
      });
      const board = await loadSessionArrivalBoard({
        organizationId: ctx.actor!.organizationId!,
        sessionId: input.sessionId,
        now: ctx.now,
      });
      await publishCoachArrivalLiveActivity({
        organizationId: ctx.actor!.organizationId,
        sessionId: signal.sessionId,
        title: signal.title,
        venueName: signal.venueName,
        startsAt: signal.startsAt,
        signals: board.signals,
        expectedPlayers: board.expectedPlayers,
        now: ctx.now,
      });
      const visibleSignal = board.signals.find(
        (candidate) => candidate.personId === ctx.actor!.personId,
      );
      if (!visibleSignal) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "The coach arrival was saved but could not be displayed.",
        });
      }
      return visibleSignal;
    }),
  stopCoachSessionArrival: organizationProcedure("sessions:write")
    .input(z.object({ sessionId: z.string().uuid() }))
    .output(z.object({ stopped: z.boolean() }))
    .mutation(async ({ input, ctx }) => {
      const stopped = await stopArrivalSharing({
        actor: ctx.actor!,
        sessionId: input.sessionId,
      });
      if (stopped.stopped) {
        await publishLiveActivity({
          kind: "coach",
          subjectId: input.sessionId,
          contentState: {
            title: "Session arrival reminder ended",
            subtitle: "Duna Pro",
            status: "Ended",
            phase: "final",
          },
          now: ctx.now,
          end: true,
        });
      }
      return { stopped: stopped.stopped };
    }),
  sessionDetail: organizationProcedure("sessions:read")
    .input(z.object({ sessionId: z.string().uuid() }))
    .output(operatorSessionDetailOutput)
    .query(async ({ input, ctx }) =>
      redactMoney(
        "sessionDetail",
        ctx.actor!.isDemo && !process.env.DATABASE_URL
          ? await loadDemoOperatorSessionDetail(
              ctx.actor!.organizationId!,
              input.sessionId,
              ctx.now,
            )
          : await loadOperatorSessionDetail(
              ctx.actor!.organizationId!,
              input.sessionId,
              ctx.now,
            ),
        ctx.actor!,
      ),
    ),
  activityDetail: organizationProcedure("sessions:read")
    .input(
      z.object({
        activityType: z.enum(["court-booking", "pickup"]),
        activityId: z.string().uuid(),
      }),
    )
    .output(operatorActivityDetailSchema)
    .query(async ({ input, ctx }) => {
      try {
        return redactMoney(
          "activityDetail",
          await loadOperatorActivityDetail({
            actor: ctx.actor!,
            activityType: input.activityType,
            activityId: input.activityId,
          }),
          ctx.actor!,
        );
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  divisionDetail: organizationProcedure("sessions:read")
    .input(z.object({ divisionId: z.string().uuid() }))
    .output(operatorDivisionDetailOutput)
    .query(async ({ input, ctx }) =>
      redactMoney(
        "divisionDetail",
        await loadOperatorDivisionDetail({
          organizationId: ctx.actor!.organizationId!,
          divisionId: input.divisionId,
        }),
        ctx.actor!,
      ),
    ),
  tournamentCompetition: organizationProcedure("sessions:read")
    .input(z.object({ sessionId: z.string().uuid() }))
    .output(tournamentCompetitionSnapshotOutput)
    .query(({ input }) =>
      loadTournamentCompetitionSnapshot({
        sessionId: input.sessionId,
        visibility: "operator",
      }),
    ),
  searchEventPlayers: organizationProcedure("sessions:read")
    .use(
      rateLimitMiddleware({
        id: "operator-event-player-search",
        capacity: 60,
        refillPerMinute: 30,
      }),
    )
    .input(
      z.object({
        sessionId: z.string().uuid(),
        query: z.string().trim().min(2).max(80),
      }),
    )
    .output(
      z
        .array(
          z.object({
            id: z.string().uuid(),
            displayName: z.string(),
            handle: z.string(),
            avatarUrl: z.string().url().optional(),
            rating: z.number().min(1).max(8).optional(),
            connection: z.enum(["organization", "duna"]),
          }),
        )
        .readonly(),
    )
    .query(({ input, ctx }) =>
      searchEventPlayers({
        actor: ctx.actor!,
        sessionId: input.sessionId,
        query: input.query,
      }),
    ),
  addEventPlayerEntry: organizationProcedure("sessions:write")
    .input(
      z.object({
        sessionId: z.string().uuid(),
        divisionId: z.string().uuid(),
        identity: z.discriminatedUnion("kind", [
          z.object({
            kind: z.literal("duna"),
            personId: z.string().uuid(),
          }),
          z.object({
            kind: z.literal("guest"),
            givenName: z.string().trim().min(1).max(80),
            familyName: z.string().trim().min(1).max(80),
            email: z.string().trim().email().optional(),
            phoneE164: z
              .string()
              .trim()
              .regex(/^\+[1-9]\d{7,14}$/)
              .optional(),
          }),
        ]),
        paymentTreatment: z.enum(["complimentary", "to-be-paid"]),
        reason: z.string().trim().min(3).max(500),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      operatorMutationResultSchema.extend({
        personId: z.string().uuid(),
        displayName: z.string(),
        paymentTreatment: z.enum(["complimentary", "to-be-paid"]),
        identityStatus: z.enum(["connected", "guest-invited"]),
        invitationUrl: z.url().optional(),
        deliveryStatus: z.enum(["not-configured", "sent", "failed"]).optional(),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.addEventPlayerEntry",
        request: input,
        ctx,
        execute: () =>
          addEventPlayerEntry({
            actor: ctx.actor!,
            sessionId: input.sessionId,
            divisionId: input.divisionId,
            identity: input.identity,
            paymentTreatment: input.paymentTreatment,
            reason: input.reason,
            requestId: ctx.requestId,
            ipAddress: ctx.ipAddress,
            now: ctx.now,
          }),
      }),
    ),
  addManualDivisionEntry: organizationProcedure("sessions:write")
    .input(
      z
        .object({
          divisionId: z.string().uuid(),
          playerIds: z.array(z.string().uuid()).min(1).max(6),
          payment: z.enum(["complimentary", "cash"]),
          cashAmountMinor: z.number().int().positive().optional(),
          cashReference: z.string().trim().max(160).optional(),
          reason: z.string().trim().min(3).max(500),
          confirmed: z.literal(true),
          idempotencyKey: z.string().uuid(),
        })
        .superRefine((value, ctx) => {
          if (value.payment === "cash" && !value.cashAmountMinor) {
            ctx.addIssue({
              code: "custom",
              path: ["cashAmountMinor"],
              message: "Record the verified cash amount.",
            });
          }
        }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.addManualDivisionEntry",
        request: input,
        ctx,
        execute: () =>
          addManualDivisionEntry({
            actor: ctx.actor!,
            divisionId: input.divisionId,
            playerIds: input.playerIds,
            payment: input.payment,
            cashAmountMinor: input.cashAmountMinor,
            cashReference: input.cashReference,
            reason: input.reason,
            requestId: ctx.requestId,
            ipAddress: ctx.ipAddress,
            now: ctx.now,
          }),
      }),
    ),
  closeEventRegistration: organizationProcedure("sessions:write")
    .input(
      z.object({
        sessionId: z.string().uuid(),
        reason: z.string().trim().min(3).max(500),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.closeEventRegistration",
        request: input,
        ctx,
        execute: () =>
          closeEventRegistration({
            actor: ctx.actor!,
            sessionId: input.sessionId,
            reason: input.reason,
            requestId: ctx.requestId,
            ipAddress: ctx.ipAddress,
            now: ctx.now,
          }),
      }),
    ),
  finalizeDivisionSeeding: organizationProcedure("sessions:write")
    .input(
      z.object({
        divisionId: z.string().uuid(),
        reason: z.string().trim().min(3).max(500),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.finalizeDivisionSeeding",
        request: input,
        ctx,
        execute: () =>
          finalizeDivisionSeeding({
            actor: ctx.actor!,
            divisionId: input.divisionId,
            reason: input.reason,
            requestId: ctx.requestId,
            ipAddress: ctx.ipAddress,
            now: ctx.now,
          }),
      }),
    ),
  finalizeDivisionDraw: organizationProcedure("sessions:write")
    .input(
      z.object({
        divisionId: z.string().uuid(),
        reason: z.string().trim().min(3).max(500),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.finalizeDivisionDraw",
        request: input,
        ctx,
        execute: () =>
          finalizeDivisionDraw({
            actor: ctx.actor!,
            divisionId: input.divisionId,
            reason: input.reason,
            requestId: ctx.requestId,
            ipAddress: ctx.ipAddress,
            now: ctx.now,
          }),
      }),
    ),
  swapDivisionPoolTeams: organizationProcedure("sessions:write")
    .input(
      z.object({
        divisionId: z.string().uuid(),
        teamAId: z.string().uuid(),
        teamBId: z.string().uuid(),
        reason: z.string().trim().min(3).max(500),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.swapDivisionPoolTeams",
        request: input,
        ctx,
        execute: () =>
          swapDivisionPoolTeams({
            actor: ctx.actor!,
            divisionId: input.divisionId,
            teamAId: input.teamAId,
            teamBId: input.teamBId,
            reason: input.reason,
            requestId: ctx.requestId,
            ipAddress: ctx.ipAddress,
            now: ctx.now,
          }),
      }),
    ),
  publishTournamentLive: organizationProcedure("sessions:write")
    .input(
      z.object({
        sessionId: z.string().uuid(),
        participantMessage: z.string().trim().min(10).max(500),
        reason: z.string().trim().min(3).max(500),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.publishTournamentLive",
        request: input,
        ctx,
        execute: () =>
          publishTournamentLive({
            actor: ctx.actor!,
            sessionId: input.sessionId,
            participantMessage: input.participantMessage,
            reason: input.reason,
            requestId: ctx.requestId,
            ipAddress: ctx.ipAddress,
            now: ctx.now,
          }),
      }),
    ),
  launchDivisionTournament: organizationProcedure("sessions:write")
    .input(
      z.object({
        divisionId: z.string().uuid(),
        reason: z.string().trim().min(3).max(500),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.launchDivisionTournament",
        request: input,
        ctx,
        execute: () =>
          launchDivisionTournament({
            actor: ctx.actor!,
            divisionId: input.divisionId,
            reason: input.reason,
            requestId: ctx.requestId,
            ipAddress: ctx.ipAddress,
            now: ctx.now,
          }),
      }),
    ),
  updateEventSession: organizationProcedure("sessions:write")
    .input(
      z.object({
        sessionId: z.string().uuid(),
        title: z.string().trim().min(2).max(180),
        localStartsAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/),
        localEndsAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/),
        timezone: z.string().trim().min(3).max(64),
        capacity: z.number().int().positive().max(10_000),
        localRegistrationClosesAt: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
          .optional(),
        reason: z.string().trim().min(3).max(500),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.updateEventSession",
        request: input,
        ctx,
        execute: () =>
          updateEventSession({
            actor: ctx.actor!,
            sessionId: input.sessionId,
            title: input.title,
            startsAt: venueWallTimeToUtc(input.localStartsAt, input.timezone),
            endsAt: venueWallTimeToUtc(input.localEndsAt, input.timezone),
            timezone: input.timezone,
            capacity: input.capacity,
            registrationClosesAt: input.localRegistrationClosesAt
              ? venueWallTimeToUtc(
                  input.localRegistrationClosesAt,
                  input.timezone,
                )
              : undefined,
            reason: input.reason,
            requestId: ctx.requestId,
            ipAddress: ctx.ipAddress,
            now: ctx.now,
          }),
      }),
    ),
  createSessionNote: organizationProcedure("sessions:write")
    .input(
      z
        .object({
          sessionId: z.string().uuid(),
          subject: z.string().trim().max(160).optional(),
          visibility: z.enum(["private", "player"]),
          source: z.enum(["typed", "livekit-voice"]),
          transcript: z.string().trim().max(25_000).optional(),
          summary: z.string().trim().max(5_000).optional(),
          recipientPersonIds: z.array(z.string().uuid()).max(100).default([]),
          idempotencyKey: z.string().uuid(),
        })
        .refine((value) => Boolean(value.transcript || value.summary), {
          message: "Add a session note or record a voice note.",
        }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.createSessionNote",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await createSessionNote({
              actor: ctx.actor!,
              sessionId: input.sessionId,
              subject: input.subject,
              visibility: input.visibility,
              source: input.source,
              transcript: input.transcript,
              summary: input.summary,
              recipientPersonIds: input.recipientPersonIds,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  publishSessionNote: organizationProcedure("sessions:write")
    .input(
      z.object({
        noteId: z.string().uuid(),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.publishSessionNote",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await publishSessionNote({
              actor: ctx.actor!,
              noteId: input.noteId,
              confirmed: input.confirmed,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  // SCHED-API: "sessions:read" plus the narrow rule (an assigned coach on
  // their own session); everyone else still needs "sessions:write".
  recordSessionAttendance: organizationProcedure("sessions:read")
    .input(
      z.object({
        registrationId: z.string().uuid(),
        status: z.enum(["scheduled", "attended", "no-show", "cancelled"]),
        note: z.string().trim().max(500).optional(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.recordSessionAttendance",
        request: input,
        ctx,
        execute: async () => {
          await assertMayRecordSessionAttendance({
            actor: ctx.actor!,
            organizationId: ctx.organizationId,
            registrationId: input.registrationId,
          });
          try {
            return await recordSessionAttendance({
              actor: ctx.actor!,
              registrationId: input.registrationId,
              status: input.status,
              note: input.note,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  recordActivityAttendance: organizationProcedure("sessions:write")
    .input(
      z.object({
        activityType: z.enum(["court-booking", "pickup"]),
        activityId: z.string().uuid(),
        participantId: z.string().uuid(),
        status: z.enum(["scheduled", "attended", "no-show", "cancelled"]),
        note: z.string().trim().max(500).optional(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.recordActivityAttendance",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await recordActivityAttendance({
              actor: ctx.actor!,
              activityType: input.activityType,
              activityId: input.activityId,
              participantId: input.participantId,
              status: input.status,
              source: "manual",
              note: input.note,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  scanDunaMember: organizationProcedure("sessions:write")
    .use(
      rateLimitMiddleware({
        id: "member-credential-scan",
        capacity: 600,
        refillPerMinute: 600,
        scope: "organization",
      }),
    )
    .input(
      z
        .object({
          credential: z.string().trim().min(6).max(160),
          selectedActivityType: z
            .enum(["session", "court-booking", "pickup"])
            .optional(),
          selectedActivityId: z.string().uuid().optional(),
          deviceId: z.string().min(3).max(128),
          scannedAt: z.iso.datetime(),
          offline: z.boolean(),
          idempotencyKey: z.string().uuid(),
        })
        .refine(
          (value) =>
            Boolean(value.selectedActivityType) ===
            Boolean(value.selectedActivityId),
          {
            message: "Choose both an activity type and activity.",
            path: ["selectedActivityId"],
          },
        ),
    )
    .output(memberCheckInResultSchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.scanDunaMember",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await scanDunaMember({
              actor: ctx.actor!,
              credential: input.credential,
              selectedActivityType: input.selectedActivityType,
              selectedActivityId: input.selectedActivityId,
              deviceId: input.deviceId,
              scannedAt: new Date(input.scannedAt),
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  scanPlayerRegistration: organizationProcedure("sessions:write")
    .use(
      rateLimitMiddleware({
        id: "player-registration-scan",
        capacity: 600,
        refillPerMinute: 600,
        scope: "organization",
      }),
    )
    .input(
      z.object({
        registrationId: z.string().uuid(),
        deviceId: z.string().min(3).max(128),
        scannedAt: z.iso.datetime(),
        offline: z.boolean(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(playerRegistrationScanResultSchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.scanPlayerRegistration",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await scanPlayerRegistration({
              actor: ctx.actor!,
              registrationId: input.registrationId,
              deviceId: input.deviceId,
              scannedAt: new Date(input.scannedAt),
              offline: input.offline,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  updateMemberProfile: organizationProcedure("members:write")
    .input(
      z.object({
        personId: z.string().uuid(),
        displayName: z.string().trim().min(2).max(120),
        email: z.email().optional(),
        phoneE164: z
          .string()
          .regex(/^\+[1-9]\d{7,14}$/)
          .optional(),
        homeMarket: z.string().trim().max(160).optional(),
        experienceSummary: z.string().trim().max(2_000).optional(),
        reason: z.string().trim().min(3).max(500),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.updateMemberProfile",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await updateOperatorMemberProfile({
              actor: ctx.actor!,
              personId: input.personId,
              displayName: input.displayName,
              email: input.email,
              phoneE164: input.phoneE164,
              homeMarket: input.homeMarket,
              experienceSummary: input.experienceSummary,
              reason: input.reason,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  startPlanCheckout: organizationProcedure("payments:write")
    .use(
      rateLimitMiddleware({
        id: "organization-plan-checkout",
        capacity: 8,
        refillPerMinute: 4,
      }),
    )
    .input(
      z.object({
        plan: z.enum(["small-club", "club"]),
        interval: z.enum(["month", "year"]),
        uploadPackQuantity: z.number().int().min(0).max(100).default(0),
        livePackQuantity: z.number().int().min(0).max(100).default(0),
        payAsYouGo: z.boolean().default(false),
        successUrl: z.url(),
        cancelUrl: z.url(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(z.object({ id: z.string(), url: z.string().nullable() }))
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.startPlanCheckout",
        request: input,
        ctx,
        execute: async () => {
          if (!isStripeConfigured()) {
            throw new TRPCError({
              code: "INTERNAL_SERVER_ERROR",
              message: "Organization plan checkout is not configured.",
            });
          }
          return startOrganizationPlanCheckout({
            ...input,
            actor: ctx.actor!,
            requestId: ctx.requestId,
            ipAddress: ctx.ipAddress,
            now: ctx.now,
          });
        },
      }),
    ),
  openPlanBillingPortal: organizationProcedure("payments:write")
    .use(
      rateLimitMiddleware({
        id: "organization-billing-portal",
        capacity: 10,
        refillPerMinute: 5,
      }),
    )
    .input(z.object({ returnUrl: z.url() }))
    .output(z.object({ url: z.url() }))
    .mutation(async ({ input, ctx }) => {
      try {
        return await openOrganizationBillingPortal({
          actor: ctx.actor!,
          returnUrl: input.returnUrl,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  eventDraft: organizationProcedure("sessions:read")
    .input(z.object({ sessionId: z.string().uuid() }))
    .output(eventDraftEditorOutput)
    .query(async ({ input, ctx }) => {
      try {
        return await loadEventDraft(
          ctx.actor!.organizationId!,
          input.sessionId,
        );
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  createCatalogItem: organizationProcedure("payments:write")
    .input(
      z.object({
        type: z.enum(["event", "service", "good", "plan"]),
        subtype: z.string().trim().min(2).max(64),
        title: z.string().trim().min(2).max(140),
        shortSummary: z.string().trim().max(240).optional(),
        description: z.string().trim().max(20_000).optional(),
        visibility: z.enum(["public", "members", "private"]).default("public"),
        taxable: z.boolean().default(false),
        stripeTaxCode: z.string().trim().max(48).optional(),
        allowCard: z.boolean().default(true),
        allowCash: z.boolean().default(false),
        allowCredits: z.boolean().default(false),
        membershipRequired: z.boolean().default(false),
        priceMinor: z.number().int().min(0).max(100_000_000).optional(),
        memberPriceMinor: z.number().int().min(0).max(100_000_000).optional(),
        nonMemberPriceMinor: z
          .number()
          .int()
          .min(0)
          .max(100_000_000)
          .optional(),
        annualPriceMinor: z.number().int().min(0).max(100_000_000).optional(),
        annualMemberPriceMinor: z
          .number()
          .int()
          .min(0)
          .max(100_000_000)
          .optional(),
        annualNonMemberPriceMinor: z
          .number()
          .int()
          .min(0)
          .max(100_000_000)
          .optional(),
        creditCost: z.number().int().positive().max(100_000).optional(),
        recurringInterval: z.enum(["week", "month", "year"]).optional(),
        recurringIntervalCount: z.number().int().min(1).max(52).optional(),
        options: z
          .array(
            z.object({
              name: z.string().trim().min(1).max(48),
              values: z.array(z.string().trim().min(1).max(96)).min(1).max(100),
            }),
          )
          .max(12)
          .default([]),
        variantPrices: z.array(variantPriceInputSchema).max(500).optional(),
        media: z
          .array(
            z.object({
              kind: z.enum(["image", "video"]),
              url: z.url().max(2_000),
              posterUrl: z.url().max(2_000).optional(),
              alt: z.string().trim().max(240).optional(),
              variantIndex: z.number().int().min(0).max(499).optional(),
            }),
          )
          .max(24)
          .default([]),
        initialInventory: z
          .object({
            variantIndex: z.number().int().min(0).max(499),
            inventoryLocationId: z.string().uuid().optional(),
            locationName: z.string().trim().min(2).max(120).optional(),
            purpose: z.enum(["sale", "rental", "coach-use", "operations"]),
            trackingMode: z.enum(["quantity", "serialized"]),
            quantity: z.number().int().positive().max(1_000_000),
            unitCostMinor: z.number().int().min(0).max(100_000_000).optional(),
            totalCostMinor: z
              .number()
              .int()
              .min(0)
              .max(100_000_000_000)
              .optional(),
            acquiredAt: z.iso.date().optional(),
            vendorName: z.string().trim().max(160).optional(),
            receiptUrl: z.url().max(2_000).optional(),
          })
          .optional(),
        configuration: z.record(z.string(), z.unknown()).default({}),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.createCatalogItem",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await createCatalogItem({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  replaceCatalogItem: organizationProcedure("payments:write")
    .input(
      z.object({
        catalogItemId: z.string().uuid(),
        type: z.enum(["event", "service", "good", "plan"]),
        subtype: z.string().trim().min(2).max(64),
        title: z.string().trim().min(2).max(140),
        shortSummary: z.string().trim().max(240).optional(),
        description: z.string().trim().max(20_000).optional(),
        visibility: z.enum(["public", "members", "private"]),
        taxable: z.boolean(),
        stripeTaxCode: z.string().trim().max(48).optional(),
        allowCard: z.boolean(),
        allowCash: z.boolean(),
        allowCredits: z.boolean(),
        membershipRequired: z.boolean(),
        priceMinor: z.number().int().min(0).max(100_000_000).optional(),
        memberPriceMinor: z.number().int().min(0).max(100_000_000).optional(),
        nonMemberPriceMinor: z
          .number()
          .int()
          .min(0)
          .max(100_000_000)
          .optional(),
        annualPriceMinor: z.number().int().min(0).max(100_000_000).optional(),
        annualMemberPriceMinor: z
          .number()
          .int()
          .min(0)
          .max(100_000_000)
          .optional(),
        annualNonMemberPriceMinor: z
          .number()
          .int()
          .min(0)
          .max(100_000_000)
          .optional(),
        creditCost: z.number().int().positive().max(100_000).optional(),
        recurringInterval: z.enum(["week", "month", "year"]).optional(),
        recurringIntervalCount: z.number().int().min(1).max(52).optional(),
        options: z
          .array(
            z.object({
              name: z.string().trim().min(1).max(48),
              values: z.array(z.string().trim().min(1).max(96)).min(1).max(100),
            }),
          )
          .max(12)
          .default([]),
        variantPrices: z.array(variantPriceInputSchema).max(500).optional(),
        media: z
          .array(
            z.object({
              kind: z.enum(["image", "video"]),
              url: z.url().max(2_000),
              posterUrl: z.url().max(2_000).optional(),
              alt: z.string().trim().max(240).optional(),
              variantIndex: z.number().int().min(0).max(499).optional(),
            }),
          )
          .max(24)
          .default([]),
        configuration: z.record(z.string(), z.unknown()).default({}),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.replaceCatalogItem",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await replaceCatalogItem({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  catalogItemVersions: organizationProcedure("payments:write")
    .input(z.object({ catalogItemId: z.string().uuid() }))
    .output(z.array(catalogItemVersionSummarySchema).readonly())
    .query(({ input, ctx }) =>
      loadCatalogItemVersions({
        actor: ctx.actor!,
        catalogItemId: input.catalogItemId,
      }),
    ),
  revertCatalogItemVersion: organizationProcedure("payments:write")
    .input(
      z.object({
        catalogItemId: z.string().uuid(),
        versionId: z.string().uuid(),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.revertCatalogItemVersion",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await revertCatalogItemVersion({
              actor: ctx.actor!,
              catalogItemId: input.catalogItemId,
              versionId: input.versionId,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  createInventoryStock: organizationProcedure("payments:write")
    .input(
      z.object({
        catalogVariantId: z.string().uuid(),
        inventoryLocationId: z.string().uuid().optional(),
        locationName: z.string().trim().min(2).max(120).optional(),
        venueId: z.string().uuid().optional(),
        purpose: z.enum(["sale", "rental", "coach-use", "operations"]),
        trackingMode: z.enum(["quantity", "serialized"]),
        quantity: z.number().int().positive().max(1_000_000),
        reorderPoint: z.number().int().min(0).max(1_000_000).default(0),
        serialNumber: z.string().trim().max(128).optional(),
        assetTag: z.string().trim().max(128).optional(),
        condition: z.string().trim().min(2).max(48).default("new"),
        unitCostMinor: z.number().int().min(0).max(100_000_000).optional(),
        totalCostMinor: z.number().int().min(0).max(100_000_000_000).optional(),
        acquiredAt: z.iso.date().optional(),
        vendorName: z.string().trim().max(160).optional(),
        vendorReference: z.string().trim().max(160).optional(),
        receiptUrl: z.url().optional(),
        placedInServiceAt: z.iso.date().optional(),
        depreciationMethod: z
          .enum([
            "straight-line",
            "declining-balance",
            "section-179",
            "bonus",
            "none",
          ])
          .optional(),
        usefulLifeMonths: z.number().int().positive().max(600).optional(),
        salvageValueMinor: z.number().int().min(0).max(100_000_000).optional(),
        taxAssetClass: z.string().trim().max(96).optional(),
        notes: z.string().trim().max(2_000).optional(),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.createInventoryStock",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await createInventoryStock({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  enableInventoryGoodSales: organizationProcedure("payments:write")
    .input(
      z.object({
        catalogItemId: z.string().uuid(),
        priceMinor: z.number().int().positive().max(100_000_000),
        allowCard: z.boolean(),
        allowCash: z.boolean(),
        taxable: z.boolean(),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.enableInventoryGoodSales",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await enableInventoryGoodSales({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  updateCatalogItem: organizationProcedure("payments:write")
    .input(
      z.object({
        catalogItemId: z.string().uuid(),
        title: z.string().trim().min(2).max(140),
        shortSummary: z.string().trim().max(240).optional(),
        description: z.string().trim().max(20_000).optional(),
        visibility: z.enum(["public", "members", "private"]),
        membershipRequired: z.boolean().optional(),
        configuration: z.record(z.string(), z.unknown()).default({}),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.updateCatalogItem",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await updateCatalogItem({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  setCatalogItemStatus: organizationProcedure("payments:write")
    .input(
      z.object({
        catalogItemId: z.string().uuid(),
        status: z.enum(["draft", "active", "archived"]),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.setCatalogItemStatus",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await setCatalogItemStatus({
              actor: ctx.actor!,
              catalogItemId: input.catalogItemId,
              status: input.status,
              confirmed: input.confirmed,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  updateCommerceSettings: organizationProcedure("payments:write")
    .input(
      z.object({
        legalName: z.string().trim().max(180).optional(),
        addressLine1: z.string().trim().min(2).max(160),
        addressLine2: z.string().trim().max(160).optional(),
        locality: z.string().trim().min(2).max(100),
        administrativeArea: z.string().trim().min(1).max(100),
        postalCode: z.string().trim().min(2).max(24),
        countryCode: z.string().trim().length(2),
        googlePlaceId: z.string().trim().max(256).optional(),
        latitude: z.number().min(-90).max(90).optional(),
        longitude: z.number().min(-180).max(180).optional(),
        stripeTaxEnabled: z.boolean(),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.updateCommerceSettings",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await updateOrganizationCommerceSettings({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  updateOrganizationProfile: organizationProcedure("members:write")
    .input(
      z.object({
        name: z.string().trim().min(2).max(120),
        timezone: z.string().trim().min(3).max(64),
        volleyballTypes: z
          .array(z.enum(["beach", "indoor"]))
          .min(1)
          .max(2)
          .refine((types) => new Set(types).size === types.length),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.updateOrganizationProfile",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await updateOrganizationProfileSettings({
              actor: ctx.actor!,
              name: input.name,
              timezone: input.timezone,
              volleyballTypes: input.volleyballTypes,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  updateTheme: organizationProcedure("sessions:write")
    .input(
      z.object({
        brandDisplayName: z.string().trim().max(120).optional(),
        membershipProgramName: z.string().trim().max(120).optional(),
        logoUrl: z.url().optional(),
        markUrl: z.url().optional(),
        logoLightUrl: z.url().optional(),
        logoDarkUrl: z.url().optional(),
        heroMediaType: z.enum(["image", "video"]).optional(),
        heroMediaUrl: z.url().optional(),
        heroPosterUrl: z.url().optional(),
        tagline: z.string().trim().max(180).optional(),
        profileSummary: z.string().trim().max(2_000).optional(),
        brandVoice: z.string().trim().max(4_000).optional(),
        palette: z.object({
          primary: z.string().regex(/^#[0-9a-f]{6}$/i),
          accent: z.string().regex(/^#[0-9a-f]{6}$/i),
          sand: z.string().regex(/^#[0-9a-f]{6}$/i),
          ink: z.string().regex(/^#[0-9a-f]{6}$/i),
          canvas: z.string().regex(/^#[0-9a-f]{6}$/i),
          success: z.string().regex(/^#[0-9a-f]{6}$/i),
          clubHue: z.number().min(0).max(360).optional(),
          clubChroma: z.number().min(0.04).max(0.15).optional(),
        }),
        typography: z.object({
          heading: z.literal("Satoshi"),
          body: z.literal("Satoshi"),
        }),
        fontLicenseConfirmed: z.boolean(),
        safeFallbackFont: z.string().trim().min(2).max(240),
        cardStyle: z.enum(["soft", "crisp", "borderless"]),
        profileLayout: z.enum(["editorial", "immersive", "compact"]),
        publish: z.boolean(),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.updateTheme",
        request: input,
        ctx,
        execute: async () => {
          // BRAND-2: a club's brand is its owner's (or an admin's) to change.
          assertBrandEditor(ctx.actor!);
          try {
            return await updateOrganizationTheme({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  addBrandKnowledgeSource: organizationProcedure("sessions:write")
    .input(
      z.object({
        scope: z.enum(["brand", "organization", "venue", "service", "product"]),
        kind: z.enum(["note", "link", "document"]),
        title: z.string().trim().min(2).max(160),
        sourceUrl: z.url().optional(),
        storageUrl: z.url().optional(),
        mimeType: z.string().trim().max(120).optional(),
        originalFilename: z.string().trim().max(500).optional(),
        contentText: z.string().trim().min(20).max(100_000),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.addBrandKnowledgeSource",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await addOrganizationBrandKnowledgeSource({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  archiveBrandKnowledgeSource: organizationProcedure("sessions:write")
    .input(
      z.object({
        sourceId: z.string().uuid(),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.archiveBrandKnowledgeSource",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await archiveOrganizationBrandKnowledgeSource({
              actor: ctx.actor!,
              sourceId: input.sourceId,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  issueOrganizationCredits: organizationProcedure("payments:write")
    .input(
      z.object({
        personId: z.string().uuid(),
        credits: z.number().int().positive().max(1_000_000),
        expiresAt: z.iso.datetime().optional(),
        reason: z.string().trim().min(5).max(1_000),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.issueOrganizationCredits",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await issueOrganizationCredits({
              actor: ctx.actor!,
              personId: input.personId,
              credits: input.credits,
              expiresAt: input.expiresAt
                ? new Date(input.expiresAt)
                : undefined,
              reason: input.reason,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  proposeCalendarChange: organizationProcedure("sessions:write")
    .input(
      z.object({
        sessionId: z.string().uuid(),
        startsAt: z.iso.datetime(),
        endsAt: z.iso.datetime(),
        courtId: z.string().uuid().optional(),
        coachPersonId: z.string().uuid().optional(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.proposeCalendarChange",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await proposeCalendarChange({
              actor: ctx.actor!,
              sessionId: input.sessionId,
              startsAt: new Date(input.startsAt),
              endsAt: new Date(input.endsAt),
              courtId: input.courtId,
              coachPersonId: input.coachPersonId,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  confirmCalendarChange: organizationProcedure("sessions:write")
    .input(
      z.object({
        proposalId: z.string().uuid(),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.confirmCalendarChange",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await confirmCalendarChange({
              actor: ctx.actor!,
              proposalId: input.proposalId,
              confirmed: input.confirmed,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  addCalendarParticipant: organizationProcedure("sessions:write")
    .input(
      z.object({
        sessionId: z.string().uuid(),
        personId: z.string().uuid(),
        reason: z.string().trim().min(3).max(500),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.addCalendarParticipant",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await addCalendarParticipant({
              actor: ctx.actor!,
              sessionId: input.sessionId,
              personId: input.personId,
              reason: input.reason,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  removeCalendarParticipant: organizationProcedure("sessions:write")
    .input(
      z.object({
        registrationId: z.string().uuid(),
        reason: z.string().trim().min(3).max(500),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.removeCalendarParticipant",
        request: input,
        ctx,
        execute: async () => {
          try {
            const removed = await removeCalendarParticipant({
              actor: ctx.actor!,
              registrationId: input.registrationId,
              reason: input.reason,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
            await reconcileRegistrationDivisionSelection({
              actor: ctx.actor!,
              registrationId: input.registrationId,
              requestId: `${ctx.requestId}:promote`,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
            return removed;
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  cancelCalendarSession: organizationProcedure("sessions:write")
    .use(requireScope("payments:write"))
    .input(
      z.object({
        sessionId: z.string().uuid(),
        reason: z.string().trim().min(3).max(500),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.cancelCalendarSession",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await cancelEventWithRefunds({
              actor: ctx.actor!,
              sessionId: input.sessionId,
              reason: input.reason,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  refundEventRegistration: organizationProcedure("payments:write")
    .use(requireScope("sessions:write"))
    .input(
      z.object({
        registrationId: z.string().uuid(),
        orderId: z.string().uuid().optional(),
        reason: z.string().trim().min(5).max(1_000),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.refundEventRegistration",
        request: input,
        ctx,
        execute: () =>
          refundEventRegistration({
            actor: ctx.actor!,
            registrationId: input.registrationId,
            orderId: input.orderId,
            reason: input.reason,
            requestId: ctx.requestId,
            ipAddress: ctx.ipAddress,
            now: ctx.now,
          }),
      }),
    ),
  reconcileDivisionSelection: organizationProcedure("sessions:write")
    .input(
      z.object({
        divisionId: z.string().uuid(),
        force: z.boolean().default(false),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.reconcileDivisionSelection",
        request: input,
        ctx,
        execute: () =>
          reconcileDivisionSelection({
            actor: ctx.actor!,
            divisionId: input.divisionId,
            force: input.force,
            requestId: ctx.requestId,
            ipAddress: ctx.ipAddress,
            now: ctx.now,
          }),
      }),
    ),
  setTeamSelection: organizationProcedure("sessions:write")
    .input(
      z.object({
        teamEntryId: z.string().uuid(),
        selectionStatus: z.enum(["confirmed", "waitlisted", "withdrawn"]),
        seed: z.number().int().positive().max(10_000).optional(),
        reason: z.string().trim().min(3).max(500),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.setTeamSelection",
        request: input,
        ctx,
        execute: () =>
          setTeamSelection({
            actor: ctx.actor!,
            teamEntryId: input.teamEntryId,
            selectionStatus: input.selectionStatus,
            seed: input.seed,
            reason: input.reason,
            requestId: ctx.requestId,
            ipAddress: ctx.ipAddress,
            now: ctx.now,
          }),
      }),
    ),
  expandDivisionField: organizationProcedure("sessions:write")
    .input(
      z.object({
        divisionId: z.string().uuid(),
        maximumTeams: z.number().int().min(2).max(1_000),
        reason: z.string().trim().min(3).max(500),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.expandDivisionField",
        request: input,
        ctx,
        execute: () =>
          expandDivisionField({
            actor: ctx.actor!,
            divisionId: input.divisionId,
            maximumTeams: input.maximumTeams,
            reason: input.reason,
            requestId: ctx.requestId,
            ipAddress: ctx.ipAddress,
            now: ctx.now,
          }),
      }),
    ),
  persistDivisionBracket: organizationProcedure("sessions:write")
    .input(
      z.object({
        divisionId: z.string().uuid(),
        format: z.enum([
          "single-elimination",
          "double-elimination-true-reset",
          "double-elimination-modified",
          "double-elimination-crossover",
          "round-robin",
          "pool-play",
          "kob-individual-rotation",
          "kob-team-progressive",
        ]),
        poolCount: z.number().int().min(2).max(64).optional(),
        reason: z.string().trim().min(3).max(500),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.persistDivisionBracket",
        request: input,
        ctx,
        execute: () =>
          persistDivisionBracket({
            actor: ctx.actor!,
            divisionId: input.divisionId,
            format: input.format,
            poolCount: input.poolCount,
            reason: input.reason,
            requestId: ctx.requestId,
            ipAddress: ctx.ipAddress,
            now: ctx.now,
          }),
      }),
    ),
  advanceIndividualKobStage: organizationProcedure("matches:score")
    .input(
      z.object({
        divisionId: z.string().uuid(),
        reason: z.string().trim().min(3).max(500),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.advanceIndividualKobStage",
        request: input,
        ctx,
        execute: () =>
          advanceIndividualKobStage({
            actor: ctx.actor!,
            divisionId: input.divisionId,
            reason: input.reason,
            requestId: ctx.requestId,
            ipAddress: ctx.ipAddress,
            now: ctx.now,
          }),
      }),
    ),
  updateDivisionMatchSchedule: organizationProcedure("sessions:write")
    .input(
      z.object({
        matchId: z.string().uuid(),
        courtId: z.string().uuid().optional(),
        scheduledAt: z.iso.datetime().optional(),
        reason: z.string().trim().min(3).max(500),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.updateDivisionMatchSchedule",
        request: input,
        ctx,
        execute: () =>
          updateDivisionMatchSchedule({
            actor: ctx.actor!,
            matchId: input.matchId,
            courtId: input.courtId,
            scheduledAt: input.scheduledAt
              ? new Date(input.scheduledAt)
              : undefined,
            reason: input.reason,
            requestId: ctx.requestId,
            ipAddress: ctx.ipAddress,
            now: ctx.now,
          }),
      }),
    ),
  adjustKobHeatScore: organizationProcedure("matches:score")
    .input(
      z.object({
        matchId: z.string().uuid(),
        teamId: z.string().uuid(),
        delta: z.union([z.literal(-1), z.literal(1)]),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.adjustKobHeatScore",
        request: input,
        ctx,
        execute: () =>
          adjustKobHeatScore({
            actor: ctx.actor!,
            matchId: input.matchId,
            teamId: input.teamId,
            delta: input.delta,
            requestId: ctx.requestId,
            ipAddress: ctx.ipAddress,
            now: ctx.now,
          }),
      }),
    ),
  completeKobHeat: organizationProcedure("matches:score")
    .input(
      z.object({
        matchId: z.string().uuid(),
        reason: z.string().trim().min(3).max(500),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.completeKobHeat",
        request: input,
        ctx,
        execute: () =>
          completeKobHeat({
            actor: ctx.actor!,
            matchId: input.matchId,
            reason: input.reason,
            requestId: ctx.requestId,
            ipAddress: ctx.ipAddress,
            now: ctx.now,
          }),
      }),
    ),
  createCalendarBlock: organizationProcedure("sessions:write")
    .input(
      z.object({
        resourceType: z.enum(["court", "coach"]),
        resourceId: z.string().uuid(),
        startsAt: z.iso.datetime(),
        endsAt: z.iso.datetime(),
        mode: z.enum(["blocked", "maintenance"]),
        reason: z.string().trim().min(3).max(500),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.createCalendarBlock",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await createCalendarBlock({
              actor: ctx.actor!,
              resourceType: input.resourceType,
              resourceId: input.resourceId,
              startsAt: new Date(input.startsAt),
              endsAt: new Date(input.endsAt),
              mode: input.mode,
              reason: input.reason,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  createRecurringCalendarBlocks: organizationProcedure("sessions:write")
    .input(
      z.object({
        resourceType: z.enum(["court", "coach"]),
        resourceId: z.string().uuid(),
        blocks: z
          .array(
            z.object({
              weekday: z.number().int().min(0).max(6),
              startsAtMinute: z.number().int().min(0).max(1_439),
              endsAtMinute: z.number().int().min(1).max(1_440),
            }),
          )
          .min(1)
          .max(14),
        effectiveFrom: z.iso.date().optional(),
        effectiveTo: z.iso.date().optional(),
        mode: z.enum(["blocked", "maintenance"]),
        reason: z.string().trim().min(3).max(500),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.createRecurringCalendarBlocks",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await createRecurringCalendarBlocks({
              actor: ctx.actor!,
              resourceType: input.resourceType,
              resourceId: input.resourceId,
              blocks: input.blocks,
              effectiveFrom: input.effectiveFrom,
              effectiveTo: input.effectiveTo,
              mode: input.mode,
              reason: input.reason,
              confirmed: input.confirmed,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  addCalendarEquipment: organizationProcedure("sessions:write")
    .input(
      z.object({
        sessionId: z.string().uuid(),
        inventoryStockItemId: z.string().uuid(),
        quantity: z.number().int().positive().max(1_000),
        reason: z.string().trim().min(3).max(500),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.addCalendarEquipment",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await addCalendarEquipment({
              actor: ctx.actor!,
              sessionId: input.sessionId,
              inventoryStockItemId: input.inventoryStockItemId,
              quantity: input.quantity,
              reason: input.reason,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  removeCalendarEquipment: organizationProcedure("sessions:write")
    .input(
      z.object({
        reservationId: z.string().uuid(),
        reason: z.string().trim().min(3).max(500),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.removeCalendarEquipment",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await removeCalendarEquipment({
              actor: ctx.actor!,
              reservationId: input.reservationId,
              reason: input.reason,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  refundOrganizationOrder: organizationProcedure("payments:write")
    .input(
      z.object({
        orderId: z.string().uuid(),
        // 0 is valid: a credit-paid order is refunded by restoring its
        // credits; the service still rejects 0 for a cash refund (defect 5).
        amountMinor: z.number().int().nonnegative().max(100_000_000),
        disposition: z.enum(["original-payment", "organization-credit"]),
        credits: z.number().int().positive().max(1_000_000).optional(),
        reason: z.string().trim().min(5).max(1_000),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.refundOrganizationOrder",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await refundOrganizationOrder({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  catalogSessionOccurrences: organizationProcedure("sessions:read")
    .input(
      z
        .object({
          catalogItemId: z.string().uuid().optional(),
          // PART-B: one session (no window unless given).
          occurrenceId: z.string().uuid().optional(),
          from: z.iso.datetime().optional(),
          to: z.iso.datetime().optional(),
        })
        .default({}),
    )
    .output(z.array(operatorCatalogSessionOccurrenceSchema).readonly())
    .query(({ input, ctx }) => {
      // Demo mode answers from the participation fixtures (it used to return
      // [] because the service bailed out without a database).
      if (usesDemoData()) {
        const seesMoney =
          ctx.actor!.scopes.includes("*") ||
          ctx.actor!.scopes.includes("payments:read");
        return participationDemo.occurrences
          .filter(
            (occurrence) =>
              (!input.occurrenceId || occurrence.id === input.occurrenceId) &&
              (!input.catalogItemId ||
                occurrence.catalogItemId === input.catalogItemId),
          )
          .map((occurrence) => {
            if (seesMoney || !occurrence.participation) return occurrence;
            const participation = { ...occurrence.participation };
            delete (participation as { atStakeCredits?: number })
              .atStakeCredits;
            delete (participation as { atStakeMinor?: number }).atStakeMinor;
            // The solo private offer: its state, never its credits.
            const offer = (
              participation as { soloPrivateOffer?: Record<string, unknown> }
            ).soloPrivateOffer;
            if (offer) {
              const kept = { ...offer };
              delete kept.privateCredits;
              Object.assign(participation, { soloPrivateOffer: kept });
            }
            const bookings = occurrence.bookings.map((booking) => {
              const bookingOffer = (
                booking as { soloPrivateOffer?: Record<string, unknown> }
              ).soloPrivateOffer;
              if (!bookingOffer) return booking;
              const keptOffer = { ...bookingOffer };
              delete keptOffer.extraCredits;
              return { ...booking, soloPrivateOffer: keptOffer };
            });
            return { ...occurrence, participation, bookings };
          });
      }
      return loadOperatorCatalogSessionOccurrences({
        actor: ctx.actor!,
        catalogItemId: input.catalogItemId,
        occurrenceId: input.occurrenceId,
        from: input.from ? new Date(input.from) : undefined,
        to: input.to ? new Date(input.to) : undefined,
        now: ctx.now,
      });
    }),
  settleCatalogSessionOccurrence: organizationProcedure("payments:write")
    .input(
      z.object({
        catalogSessionOccurrenceId: z.string().uuid(),
        // Bookings that attended. Required when the offer settles on
        // recorded attendance; ignored when it settles on the booked
        // headcount at the cutoff.
        attendedFulfillmentIds: z.array(z.string().uuid()).max(500).optional(),
        // Decide the minimum and lock the headcount before the cutoff.
        decideBeforeCutoff: z.boolean().default(false),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(participationEvaluationSchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.settleCatalogSessionOccurrence",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await evaluateCatalogSessionParticipation({
              occurrenceId: input.catalogSessionOccurrenceId,
              organizationId: ctx.actor!.organizationId!,
              force: input.decideBeforeCutoff,
              attendedFulfillmentIds: input.attendedFulfillmentIds,
              actorPersonId: ctx.actor!.personId,
              requestId: ctx.requestId,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  organization: organizationProcedure("members:read")
    .output(organizationSummaryOutput)
    .query(({ ctx }) =>
      getRepository().operator.organization(ctx.actor!.organizationId!),
    ),
  members: organizationProcedure("members:read")
    .output(z.array(personSummarySchema).readonly())
    .query(({ ctx }) =>
      getRepository().operator.members(ctx.actor!.organizationId!),
    ),
  createPlayerInvitation: organizationProcedure("members:write")
    .use(
      rateLimitMiddleware({
        id: "operator-player-invitation",
        capacity: 20,
        refillPerMinute: 10,
        scope: "organization",
      }),
    )
    .input(
      z
        .object({
          invitedName: z.string().trim().min(2).max(120),
          invitedEmail: z.email().optional(),
          invitedPhoneE164: z
            .string()
            .regex(/^\+[1-9]\d{7,14}$/)
            .optional(),
          relationship: z.enum(["player", "member"]).default("player"),
          isMinor: z.boolean().default(false),
          guardianName: z.string().trim().min(2).max(120).optional(),
          guardianEmail: z.email().optional(),
          guardianPhoneE164: z
            .string()
            .regex(/^\+[1-9]\d{7,14}$/)
            .optional(),
          confirmed: z.literal(true),
          idempotencyKey: z.string().uuid(),
        })
        .refine(
          (value) =>
            value.isMinor
              ? Boolean(value.guardianEmail || value.guardianPhoneE164)
              : Boolean(value.invitedEmail || value.invitedPhoneE164),
          "Provide a delivery destination for the player or their guardian.",
        ),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.createPlayerInvitation",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await createPlayerInvitation({
              actor: ctx.actor!,
              invitedName: input.invitedName,
              invitedEmail: input.invitedEmail,
              invitedPhoneE164: input.invitedPhoneE164,
              relationship: input.relationship,
              isMinor: input.isMinor,
              guardianName: input.guardianName,
              guardianEmail: input.guardianEmail,
              guardianPhoneE164: input.guardianPhoneE164,
              confirmed: input.confirmed,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  createStaffInvitation: organizationProcedure("members:write")
    .use(
      rateLimitMiddleware({
        id: "operator-staff-invitation",
        capacity: 20,
        refillPerMinute: 10,
        scope: "organization",
      }),
    )
    .input(
      z
        .object({
          invitedName: z.string().trim().min(2).max(120),
          invitedEmail: z.email().optional(),
          invitedPhoneE164: z
            .string()
            .regex(/^\+[1-9]\d{7,14}$/)
            .optional(),
          role: z.enum([
            "coach",
            "director",
            "manager",
            "front-desk",
            "accountant",
          ]),
          workerClassification: z.enum(["1099-contractor", "w2-employee"]),
          preferredChannel: z.enum(["email", "sms"]).optional(),
          deliveryMode: z.enum(["send", "link-only"]).default("send"),
          confirmed: z.literal(true),
          idempotencyKey: z.string().uuid(),
        })
        .refine(
          (value) =>
            value.deliveryMode === "link-only" ||
            Boolean(value.invitedEmail || value.invitedPhoneE164),
          "Provide an email address or mobile number.",
        ),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.createStaffInvitation",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await createStaffInvitation({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  updateStaffProfile: organizationProcedure("members:write")
    .use(
      rateLimitMiddleware({
        id: "operator-staff-profile-update",
        capacity: 40,
        refillPerMinute: 20,
        scope: "organization",
      }),
    )
    .input(
      z.object({
        personId: z.string().uuid(),
        displayName: z.string().trim().min(2).max(80),
        role: z.enum([
          "coach",
          "director",
          "manager",
          "front-desk",
          "accountant",
        ]),
        workerClassification: z.enum([
          "not-set",
          "1099-contractor",
          "w2-employee",
        ]),
        compensationModel: z.enum([
          "not-set",
          "hourly",
          "profit-share",
          "hourly-plus-profit-share",
        ]),
        hourlyRateMinor: z.number().int().nonnegative().optional(),
        profitShareBps: z.number().int().min(0).max(10_000).optional(),
        addressLine1: z.string().trim().max(240).optional(),
        addressLine2: z.string().trim().max(240).optional(),
        locality: z.string().trim().max(120).optional(),
        administrativeArea: z.string().trim().max(120).optional(),
        postalCode: z.string().trim().max(24).optional(),
        countryCode: z.string().trim().length(2),
        googlePlaceId: z.string().trim().max(255).optional(),
        latitude: z.number().min(-90).max(90).optional(),
        longitude: z.number().min(-180).max(180).optional(),
        availability: z
          .array(
            z.object({
              weekday: z.number().int().min(0).max(6),
              startsAt: z.string().regex(/^\d{2}:\d{2}$/),
              endsAt: z.string().regex(/^\d{2}:\d{2}$/),
              scheduleId: z.string().uuid().optional(),
              scheduleName: z.string().trim().min(1).max(80).optional(),
              effectiveFrom: z
                .string()
                .regex(/^\d{4}-\d{2}-\d{2}$/)
                .optional(),
              effectiveTo: z
                .string()
                .regex(/^\d{4}-\d{2}-\d{2}$/)
                .optional(),
            }),
          )
          .max(28),
        blackoutDates: z
          .array(
            z.object({
              startsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
              startsAt: z.string().regex(/^\d{2}:\d{2}$/),
              endsOn: z
                .string()
                .regex(/^\d{4}-\d{2}-\d{2}$/)
                .optional(),
              endsAt: z.string().regex(/^\d{2}:\d{2}$/),
            }),
          )
          .max(52),
        incomeGoalMinor: z.number().int().nonnegative().optional(),
        incomeGoalPeriod: z
          .enum(["week", "month", "quarter", "year"])
          .optional(),
        active: z.boolean(),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.updateStaffProfile",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await updateStaffProfile({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  transferOrganizationOwnership: organizationProcedure("members:write")
    .use(
      rateLimitMiddleware({
        id: "operator-ownership-transfer",
        capacity: 4,
        refillPerMinute: 1,
        scope: "organization",
      }),
    )
    .input(
      z.object({
        personId: z.string().uuid(),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.transferOrganizationOwnership",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await transferOrganizationOwnership({
              actor: ctx.actor!,
              personId: input.personId,
              confirmed: input.confirmed,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  events: organizationProcedure("sessions:read")
    .output(z.array(eventSummarySchema).readonly())
    .query(({ ctx }) =>
      getRepository().operator.events(ctx.actor!.organizationId!),
    ),
  scorableMatches: organizationProcedure("matches:read")
    .output(z.array(operatorScorableMatchSchema).readonly())
    .query(async ({ ctx }) => {
      try {
        return await loadOperatorScorableMatches(ctx.actor!);
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  matchScoringState: organizationProcedure("matches:score")
    .input(z.object({ matchId: z.string().uuid() }))
    .output(matchScoringStateOutput)
    .query(async ({ input, ctx }) => {
      try {
        return await loadOperatorMatchScoringState({
          actor: ctx.actor!,
          matchId: input.matchId,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  startMatchScoring: organizationProcedure("matches:score")
    .use(
      rateLimitMiddleware({
        id: "operator-match-start",
        capacity: 20,
        refillPerMinute: 10,
        scope: "organization",
      }),
    )
    .input(
      z.object({
        matchId: z.string().uuid(),
        deviceId: z.string().trim().min(8).max(128),
        initialServer: z.enum(["A", "B"]),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(matchScoringStateOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.startMatchScoring",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await startOperatorMatchScoring({
              actor: ctx.actor!,
              matchId: input.matchId,
              deviceId: input.deviceId,
              initialServer: input.initialServer,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  appendMatchEvents: organizationProcedure("matches:score")
    .use(
      rateLimitMiddleware({
        id: "operator-match-score",
        capacity: 240,
        refillPerMinute: 240,
        scope: "organization",
      }),
    )
    .input(
      z.object({
        matchId: z.string().uuid(),
        deviceId: z.string().trim().min(8).max(128),
        events: z
          .array(
            z.object({
              sequence: z.number().int().positive(),
              monotonicCounter: z.number().int().positive(),
              event: scoreEventSchema,
            }),
          )
          .min(1)
          .max(100),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        accepted: z.number().int().nonnegative(),
        scoring: matchScoringStateSchema,
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.appendMatchEvents",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await appendOperatorMatchEvents({
              actor: ctx.actor!,
              matchId: input.matchId,
              deviceId: input.deviceId,
              events: input.events,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  createRatePlan: organizationProcedure("payments:write")
    .input(
      z.object({
        name: z.string().trim().min(2).max(80),
        baseAmountMinor: z.number().int().min(0).max(10_000_000),
        memberAmountMinor: z.number().int().min(0).max(10_000_000).optional(),
        nonMemberAmountMinor: z
          .number()
          .int()
          .min(0)
          .max(10_000_000)
          .optional(),
        rateUnitMinutes: z.number().int().min(15).max(1_440),
        audience: z.enum(["everyone", "selected-users"]).default("everyone"),
        weekdays: z
          .array(z.number().int().min(0).max(6))
          .min(1)
          .max(7)
          .default([0, 1, 2, 3, 4, 5, 6]),
        startsOn: z.iso.date().optional(),
        endsOn: z.iso.date().optional(),
        specificDates: z.array(z.iso.date()).max(180).default([]),
        courtIds: z.array(z.string().uuid()).max(100).default([]),
        eligiblePersonIds: z.array(z.string().uuid()).max(250).default([]),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.createRatePlan",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await createRatePlan({
              actor: ctx.actor!,
              name: input.name,
              baseAmountMinor: input.baseAmountMinor,
              memberAmountMinor: input.memberAmountMinor,
              nonMemberAmountMinor: input.nonMemberAmountMinor,
              rateUnitMinutes: input.rateUnitMinutes,
              audience: input.audience,
              weekdays: input.weekdays,
              startsOn: input.startsOn,
              endsOn: input.endsOn,
              specificDates: input.specificDates,
              courtIds: input.courtIds,
              eligiblePersonIds: input.eligiblePersonIds,
              confirmed: input.confirmed,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  createVenueLayout: organizationProcedure("sessions:write")
    .input(
      z.object({
        venueId: z.string().uuid(),
        name: z.string().trim().min(2).max(120),
        sourceType: z.enum(["satellite", "floorplan"]),
        eventSessionId: z.string().uuid().optional(),
        duplicateFromLayoutId: z.string().uuid().optional(),
        floorplanImageUrl: z.url().optional(),
        mapCenterLatitude: z.number().min(-90).max(90).optional(),
        mapCenterLongitude: z.number().min(-180).max(180).optional(),
        mapZoom: z.number().min(0).max(24).optional(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.createVenueLayout",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await createVenueLayout({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  saveVenueLayout: organizationProcedure("sessions:write")
    .input(
      z.object({
        layoutId: z.string().uuid(),
        name: z.string().trim().min(2).max(120),
        floorplanImageUrl: z.url().optional(),
        floorplanAnalysis: z.record(z.string(), z.unknown()).optional(),
        mapCenterLatitude: z.number().min(-90).max(90).optional(),
        mapCenterLongitude: z.number().min(-180).max(180).optional(),
        mapZoom: z.number().min(0).max(24),
        mapBearing: z.number().min(-360).max(360),
        mapPitch: z.number().min(0).max(85),
        assets: z
          .array(
            venueLayoutAssetSchema.omit({ layoutId: true }).extend({
              geometry: venueLayoutGeometrySchema,
            }),
          )
          .max(500),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.saveVenueLayout",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await saveVenueLayout({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  createCourtFromVenueLayout: organizationProcedure("sessions:write")
    .input(
      z.object({
        layoutId: z.string().uuid(),
        assetId: z.string().uuid(),
        name: z.string().trim().min(1).max(100),
        identifierCode: z.string().trim().min(1).max(48).optional(),
        surface: z.enum(COURT_SURFACE_IDS),
        capacity: z.number().int().min(1).max(1_000),
        bookingPolicy: z.enum(["public", "members", "tiers", "staff", "none"]),
        templateKey: z.string().trim().min(1).max(48),
        geometry: venueLayoutGeometrySchema,
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.createCourtFromVenueLayout",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await createCourtFromVenueLayout({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  publishVenueLayout: organizationProcedure("sessions:write")
    .input(
      z.object({
        layoutId: z.string().uuid(),
        makePrimary: z.boolean(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.publishVenueLayout",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await publishVenueLayout({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  deleteVenueLayoutDraft: organizationProcedure("sessions:write")
    .input(
      z.object({
        layoutId: z.string().uuid(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.deleteVenueLayoutDraft",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await deleteVenueLayoutDraft({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  unpublishVenueLayout: organizationProcedure("sessions:write")
    .input(
      z.object({
        layoutId: z.string().uuid(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.unpublishVenueLayout",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await unpublishVenueLayout({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  saveVenueLayoutEventSettings: organizationProcedure("sessions:write")
    .input(
      z.object({
        sessionId: z.string().uuid(),
        layoutId: z.string().uuid(),
        aiCourtAssignmentEnabled: z.boolean(),
        averageMatchMinutes: z.number().int().min(10).max(240),
        releaseCourtWhenFree: z.boolean(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.saveVenueLayoutEventSettings",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await saveVenueLayoutEventSettings({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  applyVenueLayoutCourtAssignments: organizationProcedure("sessions:write")
    .input(
      z.object({
        sessionId: z.string().uuid(),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.applyVenueLayoutCourtAssignments",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await applyVenueLayoutCourtAssignments({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  createVenue: organizationProcedure("sessions:write")
    .input(
      z.object({
        name: z.string().trim().min(2).max(120),
        locationKind: z.enum(["public-location", "private-venue"]),
        environment: z.enum(["indoor", "outdoor"]),
        description: z.string().trim().max(2_000).optional(),
        capacity: z.number().int().min(0).max(100_000).optional(),
        heroImageUrl: z.url().optional(),
        amenities: z.array(z.string().trim().min(1).max(80)).max(40).optional(),
        addressLine1: z.string().trim().max(160).optional(),
        addressLine2: z.string().trim().max(160).optional(),
        locality: z.string().trim().max(100).optional(),
        administrativeArea: z.string().trim().max(100).optional(),
        postalCode: z.string().trim().max(24).optional(),
        countryCode: z.string().trim().length(2),
        googlePlaceId: z.string().trim().max(256).optional(),
        latitude: z.number().min(-90).max(90).optional(),
        longitude: z.number().min(-180).max(180).optional(),
        timezone: z.string().trim().min(3).max(64),
        temporary: z.boolean(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.createVenue",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await createVenue({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  createCourt: organizationProcedure("sessions:write")
    .input(
      z.object({
        venueId: z.string().uuid(),
        name: z.string().trim().min(1).max(100),
        surface: z.enum(COURT_SURFACE_IDS),
        imageUrl: z.url().optional(),
        lit: z.boolean(),
        capacity: z.number().int().min(1).max(1_000).optional(),
        bookingPolicy: z.enum(["public", "members", "tiers", "staff", "none"]),
        ratePlanId: z.string().uuid().optional(),
        minimumDurationMinutes: z.number().int().min(15).max(1_440),
        maximumDurationMinutes: z.number().int().min(15).max(1_440),
        durationOptionsMinutes: z
          .array(z.number().int().min(15).max(1_440))
          .min(1)
          .max(16)
          .optional(),
        bookingIncrementMinutes: z.number().int().min(5).max(240).optional(),
        bufferBeforeMinutes: z.number().int().min(0).max(240),
        bufferAfterMinutes: z.number().int().min(0).max(240),
        minimumNoticeMinutes: z.number().int().min(0).max(43_200),
        maximumAdvanceDays: z.number().int().min(1).max(730),
        cancellationPolicy: z
          .object({
            title: z.string().trim().min(2).max(120),
            markdown: z.string().trim().min(10).max(20_000),
            refundBeforeHours: z.number().int().min(0).max(8_760).optional(),
            creditBeforeHours: z.number().int().min(0).max(8_760).optional(),
            lateCancellation: z.string().trim().max(1_000).optional(),
            requireFullScroll: z.boolean(),
          })
          .optional(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.createCourt",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await createCourt({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  updateVenueProfile: organizationProcedure("sessions:write")
    .input(
      z.object({
        venueId: z.string().uuid(),
        name: z.string().trim().min(2).max(120).optional(),
        locationKind: z.enum(["public-location", "private-venue"]).optional(),
        environment: z.enum(["indoor", "outdoor"]).optional(),
        description: z.string().trim().max(2_000).optional(),
        capacity: z.number().int().min(0).max(100_000),
        heroImageUrl: z.url().optional(),
        amenities: z.array(z.string().trim().min(1).max(80)).max(40),
        addressLine1: z.string().trim().max(160).optional(),
        addressLine2: z.string().trim().max(160).optional(),
        locality: z.string().trim().max(100).optional(),
        administrativeArea: z.string().trim().max(100).optional(),
        postalCode: z.string().trim().max(24).optional(),
        countryCode: z.string().trim().length(2).optional(),
        googlePlaceId: z.string().trim().max(256).optional(),
        latitude: z.number().min(-90).max(90).optional(),
        longitude: z.number().min(-180).max(180).optional(),
        timezone: z.string().trim().min(3).max(64).optional(),
        temporary: z.boolean().optional(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.updateVenueProfile",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await updateVenueProfile({
              actor: ctx.actor!,
              venueId: input.venueId,
              name: input.name,
              locationKind: input.locationKind,
              environment: input.environment,
              description: input.description,
              capacity: input.capacity,
              heroImageUrl: input.heroImageUrl,
              amenities: input.amenities,
              addressLine1: input.addressLine1,
              addressLine2: input.addressLine2,
              locality: input.locality,
              administrativeArea: input.administrativeArea,
              postalCode: input.postalCode,
              countryCode: input.countryCode,
              googlePlaceId: input.googlePlaceId,
              latitude: input.latitude,
              longitude: input.longitude,
              timezone: input.timezone,
              temporary: input.temporary,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  updateCourtBookingConfiguration: organizationProcedure("sessions:write")
    .input(
      z.object({
        courtId: z.string().uuid(),
        name: z.string().trim().min(1).max(100).optional(),
        surface: z.enum(COURT_SURFACE_IDS).optional(),
        imageUrl: z.url().optional(),
        lit: z.boolean().optional(),
        bookingPolicy: z
          .enum(["public", "members", "tiers", "staff", "none"])
          .optional(),
        ratePlanId: z.string().uuid().nullable(),
        capacity: z.number().int().min(1).max(1_000),
        minimumDurationMinutes: z.number().int().min(15).max(1_440).optional(),
        maximumDurationMinutes: z.number().int().min(15).max(1_440).optional(),
        durationOptionsMinutes: z
          .array(z.number().int().min(15).max(1_440))
          .min(1)
          .max(16),
        bookingIncrementMinutes: z.number().int().min(5).max(240),
        bufferBeforeMinutes: z.number().int().min(0).max(240).optional(),
        bufferAfterMinutes: z.number().int().min(0).max(240).optional(),
        minimumNoticeMinutes: z.number().int().min(0).max(43_200),
        maximumAdvanceDays: z.number().int().min(1).max(730),
        cancellationPolicy: z.object({
          title: z.string().trim().min(2).max(120),
          markdown: z.string().trim().min(10).max(20_000),
          refundBeforeHours: z.number().int().min(0).max(8_760).optional(),
          creditBeforeHours: z.number().int().min(0).max(8_760).optional(),
          lateCancellation: z.string().trim().max(1_000).optional(),
          requireFullScroll: z.boolean(),
        }),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.updateCourtBookingConfiguration",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await updateCourtBookingConfiguration({
              actor: ctx.actor!,
              courtId: input.courtId,
              name: input.name,
              surface: input.surface,
              imageUrl: input.imageUrl,
              lit: input.lit,
              bookingPolicy: input.bookingPolicy,
              ratePlanId: input.ratePlanId,
              capacity: input.capacity,
              minimumDurationMinutes: input.minimumDurationMinutes,
              maximumDurationMinutes: input.maximumDurationMinutes,
              durationOptionsMinutes: input.durationOptionsMinutes,
              bookingIncrementMinutes: input.bookingIncrementMinutes,
              bufferBeforeMinutes: input.bufferBeforeMinutes,
              bufferAfterMinutes: input.bufferAfterMinutes,
              minimumNoticeMinutes: input.minimumNoticeMinutes,
              maximumAdvanceDays: input.maximumAdvanceDays,
              cancellationPolicy: input.cancellationPolicy,
              confirmed: input.confirmed,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  previewCourtScheduleChange: organizationProcedure("sessions:write")
    .input(
      z.object({
        courtId: z.string().uuid(),
        changes: courtScheduleChangesSchema,
      }),
    )
    .query(async ({ input, ctx }) => {
      try {
        return await previewCourtScheduleChange({
          ...input,
          actor: ctx.actor!,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  changeCourtSchedule: organizationProcedure("sessions:write")
    .input(
      z.object({
        courtId: z.string().uuid(),
        changes: courtScheduleChangesSchema,
        expectedVersion: z
          .string()
          .min(1)
          .describe(
            "Copy the exact version from previewCourtScheduleChange. Re-preview if the schedule has changed.",
          ),
        reason: z.string().trim().min(3).max(500),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.changeCourtSchedule",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await changeCourtSchedule({
              ...input,
              actor: ctx.actor!,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  draftCourtSchedule: organizationProcedure("sessions:write")
    .input(z.object({ prompt: z.string().trim().min(8).max(2_000) }))
    .output(courtScheduleProposalSchema)
    .query(({ input }) => draftCourtScheduleFromPrompt(input.prompt)),
  replaceCourtSchedule: organizationProcedure("sessions:write")
    .input(
      z.object({
        courtId: z.string().uuid(),
        blocks: z.array(courtScheduleWindowSchema).min(1).max(256),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.replaceCourtSchedule",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await replaceCourtSchedule({
              actor: ctx.actor!,
              courtId: input.courtId,
              blocks: input.blocks,
              confirmed: input.confirmed,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  blockCourtTime: organizationProcedure("sessions:write")
    .input(
      z.object({
        courtId: z.string().uuid(),
        localStartsAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/),
        localEndsAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/),
        reason: z.string().trim().min(3).max(500),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.blockCourtTime",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await blockCourtTime({
              actor: ctx.actor!,
              courtId: input.courtId,
              localStartsAt: input.localStartsAt,
              localEndsAt: input.localEndsAt,
              reason: input.reason,
              confirmed: input.confirmed,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  activateCourt: organizationProcedure("sessions:write")
    .input(
      z.object({
        courtId: z.string().uuid(),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.activateCourt",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await activateCourt({
              actor: ctx.actor!,
              courtId: input.courtId,
              confirmed: input.confirmed,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  publishVenue: organizationProcedure("sessions:write")
    .input(
      z.object({
        venueId: z.string().uuid(),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.publishVenue",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await publishVenue({
              actor: ctx.actor!,
              venueId: input.venueId,
              confirmed: input.confirmed,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  createProgramSession: organizationProcedure("sessions:write")
    .input(
      z.object({
        title: z.string().trim().min(3).max(140),
        description: z.string().trim().max(2_000).optional(),
        kind: z.enum([
          "tournament",
          "league",
          "clinic",
          "open-play",
          "private-lesson",
          "court-rental",
          "pickup",
        ]),
        venueId: z.string().uuid(),
        courtId: z.string().uuid().optional(),
        localStartsAt: z.string().min(16).max(16),
        localEndsAt: z.string().min(16).max(16),
        capacity: z.number().int().min(1).max(10_000),
        minimumCapacity: z.number().int().min(1).max(10_000),
        priceMinor: z.number().int().min(0).max(100_000_000),
        confirmedPrice: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.createProgramSession",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await createProgramSession({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  eventMediaUploadContext: organizationProcedure("sessions:write")
    .use(
      rateLimitMiddleware({
        id: "operator-event-media-upload",
        capacity: 30,
        refillPerMinute: 15,
        scope: "organization",
      }),
    )
    .output(z.object({ organizationId: z.string().uuid() }))
    .query(({ ctx }) => ({
      organizationId: ctx.actor!.organizationId!,
    })),
  createEventDraft: organizationProcedure("sessions:write")
    .input(createEventDraftInputSchema)
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.createEventDraft",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await createEventDraft({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  updateEventDraft: organizationProcedure("sessions:write")
    .input(
      z.intersection(
        createEventDraftInputSchema,
        z.object({
          sessionId: z.string().uuid(),
          reason: z.string().trim().min(3).max(500),
        }),
      ),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.updateEventDraft",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await updateEventDraft({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  publishSession: organizationProcedure("sessions:write")
    .input(
      z.object({
        sessionId: z.string().uuid(),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.publishSession",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await publishSession({
              actor: ctx.actor!,
              sessionId: input.sessionId,
              confirmed: input.confirmed,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  saveMessageDraft: organizationProcedure("messages:propose")
    .use(
      rateLimitMiddleware({
        id: "message-draft",
        capacity: 30,
        refillPerMinute: 15,
        scope: "organization",
      }),
    )
    .input(
      z.object({
        recipientPersonId: z.string().uuid(),
        channel: z.enum(["email", "sms", "push"]),
        classification: z.enum(["transactional", "marketing"]),
        subject: z.string().trim().max(180).optional(),
        body: z.string().trim().min(1).max(8_000),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.saveMessageDraft",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await saveMessageDraft({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  createMarketingFlow: organizationProcedure("messages:propose")
    .input(
      z.object({
        name: z.string().trim().min(2).max(140),
        description: z.string().trim().max(1_000).optional(),
        segment: z.enum([
          "all-active",
          "active-members",
          "inactive-30-days",
          "high-churn-risk",
          "upcoming-participants",
        ]),
        trigger: z.enum([
          "manual",
          "no-booking",
          "payment-failed",
          "event-published",
          "membership-renewal",
        ]),
        triggerDays: z.number().int().min(1).max(365).optional(),
        channel: z.enum(["email", "sms", "push"]),
        subject: z.string().trim().max(180).optional(),
        body: z.string().trim().min(1).max(8_000),
        audienceVersionId: z.string().uuid().optional(),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.createMarketingFlow",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await createMarketingFlow({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  createMarketingCampaignDraft: organizationProcedure("messages:propose")
    .input(
      z.object({
        name: z.string().trim().min(2).max(140),
        segment: z.enum([
          "all-active",
          "active-members",
          "inactive-30-days",
          "high-churn-risk",
          "upcoming-participants",
        ]),
        channel: z.enum(["email", "sms", "push"]),
        subject: z.string().trim().max(180).optional(),
        body: z.string().trim().min(1).max(8_000),
        audienceVersionId: z.string().uuid().optional(),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(operatorMutationResultOutput)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.createMarketingCampaignDraft",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await createMarketingCampaignDraft({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  refreshStripeOnboarding: organizationProcedure("payments:write")
    .use(
      rateLimitMiddleware({
        id: "stripe-status-refresh",
        capacity: 12,
        refillPerMinute: 3,
        scope: "organization",
      }),
    )
    .input(z.object({ idempotencyKey: z.string().uuid() }))
    .output(stripeAccountReadinessResultSchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.refreshStripeOnboarding",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await refreshStripeOnboarding({
              actor: ctx.actor!,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  startStripeOnboarding: organizationProcedure("payments:write")
    .use(
      rateLimitMiddleware({
        id: "stripe-onboarding",
        capacity: 10,
        refillPerMinute: 2,
        scope: "organization",
      }),
    )
    .input(
      z.object({
        refreshUrl: z.url(),
        returnUrl: z.url(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(stripeOnboardingResultSchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.startStripeOnboarding",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await startStripeOnboarding({
              actor: ctx.actor!,
              refreshUrl: input.refreshUrl,
              returnUrl: input.returnUrl,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  pendingTicketApprovals: organizationProcedure("payments:write")
    .output(z.array(ticketApprovalSummarySchema).readonly())
    .query(({ ctx }) =>
      loadPendingTicketApprovals({
        actor: ctx.actor!,
      }),
    ),
  approveTicketOrder: organizationProcedure("payments:write")
    .use(
      rateLimitMiddleware({
        id: "ticket-approval",
        capacity: 120,
        refillPerMinute: 60,
        scope: "organization",
      }),
    )
    .input(
      z.object({
        orderId: z.string().uuid(),
        ticketTypeId: z.string().uuid(),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(ticketApprovalResultSchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.approveTicketOrder",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await approveTicketOrder({
              actor: ctx.actor!,
              orderId: input.orderId,
              ticketTypeId: input.ticketTypeId,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  scanTicket: organizationProcedure("tickets:scan")
    .use(
      rateLimitMiddleware({
        id: "ticket-scan",
        capacity: 600,
        refillPerMinute: 600,
        scope: "organization",
      }),
    )
    .input(
      z.object({
        ticketToken: z.string().min(16).max(128),
        deviceId: z.string().min(3).max(128),
        scannedAt: z.iso.datetime(),
        offline: z.boolean(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(ticketScanResultSchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.scanTicket",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await scanTicketConnected({
              actor: ctx.actor!,
              ticketToken: input.ticketToken,
              deviceId: input.deviceId,
              scannedAt: new Date(input.scannedAt),
              offline: input.offline,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  availableSlots: organizationProcedure("sessions:read")
    .input(
      z.object({
        coachId: z.string().optional(),
        courtIds: z.array(z.string()).min(1),
        durationMinutes: z.number().int().positive(),
        bufferBeforeMinutes: z.number().int().nonnegative(),
        bufferAfterMinutes: z.number().int().nonnegative(),
        incrementMinutes: z.number().int().positive(),
        window: timeRangeSchema,
        allowedModes: z.array(availabilityModeSchema),
        coachAvailability: z.array(availabilityBlockSchema).optional(),
        courtAvailability: z.array(availabilityBlockSchema),
        busyRanges: z.array(busyRangeSchema),
      }),
    )
    .output(z.array(availableSlotSchema).readonly())
    .query(({ input }) => solveAvailableSlots(input)),
  generateBracket: organizationProcedure("sessions:write")
    .input(
      z.object({
        id: z.string().min(1),
        format: z.enum([
          "single-elimination",
          "double-elimination-true-reset",
          "double-elimination-modified",
          "double-elimination-crossover",
          "round-robin",
          "pool-play",
        ]),
        teams: z.array(
          z.object({
            id: z.string().min(1),
            seed: z.number().int().positive(),
            name: z.string().min(1),
          }),
        ),
        poolCount: z.number().int().positive().optional(),
      }),
    )
    .output(bracketSchema)
    .query(({ input }) => {
      const teams = input.teams as readonly SeededTeam[];
      switch (input.format) {
        case "single-elimination":
          return generateSingleElimination({ id: input.id, teams });
        case "double-elimination-true-reset":
          return generateDoubleElimination({
            id: input.id,
            teams,
            variant: "true-reset",
          });
        case "double-elimination-modified":
          return generateDoubleElimination({
            id: input.id,
            teams,
            variant: "modified",
          });
        case "double-elimination-crossover":
          return generateDoubleElimination({
            id: input.id,
            teams,
            variant: "crossover",
          });
        case "round-robin":
          return generateRoundRobin({ id: input.id, teams });
        case "pool-play":
          return generatePoolPlay({
            id: input.id,
            teams,
            poolCount: input.poolCount ?? 4,
          });
      }
    }),
  generateSchedule: organizationProcedure("sessions:write")
    .input(
      z.object({
        matches: z.array(tournamentMatchRequestSchema),
        courtWindows: z.array(courtWindowSchema),
        minimumRestMinutes: z.number().int().nonnegative(),
      }),
    )
    .output(tournamentScheduleSchema)
    .query(({ input }) => scheduleTournament(input)),
  proposeLeague: organizationProcedure("sessions:write")
    .use(
      rateLimitMiddleware({
        id: "agent-league-proposal",
        capacity: 20,
        refillPerMinute: 10,
      }),
    )
    .input(
      z.object({
        title: z.string().min(3),
        format: z.string().min(2),
        weeks: z.number().int().min(1).max(52),
        teamCapacity: z.number().int().min(2).max(256),
        priceMinor: z.number().int().nonnegative(),
        currency: z.string().length(3),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(agentDraftSchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.proposeLeague",
        request: input,
        ctx,
        execute: async () => {
          const league = {
            title: input.title,
            format: input.format,
            weeks: input.weeks,
            teamCapacity: input.teamCapacity,
            priceMinor: input.priceMinor,
            currency: input.currency,
          };
          return proposeAgentAction({
            toolName: "leagues.create",
            toolInput: league,
            proposedDiff: {
              entity: "league",
              operation: "create",
              values: league,
            },
            actorPersonId: ctx.actor!.personId,
            organizationId: ctx.actor!.organizationId,
            conversationId: ctx.requestId,
            now: ctx.now,
          });
        },
      }),
    ),
  proposeMessage: organizationProcedure("messages:propose")
    .use(
      rateLimitMiddleware({
        id: "message-proposal",
        capacity: 5,
        refillPerMinute: 2,
      }),
    )
    .input(
      z.object({
        recipientCount: z.number().int().positive(),
        segment: z.string().min(2),
        channel: z.enum(["email", "sms", "push"]),
        subject: z.string().optional(),
        body: z.string().min(1),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(agentDraftSchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "operator.proposeMessage",
        request: input,
        ctx,
        execute: async () => {
          const message = {
            recipientCount: input.recipientCount,
            segment: input.segment,
            channel: input.channel,
            subject: input.subject,
            body: input.body,
          };
          return proposeAgentAction({
            toolName: "messages.send",
            toolInput: message,
            proposedDiff: {
              operation: "send",
              recipients: message.recipientCount,
              channel: message.channel,
            },
            actorPersonId: ctx.actor!.personId,
            organizationId: ctx.actor!.organizationId,
            conversationId: ctx.requestId,
            now: ctx.now,
          });
        },
      }),
    ),
  // R3 domain seams: code lives in ./routers/<domain>.ts (see ./routers/README.md).
  setup: setupOperatorRouter,
  // BRAND: the club's logo and membership card backgrounds.
  brand: brandOperatorRouter,
  pay: payOperatorRouter,
  teamAvailability: teamAvailabilityOperatorRouter,
  teamPay: teamPayOperatorRouter,
  teamPayouts: teamPayoutsOperatorRouter,
  trainingPrograms: trainingProgramsOperatorRouter,
  clubProfiles: clubProfilesOperatorRouter,
  recruiting: recruitingOperatorRouter,
  // The club's own teams, with or without a program (./routers/club-teams.ts).
  clubTeams: clubTeamsOperatorRouter,
  clubEntries: clubEntriesOperatorRouter,
  trainingDrills: trainingDrillsOperatorRouter,
  trainingSceneAi: trainingSceneAiOperatorRouter,
  concierge: conciergeOperatorRouter,
  websiteWorkspace: websiteWorkspaceOperatorRouter,
  // CONNECT: the club's allowed website origins (./routers/connect.ts).
  connect: connectOperatorRouter,
  facility: facilityOperatorRouter,
  conditions: conditionsOperatorRouter,
  // W3-0 seams (schema steward): platform fees, organisation terms.
  fees: feesOperatorRouter,
  legal: legalOperatorRouter,
  participation: participationOperatorRouter,
  // SCHED-API: the front desk's court bookings, moves, cancellations, desk
  // payments and blocks (./routers/schedule.ts).
  schedule: scheduleOperatorRouter,
  // HQ People (PEOPLE-API): import, merge, notes, tags, households,
  // documents and membership changes.
  people: peopleOperatorRouter,
  teamBoard: teamBoardRouter,
  // A coach with only a name (./routers/guest-coaches.ts).
  guestCoaches: guestCoachesRouter,
  // H-REPORTS: the club's reports for a period (./routers/reports.ts).
  reports: reportsOperatorRouter,
  // H-MARKETING: audiences and campaigns (./routers/marketing.ts).
  marketing: marketingOperatorRouter,
  // LIVE-API: the event-day desk, results, courts, calls (./routers/live.ts).
  live: liveOperatorRouter,
  // CHECKIN: one scan of a pass checks a person in to the right thing.
  checkIn: checkInOperatorRouter,
  // ARRIVAL: who's coming to a session; team arrivals at an event's desk.
  arrival: arrivalOperatorRouter,
  // TEAMS-A: tryouts, the team builder, publishing, Pro's My teams.
  trainingTeams: trainingTeamsOperatorRouter,
  sharedBookings: sharedBookingsOperatorRouter,
  // Flat, so Ask Duna can read it ("who still owes for tonight?").
  whoStillOwes: whoStillOwesProcedure,
  // MOMENTS: staff moments for the club, shown once.
  moments: momentsOperatorRouter,
  leagues: leaguesOperatorRouter,
});

const agentConfirmationSchema = z.object({
  draftId: z.string().uuid(),
  confirmationNonce: z.string().uuid().optional(),
  idempotencyKey: z.string().uuid(),
});

const agentRouter = router({
  confirmAction: protectedProcedure
    .use(
      rateLimitMiddleware({
        id: "agent-confirmation",
        capacity: 20,
        refillPerMinute: 10,
      }),
    )
    .input(agentConfirmationSchema)
    .output(agentDraftSchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "agent.confirmAction",
        request: input,
        ctx,
        execute: async () =>
          confirmAgentAction({
            draftId: input.draftId,
            actorPersonId: ctx.actor!.personId,
            organizationId: ctx.actor!.organizationId,
            confirmationNonce: input.confirmationNonce,
            requestId: ctx.requestId,
            ipAddress: ctx.ipAddress,
            now: ctx.now,
          }),
      }),
    ),
});

const adminRouter = router({
  recruiting: recruitingAdminRouter,
  overview: adminProcedure
    .output(adminOverviewOutput)
    .query(() => getRepository().admin.overview()),
  predictionMarkets: adminProcedure
    .output(adminPredictionOverviewSchema)
    .query(({ ctx }) =>
      loadAdminPredictionOverview({
        canManage: ctx.actor!.roles.includes("super-admin"),
        now: ctx.now,
      }),
    ),
  updatePredictionMarketRules: superAdminProcedure
    .input(
      z.object({
        marketId: z.string().uuid(),
        resolutionCriteria: z.string().trim().min(12).max(4_000),
        resolutionSource: z.string().trim().min(5).max(2_000),
        closePolicy: z.string().trim().min(12).max(4_000),
        publicNote: z.string().trim().max(2_000).optional(),
        locksAt: z.iso.datetime().nullable().optional(),
        reason: z.string().trim().min(5).max(1_000),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        marketId: z.string().uuid(),
        version: z.number().int().positive(),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "admin.updatePredictionMarketRules",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await updatePredictionMarketRules({
              marketId: input.marketId,
              actorPersonId: ctx.actor!.personId,
              resolutionCriteria: input.resolutionCriteria,
              resolutionSource: input.resolutionSource,
              closePolicy: input.closePolicy,
              publicNote: input.publicNote,
              locksAt:
                input.locksAt === undefined
                  ? undefined
                  : input.locksAt === null
                    ? null
                    : new Date(input.locksAt),
              reason: input.reason,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  setPredictionMarketTradingStatus: superAdminProcedure
    .input(
      z.object({
        marketId: z.string().uuid(),
        action: z.enum(["lock", "reopen"]),
        reason: z.string().trim().min(5).max(1_000),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        marketId: z.string().uuid(),
        status: z.enum(["open", "locked"]),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "admin.setPredictionMarketTradingStatus",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await setPredictionMarketTradingStatus({
              marketId: input.marketId,
              action: input.action,
              actorPersonId: ctx.actor!.personId,
              reason: input.reason,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  settlePredictionMarket: superAdminProcedure
    .input(
      z.object({
        marketId: z.string().uuid(),
        resolvedSide: z.enum(["yes", "no"]),
        reason: z.string().trim().min(5).max(1_000),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(z.object({ marketId: z.string().uuid(), settled: z.boolean() }))
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "admin.settlePredictionMarket",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await settlePredictionMarket({
              marketId: input.marketId,
              resolvedSide: input.resolvedSide,
              actorPersonId: ctx.actor!.personId,
              reason: input.reason,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  recordManualProMatchResult: superAdminProcedure
    .input(
      z.object({
        matchId: z.string().uuid(),
        winnerSide: z.enum(["A", "B"]),
        sets: z
          .array(
            z.object({
              a: z.number().int().min(0).max(99),
              b: z.number().int().min(0).max(99),
            }),
          )
          .min(2)
          .max(5),
        sourceUrl: z.url().max(2_000).optional(),
        reason: z.string().trim().min(10).max(1_000),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        matchId: z.string().uuid(),
        winnerSide: z.enum(["A", "B"]),
        settledMarkets: z.number().int().nonnegative(),
        manualResult: z.object({
          winnerSide: z.enum(["A", "B"]),
          sets: z.array(z.object({ a: z.number(), b: z.number() })),
          reason: z.string(),
          sourceUrl: z.string().optional(),
          submittedByPersonId: z.string().uuid(),
          submittedAt: z.iso.datetime(),
        }),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "admin.recordManualProMatchResult",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await recordManualProMatchResult({
              ...input,
              actorPersonId: ctx.actor!.personId,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  settleResolvedPredictionMarkets: superAdminProcedure
    .input(
      z.object({
        reason: z.string().trim().min(10).max(1_000),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(z.object({ settled: z.number().int().nonnegative() }))
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "admin.settleResolvedPredictionMarkets",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await settleResolvedPredictionMarkets({
              limit: 1_000,
              actorPersonId: ctx.actor!.personId,
              reason: input.reason,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  videoOverview: adminProcedure
    .output(adminVideoOverviewOutput)
    .query(async ({ ctx }) => {
      try {
        return await loadAdminVideoOverview(
          ctx.now,
          ctx.actor.roles.includes("super-admin"),
        );
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  visionOverview: adminProcedure
    .output(adminVisionOverviewOutput)
    .query(async ({ ctx }) => {
      try {
        return await loadAdminVisionOverview(ctx.actor!);
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  visionImprovementProposals: superAdminProcedure
    .output(visionImprovementProposalQueueSchema)
    .query(async () => {
      try {
        return await loadVisionImprovementProposalQueue();
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  processVisionImprovementProposals: superAdminProcedure
    .input(
      z.object({
        limit: z.number().int().min(1).max(20).optional(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        processed: z.number().int().nonnegative(),
        succeeded: z.number().int().nonnegative(),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "admin.processVisionImprovementProposals",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await processQueuedVisionImprovementProposals({
              limit: input.limit ?? 10,
              now: ctx.now,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  reviewVisionImprovementProposal: superAdminProcedure
    .input(
      z.object({
        proposalId: z.string().uuid(),
        decision: z.enum(["approved", "rejected"]),
        notes: z.string().trim().min(8).max(1_000),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        id: z.string().uuid(),
        decision: z.enum(["approved", "rejected"]),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "admin.reviewVisionImprovementProposal",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await reviewVisionImprovementProposal({
              actor: ctx.actor!,
              proposalId: input.proposalId,
              decision: input.decision,
              notes: input.notes,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  people: superAdminProcedure
    .input(
      z.object({
        query: z.string().trim().max(120).optional(),
        page: z.number().int().positive().max(10_000).optional(),
      }),
    )
    .output(superAdminPeopleOverviewSchema)
    .query(async ({ input, ctx }) => {
      try {
        return await loadSuperAdminPeopleOverview({
          query: input.query,
          page: input.page,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  person: superAdminProcedure
    .input(z.object({ personId: z.string().uuid() }))
    .output(superAdminPersonProfileSchema.nullable())
    .query(async ({ input }) => {
      try {
        return await loadSuperAdminPersonProfile(input.personId);
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  assignPersonToEvent: superAdminProcedure
    .use(
      rateLimitMiddleware({
        id: "super-admin-assign-event",
        capacity: 40,
        refillPerMinute: 10,
      }),
    )
    .input(
      z.object({
        personId: z.string().uuid(),
        sessionId: z.string().uuid(),
        reason: z.string().trim().min(10).max(500),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(superAdminMutationResultSchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "admin.assignPersonToEvent",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await assignPersonToEvent({
              actor: ctx.actor!,
              personId: input.personId,
              sessionId: input.sessionId,
              reason: input.reason,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  grantPersonOrganizationRole: superAdminProcedure
    .use(
      rateLimitMiddleware({
        id: "super-admin-person-organization-role",
        capacity: 40,
        refillPerMinute: 10,
      }),
    )
    .input(
      z.object({
        personId: z.string().uuid(),
        organizationId: z.string().uuid(),
        role: z.enum([
          "director",
          "manager",
          "coach",
          "front-desk",
          "accountant",
        ]),
        workerClassification: z.enum(["1099-contractor", "w2-employee"]),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(superAdminMutationResultSchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "admin.grantPersonOrganizationRole",
        request: input,
        ctx,
        execute: async () => {
          try {
            const result = await grantPersonOrganizationRole({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
            return {
              id: result.id,
              status: result.status,
              workosSync: result.workosSync,
            };
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  setPersonSuperAdmin: superAdminProcedure
    .use(
      rateLimitMiddleware({
        id: "super-admin-platform-role",
        capacity: 12,
        refillPerMinute: 3,
      }),
    )
    .input(
      z.object({
        personId: z.string().uuid(),
        enabled: z.boolean(),
        reason: z.string().trim().min(12).max(500),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(superAdminMutationResultSchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "admin.setPersonSuperAdmin",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await setPersonSuperAdmin({
              actor: ctx.actor!,
              personId: input.personId,
              enabled: input.enabled,
              reason: input.reason,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  prepareSuperAdminRefund: superAdminProcedure
    .use(
      rateLimitMiddleware({
        id: "super-admin-refund-review",
        capacity: 20,
        refillPerMinute: 5,
      }),
    )
    .input(
      z.object({
        personId: z.string().uuid(),
        orderId: z.string().uuid(),
        amountMinor: z.number().int().positive().max(100_000_000),
        disposition: z.enum(["original-payment", "organization-credit"]),
        credits: z.number().int().positive().max(1_000_000).optional(),
        reason: z.string().trim().min(12).max(1_000),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(superAdminRefundReviewSchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "admin.prepareSuperAdminRefund",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await prepareSuperAdminRefund({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  confirmSuperAdminRefund: superAdminProcedure
    .use(
      rateLimitMiddleware({
        id: "super-admin-refund-confirm",
        capacity: 10,
        refillPerMinute: 3,
      }),
    )
    .input(
      z.object({
        reviewId: z.string().uuid(),
        confirmationCode: z.string().trim().min(8).max(32),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(superAdminMutationResultSchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "admin.confirmSuperAdminRefund",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await confirmSuperAdminRefund({
              actor: ctx.actor!,
              reviewId: input.reviewId,
              confirmationCode: input.confirmationCode,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  registerVisionModel: superAdminProcedure
    .input(
      z.object({
        version: z.string().trim().min(3).max(80),
        bundleSha256: z.string().regex(/^[a-f0-9]{64}$/),
        bundleR2Prefix: z
          .string()
          .trim()
          .regex(/^vision-models\/[a-zA-Z0-9_./-]+\/$/),
        detectorFamily: z.string().trim().min(1).max(80),
        sourceLicense: z.string().trim().min(1).max(80),
        manifest: z.record(z.string(), z.unknown()),
        reason: z.string().trim().min(8).max(1_000),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(z.object({ id: z.string().uuid(), version: z.string() }))
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "admin.registerVisionModel",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await registerVisionModel({
              ...input,
              actor: ctx.actor!,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  requestVisionTraining: superAdminProcedure
    .input(
      z.object({
        requestedModelVersion: z.string().trim().min(3).max(80),
        datasetR2Key: z
          .string()
          .trim()
          .regex(/^vision-training\/datasets\/[a-zA-Z0-9_./-]+\.zip$/),
        baseModelVersion: z.string().trim().min(1).max(80).optional(),
        codeCommitSha: z.string().regex(/^[a-f0-9]{7,64}$/),
        budgetCents: z.number().int().min(100).max(100_000),
        reason: z.string().trim().min(8).max(1_000),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        id: z.string().uuid(),
        status: z.enum(["queued", "running"]),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "admin.requestVisionTraining",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await requestVisionTraining({
              ...input,
              actor: ctx.actor!,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  requestVisionBenchmark: superAdminProcedure
    .input(
      z.object({
        modelId: z.string().uuid(),
        benchmarkId: z.string().trim().min(3).max(120),
        datasetManifestR2Key: z
          .string()
          .trim()
          .regex(/^vision-benchmarks\/[a-zA-Z0-9_./-]+\.json$/),
        reason: z.string().trim().min(8).max(1_000),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(z.object({ id: z.string().uuid(), status: z.literal("running") }))
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "admin.requestVisionBenchmark",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await requestVisionBenchmark({
              ...input,
              actor: ctx.actor!,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  reviewVisionModel: superAdminProcedure
    .input(
      z.object({
        modelId: z.string().uuid(),
        stage: z.enum(["shadow", "production", "rollback"]),
        decision: z.enum(["approved", "rejected"]),
        notes: z.string().trim().min(8).max(1_000),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        modelId: z.string().uuid(),
        status: z.string(),
        approvalsNeeded: z.number().int().nonnegative(),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "admin.reviewVisionModel",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await reviewVisionModel({
              ...input,
              actor: ctx.actor!,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  reviewVisionCalibrationSample: superAdminProcedure
    .input(
      z.object({
        sampleId: z.string().uuid(),
        decision: z.enum(["approved", "rejected"]),
        notes: z.string().trim().min(8).max(1_000),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        id: z.string().uuid(),
        status: z.enum(["approved", "rejected"]),
        reviewedAt: z.iso.datetime(),
        approvedForTrainingAt: z.iso.datetime().optional(),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "admin.reviewVisionCalibrationSample",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await reviewVisionCalibrationSample({
              actor: ctx.actor!,
              sampleId: input.sampleId,
              decision: input.decision,
              notes: input.notes,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  grantComplimentaryDunaPlus: superAdminProcedure
    .input(
      z.object({
        email: z.string().trim().email().max(320),
        startsAt: z.iso.datetime(),
        endsAt: z.iso.datetime().optional(),
        reason: z.string().trim().min(8).max(500),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(dunaPlusGrantSchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "admin.grantComplimentaryDunaPlus",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await grantComplimentaryDunaPlus({
              actor: ctx.actor!,
              email: input.email,
              startsAt: new Date(input.startsAt),
              endsAt: input.endsAt ? new Date(input.endsAt) : undefined,
              reason: input.reason,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  revokeComplimentaryDunaPlus: superAdminProcedure
    .input(
      z.object({
        grantId: z.string().uuid(),
        reason: z.string().trim().min(8).max(500),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(dunaPlusGrantSchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "admin.revokeComplimentaryDunaPlus",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await revokeComplimentaryDunaPlus({
              actor: ctx.actor!,
              grantId: input.grantId,
              reason: input.reason,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  grantVideoAllowance: superAdminProcedure
    .use(
      rateLimitMiddleware({
        id: "admin-video-allowance-grant",
        capacity: 40,
        refillPerMinute: 10,
        scope: "actor",
      }),
    )
    .input(
      z
        .object({
          scopeOrganizationId: z.string().uuid(),
          targetType: z.enum(["organization", "person"]),
          targetId: z.string().uuid(),
          uploadSeconds: z
            .number()
            .int()
            .min(0)
            .max(10_000 * 60 * 60),
          liveSeconds: z
            .number()
            .int()
            .min(0)
            .max(10_000 * 60 * 60),
          cadence: z.enum(["current-period", "recurring"]),
          reason: z.string().trim().min(10).max(500),
          confirmed: z.literal(true),
          idempotencyKey: z.string().uuid(),
        })
        .refine((value) => value.uploadSeconds > 0 || value.liveSeconds > 0, {
          message: "Add upload hours, live-stream hours, or both.",
          path: ["uploadSeconds"],
        }),
    )
    .output(videoAllowanceGrantSchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "admin.grantVideoAllowance",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await grantVideoAllowance({
              actor: ctx.actor!,
              scopeOrganizationId: input.scopeOrganizationId,
              targetType: input.targetType,
              targetId: input.targetId,
              uploadSeconds: input.uploadSeconds,
              liveSeconds: input.liveSeconds,
              cadence: input.cadence,
              reason: input.reason,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  revokeVideoAllowance: superAdminProcedure
    .use(
      rateLimitMiddleware({
        id: "admin-video-allowance-revoke",
        capacity: 40,
        refillPerMinute: 10,
        scope: "actor",
      }),
    )
    .input(
      z.object({
        scopeOrganizationId: z.string().uuid(),
        grantId: z.string().uuid(),
        reason: z.string().trim().min(10).max(500),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(videoAllowanceGrantSchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "admin.revokeVideoAllowance",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await revokeVideoAllowance({
              actor: ctx.actor!,
              scopeOrganizationId: input.scopeOrganizationId,
              grantId: input.grantId,
              reason: input.reason,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  updateVideoQuotaPolicy: superAdminProcedure
    .input(
      z.object({
        personId: z.string().uuid().optional(),
        monthlyLiveSeconds: z
          .number()
          .int()
          .min(0)
          .max(31 * 24 * 60 * 60),
        monthlyUploadSeconds: z
          .number()
          .int()
          .min(0)
          .max(31 * 24 * 60 * 60),
        enforceLiveLimit: z.boolean(),
        enforceUploadLimit: z.boolean(),
        reason: z.string().trim().min(8).max(500),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        monthlyLiveSeconds: z.number().int().nonnegative(),
        monthlyUploadSeconds: z.number().int().nonnegative(),
        enforceLiveLimit: z.boolean(),
        enforceUploadLimit: z.boolean(),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "admin.updateVideoQuotaPolicy",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await updateVideoQuotaPolicy({
              ...input,
              actor: ctx.actor!,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  sandData: superAdminProcedure.query(async () => {
    try {
      return await loadSandDataOverview();
    } catch (error) {
      return throwDomainError(error);
    }
  }),
  updateScraperControl: superAdminProcedure
    .input(
      z.object({
        source: z.enum([
          "bvbinfo",
          "volleyball-life",
          "fivb-12ndr",
          "volleyball-world",
          "avp-league",
          "avp-tournaments",
        ]),
        enabled: z.boolean(),
        engine: z.enum(["auto", "native", "firecrawl"]),
        minRequestIntervalMs: z.number().int().min(250).max(3_600_000),
        maxRequestsPerHour: z.number().int().min(1).max(10_000),
        linkedPlayerActiveRefreshHours: z
          .number()
          .int()
          .min(1)
          .max(720)
          .optional(),
        linkedPlayerIdleRefreshHours: z
          .number()
          .int()
          .min(1)
          .max(8_760)
          .optional(),
        activePlayerWindowDays: z.number().int().min(1).max(365).optional(),
        activeEventRefreshMinutes: z
          .number()
          .int()
          .min(5)
          .max(10_080)
          .optional(),
        completedEventGraceHours: z.number().int().min(0).max(720).optional(),
        liveTransportEnabled: z.boolean(),
        liveRefreshSeconds: z.number().int().min(60).max(3_600).optional(),
        liveRestFallbackSeconds: z.number().int().min(15).max(300).optional(),
        firecrawlCacheTtlSeconds: z
          .number()
          .int()
          .min(0)
          .max(604_800)
          .optional(),
        firecrawlChangeTracking: z.boolean(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      try {
        return await updateScraperControl({
          ...input,
          actor: ctx.actor!,
          requestId: ctx.requestId,
          ipAddress: ctx.ipAddress,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  smokeTestScraper: superAdminProcedure
    .use(
      rateLimitMiddleware({
        id: "superadmin-scraper-smoke-test",
        capacity: 5,
        refillPerMinute: 0.2,
      }),
    )
    .input(
      z.object({
        source: z.enum([
          "bvbinfo",
          "volleyball-life",
          "fivb-12ndr",
          "volleyball-world",
          "avp-league",
          "avp-tournaments",
        ]),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      try {
        return await smokeTestScraper({
          ...input,
          actor: ctx.actor!,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  playerIntelligence: superAdminProcedure
    .input(
      z
        .object({
          page: z.number().int().min(1).default(1),
          pageSize: z.number().int().min(10).max(50).default(25),
          query: z.string().trim().max(100).optional(),
          gender: z.enum(["men", "women"]).optional(),
          status: z
            .enum(["all", "not-started", "review", "published", "failed"])
            .default("all"),
        })
        .default({ page: 1, pageSize: 25, status: "all" }),
    )
    .query(async ({ input }) => {
      try {
        return await loadPlayerIntelligenceAdmin(input);
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  playerIntelligenceDetail: superAdminProcedure
    .input(z.object({ personId: z.string().uuid() }))
    .query(async ({ input }) => {
      try {
        return await loadPlayerIntelligenceDetail(input.personId);
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  researchPlayerProfile: superAdminProcedure
    .use(
      rateLimitMiddleware({
        id: "admin-player-intelligence-research",
        capacity: 8,
        refillPerMinute: 1,
      }),
    )
    .input(
      z.object({
        personId: z.string().uuid(),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "admin.researchPlayerProfile",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await researchPlayerProfile({
              actor: ctx.actor!,
              personId: input.personId,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  updatePlayerIdentity: superAdminProcedure
    .input(
      z.object({
        personId: z.string().uuid(),
        displayName: z.string().trim().min(2).max(120),
        handle: z
          .string()
          .trim()
          .toLowerCase()
          .min(3)
          .max(48)
          .regex(
            /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
            "Handle can use lowercase letters, numbers, and single hyphens.",
          ),
        givenName: z.string().trim().max(80).optional(),
        familyName: z.string().trim().max(80).optional(),
        homeMarket: z.string().trim().max(120).optional(),
        heightMillimeters: z.number().int().min(600).max(2_600).optional(),
        reason: z.string().trim().min(10).max(500),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "admin.updatePlayerIdentity",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await updatePlayerIdentity({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  researchRankedPlayers: superAdminProcedure
    .use(
      rateLimitMiddleware({
        id: "admin-player-intelligence-batch-research",
        capacity: 2,
        refillPerMinute: 0.1,
      }),
    )
    .input(
      z.object({
        limit: z.number().int().min(1).max(10).default(4),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "admin.researchRankedPlayers",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await researchRankedPlayers({
              limit: input.limit,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  savePlayerPublicProfile: superAdminProcedure
    .input(
      z.object({
        personId: z.string().uuid(),
        publicationStatus: z.enum(["draft", "published"]),
        shortBio: z.string().trim().max(700).optional(),
        biography: z.string().trim().max(2_500).optional(),
        countryCode: z.string().trim().min(2).max(3).optional(),
        hometown: z.string().trim().max(180).optional(),
        collegeName: z.string().trim().max(180).optional(),
        collegeLogoUrl: publicHttpsUrlSchema.optional(),
        playingRole: z.string().trim().max(80).optional(),
        cutoutImageUrl: publicHttpsUrlSchema.optional(),
        heroImageUrl: publicHttpsUrlSchema.optional(),
        heroVideoUrl: publicHttpsUrlSchema.optional(),
        imageAlt: z.string().trim().max(240).optional(),
        careerStats: z.object({
          events: z.number().int().nonnegative().optional(),
          wins: z.number().int().nonnegative().optional(),
          podiums: z.number().int().nonnegative().optional(),
          gold: z.number().int().nonnegative().optional(),
          silver: z.number().int().nonnegative().optional(),
          bronze: z.number().int().nonnegative().optional(),
          earningsMinor: z.number().int().nonnegative().optional(),
          earningsCurrency: z.string().trim().length(3).optional(),
        }),
        links: z
          .array(
            z.object({
              label: z.string().trim().min(1).max(120),
              url: publicHttpUrlSchema,
              kind: z.enum(["website", "instagram", "youtube", "news"]),
            }),
          )
          .max(20),
        news: z
          .array(
            z.object({
              title: z.string().trim().min(1).max(240),
              url: publicHttpUrlSchema,
              publisher: z.string().trim().max(120).optional(),
              publishedAt: z.string().trim().max(32).optional(),
            }),
          )
          .max(20),
        reason: z.string().trim().min(10).max(500),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "admin.savePlayerPublicProfile",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await savePlayerPublicProfile({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  reviewPlayerMediaWorkflow: superAdminProcedure
    .input(
      z.object({
        workflowId: z.string().uuid(),
        decision: z.enum(["review", "published", "rejected"]),
        outputs: z
          .array(
            z.object({
              url: publicHttpsUrlSchema,
              kind: z.enum(["cutout", "poster", "background"]),
              jobId: z.string().trim().max(200).optional(),
            }),
          )
          .max(8),
        reason: z.string().trim().min(10).max(500),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "admin.reviewPlayerMediaWorkflow",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await reviewPlayerMediaWorkflow({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  reviewMatchHistoryDispute: adminProcedure
    .input(
      z.object({
        disputeId: z.string().uuid(),
        decision: z.enum(["upheld", "rejected"]),
        resolutionNotes: z.string().trim().min(8).max(2_000),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      try {
        return await reviewMatchHistoryDispute({
          actor: ctx.actor!,
          disputeId: input.disputeId,
          decision: input.decision,
          resolutionNotes: input.resolutionNotes,
          requestId: ctx.requestId,
          ipAddress: ctx.ipAddress,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  sandPlayerSearch: adminProcedure
    .input(z.object({ query: z.string().trim().min(2).max(80) }))
    .query(async ({ input }) => {
      try {
        return await searchDunaPlayers(input.query);
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  importSandSource: adminProcedure
    .use(
      rateLimitMiddleware({
        id: "admin-sand-source-import",
        capacity: 20,
        refillPerMinute: 2,
      }),
    )
    .input(
      z.object({
        source: z.enum([
          "bvbinfo",
          "volleyball-life",
          "fivb-12ndr",
          "avp-league",
          "avp-tournaments",
        ]),
        externalId: z.string().trim().min(1).max(400),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      try {
        return await importSandSource({
          ...input,
          actor: ctx.actor!,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  refreshFivbIndex: adminProcedure
    .use(
      rateLimitMiddleware({
        id: "admin-fivb-index-refresh",
        capacity: 4,
        refillPerMinute: 1,
      }),
    )
    .input(
      z
        .object({
          season: z.number().int().min(1990).max(2100).optional(),
        })
        .optional(),
    )
    .mutation(async ({ input, ctx }) => {
      try {
        const index = await refreshFivbEventIndex({
          season: input?.season,
          actor: ctx.actor!,
          now: ctx.now,
        });
        const details = await refreshActiveFivbEvents({
          limit: 4,
          now: ctx.now,
        });
        return { ...index, details };
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  refreshWorldRankings: adminProcedure
    .use(
      rateLimitMiddleware({
        id: "admin-world-rankings-refresh",
        capacity: 4,
        refillPerMinute: 1,
      }),
    )
    .mutation(async ({ ctx }) => {
      try {
        return await refreshWorldRankings({
          actor: ctx.actor!,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  approveReadyImportedMatches: adminProcedure
    .use(
      rateLimitMiddleware({
        id: "admin-imported-backfill-approval",
        capacity: 1,
        refillPerMinute: 0.05,
      }),
    )
    .input(
      z.object({
        limit: z.number().int().min(1).max(5_000).default(5_000),
        reason: z.string().trim().min(10).max(500),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      try {
        return await approveReadyImportedMatches({
          ...input,
          actor: ctx.actor!,
          requestId: ctx.requestId,
          ipAddress: ctx.ipAddress,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  refreshAvpLeague: adminProcedure
    .use(
      rateLimitMiddleware({
        id: "admin-avp-league-refresh",
        capacity: 4,
        refillPerMinute: 1,
      }),
    )
    .input(
      z
        .object({
          season: z.number().int().min(2000).max(2100).optional(),
        })
        .optional(),
    )
    .mutation(async ({ input, ctx }) => {
      try {
        return await refreshAvpLeague({
          season: input?.season,
          actor: ctx.actor!,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  refreshAvpTournaments: adminProcedure
    .use(
      rateLimitMiddleware({
        id: "admin-avp-tournaments-refresh",
        capacity: 4,
        refillPerMinute: 1,
      }),
    )
    .input(
      z
        .object({
          season: z.number().int().min(2000).max(2100).optional(),
        })
        .optional(),
    )
    .mutation(async ({ input, ctx }) => {
      try {
        return await refreshAvpTournaments({
          season: input?.season,
          actor: ctx.actor!,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  professionalEventMediaUploadContext: adminProcedure
    .input(z.object({ professionalEventId: z.string().uuid() }))
    .query(async ({ input, ctx }) => {
      try {
        return await loadProfessionalEventMediaUploadContext({
          ...input,
          actor: ctx.actor!,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  saveProfessionalEventEditorial: adminProcedure
    .input(
      z.object({
        professionalEventId: z.string().uuid(),
        overrides: z.object({
          name: z.string().trim().min(2).max(180).optional(),
          location: z.string().trim().min(2).max(180).optional(),
          category: z.string().trim().min(2).max(100).optional(),
          startsOn: z.iso.date().optional(),
          endsOn: z.iso.date().optional(),
        }),
        summary: z.string().trim().max(1_500).optional(),
        venueName: z.string().trim().max(180).optional(),
        venueAddress: z.string().trim().max(300).optional(),
        venue: z
          .object({
            googlePlaceId: z.string().trim().max(256).optional(),
            googleMapsUri: z.url().optional(),
            formattedAddress: z.string().trim().max(320).optional(),
            addressLine1: z.string().trim().max(180).optional(),
            addressLine2: z.string().trim().max(180).optional(),
            locality: z.string().trim().max(120).optional(),
            administrativeArea: z.string().trim().max(120).optional(),
            postalCode: z.string().trim().max(32).optional(),
            countryCode: z.string().trim().length(2).optional(),
            latitude: z.number().min(-90).max(90).optional(),
            longitude: z.number().min(-180).max(180).optional(),
          })
          .refine(
            (value) =>
              (value.latitude === undefined) ===
              (value.longitude === undefined),
            "Latitude and longitude must be supplied together.",
          )
          .optional(),
        timezone: z.string().trim().max(80).optional(),
        ticketUrl: z.url().optional(),
        reason: z.string().trim().min(10).max(500),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      try {
        return await saveProfessionalEventEditorial({
          ...input,
          actor: ctx.actor!,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  researchProfessionalEvent: adminProcedure
    .use(
      rateLimitMiddleware({
        id: "admin-professional-event-research",
        capacity: 8,
        refillPerMinute: 1,
      }),
    )
    .input(z.object({ professionalEventId: z.string().uuid() }))
    .mutation(async ({ input, ctx }) => {
      try {
        return await researchProfessionalEvent({
          ...input,
          actor: ctx.actor!,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  applyProfessionalEventResearch: adminProcedure
    .input(
      z.object({
        professionalEventId: z.string().uuid(),
        proposalId: z.string().uuid(),
        reason: z.string().trim().min(10).max(500),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      try {
        return await applyProfessionalEventResearch({
          ...input,
          actor: ctx.actor!,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  saveProfessionalEventMedia: adminProcedure
    .input(
      z.object({
        professionalEventId: z.string().uuid(),
        kind: z.enum(["poster", "hero-image", "hero-video"]),
        url: z.url(),
        posterUrl: z.url().optional(),
        alt: z.string().trim().min(2).max(240),
        caption: z.string().trim().max(500).optional(),
        featured: z.boolean(),
        reason: z.string().trim().min(10).max(500),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      try {
        return await saveProfessionalEventMedia({
          ...input,
          actor: ctx.actor!,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  removeProfessionalEventMedia: adminProcedure
    .input(
      z.object({
        professionalEventId: z.string().uuid(),
        mediaId: z.string().uuid(),
        reason: z.string().trim().min(10).max(500),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      try {
        return await removeProfessionalEventMedia({
          ...input,
          actor: ctx.actor!,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  saveProfessionalMatchSchedule: adminProcedure
    .input(
      z.object({
        professionalEventId: z.string().uuid(),
        importedMatchId: z.string().uuid().optional(),
        gender: z.enum(["men", "women"]),
        teamAName: z.string().trim().min(2).max(120),
        teamBName: z.string().trim().min(2).max(120),
        localStartsAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/),
        timezone: z.string().trim().min(2).max(80),
        roundLabel: z.string().trim().max(120).optional(),
        court: z.string().trim().max(120).optional(),
        reason: z.string().trim().min(10).max(500),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      try {
        return await saveProfessionalMatchSchedule({
          ...input,
          actor: ctx.actor!,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  saveProfessionalWatchOption: adminProcedure
    .input(
      z.object({
        professionalEventId: z.string().uuid(),
        importedMatchId: z.string().uuid().optional(),
        kind: z.enum(["vbtv", "youtube", "live-tv"]),
        label: z.string().trim().max(100).optional(),
        url: z.url().optional(),
        channelName: z.string().trim().max(100).optional(),
        reason: z.string().trim().min(10).max(500),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      try {
        return await saveProfessionalWatchOption({
          ...input,
          actor: ctx.actor!,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  saveAvpRosterAssignment: adminProcedure
    .input(
      z.object({
        season: z.number().int().min(2000).max(2100),
        teamName: z.string().trim().min(2).max(120),
        gender: z.enum(["men", "women"]),
        displayName: z.string().trim().min(2).max(120),
        personId: z.string().uuid(),
        role: z.enum(["starter", "substitute"]),
        effectiveFrom: z.iso.date().optional(),
        effectiveTo: z.iso.date().optional(),
        replacesExternalPersonId: z.string().trim().max(300).optional(),
        reason: z.string().trim().min(10).max(500),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      try {
        return await saveAvpRosterAssignment({
          ...input,
          actor: ctx.actor!,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  removeProfessionalWatchOption: adminProcedure
    .input(
      z.object({
        professionalEventId: z.string().uuid(),
        importedMatchId: z.string().uuid().optional(),
        optionId: z.string().trim().min(1).max(100),
        reason: z.string().trim().min(10).max(500),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      try {
        return await removeProfessionalWatchOption({
          ...input,
          actor: ctx.actor!,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  linkSandPlayer: adminProcedure
    .input(
      z.object({
        externalProfileId: z.string().uuid(),
        personId: z.string().uuid(),
        reason: z.string().trim().min(10).max(500),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      try {
        return await linkExternalPlayer({
          ...input,
          actor: ctx.actor!,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  approveSandMatch: adminProcedure
    .input(
      z.object({
        importedMatchId: z.string().uuid(),
        reason: z.string().trim().min(10).max(500),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      try {
        return await approveImportedMatch({
          ...input,
          actor: ctx.actor!,
          requestId: ctx.requestId,
          ipAddress: ctx.ipAddress,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  reviewSandMatch: adminProcedure
    .input(
      z.object({
        importedMatchId: z.string().uuid(),
        decision: z.enum(["rejected", "excluded", "duplicate"]),
        reason: z.string().trim().min(10).max(500),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      try {
        return await rejectImportedMatch({
          ...input,
          actor: ctx.actor!,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  /** Pro results desk: counts, link suggestions, matches that need a person, recent auto-approvals. */
  proResults: superAdminProcedure.query(async ({ ctx }) => {
    try {
      return await loadProResultsReview({ actor: ctx.actor!, now: ctx.now });
    } catch (error) {
      return throwDomainError(error);
    }
  }),
  runProAutomation: superAdminProcedure
    .use(
      rateLimitMiddleware({
        id: "admin-pro-automation-run",
        capacity: 2,
        refillPerMinute: 0.2,
      }),
    )
    .input(
      z
        .object({
          approvalLimit: z.number().int().min(1).max(400).default(400),
        })
        .optional(),
    )
    .mutation(async ({ input, ctx }) => {
      try {
        return await runProAutomationBackfill({
          actor: ctx.actor!,
          requestId: ctx.requestId,
          approvalLimit: input?.approvalLimit,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  acceptProPlayerSuggestion: superAdminProcedure
    .input(
      z.object({
        externalProfileId: z.string().uuid(),
        personId: z.string().uuid(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      try {
        return await acceptIdentitySuggestion({
          ...input,
          actor: ctx.actor!,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  rejectProPlayerSuggestion: superAdminProcedure
    .input(
      z.object({
        externalProfileId: z.string().uuid(),
        personId: z.string().uuid(),
        reason: z.string().trim().max(500).optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      try {
        return await rejectIdentitySuggestion({
          ...input,
          actor: ctx.actor!,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  bulkAcceptProPlayerSuggestions: superAdminProcedure
    .use(
      rateLimitMiddleware({
        id: "admin-pro-bulk-accept",
        capacity: 3,
        refillPerMinute: 1,
      }),
    )
    .input(
      z.object({
        minScoreBps: z.number().int().min(8_000).max(10_000),
        limit: z.number().int().min(1).max(100).default(100),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      try {
        return await bulkAcceptIdentitySuggestions({
          ...input,
          actor: ctx.actor!,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  linkProMatchSeat: superAdminProcedure
    .input(
      z.object({
        importedMatchId: z.string().uuid(),
        externalPersonId: z.string().trim().min(1).max(200),
        personId: z.string().uuid(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      try {
        return await linkImportedMatchSeat({
          ...input,
          actor: ctx.actor!,
          requestId: ctx.requestId,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  undoProAutoApproval: superAdminProcedure
    .input(
      z.object({
        importedMatchId: z.string().uuid(),
        reason: z.string().trim().min(10).max(500),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      try {
        return await undoAutoApproval({
          ...input,
          actor: ctx.actor!,
          requestId: ctx.requestId,
          ipAddress: ctx.ipAddress,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  previewSandProfileMerge: adminProcedure
    .input(
      z.object({
        profileAId: z.string().uuid(),
        profileBId: z.string().uuid(),
      }),
    )
    .query(async ({ input, ctx }) => {
      try {
        return await loadPlayerMergePreview({
          ...input,
          actor: ctx.actor!,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  mergeSandProfiles: adminProcedure
    .input(
      z.object({
        sourcePersonId: z.string().uuid(),
        targetPersonId: z.string().uuid(),
        fieldChoices: z
          .record(
            z.string(),
            z.enum(["source", "target", "combine", "discard"]),
          )
          .optional(),
        reason: z.string().trim().min(10).max(500),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      try {
        return await mergeUnclaimedProfile({
          ...input,
          actor: ctx.actor!,
          requestId: ctx.requestId,
          ipAddress: ctx.ipAddress,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  reviewProfileClaim: adminProcedure
    .input(
      z.object({
        jobId: z.string().uuid(),
        decision: z.enum(["approved", "rejected"]),
        officialProfileMatched: z.boolean(),
        reason: z.string().trim().min(12).max(1_000),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      try {
        return await reviewProfileClaim({
          ...input,
          actor: ctx.actor!,
          requestId: ctx.requestId,
          ipAddress: ctx.ipAddress,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  evaluateRating: adminProcedure.mutation(async ({ ctx }) => {
    try {
      return await evaluateCurrentRating({
        actor: ctx.actor!,
        now: ctx.now,
      });
    } catch (error) {
      return throwDomainError(error);
    }
  }),
  createRatingConfiguration: adminProcedure
    .input(
      z.object({
        name: z.string().trim().min(3).max(100),
        parameters: z.record(
          z.string(),
          z.union([z.number(), z.boolean(), z.string()]),
        ),
        notes: z.string().trim().max(1_000).optional(),
        activate: z.boolean(),
        reason: z.string().trim().min(10).max(500),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      try {
        return await createRatingConfiguration({
          ...input,
          actor: ctx.actor!,
          now: ctx.now,
        });
      } catch (error) {
        return throwDomainError(error);
      }
    }),
  organization: adminProcedure
    .input(z.object({ organizationId: z.string().uuid() }))
    .output(adminOrganizationDetailSchema.nullable())
    .query(async ({ input, ctx }) => {
      const detail = await getRepository().admin.organization(
        input.organizationId,
      );
      return detail
        ? {
            ...detail,
            canManageCommission:
              ctx.actor?.roles.includes("super-admin") ?? false,
          }
        : null;
    }),
  updateOrganizationCommission: superAdminProcedure
    .input(
      z
        .object({
          organizationId: z.string().uuid(),
          usePlanDefault: z.boolean(),
          overrideRateBps: z.number().int().min(0).max(2_500).optional(),
          reason: z.string().trim().min(10).max(500),
          confirmed: z.literal(true),
          idempotencyKey: z.string().uuid(),
        })
        .refine(
          (value) =>
            value.usePlanDefault || value.overrideRateBps !== undefined,
          {
            message: "A custom organization commission rate is required.",
            path: ["overrideRateBps"],
          },
        ),
    )
    .output(organizationCommissionPolicySchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "admin.updateOrganizationCommission",
        request: input,
        ctx,
        execute: () =>
          updateOrganizationCommissionOverride({
            actor: ctx.actor!,
            organizationId: input.organizationId,
            overrideRateBps: input.usePlanDefault
              ? undefined
              : input.overrideRateBps,
            reason: input.reason,
            requestId: ctx.requestId,
            ipAddress: ctx.ipAddress,
            now: ctx.now,
          }),
      }),
    ),
  updateOrganizationPlanPolicy: superAdminProcedure
    .use(
      rateLimitMiddleware({
        id: "admin-organization-plan-policy",
        capacity: 20,
        refillPerMinute: 5,
        scope: "actor",
      }),
    )
    .input(
      z
        .object({
          organizationId: z.string().uuid(),
          accessMode: z.enum(["admin-assigned", "billing-managed"]),
          plan: z.enum(["coach", "small-club", "club"]),
          synchronizeStripe: z.boolean(),
          discountMode: z.enum(["preserve", "clear", "apply"]),
          discountPercentBps: z.number().int().min(1).max(10_000).optional(),
          discountDuration: z.enum(["once", "repeating", "forever"]).optional(),
          discountMonths: z.number().int().min(1).max(36).optional(),
          reason: z.string().trim().min(10).max(500),
          confirmed: z.literal(true),
          idempotencyKey: z.string().uuid(),
        })
        .superRefine((value, context) => {
          if (!value.synchronizeStripe && value.discountMode !== "preserve") {
            context.addIssue({
              code: "custom",
              message:
                "Stripe synchronization is required to change a discount.",
              path: ["discountMode"],
            });
          }
          if (
            value.discountMode === "apply" &&
            (!value.discountPercentBps || !value.discountDuration)
          ) {
            context.addIssue({
              code: "custom",
              message: "A discount percentage and duration are required.",
              path: ["discountPercentBps"],
            });
          }
          if (
            value.discountMode === "apply" &&
            value.discountDuration === "repeating" &&
            !value.discountMonths
          ) {
            context.addIssue({
              code: "custom",
              message: "Choose how many months the discount should repeat.",
              path: ["discountMonths"],
            });
          }
        }),
    )
    .output(organizationPlanPolicySchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "admin.updateOrganizationPlanPolicy",
        request: input,
        ctx,
        execute: () =>
          updateOrganizationPlanPolicy({
            actor: ctx.actor!,
            organizationId: input.organizationId,
            accessMode: input.accessMode,
            plan: input.plan,
            synchronizeStripe: input.synchronizeStripe,
            discount:
              input.discountMode === "apply"
                ? {
                    mode: "apply",
                    percentBps: input.discountPercentBps!,
                    duration: input.discountDuration!,
                    months:
                      input.discountDuration === "repeating"
                        ? input.discountMonths
                        : undefined,
                  }
                : { mode: input.discountMode },
            reason: input.reason,
            requestId: ctx.requestId,
            ipAddress: ctx.ipAddress,
            now: ctx.now,
            idempotencyKey: input.idempotencyKey,
          }),
      }),
    ),
  setWebsiteComp: superAdminProcedure
    .use(
      rateLimitMiddleware({
        id: "admin-website-comp",
        capacity: 20,
        refillPerMinute: 5,
        scope: "actor",
      }),
    )
    .input(
      z.object({
        organizationId: z.string().uuid(),
        comped: z.boolean(),
        reason: z.string().trim().min(10).max(500),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(clubWebsitePlanSchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "admin.setWebsiteComp",
        request: input,
        ctx,
        execute: () =>
          setClubWebsiteComp({
            actor: ctx.actor!,
            organizationId: input.organizationId,
            comped: input.comped,
            reason: input.reason,
            requestId: ctx.requestId,
            ipAddress: ctx.ipAddress,
            now: ctx.now,
          }),
      }),
    ),
  grantOrganizationAccess: superAdminProcedure
    .use(
      rateLimitMiddleware({
        id: "admin-organization-access-grant",
        capacity: 40,
        refillPerMinute: 10,
        scope: "actor",
      }),
    )
    .input(
      z.object({
        organizationId: z.string().uuid(),
        email: z.email(),
        displayName: z.string().trim().min(2).max(120).optional(),
        role: z.enum([
          "director",
          "manager",
          "coach",
          "front-desk",
          "accountant",
        ]),
        workerClassification: z.enum(["1099-contractor", "w2-employee"]),
        deliveryMode: z.enum(["send", "link-only"]),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(
      z.object({
        id: z.string().uuid(),
        entity: z.enum(["staff-profile", "staff-invitation"]),
        status: z.enum(["granted", "invite-created"]),
        privateClaimLink: z.url().optional(),
        workosSync: z.enum(["synced", "not-linked"]),
      }),
    )
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "admin.grantOrganizationAccess",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await grantOrganizationAccess({
              actor: ctx.actor!,
              ...input,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  players: adminProcedure
    .input(
      z.object({
        query: z.string().trim().max(120).optional(),
        limit: z.number().int().min(1).max(100).default(30),
      }),
    )
    .output(z.array(personSummarySchema).readonly())
    .query(({ input }) =>
      getRepository().admin.players(input.query, input.limit),
    ),
  organizations: adminProcedure
    .output(z.array(organizationSummarySchema).readonly())
    .query(() => getRepository().admin.organizations()),
  queues: adminProcedure
    .output(z.array(adminQueueSchema).readonly())
    .query(() => getRepository().admin.queues()),
  audit: adminProcedure
    .output(z.array(auditEventSchema).readonly())
    .query(() => getRepository().admin.audit()),
  guardianships: adminProcedure
    .output(z.array(guardianReviewItemSchema).readonly())
    .query(({ ctx }) => loadGuardianReviewQueue({ demo: ctx.actor!.isDemo })),
  featureFlags: adminProcedure
    .output(featureFlagCollectionSchema)
    .query(({ ctx }) => loadFeatureFlags(ctx.actor!)),
  createFeatureFlag: adminProcedure
    .use(
      rateLimitMiddleware({
        id: "admin-feature-flag-create",
        capacity: 20,
        refillPerMinute: 5,
      }),
    )
    .input(
      z.object({
        key: z
          .string()
          .trim()
          .min(2)
          .max(96)
          .regex(
            /^[a-z0-9][a-zA-Z0-9._-]*$/,
            "Start with a lowercase letter or number; then use letters, numbers, dots, underscores, or hyphens.",
          ),
        organizationId: z.string().uuid().optional(),
        market: z.string().trim().min(2).max(96).optional(),
        enabled: z.boolean(),
        configuration: z.record(z.string(), z.unknown()),
        reason: z.string().trim().min(10).max(500),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(featureFlagSummarySchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "admin.createFeatureFlag",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await createFeatureFlag({
              actor: ctx.actor!,
              key: input.key,
              organizationId: input.organizationId,
              market: input.market,
              enabled: input.enabled,
              configuration: input.configuration,
              reason: input.reason,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  updateFeatureFlag: adminProcedure
    .use(
      rateLimitMiddleware({
        id: "admin-feature-flag-update",
        capacity: 30,
        refillPerMinute: 10,
      }),
    )
    .input(
      z.object({
        flagId: z.string().uuid(),
        enabled: z.boolean(),
        configuration: z.record(z.string(), z.unknown()),
        reason: z.string().trim().min(10).max(500),
        confirmed: z.literal(true),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(featureFlagSummarySchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "admin.updateFeatureFlag",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await updateFeatureFlag({
              actor: ctx.actor!,
              flagId: input.flagId,
              enabled: input.enabled,
              configuration: input.configuration,
              reason: input.reason,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  reviewGuardianship: adminProcedure
    .use(
      rateLimitMiddleware({
        id: "admin-guardianship-review",
        capacity: 30,
        refillPerMinute: 15,
      }),
    )
    .input(
      z.object({
        guardianId: z.string().uuid(),
        minorId: z.string().uuid(),
        decision: z.enum(["verified", "rejected"]),
        reason: z.string().trim().min(10).max(500),
        idempotencyKey: z.string().uuid(),
      }),
    )
    .output(guardianReviewResultSchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "admin.reviewGuardianship",
        request: input,
        ctx,
        execute: async () => {
          try {
            return await reviewGuardianship({
              actor: ctx.actor!,
              guardianId: input.guardianId,
              minorId: input.minorId,
              decision: input.decision,
              reason: input.reason,
              requestId: ctx.requestId,
              ipAddress: ctx.ipAddress,
              now: ctx.now,
            });
          } catch (error) {
            return throwDomainError(error);
          }
        },
      }),
    ),
  confirmAgentAction: adminProcedure
    .use(
      rateLimitMiddleware({
        id: "admin-agent-confirmation",
        capacity: 20,
        refillPerMinute: 10,
      }),
    )
    .input(agentConfirmationSchema)
    .output(agentDraftSchema)
    .mutation(({ input, ctx }) =>
      runIdempotentMutation({
        key: input.idempotencyKey,
        procedure: "admin.confirmAgentAction",
        request: input,
        ctx,
        execute: async () =>
          confirmAgentAction({
            draftId: input.draftId,
            actorPersonId: ctx.actor!.personId,
            organizationId: ctx.actor!.organizationId,
            confirmationNonce: input.confirmationNonce,
            requestId: ctx.requestId,
            ipAddress: ctx.ipAddress,
            now: ctx.now,
          }),
      }),
    ),
  toolRiskRegistry: adminProcedure
    .output(z.record(z.string(), z.enum(["read", "propose", "confirm-always"])))
    .query(() => toolRiskRegistry),
  // R3 seam: provider readiness (./routers/readiness.ts).
  readiness: readinessAdminRouter,
  // SITE-3: staff review of candidate venues (./routers/add-score.ts).
  addScore: addScoreAdminRouter,
  // STREAM-ALLOW: services a pasted stream link may come from (./routers/stream-hosts.ts).
  streamHosts: streamHostsAdminRouter,
  // VAULT: the video generation service's pasted connection (./routers/platform-secrets.ts).
  videoService: videoServiceAdminRouter,
  // Duna Rating: Super Admin match result edits (./routers/admin-matches.ts).
  matches: adminMatchesRouter,
  websites: websiteWorkspaceAdminRouter,
  // CLAIM-ID: request an ID check on a profile claim
  // (./routers/profile-claim-identity.ts).
  profileClaimIdentity: profileClaimIdentityAdminRouter,
});

/*
 * The app router's type is written as a composition of the sub-routers by
 * name. Inferred, the declaration wrote every procedure of every router out
 * inside one node, which the compiler caps (TS7056); written this way each
 * sub-router is its own declaration with its own budget.
 */
export type AppRouter = TRPCBuiltRouter<
  (typeof publicRouter)["_def"]["_config"]["$types"],
  TRPCDecorateCreateRouterOptions<{
    public: typeof publicRouter;
    player: typeof playerRouter;
    operator: typeof operatorRouter;
    agent: typeof agentRouter;
    admin: typeof adminRouter;
    messaging: typeof messagingRouter;
    demo: typeof demoRouter;
    demoViewAs: typeof demoViewAsRouter;
  }>
>;

export const appRouter: AppRouter = router({
  public: publicRouter,
  player: playerRouter,
  operator: operatorRouter,
  agent: agentRouter,
  admin: adminRouter,
  messaging: messagingRouter,
  demo: demoRouter,
  demoViewAs: demoViewAsRouter,
});

/*
 * Written against `AppRouter` by name: inferred, this declaration spelled the
 * whole router out a second time (half of router.d.ts).
 */
export const createCaller: TRPCRouterCaller<
  AppRouter["_def"]["_config"]["$types"],
  AppRouter["_def"]["record"]
> = createCallerFactory(appRouter);

export function lastScoringEventUndo(
  events: readonly ScoreEvent[],
  id: string,
  occurredAt: string,
) {
  return createUndoEvent(events, { id, occurredAt });
}
