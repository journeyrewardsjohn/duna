/**
 * The Player shell (M-P0): the system tab bar (Find · Play · + · Improve ·
 * Connect) through `NavigationChrome`, one `TabRoot` per tab, the New sheet,
 * whole-window Concierge and Ask Duna, and the sheets every screen can open
 * (bookings, events, matches, clubs, court booking, create a match, profile
 * editing). Navigation state lives in `shell-state.ts`; routes in
 * `router.ts`; renderers in `screens.tsx`.
 */
import { AppState, Linking, StyleSheet, View } from "react-native";
import type { EventSummary, MatchSummary } from "@duna/core";
import { demoBookings, demoEvents, demoMatches } from "@duna/core/demo";
import { DevicePostureProvider } from "@duna/expo-device-posture";
import { NavigationChrome, useHaptics, useTheme } from "@duna/ui/native";
import { StatusBar } from "expo-status-bar";
import * as WebBrowser from "expo-web-browser";
import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import {
  BookingManagementModal,
  type ManagedBooking,
} from "../../booking-management";
import { createDeferredModalTransition } from "../../deferred-modal-transition";
import { NativeEventDetails } from "../../event-details";
import { HealthHistorySyncAgent } from "../../health-history-sync-agent";
import { NativeMatchDetails } from "../../match-details";
import { listenForMessagingNotificationResponses } from "../../messaging-notifications";
import { AskDunaScreen } from "../features/messages/AskDunaScreen";
import { dunaWebUrl } from "../../mobile-api";
import { OrganizationExperienceModal } from "../../organization-experience";
import { PlayerCalendarAutoSync } from "../../player-calendar-sync";
import { PlayerProfileProvider } from "../../player-social";
import { PlayerArtworkModal, ProfileEditorModal } from "../../profile-studio";
import { usePlayerRuntime } from "../../runtime";
import type { VideoTransferStatus } from "../../video-studio";
import { VisionSecondScreen } from "../../vision-second-screen";
import { CoachProfileModal } from "../features/coaches/CoachProfileModal";
import { ArrivalProvider } from "../features/arrival/ArrivalContext";
import { PendingPaymentsResume } from "../features/payments/PendingPaymentsResume";
import type { MobileCoach } from "../features/coaches/coach-format";
import type { CourtBookingRequest } from "../features/courts/court-types";
import { rememberCameraInvitation } from "../features/film/camera-join";
import { VenueFinderModal } from "../features/courts/VenueFinderModal";
import { devLaunchUrl } from "../features/dev/dev-launch";
import {
  PlayerFoundations,
  foundationsAutostart,
  parseFoundationsUrl,
  type FoundationsOptions,
} from "../features/dev/Foundations";
import { PlayerLayoutLab, layoutLabAutostart } from "../features/dev/LayoutLab";
import { BookingModal } from "../features/events/BookingModal";
import type { HomeQuickAction } from "../features/home/home-quick-action";
import { LiveMatchProvider } from "../features/score/LiveMatchContext";
import {
  LiveResumeCard,
  LiveScoreScreen,
} from "../features/score/LiveScoreScreen";
import { rememberSummary } from "../features/score/match-cache";
import { draftFromWatch, type ScoreDraft } from "../features/score/score-draft";
import { WatchDraftSheet } from "../features/score/WatchDraftSheet";
import { PickupModal } from "../features/pickup/PickupModal";
import {
  MatchSheet,
  SharedBookingSheet,
} from "../features/shared-bookings/BalanceOwedSheet";
import { IntroSheet, type IntroRequest } from "../features/intro/IntroSheet";
import { MomentsLayer, useMoments } from "../features/moments/MomentsHost";
import { isIntroKey } from "../features/intro/intro-content";
import { useIntros } from "../features/intro/use-intros";
import { RatingOnboardingFlow } from "../features/onboarding/RatingOnboardingFlow";
import {
  RatingOnboardingContext,
  useRatingOnboardingController,
} from "../features/onboarding/rating-onboarding-context";
import { colors } from "../shared/palette";
import {
  deepLinkNavigation,
  internalPathTarget,
  parseDevShellUrl,
  parsePlayerDeepLink,
} from "./deep-links";
import { ReturningAccountGate } from "./AccountGate";
import {
  bookedSessionId,
  flowLanding,
  registrationDestination,
  type FlowDestination,
} from "./finish-flow";
import { NewSheet } from "./NewSheet";
import { NEW_ACTION, TABS, type TabKey } from "./router";
import { SCREENS } from "./screens";
import {
  RootShellContext,
  RouteEntryContext,
  ShellContext,
  type ShellNavigation,
} from "./ShellContext";
import {
  initialShellState,
  isRouteActive,
  shellReducer,
  type OpenOrigin,
  type ShellAction,
} from "./shell-state";
import { NEW_IMAGE, TAB_IMAGES } from "./tab-images";
import { TabRoot } from "./TabRoot";
import { VideoTransferBanner } from "./VideoTransferBanner";

type OrganizationModalDestination =
  | { readonly kind: "coach"; readonly coach: MobileCoach }
  | { readonly kind: "event"; readonly eventIndex: number }
  | { readonly kind: "external-event"; readonly slug: string }
  | { readonly kind: "venue"; readonly venueId: string };

/** What a Home or New-sheet action opens. Pure; tested in shell tests. */
export function quickActionNavigation(
  action: HomeQuickAction,
): ShellAction | "create-match" {
  switch (action) {
    case "messages":
      return { type: "open", route: "messages" };
    case "upload-score":
      return { type: "open", route: "score" };
    case "score-match":
      return { type: "open", route: "live" };
    case "record-video":
      return { type: "open", route: "video" };
    case "find-coach":
      return { type: "open", route: "coaches" };
    case "create-match":
      return "create-match";
    case "find-match":
    case "book-court":
    case "join-event":
    case "watch-pros":
    case "search":
      return { type: "open", route: "discover", intent: action };
  }
}

