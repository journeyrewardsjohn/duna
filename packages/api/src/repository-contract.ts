import type {
  AuditEvent,
  BookingSummary,
  EventSummary,
  MatchSummary,
  MembershipPlanId,
  Metric,
  OrganizationSummary,
  PersonSummary,
  VenueSummary,
  WalletEntry,
} from "@duna/core";
import type {
  OrganizationCommissionPolicy,
  OrganizationPlanPolicy,
} from "./organization-billing";
import type {
  CurrencyCode,
  OrderPricing,
  PricedOrderItem,
} from "@duna/pricing";

export type Awaitable<T> = T | Promise<T>;

export interface PlayerDashboard {
  readonly player: PersonSummary;
  readonly metrics: readonly Metric[];
  readonly bookings: readonly BookingSummary[];
  readonly events: readonly EventSummary[];
  readonly feed: readonly {
    readonly id: string;
    readonly eyebrow: string;
    readonly title: string;
    readonly body: string;
    readonly meta: string;
    readonly accent: string;
  }[];
  readonly recentMatches: readonly MatchSummary[];
  readonly walletBalanceMinor: number;
  readonly currency: "USD";
}

export interface PlayerWallet {
  readonly balanceMinor: number;
  readonly availableMinor: number;
  readonly pendingMinor: number;
  readonly currency: "USD";
  readonly entries: readonly WalletEntry[];
  readonly taxFormStatus: "not-required" | "pending" | "ready";
}

export interface AccountDeletionReadiness {
  readonly canRequestDeletion: boolean;
  readonly blockingReasons: readonly (
    | "cash-balance"
    | "pending-cash"
    | "active-subscription"
    | "owned-organization"
    | "account-data-unavailable"
  )[];
  readonly cash: {
    readonly availableMinor: number;
    readonly pendingMinor: number;
    readonly heldMinor: number;
    readonly currency: string;
  };
  readonly organizationCredits: readonly {
    readonly organizationId: string;
    readonly organizationName: string;
    readonly organizationSlug: string;
    readonly credits: number;
    readonly unit: string;
  }[];
  readonly totalOrganizationCredits: number;
  readonly activeSubscriptions: readonly {
    readonly membershipId: string;
    readonly name: string;
    readonly organizationName?: string;
    readonly cancelAtPeriodEnd: boolean;
  }[];
  readonly ownedOrganizations: readonly {
    readonly organizationId: string;
    readonly organizationName: string;
    readonly organizationSlug: string;
  }[];
}

export const unavailableAccountDeletionReadiness: AccountDeletionReadiness = {
  canRequestDeletion: false,
  blockingReasons: ["account-data-unavailable"],
  cash: {
    availableMinor: 0,
    pendingMinor: 0,
    heldMinor: 0,
    currency: "USD",
  },
  organizationCredits: [],
  totalOrganizationCredits: 0,
  activeSubscriptions: [],
  ownedOrganizations: [],
};

