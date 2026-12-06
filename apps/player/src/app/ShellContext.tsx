import type { EventSummary, MatchSummary } from "@duna/core";
import { createContext, useContext } from "react";
import type { HomeQuickAction } from "../features/home/home-quick-action";
import type { CourtBookingRequest } from "../features/courts/court-types";
import type { VideoTransferStatus } from "../../video-studio";
import type { WatchScoreDraft } from "../../watch-scoring";
import type { ScoreDraft } from "../features/score/score-draft";
import type { IntroRequest } from "../features/intro/IntroSheet";
import type { FlowDestination } from "./finish-flow";
import type { RouteKey, TabKey } from "./router";
import type { RouteEntry, ShellAction } from "./shell-state";

/**
 * What every screen inside the shell can ask of it: navigate, and open the
 * sheets the shell owns (bookings, events, matches, clubs, court booking,
 * create a match). Screens never hold their own copy of navigation state.
 */
export interface ShellNavigation {
  readonly dispatch: (action: ShellAction) => void;
  readonly open: (
    route: RouteKey,
    options?: Omit<Extract<ShellAction, { type: "open" }>, "type" | "route">,
  ) => void;
  /** Back in a tab (the tab showing when none is given). */
  readonly back: (tab?: TabKey) => void;
  /**
   * A booking is confirmed or a purchase is made and the person is leaving
   * its confirmation: show what they got (or Home), with the flow's screens
   * and sheets gone, so Back never returns into the checkout
   * (`finish-flow.ts`). Never for a failed or cancelled payment.
   */
  readonly finishFlowTo: (destination: FlowDestination) => void;
  /** Leaves the whole-window route (Messages, Ask Duna, the scorekeeper). */
  readonly closeWindow: () => void;
  /** A match of an event: its detail (route `eventMatch`). */
  readonly openEventMatch: (eventSlug: string, matchId: string) => void;
  /** The score sheet of an event's match (route `eventScore`). */
  readonly openEventScore: (eventSlug: string, matchId: string) => void;
  /** An event's final results (route `eventResults`). */
  readonly openEventResults: (eventSlug: string) => void;
  /** A player or team of an event: "player:<key>" or "team:<id>". */
  readonly openEventSubject: (eventSlug: string, subject: string) => void;
  /** A Home or New-sheet action ("find-match", "record-video", …). */
  readonly action: (action: HomeQuickAction) => void;
  readonly askDuna: (prompt?: string) => void;
  readonly openBooking: (bookingId: string) => void;
  readonly openEvent: (event: EventSummary) => void;
  readonly openEventAtIndex: (index: number) => void;
  readonly registerForEvent: (index: number) => void;
  /**
   * An open match's own checkout, to pay a place (SPLIT): the match's join
   * and pay flow when the app can load it, otherwise the match with "Pay
   * your place". Closing the checkout without paying shows the match.
   */
  readonly payMatchPlace: (match: {
    readonly pickupSessionId: string;
    readonly slug: string;
  }) => void;
  /** A match's result (route `result`). */
  readonly openMatch: (match: MatchSummary) => void;
  /** The film, private notes and conversation of a match (a sheet). */
  readonly openMatchDetails: (match: MatchSummary) => void;
  /** A club's page; `"add-credits"` opens it on the club's credit packs. */
  readonly openOrganization: (slug: string, intent?: "add-credits") => void;
  /** A venue's court times (route `court`). */
  readonly openVenue: (venueId: string) => void;
  /** Court times at a venue; the booking flow opens from there (M-P3). */
  readonly openCourtBooking: (
    request: Partial<CourtBookingRequest> & { readonly venueId: string },
  ) => void;
  readonly createMatch: () => void;
  readonly editProfile: () => void;
  readonly openArtwork: () => void;
  readonly openPath: (href: string) => void;
  readonly unreadMessages: number;
  readonly setUnreadMessages: (count: number) => void;
  /** What "Add a result" opens with (a Watch score, a stopped live match). */
  readonly scoreDraft?: ScoreDraft;
  readonly reviewWatchScore: (draft: WatchScoreDraft) => void;
  /** Opens "Add a result", pre-filled when a draft is given. */
  readonly addResult: (draft?: ScoreDraft) => void;
  /** The film studio reports upload progress for the shell banner. */
  readonly onVideoTransfer: (status: VideoTransferStatus | undefined) => void;
  /** A section's intro, or "What's in Duna" (every intro). */
  readonly showIntro: (request: IntroRequest) => void;
  /** Long press on the preview chip (preview builds): the Layout lab. */
  readonly openLayoutLab: () => void;
}

export const ShellContext = createContext<ShellNavigation | null>(null);

export function useShell(): ShellNavigation {
  const value = useContext(ShellContext);
  if (!value) throw new Error("useShell must be used inside the Player shell");
  return value;
}

/**
 * The shell as a tab's own root sees it (its hub, Home, Find's list): an
 * open from there starts the tab's stack again instead of pushing, because
 * the root is what Back from it returns to. `TabRoot` provides it to the
 * root panes as their `ShellContext`.
 */
export const RootShellContext = createContext<ShellNavigation | null>(null);

/**
 * Whether this route is the one showing. A route under a pushed one stays
 * mounted (so it is as the person left it); it can pause polling while
 * `false`.
 */
export const RouteFocusContext = createContext(true);

/**
 * What a `chrome: "screen"` route needs to draw its own top: Back (absent
 * when panes are side by side) and whether it sits under the status bar.
 */
export interface RouteChrome {
  readonly onBack?: () => void;
  readonly backLabel: string;
  readonly ownsStatusBar: boolean;
}
export const RouteChromeContext = createContext<RouteChrome>({
  backLabel: "Back",
  ownsStatusBar: false,
});

/** The route a screen was opened with (its intent, thread or prompt). */
export const RouteEntryContext = createContext<RouteEntry | null>(null);
