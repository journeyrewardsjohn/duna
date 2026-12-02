/**
 * Every route's renderer (M-P0). The table in `router.ts` says where a route
 * lives; this map says what it draws. `satisfies Record<RouteKey, …>` makes
 * the compiler refuse a route without a renderer.
 *
 * Legacy screens (`legacy: true` in the table) keep their own props; the
 * shell adapts them here. A screen package that rebuilds a screen replaces
 * its line here with the new screen, which takes no props and reads
 * `useShell()` and `useContext(RouteEntryContext)` instead.
 */
import type { ReactNode } from "react";
import { LocationSettingsScreen } from "../features/arrival/LocationSettingsScreen";
import { PlansScreen } from "../features/calendar/PlansScreen";
import { EventDayScreen } from "../features/event-day/EventDayScreen";
import { EventMatchScreen } from "../features/event-day/EventMatchScreen";
import { EventPlayerScreen } from "../features/event-day/EventPlayerScreen";
import { EventResultsScreen } from "../features/event-day/EventResultsScreen";
import { EventScoreScreen } from "../features/event-day/EventScoreScreen";
import { FindPlayerScreen } from "../features/event-day/FindPlayerScreen";
import { FilmMatchScreen } from "../features/film/FilmMatchScreen";
import { TeamPageScreen } from "../features/teams/TeamPageScreen";
import { TeamResultScreen } from "../features/teams/TeamResultScreen";
import { TrainingScreen } from "../features/training/TrainingScreen";
import { FindCoachScreen } from "../features/coaches/FindCoachScreen";
import {
  HealthDetailScreen,
  healthDetail,
} from "../features/health/HealthDetailScreen";
import { HealthScreen } from "../features/health/HealthScreen";
import { CourtTimesScreen } from "../features/find/CourtTimesScreen";
import { SessionDetailScreen } from "../features/find/SessionDetailScreen";
import { MyPicksScreen } from "../features/predictions/MyPicksScreen";
import { PremiumScreen } from "../features/premium/PremiumScreen";
import { ProEventScreen } from "../features/pro-tour/ProEventScreen";
import { ProMatchScreen } from "../features/pro-tour/ProMatchScreen";
import { ProPlayersScreen } from "../features/pro-tour/ProPlayersScreen";
import { ProTeamScreen } from "../features/pro-tour/ProTeamScreen";
import { ProTourScreen } from "../features/pro-tour/ProTourScreen";
import { PerformanceScreen } from "../features/profile/PerformanceScreen";
import { MessagesScreen } from "../features/messages/MessagesScreen";
import { ProfileScreen } from "../features/profile/ProfileScreen";
import { RatingHomeScreen } from "../features/rating/RatingHomeScreen";
import { AddResultScreen } from "../features/score/AddResultScreen";
import { ResultScreen } from "../features/score/ResultScreen";
import { WalletScreen } from "../features/wallet/WalletScreen";
import { AccountScreen } from "./AccountScreen";
import type { ShellNavigation } from "./ShellContext";
import type { RouteKey } from "./router";
import type { RouteEntry } from "./shell-state";

type Renderer = (entry: RouteEntry, shell: ShellNavigation) => ReactNode;

export const SCREENS = {
  // Find's root is drawn by `TabRoot` (list, map and search share one
  // provider); opening "discover" applies its intent there.
  discover: () => null,
  session: () => <SessionDetailScreen />,
  court: () => <CourtTimesScreen />,
  coaches: () => <FindCoachScreen />,
  // Pro Tour (M-TOUR): each reads its route entry (event, team, match).
  proTour: () => <ProTourScreen />,
  proEvent: (entry) => <ProEventScreen key={entry.targetId} />,
  proPlayers: (entry) => <ProPlayersScreen key={entry.targetId} />,
  proTeam: (entry) => (
    <ProTeamScreen key={`${entry.targetId}:${entry.subject}`} />
  ),
  proMatch: (entry) => (
    <ProMatchScreen key={`${entry.targetId}:${entry.subject}`} />
  ),
  plans: () => <PlansScreen />,
  // Duna Live (M-LIVE): each reads its route entry (event, person, subject).
  eventDay: (entry) => (
    <EventDayScreen key={`${entry.targetId}:${entry.personId ?? "me"}`} />
  ),
  eventPlayers: (entry) => <FindPlayerScreen key={entry.targetId} />,
  eventPlayer: (entry) => (
    <EventPlayerScreen key={`${entry.targetId}:${entry.subject}`} />
  ),
  eventMatch: (entry) => (
    <EventMatchScreen key={`${entry.targetId}:${entry.subject}`} />
  ),
  eventScore: (entry) => (
    <EventScoreScreen key={`${entry.targetId}:${entry.subject}`} />
  ),
  eventResults: (entry) => <EventResultsScreen key={entry.targetId} />,
  filmMatch: (entry) => (
    <FilmMatchScreen key={`${entry.targetId}:${entry.subject}`} />
  ),
  score: (entry, shell) => (
    <AddResultScreen
      draft={shell.scoreDraft}
      key={`${shell.scoreDraft?.id ?? "add-result"}-${entry.nonce}`}
    />
  ),
  result: (entry) => <ResultScreen key={entry.targetId ?? "result"} />,
  // The scorekeeper covers the window; `DunaApp` renders it.
  live: () => null,
  performance: () => <RatingHomeScreen />,
  insights: (_entry, shell) => (
    <PerformanceScreen
      onArtwork={shell.openArtwork}
      onEditProfile={shell.editProfile}
      onHealth={() => shell.open("health")}
      onPredictions={() => shell.open("predictions")}
      onPremium={() => shell.open("premium")}
      onWallet={() => shell.open("wallet")}
    />
  ),
  // The film studio stays mounted for the whole session (uploads and the
  // capture session survive switching tabs); `TabRoot` renders it.
  video: () => null,
  // Health (M-HEALTH): "How ready am I today?"; a signal's detail is the
  // same route pushed with a `subject` (sleep, recovery, load, readiness).
  health: (entry) => {
    const detail = healthDetail(entry.subject);
    return detail ? (
      <HealthDetailScreen detail={detail} key={detail} />
    ) : (
      <HealthScreen />
    );
  },
  training: () => <TrainingScreen />,
  // Tryouts and teams (TEAMS-APP): each reads its route entry.
  teamResult: (entry) => (
    <TeamResultScreen
      key={`${entry.targetId}:${entry.subject ?? ""}:${entry.nonce}`}
    />
  ),
  team: (entry) => (
    <TeamPageScreen key={`${entry.targetId}:${entry.personId ?? "me"}`} />
  ),
  you: () => <ProfileScreen />,
  // Messages (M-P6): its list and threads; reads the route entry itself.
  messages: (entry) => <MessagesScreen key={entry.nonce} />,
  // Ask Duna stays mounted for the whole session (its conversation survives);
  // `DunaApp` renders it over the window.
  ai: () => null,
  wallet: () => <WalletScreen />,
  predictions: () => <MyPicksScreen />,
  // Duna Premium: reads its route entry (what the person was doing).
  premium: (entry) => <PremiumScreen key={entry.subject ?? "premium"} />,
  // Account; "Location" is the same route pushed with a `subject`.
  account: (entry) =>
    entry.subject === "location" ? (
      <LocationSettingsScreen />
    ) : (
      <AccountScreen />
    ),
} satisfies Record<RouteKey, Renderer>;