export interface PlayerSettings {
  readonly profile: {
    readonly person: PersonSummary;
    readonly email?: string;
    readonly phoneE164?: string;
    readonly visibility: "public" | "members" | "private";
    readonly locale: string;
    readonly measurementSystem: "imperial" | "metric";
    readonly ageBand: "unknown" | "under-13" | "teen" | "adult";
    readonly ageVerified: boolean;
    readonly birthDate?: string;
    readonly genderCategory?: string;
    readonly parentalConsentRecorded: boolean;
    readonly legalGivenName?: string;
    readonly legalMiddleName?: string;
    readonly legalFamilyName?: string;
    readonly heightMillimeters?: number;
    readonly playingExperience:
      | "not-set"
      | "pickup"
      | "local-tournaments"
      | "collegiate"
      | "professional";
    readonly playedIndoorPrior?: boolean;
    readonly yearsPlaying?: number;
    readonly collegeName?: string;
    readonly experienceSummary?: string;
    readonly onboardingStatus:
      "not-started" | "in-progress" | "guardian-required" | "complete";
    readonly onboardingCompletedAt?: string;
  };
  readonly identityVerification: {
    readonly configured: boolean;
    readonly verificationId?: string;
    readonly status:
      | "not-started"
      | "requires-input"
      | "processing"
      | "verified"
      | "canceled"
      | "redacted";
    readonly livemode?: boolean;
    readonly verifiedAt?: string;
    readonly lastErrorCode?: string;
  };
  readonly publicIdentity: {
    readonly tier: "claimed" | "verified-pro";
    readonly accentId:
      | "dune-gold"
      | "marine"
      | "deep-coral"
      | "moss"
      | "terracotta"
      | "slate-blue"
      | "ochre"
      | "plum"
      | "sea-green"
      | "ink";
  };
  readonly sourceConnections: readonly {
    readonly id: string;
    readonly source: "volleyball-life" | "bvbinfo";
    readonly profileUrl: string;
    readonly apiProfileUrl?: string;
    readonly externalPersonId: string;
    readonly profileSnapshot: Readonly<Record<string, unknown>>;
    readonly verificationStatus: "pending" | "confirmed" | "rejected";
    readonly status:
      | "queued"
      | "syncing"
      | "linked"
      | "review-required"
      | "failed"
      | "disconnected";
    readonly lastSyncedAt?: string;
    readonly lastError?: string;
    readonly progress: {
      readonly phase: string;
      readonly current: number;
      readonly total: number;
      readonly matchesFound: number;
      readonly profilesFound: number;
    };
    readonly nextRefreshAt?: string;
  }[];
  readonly guardianInvitation?: {
    readonly id: string;
    readonly status: "pending" | "claimed" | "expired" | "cancelled";
    readonly expiresAt: string;
  };
  readonly voiceOnboarding: {
    readonly configured: boolean;
    readonly aiConfigured: boolean;
  };
  readonly household: readonly {
    readonly person: PersonSummary;
    readonly relationship: string;
    readonly role: "guardian" | "dependent";
    readonly verified: boolean;
    readonly emergencyContact: boolean;
    readonly canApproveSpending: boolean;
    readonly birthDate?: string;
    readonly ageBand?: "unknown" | "under-13" | "teen" | "adult";
    readonly genderCategory?: string;
    readonly onboardingStatus:
      "not-started" | "in-progress" | "guardian-required" | "complete";
  }[];
  readonly membership?: {
    readonly id: string;
    readonly status: string;
    readonly tierName: string;
    readonly interval: "month" | "year";
    readonly priceMinor: number;
    readonly currency: CurrencyCode;
    readonly benefits: readonly string[];
    readonly currentPeriodEndsAt?: string;
    readonly pausedUntil?: string;
    readonly pauseMonthsUsed: number;
    readonly cancelAtPeriodEnd: boolean;
  };
  readonly dunaPlus: {
    readonly active: boolean;
    readonly kind: "paid" | "complimentary" | "none";
    readonly plan: MembershipPlanId;
    readonly label: string;
    readonly startsAt?: string;
    readonly endsAt?: string;
  };
  readonly dunaPlusPlans: readonly {
    readonly plan: "premium" | "premium-plus";
    readonly name: string;
    readonly tagline: string;
    readonly interval: "month" | "year";
    readonly priceMinor: number;
    readonly currency: CurrencyCode;
    readonly configured: boolean;
    readonly monthlyUploadSeconds: number;
    readonly monthlyLiveSeconds: number;
    readonly benefits: readonly string[];
  }[];
  readonly consents: readonly {
    readonly scope:
      "transactional" | "marketing-email" | "marketing-sms" | "marketing-push";
    readonly granted: boolean;
    readonly recordedAt: string;
  }[];
  readonly privacyRequests: readonly {
    readonly id: string;
    readonly kind: "account-deletion";
    readonly status:
      "queued" | "identity-review" | "legal-hold" | "completed" | "cancelled";
    readonly requestedAt: string;
  }[];
}

export interface PickupInput {
  readonly title: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly venueName: string;
  readonly capacity: number;
  readonly format: "2s" | "3s" | "4s" | "6s" | "king-queen";
  readonly matchType: "competitive" | "casual";
  readonly genderPreference: "open" | "mens" | "womens" | "mixed";
  readonly venueId?: string;
  readonly courtBookingId?: string;
  readonly address?: string;
  readonly googlePlaceId?: string;
  readonly latitude?: number;
  readonly longitude?: number;
  readonly locationConfidence?: "confirmed" | "approximate";
  readonly note?: string;
  readonly visibility: "public" | "unlisted";
  readonly approvalRequired: boolean;
  readonly smartRules: {
    readonly waitlistEnabled: boolean;
    readonly allowLateCancellation: boolean;
    readonly minimumNoticeMinutes: number;
    readonly autoCancelLowAttendance: boolean;
    readonly minimumAttendance: number;
  };
  readonly costMinor: number;
  readonly currency: CurrencyCode;
  readonly recordMatches: boolean;
  readonly ratingMinimum?: number;
  readonly ratingMaximum?: number;
}

export interface PickupMutationInput extends PickupInput {
  readonly hostPersonId: string;
  readonly participantPersonIds: readonly string[];
  readonly provisionalParticipants: readonly {
    readonly givenName: string;
    readonly familyName: string;
    /** Internal durable link used when a court reservation creates a match. */
    readonly courtBookingParticipantId?: string;
  }[];
  readonly organizationId?: string;
  readonly requestId: string;
  readonly ipAddress?: string;
}

export interface OperatorScheduleItem {
  readonly id: string;
  readonly slug: string;
  readonly time: string;
  readonly startsAt: string;
  readonly court: string;
  readonly title: string;
  readonly kind: EventSummary["kind"];
  readonly detail: string;
  readonly participantCount: number;
  readonly capacity: number;
  readonly spotsRemaining: number;
  readonly attendees: NonNullable<EventSummary["attendees"]>;
  readonly destination: "operations" | "public";
  readonly state: "live" | "full" | "almost-full" | "open" | "cancelled";
}

export interface OperatorAlert {
  readonly id: string;
  readonly title: string;
  readonly detail: string;
  readonly action: string;
  readonly tone: string;
}