export function DunaApp() {
  const runtime = usePlayerRuntime();
  const haptics = useHaptics();
  const { statusBar, setPreference, colors: themeColors } = useTheme();
  const setPreferenceRef = useRef(setPreference);
  setPreferenceRef.current = setPreference;
  const moments = useMoments();
  const momentsRef = useRef(moments);
  momentsRef.current = moments;
  const [state, rawDispatch] = useReducer(shellReducer, undefined, () =>
    initialShellState(),
  );
  // Where an open comes from (M-NAV): a tab's own root starts its stack
  // again, a link that launched the app gets its route's parents, anything
  // else is pushed over where the person is. The root's shell and the cold
  // link set this for the dispatches they make synchronously.
  const originRef = useRef<OpenOrigin | undefined>(undefined);
  const dispatch = useCallback((action: ShellAction) => {
    rawDispatch(
      action.type === "open" && originRef.current && !action.origin
        ? { ...action, origin: originRef.current }
        : action,
    );
  }, []);
  const [tabletop, setTabletop] = useState(false);
  const [newSheetOpen, setNewSheetOpen] = useState(false);
  const [aiInitialPrompt, setAiInitialPrompt] = useState<string>();
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [eventIndex, setEventIndex] = useState<number | null>(null);
  const [registrationEventOverride, setRegistrationEventOverride] =
    useState<EventSummary>();
  const [eventDetailIndex, setEventDetailIndex] = useState<number | null>(null);
  const [externalEventDetail, setExternalEventDetail] =
    useState<EventSummary>();
  const [selectedMatch, setSelectedMatch] = useState<MatchSummary>();
  const [selectedMatchShareToken, setSelectedMatchShareToken] =
    useState<string>();
  const [pendingMatchOpen, setPendingMatchOpen] = useState<{
    readonly matchId: string;
    readonly shareToken?: string;
    /** The link launched the app: the match sits on Play. */
    readonly cold?: boolean;
  }>();
  const [bookingId, setBookingId] = useState<string>();
  // Shared bookings (SPLIT): an invitation link and an open match's notice.
  const [bookingInviteToken, setBookingInviteToken] = useState<string>();
  const [pickupMatchId, setPickupMatchId] = useState<string>();
  // The match whose place is being paid: closing its checkout shows it.
  const [placeMatchId, setPlaceMatchId] = useState<string>();
  const [courtFinderOpen, setCourtFinderOpen] = useState(false);
  const [organizationSlug, setOrganizationSlug] = useState<string>();
  const [organizationIntent, setOrganizationIntent] = useState<"add-credits">();
  const [createMatchOpen, setCreateMatchOpen] = useState(false);
  const [organizationCoach, setOrganizationCoach] = useState<MobileCoach>();
  const [profileEditorOpen, setProfileEditorOpen] = useState(false);
  const [artworkStudioOpen, setArtworkStudioOpen] = useState(false);
  const [scoreDraft, setScoreDraft] = useState<ScoreDraft>();
  const [videoTransfer, setVideoTransfer] = useState<VideoTransferStatus>();
  const [visionRemoteToken, setVisionRemoteToken] = useState<string>();
  // Development-only Layout lab and Foundations gallery: preview builds only.
  const [layoutLabOpen, setLayoutLabOpen] = useState(
    Boolean(layoutLabAutostart),
  );
  const [gatePreview, setGatePreview] = useState(false);
  const [foundations, setFoundations] = useState<FoundationsOptions | null>(
    foundationsAutostart,
  );
  const mountedAt = useRef(Date.now());
  const showIntroRef = useRef<(request: IntroRequest) => void>(() => undefined);
  const previewRef = useRef(runtime.mode === "preview");
  previewRef.current = runtime.mode === "preview";

  const organizationTransitionRef = useRef<
    | ReturnType<
        typeof createDeferredModalTransition<OrganizationModalDestination>
      >
    | undefined
  >(undefined);
  if (!organizationTransitionRef.current) {
    organizationTransitionRef.current =
      createDeferredModalTransition<OrganizationModalDestination>({
        onComplete: (destination) => {
          if (destination.kind === "coach")
            setOrganizationCoach(destination.coach);
          if (destination.kind === "event") {
            setExternalEventDetail(undefined);
            setEventDetailIndex(destination.eventIndex);
          }
          if (destination.kind === "external-event") {
            void WebBrowser.openBrowserAsync(
              `${dunaWebUrl}/events/${encodeURIComponent(destination.slug)}`,
            );
          }
          if (destination.kind === "venue")
            dispatch({
              type: "open",
              route: "court",
              targetId: destination.venueId,
            });
        },
      });
  }
  const organizationTransition = organizationTransitionRef.current;
  useEffect(
    () => () => organizationTransition.cancel(),
    [organizationTransition],
  );

  const events = runtime.dashboard?.events ?? demoEvents;
  const matches = runtime.dashboard?.recentMatches ?? demoMatches;

  // A finished flow (`finish-flow.ts`): every sheet the shell owns closes,
  // the flow's screens leave the stacks, and what the person got opens once
  // the sheet they were in has gone (iOS presents one sheet at a time).
  const bookingsRef = useRef(runtime.dashboard?.bookings ?? []);
  bookingsRef.current = runtime.dashboard?.bookings ?? [];
  const landingTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  useEffect(() => () => clearTimeout(landingTimer.current), []);
  const finishFlowTo = useCallback(
    (destination: FlowDestination) => {
      const landing = flowLanding(destination);
      organizationTransition.cancel();
      setNewSheetOpen(false);
      setEventIndex(null);
      setRegistrationEventOverride(undefined);
      setEventDetailIndex(null);
      setExternalEventDetail(undefined);
      setSelectedMatch(undefined);
      setSelectedMatchShareToken(undefined);
      setBookingId(undefined);
      setBookingInviteToken(undefined);
      setPickupMatchId(undefined);
      setPlaceMatchId(undefined);
      setCourtFinderOpen(false);
      setOrganizationIntent(undefined);
      setOrganizationSlug(undefined);
      setOrganizationCoach(undefined);
      setCreateMatchOpen(false);
      dispatch(landing.action);
      clearTimeout(landingTimer.current);
      const sheet = landing.sheet;
      if (!sheet) return;
      landingTimer.current = setTimeout(() => {
        if (sheet.kind === "booking") setBookingId(sheet.bookingId);
        else if (sheet.kind === "match")
          setPickupMatchId(sheet.pickupSessionId);
        else if (sheet.kind === "event") setExternalEventDetail(sheet.event);
        else setBookingId(bookedSessionId(bookingsRef.current, sheet));
      }, 420);
    },
    [dispatch, organizationTransition],
  );

  // A finished or processing upload clears itself.
  useEffect(() => {
    if (!videoTransfer) return;
    if (
      videoTransfer.stage !== "complete" &&
      videoTransfer.stage !== "processing"
    )
      return;
    const timeout = setTimeout(
      () => setVideoTransfer(undefined),
      videoTransfer.stage === "complete" ? 7_500 : 11_000,
    );
    return () => clearTimeout(timeout);
  }, [videoTransfer]);

  // Every Player link resolves to a place in the shell (deep-links.test.ts).
  useEffect(() => {
    const openLink = (url: string | null, cold = false) => {
      const foundationsLink = parseFoundationsUrl(url);
      if (foundationsLink) {
        if (previewRef.current) setFoundations(foundationsLink);
        return;
      }
      const devShell = parseDevShellUrl(url);
      if (devShell) {
        if (!previewRef.current) return;
        if (devShell.theme) setPreferenceRef.current(devShell.theme);
        for (const action of devShell.actions) {
          if (action.type === "open-sheet") setNewSheetOpen(true);
          else dispatch(action);
        }
        return;
      }
      if (url?.startsWith("duna://dev/moment")) {
        // Preview builds: one demo moment again, for the gallery and
        // screenshots (kind=placed, index=1, place=2, motion=reduced, share=1).
        if (!previewRef.current) return;
        const query = new URLSearchParams(url.split("?")[1] ?? "");
        momentsRef.current.preview(query.get("kind") ?? "match-won", {
          index: Number(query.get("index") ?? 0) || 0,
          ...(["1", "2", "3"].includes(query.get("place") ?? "")
            ? { place: Number(query.get("place")) as 1 | 2 | 3 }
            : {}),
          still: query.get("motion") === "reduced",
          share: query.get("share") === "1",
        });
        return;
      }
      if (url?.startsWith("duna://dev/gate")) {
        // Preview builds: the returning-account screen, for screenshots.
        if (previewRef.current) setGatePreview(true);
        return;
      }
      if (url?.startsWith("duna://intro")) {
        // "What's in Duna" (duna://intro) or one section (duna://intro/wallet).
        const key = url.match(/^duna:\/\/intro\/([a-z]+)/)?.[1];
        showIntroRef.current(
          isIntroKey(key) ? { kind: "section", key } : { kind: "tour" },
        );
        return;
      }
      if (url?.startsWith("duna://dev/layout-lab")) {
        if (previewRef.current) setLayoutLabOpen(true);
        return;
      }
      const link = parsePlayerDeepLink(url);
      if (!link) return;
      if (link.kind === "event-match" && link.view === "film") {
        // Keep the invitation the link carried for the screen it opens.
        rememberCameraInvitation(
          decodeURIComponent(link.matchId),
          link.joinToken,
        );
      }
      if (link.kind === "vision-remote") {
        setVisionRemoteToken(decodeURIComponent(link.token));
        return;
      }
      if (link.kind === "match") {
        setPendingMatchOpen({
          matchId: decodeURIComponent(link.matchId),
          ...(link.shareToken ? { shareToken: link.shareToken } : {}),
          ...(cold ? { cold } : {}),
        });
        return;
      }
      if (link.kind === "match-claim") {
        void WebBrowser.openBrowserAsync(
          `${dunaWebUrl}/join/match/${encodeURIComponent(decodeURIComponent(link.token))}`,
        );
        return;
      }
      if (link.kind === "pickup-match") {
        setPickupMatchId(decodeURIComponent(link.pickupSessionId));
        return;
      }
      if (link.kind === "booking-invite") {
        setBookingInviteToken(decodeURIComponent(link.token));
        return;
      }
      if (link.kind === "waiver") {
        // The secure web completion surface, in an in-app browser.
        void WebBrowser.openBrowserAsync(
          `${dunaWebUrl}/waivers/complete?${link.query}`,
        );
        return;
      }
      setEventIndex(null);
      if (link.kind === "booking")
        setBookingId(decodeURIComponent(link.bookingId));
      const navigation = deepLinkNavigation(link);
      if (navigation)
        dispatch(
          cold && navigation.type === "open"
            ? { ...navigation, origin: "cold" }
            : navigation,
        );
    };
    // The link that launched the app is cold: its route gets the parents of
    // `route-parents.ts`. A later link is pushed over where the person is.
    void Linking.getInitialURL().then((url) =>
      openLink(url ?? devLaunchUrl(), true),
    );
    const subscription = Linking.addEventListener("url", ({ url }) =>
      openLink(url),
    );
    return () => subscription.remove();
  }, [dispatch]);

  useEffect(() => {
    if (!pendingMatchOpen) return;
    const localMatch = matches.find(
      (match) => match.id === pendingMatchOpen.matchId,
    );
    const origin = pendingMatchOpen.cold ? ({ origin: "cold" } as const) : {};
    if (localMatch && !pendingMatchOpen.shareToken) {
      rememberSummary(localMatch);
      dispatch({
        type: "open",
        route: "result",
        targetId: localMatch.id,
        ...origin,
      });
      setPendingMatchOpen(undefined);
      return;
    }
    if (localMatch) {
      setSelectedMatch(localMatch);
      setSelectedMatchShareToken(pendingMatchOpen.shareToken);
      setPendingMatchOpen(undefined);
      return;
    }
    if (!pendingMatchOpen.shareToken) {
      // A match opens as its detail, which loads it and says so plainly
      // when the viewer may not see it.
      dispatch({
        type: "open",
        route: "result",
        targetId: pendingMatchOpen.matchId,
        ...origin,
      });
      setPendingMatchOpen(undefined);
      return;
    }
    const client = runtime.publicClient ?? runtime.client;
    if (!client) return;
    let active = true;
    const loadMatch = runtime.client
      ? runtime.client.player.matchById
          .query({ matchId: pendingMatchOpen.matchId })
          .catch(() =>
            client.public.matchDetails.query({
              matchId: pendingMatchOpen.matchId,
            }),
          )
      : client.public.matchDetails.query({ matchId: pendingMatchOpen.matchId });
    void loadMatch
      .then((match) => {
        if (!active) return;
        setSelectedMatch(match);
        setSelectedMatchShareToken(pendingMatchOpen.shareToken);
      })
      .catch(() => {
        if (!active) return;
        void WebBrowser.openBrowserAsync(
          `${dunaWebUrl}/matches/${encodeURIComponent(pendingMatchOpen.matchId)}${pendingMatchOpen.shareToken ? `?notes=${encodeURIComponent(pendingMatchOpen.shareToken)}` : ""}`,
        );
      })
      .finally(() => {
        if (active) setPendingMatchOpen(undefined);
      });
    return () => {
      active = false;
    };
  }, [
    dispatch,
    matches,
    pendingMatchOpen,
    runtime.client,
    runtime.publicClient,
  ]);

  useEffect(
    () =>
      listenForMessagingNotificationResponses(() => {
        void runtime.messagingDelivery?.syncAll().catch(() => undefined);
        void runtime.client?.messaging.inbox
          .query({ asPrincipal: "user" })
          .then((inbox) => setUnreadMessages(inbox.totalUnread))
          .catch(() => undefined);
      }),
    [runtime.client, runtime.messagingDelivery],
  );

  useEffect(() => {
    if (runtime.mode !== "live" || !runtime.client) return;
    const client = runtime.client;
    const refreshUnread = () =>
      client.messaging.inbox
        .query({ asPrincipal: "user" })
        .then((inbox) => setUnreadMessages(inbox.totalUnread))
        .catch(() => undefined);
    void refreshUnread();
    const appState = AppState.addEventListener("change", (next) => {
      if (next === "active") void refreshUnread();
    });
    const interval = setInterval(() => void refreshUnread(), 30_000);
    return () => {
      appState.remove();
      clearInterval(interval);
    };
  }, [runtime.client, runtime.mode]);

  // "Add a result" keeps its draft only while it is open.
  const scoreOpen = isRouteActive(state, "score");
  useEffect(() => {
    if (!scoreOpen && scoreDraft) setScoreDraft(undefined);
  }, [scoreOpen, scoreDraft]);

  const openEventAtIndex = useCallback(
    (index: number) => {
      if (!events[index]) return;
      setExternalEventDetail(undefined);
      setEventDetailIndex(index);
    },
    [events],
  );
  const openEvent = useCallback((event: EventSummary) => {
    setEventDetailIndex(null);
    setExternalEventDetail(event);
  }, []);
  const payMatchPlace = useCallback(
    (match: { readonly pickupSessionId: string; readonly slug: string }) => {
      setPickupMatchId(undefined);
      const index = events.findIndex(
        (event) => event.id === match.pickupSessionId,
      );
      if (index >= 0) {
        setPlaceMatchId(match.pickupSessionId);
        setEventIndex(index);
        return;
      }
      // A match made a moment ago is not in the app's list yet: load it.
      const reader = runtime.publicClient ?? runtime.client;
      if (!reader) {
        setPickupMatchId(match.pickupSessionId);
        return;
      }
      void reader.public.eventBySlug
        .query({ slug: match.slug })
        .then((event) => {
          setPlaceMatchId(match.pickupSessionId);
          setRegistrationEventOverride(event);
        })
        // Never a dead end: the match itself, with "Pay your place".
        .catch(() => setPickupMatchId(match.pickupSessionId));
    },
    [events, runtime.client, runtime.publicClient],
  );
  const openMatch = useCallback(
    (match: MatchSummary) => {
      rememberSummary(match);
      dispatch({ type: "open", route: "result", targetId: match.id });
    },
    [dispatch],
  );
  const openMatchDetails = useCallback((match: MatchSummary) => {
    setSelectedMatch(match);
    setSelectedMatchShareToken(undefined);
  }, []);

  /** Every way into court booking lands on the venue's court times (M-P3). */
  const openCourt = useCallback(
    (request: Partial<CourtBookingRequest> & { readonly venueId: string }) =>
      dispatch({
        type: "open",
        route: "court",
        targetId: request.venueId,
        court: {
          ...(request.date ? { date: request.date } : {}),
          ...(request.durationMinutes
            ? { durationMinutes: request.durationMinutes }
            : {}),
          ...(request.intent ? { intent: request.intent } : {}),
        },
      }),
    [dispatch],
  );

  const runAction = useCallback(
    (action: HomeQuickAction) => {
      if (action === "upload-score") setScoreDraft(undefined);
      const navigation = quickActionNavigation(action);
      if (navigation === "create-match") setCreateMatchOpen(true);
      else dispatch(navigation);
    },
    [dispatch],
  );

  const openPath = useCallback(
    (href: string) => {
      const target = internalPathTarget(href);
      switch (target.kind) {
        case "event": {
          const index = events.findIndex(
            (event) =>
              event.id === target.identifier ||
              event.slug === target.identifier,
          );
          if (index >= 0) {
            openEventAtIndex(index);
            return;
          }
          break;
        }
        case "venue":
          openCourt({ venueId: target.venueId });
          return;
        case "club":
          setOrganizationSlug(target.slug);
          return;
        case "booking":
          setBookingId(target.bookingId);
          return;
        case "booking-invite":
          setBookingInviteToken(target.token);
          return;
        case "match": {
          const match = matches.find(
            (candidate) => candidate.id === target.matchId,
          );
          if (match && !target.shareToken) {
            openMatch(match);
          } else if (match) {
            setSelectedMatch(match);
            setSelectedMatchShareToken(target.shareToken);
          } else {
            setPendingMatchOpen({
              matchId: target.matchId,
              ...(target.shareToken ? { shareToken: target.shareToken } : {}),
            });
          }
          return;
        }
        case "navigate":
          dispatch(target.action);
          return;
        case "browser":
          break;
      }
      void WebBrowser.openBrowserAsync(
        /^https?:\/\//i.test(href)
          ? href
          : `${dunaWebUrl}${href.startsWith("/") ? href : `/${href}`}`,
      );
    },
    [dispatch, events, matches, openCourt, openEventAtIndex, openMatch],
  );

  // Anything the shell has over the app: a whole-window route or a sheet.
  const sheetsOpen =
    Boolean(state.window) ||
    newSheetOpen ||
    Boolean(bookingId) ||
    eventIndex !== null ||
    eventDetailIndex !== null ||
    Boolean(selectedMatch) ||
    Boolean(organizationSlug) ||
    createMatchOpen ||
    courtFinderOpen ||
    profileEditorOpen ||
    artworkStudioOpen;
  // Duna Rating onboarding: opens itself once for a player who has not
  // answered yet, when nothing else is over the app (never in preview).
  const ratingOnboarding = useRatingOnboardingController({
    client: runtime.client,
    live: runtime.mode === "live",
    personKey: runtime.dashboard?.player.id,
    blocked: sheetsOpen || Boolean(pickupMatchId) || Boolean(organizationCoach),
  });
  // Section intros (owner feedback 28 Nov): once per section, and on request.
  const intros = useIntros({
    tab: state.tab,
    route: state.stacks[state.tab]?.key ?? null,
    blocked: sheetsOpen || ratingOnboarding.holding || ratingOnboarding.visible,
  });
  // A moment waits while anything is over the app (it is never spent
  // behind a sheet) and while a section intro is up.
  const momentsBlocked =
    Boolean(state.window) ||
    newSheetOpen ||
    Boolean(bookingId) ||
    eventIndex !== null ||
    eventDetailIndex !== null ||
    Boolean(selectedMatch) ||
    Boolean(organizationSlug) ||
    createMatchOpen ||
    courtFinderOpen ||
    profileEditorOpen ||
    artworkStudioOpen ||
    Boolean(intros.request) ||
    ratingOnboarding.holding ||
    ratingOnboarding.visible;
  const showIntro = intros.show;
  showIntroRef.current = showIntro;

  const shell = useMemo<ShellNavigation>(
    () => ({
      dispatch,
      open: (route, options) => dispatch({ type: "open", route, ...options }),
      back: (tab?: TabKey) =>
        dispatch({ type: "back", ...(tab ? { tab } : {}) }),
      finishFlowTo,
      closeWindow: () => dispatch({ type: "close-window" }),
      openEventMatch: (eventSlug: string, matchId: string) =>
        dispatch({
          type: "open",
          route: "eventMatch",
          targetId: eventSlug,
          subject: matchId,
        }),
      openEventScore: (eventSlug: string, matchId: string) =>
        dispatch({
          type: "open",
          route: "eventScore",
          targetId: eventSlug,
          subject: matchId,
        }),
      openEventResults: (eventSlug: string) =>
        dispatch({ type: "open", route: "eventResults", targetId: eventSlug }),
      openEventSubject: (eventSlug: string, subject: string) =>
        dispatch({
          type: "open",
          route: "eventPlayer",
          targetId: eventSlug,
          subject,
        }),
      action: runAction,
      askDuna: (prompt) => {
        setAiInitialPrompt(prompt);
        dispatch({ type: "open", route: "ai" });
      },
      openBooking: setBookingId,
      openEvent,
      openEventAtIndex,
      registerForEvent: setEventIndex,
      payMatchPlace,
      openMatch,
      openMatchDetails,
      openOrganization: (slug: string, intent?: "add-credits") => {
        setOrganizationIntent(intent);
        setOrganizationSlug(slug);
      },
      openVenue: (venueId: string) => openCourt({ venueId }),
      openCourtBooking: openCourt,
      createMatch: () => setCreateMatchOpen(true),
      editProfile: () => setProfileEditorOpen(true),
      openArtwork: () => setArtworkStudioOpen(true),
      openPath,
      unreadMessages,
      setUnreadMessages,
      scoreDraft,
      reviewWatchScore: (draft) => {
        setScoreDraft(draftFromWatch(draft));
        dispatch({ type: "open", route: "score" });
      },
      addResult: (draft) => {
        setScoreDraft(draft);
        dispatch({ type: "open", route: "score" });
      },
      onVideoTransfer: setVideoTransfer,
      openLayoutLab: () => {
        if (previewRef.current) setLayoutLabOpen(true);
      },
      showIntro,
    }),
    [
      dispatch,
      finishFlowTo,
      showIntro,
      openCourt,
      openEvent,
      openEventAtIndex,
      openMatch,
      openMatchDetails,
      openPath,
      payMatchPlace,
      runAction,
      scoreDraft,
      unreadMessages,
    ],
  );

  // The same shell for a tab's own root: its opens start the tab's stack
  // again (`origin: "root"`), set for the dispatch each call makes.
  const rootShell = useMemo<ShellNavigation>(() => {
    const fromRoot = <A extends unknown[], R>(call: (...args: A) => R) => {
      return (...args: A): R => {
        originRef.current = "root";
        try {
          return call(...args);
        } finally {
          originRef.current = undefined;
        }
      };
    };
    return {
      ...shell,
      dispatch: fromRoot(shell.dispatch),
      open: fromRoot(shell.open),
      action: fromRoot(shell.action),
      openMatch: fromRoot(shell.openMatch),
      openVenue: fromRoot(shell.openVenue),
      openCourtBooking: fromRoot(shell.openCourtBooking),
      openEventMatch: fromRoot(shell.openEventMatch),
      openEventSubject: fromRoot(shell.openEventSubject),
      reviewWatchScore: fromRoot(shell.reviewWatchScore),
      addResult: fromRoot(shell.addResult),
      openPath: fromRoot(shell.openPath),
    };
  }, [shell]);

  const selectedBooking = runtime.dashboard?.bookings.find(
    (booking) => booking.id === bookingId,
  );
  const selectedEventDetail =
    externalEventDetail ??
    (eventDetailIndex === null ? undefined : events[eventDetailIndex]);
  const selectedEventBooking = selectedEventDetail
    ? (runtime.dashboard?.bookings ?? demoBookings).find(
        (booking) =>
          booking.sessionId === selectedEventDetail.id ||
          (booking.title === selectedEventDetail.title &&
            Math.abs(
              Date.parse(booking.startsAt) -
                Date.parse(selectedEventDetail.startsAt),
            ) <
              15 * 60_000),
      )
    : undefined;
  const windowRoute = state.window?.entry;
  const app = (
    <DevicePostureProvider>
      <ShellContext.Provider value={shell}>
        <RootShellContext.Provider value={rootShell}>
          <ArrivalProvider>
            <LiveMatchProvider active={windowRoute?.key === "live"}>
              <PlayerProfileProvider palette={colors}>
                <HealthHistorySyncAgent
                  paused={isRouteActive(state, "health")}
                  runtime={runtime}
                />
                {runtime.dashboard ? (
                  <PlayerCalendarAutoSync
                    bookings={runtime.dashboard.bookings}
                  />
                ) : null}
                <StatusBar style={statusBar === "light" ? "light" : "dark"} />
                <View style={styles.fill}>
                  <NavigationChrome
                    centerAction={{
                      key: NEW_ACTION.key,
                      title: NEW_ACTION.title,
                      systemImage: NEW_ACTION.systemImage,
                      image: NEW_IMAGE,
                      onPress: () => {
                        haptics.confirmed(1);
                        setNewSheetOpen(true);
                      },
                    }}
                    hidden={tabletop || Boolean(windowRoute)}
                    onSelect={(key) => {
                      // iPad's sidebar-adaptable tab bar reports its first tab once
                      // while it mounts; that echo is not a person's choice (it
                      // would open Find, and its location prompt, at launch).
                      if (Date.now() - mountedAt.current < 1_500) return;
                      dispatch({ type: "select-tab", tab: key as TabKey });
                    }}
                    selected={state.tab}
                    tabs={TABS.map((tab) => ({
                      key: tab.key,
                      title: tab.title,
                      systemImage: tab.systemImage,
                      image: TAB_IMAGES[tab.key],
                      content: (
                        <TabRoot
                          onTabletopChange={setTabletop}
                          state={state}
                          tab={tab.key}
                        />
                      ),
                    }))}
                  />
                  {windowRoute?.key === "live" ? (
                    <View
                      style={[StyleSheet.absoluteFill, styles.window]}
                      testID="live-window"
                    >
                      <SafeAreaProvider style={styles.fill}>
                        <RouteEntryContext.Provider value={windowRoute}>
                          <LiveScoreScreen />
                        </RouteEntryContext.Provider>
                      </SafeAreaProvider>
                    </View>
                  ) : (
                    <LiveResumeCard
                      onResume={() => dispatch({ type: "open", route: "live" })}
                    />
                  )}
                  {windowRoute?.key === "messages" ? (
                    <View
                      style={[
                        StyleSheet.absoluteFill,
                        styles.window,
                        { backgroundColor: themeColors.ground },
                      ]}
                    >
                      {/* Messages opens on its Night Court band: light status bar. */}
                      <StatusBar style="light" />
                      <SafeAreaProvider style={styles.fill}>
                        <RouteEntryContext.Provider value={windowRoute}>
                          {SCREENS.messages(windowRoute)}
                        </RouteEntryContext.Provider>
                      </SafeAreaProvider>
                    </View>
                  ) : null}
                  {/* Ask Duna stays mounted so its conversation survives closing it. */}
                  <View
                    pointerEvents={windowRoute?.key === "ai" ? "auto" : "none"}
                    style={[
                      StyleSheet.absoluteFill,
                      windowRoute?.key === "ai" ? styles.window : styles.hidden,
                    ]}
                  >
                    {windowRoute?.key === "ai" ? (
                      <StatusBar style="light" />
                    ) : null}
                    <AskDunaScreen
                      active={windowRoute?.key === "ai"}
                      initialPrompt={aiInitialPrompt}
                      onClose={() => dispatch({ type: "close-window" })}
                      onInitialPromptConsumed={() =>
                        setAiInitialPrompt(undefined)
                      }
                      onOpenBooking={setBookingId}
                      onOpenEvent={(eventId, action, href) => {
                        const index = events.findIndex(
                          (event) => event.id === eventId,
                        );
                        if (index < 0) {
                          openPath(href);
                          return;
                        }
                        if (action === "book-event") setEventIndex(index);
                        else openEventAtIndex(index);
                      }}
                      onOpenMatch={(matchId, href) => {
                        const match = matches.find(
                          (candidate) => candidate.id === matchId,
                        );
                        if (match) openMatch(match);
                        else if (href) openPath(href);
                        else setPendingMatchOpen({ matchId });
                      }}
                      onOpenMessages={() =>
                        dispatch({ type: "open", route: "messages" })
                      }
                      onOpenPath={openPath}
                      onOpenVenue={(venueId) => openCourt({ venueId })}
                      pathname="/app/ai"
                    />
                  </View>
                  {videoTransfer ? (
                    <VideoTransferBanner
                      onDismiss={() => setVideoTransfer(undefined)}
                      onPress={() => {
                        setVideoTransfer(undefined);
                        dispatch({ type: "open", route: "video" });
                      }}
                      status={videoTransfer}
                    />
                  ) : null}
                  <NewSheet
                    onAction={runAction}
                    onClose={() => setNewSheetOpen(false)}
                    visible={newSheetOpen}
                  />
                  {visionRemoteToken &&
                  (runtime.publicClient ?? runtime.client) ? (
                    <VisionSecondScreen
                      client={(runtime.publicClient ?? runtime.client)!}
                      onClose={() => setVisionRemoteToken(undefined)}
                      token={visionRemoteToken}
                    />
                  ) : null}
                  <BookingModal
                    eventIndex={eventIndex}
                    eventOverride={registrationEventOverride}
                    onClose={() => {
                      setEventIndex(null);
                      setRegistrationEventOverride(undefined);
                      // A place being paid: back on the match, where the
                      // court's state (or "Pay your place") is.
                      if (placeMatchId) setPickupMatchId(placeMatchId);
                      setPlaceMatchId(undefined);
                    }}
                    onFinished={(event, outcome) =>
                      finishFlowTo(registrationDestination(event, outcome))
                    }
                    onOpenEventDay={(target) => {
                      setPlaceMatchId(undefined);
                      setEventIndex(null);
                      setRegistrationEventOverride(undefined);
                      setEventDetailIndex(null);
                      setExternalEventDetail(undefined);
                      dispatch({
                        type: "open",
                        route: "eventDay",
                        targetId: target,
                      });
                    }}
                  />
                  <NativeEventDetails
                    bookingId={selectedEventBooking?.id}
                    client={runtime.client}
                    event={selectedEventDetail}
                    onClose={() => {
                      setEventDetailIndex(null);
                      setExternalEventDetail(undefined);
                    }}
                    onOpenBooking={setBookingId}
                    onRegister={(registrationEvent) => {
                      const index = events.findIndex(
                        (event) => event.id === registrationEvent.id,
                      );
                      if (index >= 0) {
                        setEventIndex(index);
                        return;
                      }
                      setRegistrationEventOverride(registrationEvent);
                    }}
                    onScore={() => dispatch({ type: "open", route: "score" })}
                    onVideo={() => dispatch({ type: "open", route: "video" })}
                    visible={Boolean(selectedEventDetail)}
                  />
                  <NativeMatchDetails
                    client={runtime.client}
                    match={selectedMatch}
                    onClose={() => {
                      setSelectedMatch(undefined);
                      setSelectedMatchShareToken(undefined);
                    }}
                    onPremium={(reason) => {
                      // The sheet steps aside; Back from Premium returns to
                      // the match it was opened from.
                      setSelectedMatch(undefined);
                      setSelectedMatchShareToken(undefined);
                      dispatch({
                        type: "open",
                        route: "premium",
                        subject: reason,
                      });
                    }}
                    publicClient={runtime.publicClient}
                    shareToken={selectedMatchShareToken}
                    transcribeVoice={runtime.transcribeMatchJournalVoice}
                    visible={Boolean(selectedMatch)}
                  />
                  <ProfileEditorModal
                    onClose={() => setProfileEditorOpen(false)}
                    visible={profileEditorOpen}
                  />
                  <PlayerArtworkModal
                    onClose={() => setArtworkStudioOpen(false)}
                    visible={artworkStudioOpen}
                  />
                  <BookingManagementModal
                    booking={selectedBooking as ManagedBooking | undefined}
                    client={runtime.client}
                    onClose={() => setBookingId(undefined)}
                    onOpenMatch={(pickupSessionId) => {
                      setBookingId(undefined);
                      setPickupMatchId(pickupSessionId);
                    }}
                    onUpdated={runtime.refresh}
                    visible={Boolean(selectedBooking)}
                  />
                  <SharedBookingSheet
                    // A shared booking Plans does not list (an invited
                    // player's, or one from a notice) still opens.
                    bookingId={
                      bookingId &&
                      !selectedBooking &&
                      (runtime.dashboard || runtime.mode === "preview")
                        ? bookingId
                        : undefined
                    }
                    inviteToken={bookingInviteToken}
                    onClose={() => {
                      setBookingId(undefined);
                      setBookingInviteToken(undefined);
                    }}
                    onFind={() => {
                      setBookingId(undefined);
                      setBookingInviteToken(undefined);
                      dispatch({ type: "open", route: "discover" });
                    }}
                    onOpenMatch={(pickupSessionId) => {
                      setBookingId(undefined);
                      setBookingInviteToken(undefined);
                      setPickupMatchId(pickupSessionId);
                    }}
                  />
                  <MatchSheet
                    onClose={() => setPickupMatchId(undefined)}
                    onContinue={(request) => {
                      // Approved: straight on to confirming the place.
                      const index = events.findIndex(
                        (event) => event.id === request.pickupSessionId,
                      );
                      setPickupMatchId(undefined);
                      if (index >= 0) setEventIndex(index);
                      else
                        openPath(
                          `/events/${encodeURIComponent(request.matchSlug)}`,
                        );
                    }}
                    onFindGames={() => {
                      setPickupMatchId(undefined);
                      dispatch({
                        type: "open",
                        route: "discover",
                        intent: "find-match",
                      });
                    }}
                    onOpenDetails={
                      events.some((event) => event.id === pickupMatchId)
                        ? () => {
                            const index = events.findIndex(
                              (event) => event.id === pickupMatchId,
                            );
                            setPickupMatchId(undefined);
                            openEventAtIndex(index);
                          }
                        : undefined
                    }
                    onPayPlace={() => {
                      if (pickupMatchId)
                        payMatchPlace({
                          pickupSessionId: pickupMatchId,
                          slug: `pickup-${pickupMatchId}`,
                        });
                    }}
                    pickupSessionId={pickupMatchId}
                  />
                  <VenueFinderModal
                    onClose={() => setCourtFinderOpen(false)}
                    onSelect={(request) => {
                      setCourtFinderOpen(false);
                      openCourt(request);
                    }}
                    visible={courtFinderOpen}
                  />
                  <PendingPaymentsResume />
                  <OrganizationExperienceModal
                    onClose={() => {
                      setOrganizationIntent(undefined);
                      setOrganizationSlug(undefined);
                    }}
                    onDismiss={organizationTransition.complete}
                    onOpenCoach={(coach) => {
                      organizationTransition.schedule({
                        kind: "coach",
                        coach,
                      });
                      setOrganizationSlug(undefined);
                    }}
                    onOpenEvent={(eventId, eventSlug) => {
                      const index = (runtime.dashboard?.events ?? []).findIndex(
                        (event) => event.id === eventId,
                      );
                      organizationTransition.schedule(
                        index >= 0
                          ? { kind: "event", eventIndex: index }
                          : { kind: "external-event", slug: eventSlug },
                      );
                      setOrganizationSlug(undefined);
                    }}
                    onOpenVenue={(venueId) => {
                      organizationTransition.schedule({
                        kind: "venue",
                        venueId,
                      });
                      setOrganizationSlug(undefined);
                    }}
                    intent={organizationIntent}
                    onFinished={finishFlowTo}
                    slug={organizationSlug}
                  />
                  <PickupModal
                    onClose={() => setCreateMatchOpen(false)}
                    onFinished={(pickupSessionId) =>
                      finishFlowTo({ kind: "match", pickupSessionId })
                    }
                    onReserveCourtVenue={(request) => {
                      setCreateMatchOpen(false);
                      openCourt(request);
                    }}
                    visible={createMatchOpen}
                  />
                  <CoachProfileModal
                    coach={organizationCoach}
                    onClose={() => setOrganizationCoach(undefined)}
                    onOpenSession={(session) => {
                      const index = events.findIndex(
                        (event) => event.id === session.id,
                      );
                      if (index >= 0) {
                        openEventAtIndex(index);
                        return;
                      }
                      void WebBrowser.openBrowserAsync(
                        `${dunaWebUrl}/events/${encodeURIComponent(session.slug)}`,
                      );
                    }}
                  />
                  <WatchDraftSheet onReview={shell.reviewWatchScore} />
                  <RatingOnboardingFlow
                    controller={ratingOnboarding}
                    onViewProfile={() =>
                      dispatch({ type: "open", route: "you" })
                    }
                  />
                  <IntroSheet
                    onClose={intros.close}
                    onGo={(intro) => {
                      if ("route" in intro.destination)
                        dispatch({
                          type: "open",
                          route: intro.destination.route,
                        });
                      else
                        dispatch({
                          type: "select-tab",
                          tab: intro.destination.tab,
                        });
                    }}
                    request={intros.request}
                  />
                  <MomentsLayer
                    blocked={momentsBlocked}
                    onOpenPath={openPath}
                  />
                </View>
              </PlayerProfileProvider>
            </LiveMatchProvider>
          </ArrivalProvider>
        </RootShellContext.Provider>
      </ShellContext.Provider>
      {layoutLabOpen && runtime.mode === "preview" ? (
        <PlayerLayoutLab onClose={() => setLayoutLabOpen(false)} />
      ) : null}
      {gatePreview && runtime.mode === "preview" ? (
        <View style={StyleSheet.absoluteFill}>
          <ReturningAccountGate
            busy={false}
            name={runtime.dashboard?.player.displayName ?? "John Sutton"}
            onContinue={() => setGatePreview(false)}
            onUseDifferentAccount={() => setGatePreview(false)}
            photoUrl={runtime.dashboard?.player.avatarUrl}
          />
        </View>
      ) : null}
      {foundations && runtime.mode === "preview" ? (
        <PlayerFoundations
          initial={foundations}
          onClose={() => setFoundations(null)}
        />
      ) : null}
    </DevicePostureProvider>
  );
  // The profile reads the onboarding's answers and opens the flow from here.
  return (
    <RatingOnboardingContext.Provider value={ratingOnboarding}>
      {app}
    </RatingOnboardingContext.Provider>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  window: { backgroundColor: colors.canvas, zIndex: 10 },
  hidden: { opacity: 0 },
});