export interface OperatorDashboard {
  readonly organization: OrganizationSummary;
  readonly metrics: readonly Metric[];
  readonly schedule: readonly OperatorScheduleItem[];
  readonly events: readonly EventSummary[];
  readonly alerts: readonly OperatorAlert[];
}

export interface AdminQueue {
  readonly id: string;
  readonly title: string;
  readonly detail: string;
  readonly age: string;
  readonly sla: string;
  readonly priority: string;
}

export interface SystemHealth {
  readonly service: string;
  readonly status: string;
  readonly detail: string;
}

export interface AdminOverview {
  readonly metrics: readonly Metric[];
  readonly queues: readonly AdminQueue[];
  readonly audit: readonly AuditEvent[];
  readonly system: readonly SystemHealth[];
}

export interface AdminOrganizationDetail {
  readonly organization: OrganizationSummary;
  readonly canManageCommission: boolean;
  readonly metrics: readonly Metric[];
  readonly people: readonly PersonSummary[];
  readonly venues: readonly VenueSummary[];
  readonly events: readonly EventSummary[];
  readonly audit: readonly AuditEvent[];
  readonly billing: {
    readonly planPolicy: OrganizationPlanPolicy;
    readonly website: {
      readonly compedAt?: string;
      readonly payingSites: readonly string[];
    };
    readonly configuredPlan: OrganizationSummary["plan"];
    readonly effectivePlan: OrganizationSummary["plan"];
    readonly subscriptionStatus: string;
    readonly interval?: "month" | "year";
    readonly currentPeriodEndsAt?: string;
    readonly cancelAtPeriodEnd: boolean;
    readonly commission: OrganizationCommissionPolicy;
  };
  readonly videoAllowance: {
    readonly baseUploadSeconds: number;
    readonly baseLiveSeconds: number;
    readonly paidUploadSeconds: number;
    readonly paidLiveSeconds: number;
    readonly earnedUploadSeconds: number;
    readonly earnedLiveSeconds: number;
    readonly grantedUploadSeconds: number;
    readonly grantedLiveSeconds: number;
    readonly totalUploadSeconds: number;
    readonly totalLiveSeconds: number;
    readonly payAsYouGo: boolean;
    readonly periodEndsAt: string;
    readonly grants: readonly VideoAllowanceGrant[];
  };
  readonly commerce: {
    readonly paidOrders: number;
    readonly pendingOrders: number;
    readonly refundedOrders: number;
    readonly grossVolumeMinor: number;
    readonly currency: string;
  };
}

export interface VideoAllowanceGrant {
  readonly id: string;
  readonly targetType: "organization" | "person";
  readonly targetId: string;
  readonly targetName: string;
  readonly uploadSeconds: number;
  readonly liveSeconds: number;
  readonly cadence: "current-period" | "recurring";
  readonly startsAt: string;
  readonly endsAt?: string;
  readonly reason: string;
  readonly active: boolean;
  readonly grantedByName?: string;
  readonly revokedAt?: string;
  readonly revokedByName?: string;
}

export interface DunaRepository {
  readonly public: {
    events(): Awaitable<readonly EventSummary[]>;
    eventBySlug(slug: string): Awaitable<EventSummary | undefined>;
    /** Public discovery; with an organization, that club's own venues. */
    venues(organizationId?: string): Awaitable<readonly VenueSummary[]>;
    players(limit: number): Awaitable<readonly PersonSummary[]>;
    playerByHandle(handle: string): Awaitable<PersonSummary | undefined>;
    organizationBySlug(
      slug: string,
    ): Awaitable<OrganizationSummary | undefined>;
  };
  readonly player: {
    dashboard(personId: string): Awaitable<PlayerDashboard>;
    matchHistory(personId: string): Awaitable<readonly MatchSummary[]>;
    wallet(personId: string): Awaitable<PlayerWallet>;
    settings(personId: string): Awaitable<PlayerSettings>;
    quote(input: {
      readonly items: readonly PricedOrderItem[];
      readonly isDunaPlus: boolean;
    }): Awaitable<OrderPricing>;
    createPickup(input: PickupMutationInput): Awaitable<EventSummary>;
  };
  readonly operator: {
    dashboard(organizationId: string): Awaitable<OperatorDashboard>;
    schedule(
      organizationId: string,
    ): Awaitable<readonly OperatorScheduleItem[]>;
    organization(organizationId: string): Awaitable<OrganizationSummary>;
    members(organizationId: string): Awaitable<readonly PersonSummary[]>;
    events(organizationId: string): Awaitable<readonly EventSummary[]>;
  };
  readonly admin: {
    overview(): Awaitable<AdminOverview>;
    organizations(): Awaitable<readonly OrganizationSummary[]>;
    organization(
      organizationId: string,
    ): Awaitable<AdminOrganizationDetail | undefined>;
    players(
      query: string | undefined,
      limit: number,
    ): Awaitable<readonly PersonSummary[]>;
    queues(): Awaitable<readonly AdminQueue[]>;
    audit(): Awaitable<readonly AuditEvent[]>;
  };
}
