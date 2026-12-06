/**
 * Shared bookings data for the Player (SPLIT): one small API over
 * `player.sharedBookings.*` (the demo fixtures stand in for it in preview
 * builds, so every screen can be walked without an account), loaders that
 * refresh together after any write, and the one way to pay a share or a
 * balance through the existing native payment sheet.
 *
 * Every write sends a fresh idempotency key. A refusal keeps the server's
 * words (`serverMessage`) so the screen can show them beside a way forward.
 */
import {
  demoCreateOpenMatch,
  demoMarkNoticesRead,
  demoMatchStatus,
  demoJoinRequests,
  demoMySharedBooking,
  demoMySharedBookings,
  demoNudge,
  demoOpenMatchQuote,
  demoRemovePlayer,
  demoRequestToJoin,
  demoSharedIds,
  demoSharedNotices,
  demoVoteOnJoinRequest,
} from "@duna/core/demo/shared-bookings";
import { report } from "@duna/observability";
import * as Crypto from "expo-crypto";
import * as WebBrowser from "expo-web-browser";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Platform } from "react-native";
import { dunaWebUrl } from "../../../mobile-api";
import { usePlayerRuntime } from "../../../runtime";
import { useBillingAddressStep } from "../payments/BillingAddressStep";
import { usePaymentRunner } from "../payments/use-payments";
import { PREVIEW_MATCH_CONVERSATION_ID } from "../messages/preview-fixtures";
import {
  serverMessage,
  type JoinRequest,
  type MatchStatus,
  type SharedBooking,
  type SharedNotice,
} from "./shared-booking-model";

type SharedClient = NonNullable<
  ReturnType<typeof usePlayerRuntime>["client"]
>["player"]["sharedBookings"];
export type OpenMatchSlot = Parameters<
  SharedClient["quoteOpenMatch"]["query"]
>[0];
export type OpenMatchQuoteResult = Awaited<
  ReturnType<SharedClient["quoteOpenMatch"]["query"]>
>;
export type CreateOpenMatchInput = Parameters<
  SharedClient["createOpenMatch"]["mutate"]
>[0];
export type CreatedOpenMatch = Awaited<
  ReturnType<SharedClient["createOpenMatch"]["mutate"]>
>;

export interface SharedBookingsApi {
  /** False in preview builds: fixtures, and no payments. */
  readonly live: boolean;
  readonly mine: () => Promise<readonly SharedBooking[]>;
  readonly booking: (bookingId: string) => Promise<SharedBooking>;
  readonly nudge: (bookingId: string) => Promise<unknown>;
  readonly removePlayer: (
    bookingId: string,
    participantId: string,
  ) => Promise<unknown>;
  readonly match: (pickupSessionId: string) => Promise<MatchStatus>;
  readonly joinRequests: () => Promise<readonly JoinRequest[]>;
  readonly requestToJoin: (
    pickupSessionId: string,
    note: string | undefined,
  ) => Promise<unknown>;
  readonly vote: (
    requestId: string,
    vote: "approve" | "decline",
  ) => Promise<unknown>;
  readonly attachCourt: (pickupSessionId: string) => Promise<unknown>;
  readonly notices: () => Promise<readonly SharedNotice[]>;
  readonly markNoticesRead: (noticeIds: readonly string[]) => Promise<unknown>;
  /** What a place costs, and the hours the court is held and released. */
  readonly quoteOpenMatch: (
    slot: OpenMatchSlot,
  ) => Promise<OpenMatchQuoteResult>;
  /** The input carries the place price the host saw and its own key. */
  readonly createOpenMatch: (
    input: CreateOpenMatchInput,
  ) => Promise<CreatedOpenMatch>;
  /** A confirmed private booking's match, listed for anyone to join. */
  readonly openToPublic: (
    bookingId: string,
  ) => Promise<{ readonly pickupSessionId: string; readonly slug: string }>;
}

// Every loader re-reads when any shared-booking write lands.
let version = 0;
const listeners = new Set<() => void>();
export function sharedBookingsChanged(): void {
  version += 1;
  for (const listener of listeners) listener();
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
const readVersion = () => version;

/** The fixtures are the server's own demo answers; their shapes match. */
const fixture = <T>(value: unknown): Promise<T> => Promise.resolve(value as T);

/** Preview only: a demo request that names no conversation gets the preview's. */
function inPreviewConversation<
  T extends {
    readonly pickupSessionId: string;
    readonly conversationId?: string;
  },
>(request: T): T {
  return request.conversationId ||
    request.pickupSessionId !== demoSharedIds.match
    ? request
    : { ...request, conversationId: PREVIEW_MATCH_CONVERSATION_ID };
}

export function useSharedBookingsApi(): SharedBookingsApi | undefined {
  const runtime = usePlayerRuntime();
  const client = runtime.mode === "live" ? runtime.client : undefined;
  const preview = runtime.mode === "preview";
  return useMemo<SharedBookingsApi | undefined>(() => {
    if (client) {
      const api = client.player.sharedBookings;
      const key = () => Crypto.randomUUID();
      return {
        live: true,
        mine: () => api.mine.query(),
        booking: (bookingId) => api.booking.query({ bookingId }),
        nudge: (bookingId) =>
          api.nudge.mutate({ bookingId, idempotencyKey: key() }),
        removePlayer: (bookingId, participantId) =>
          api.removePlayer.mutate({
            bookingId,
            participantId,
            idempotencyKey: key(),
          }),
        match: (pickupSessionId) => api.match.query({ pickupSessionId }),
        joinRequests: () => api.joinRequests.query(),
        requestToJoin: (pickupSessionId, note) =>
          api.requestToJoin.mutate({
            pickupSessionId,
            ...(note ? { note } : {}),
            idempotencyKey: key(),
          }),
        vote: (requestId, vote) =>
          api.voteOnJoinRequest.mutate({
            requestId,
            vote,
            idempotencyKey: key(),
          }),
        attachCourt: (pickupSessionId) =>
          api.attachOpenMatchCourt.mutate({
            pickupSessionId,
            idempotencyKey: key(),
          }),
        notices: () => api.notices.query(),
        markNoticesRead: (noticeIds) =>
          api.markNoticesRead.mutate({ noticeIds: [...noticeIds] }),
        quoteOpenMatch: (slot) => api.quoteOpenMatch.query(slot),
        createOpenMatch: (input) => api.createOpenMatch.mutate(input),
        openToPublic: (bookingId) =>
          api.openToPublic.mutate({ bookingId, idempotencyKey: key() }),
      };
    }
    if (!preview) return undefined;
    const now = () => new Date();
    return {
      live: false,
      mine: () => fixture(demoMySharedBookings(now())),
      booking: (bookingId) => fixture(demoMySharedBooking(bookingId, now())),
      nudge: () => fixture(demoNudge()),
      removePlayer: (_bookingId, participantId) =>
        fixture(demoRemovePlayer(participantId)),
      // The preview's match has its own conversation in Messages: its
      // requests carry that conversation, as the server's do.
      match: (pickupSessionId) => {
        const status = demoMatchStatus(pickupSessionId, now());
        return fixture({
          ...status,
          joinRequests: status.joinRequests.map(inPreviewConversation),
        });
      },
      joinRequests: () =>
        fixture(demoJoinRequests(now()).map(inPreviewConversation)),
      requestToJoin: (pickupSessionId) =>
        fixture(demoRequestToJoin(pickupSessionId)),
      vote: (requestId, vote) =>
        fixture(demoVoteOnJoinRequest(requestId, vote, now())),
      attachCourt: () => fixture({ ok: true }),
      notices: () => fixture(demoSharedNotices(now())),
      markNoticesRead: (noticeIds) => fixture(demoMarkNoticesRead(noticeIds)),
      quoteOpenMatch: (slot) => fixture(demoOpenMatchQuote(slot.format)),
      createOpenMatch: (input) => fixture(demoCreateOpenMatch(input.format)),
      openToPublic: () =>
        fixture({
          pickupSessionId: demoSharedIds.match,
          slug: `pickup-${demoSharedIds.match}`,
        }),
    };
  }, [client, preview]);
}

export interface Loaded<T> {
  readonly data?: T;
  readonly loading: boolean;
  /** The server's words when the read was refused. */
  readonly error?: string;
  readonly reference?: string;
  readonly reload: () => void;
}

function useLoad<T>(
  load: ((api: SharedBookingsApi) => Promise<T>) | undefined,
  key: string,
  event: string,
): Loaded<T> {
  const api = useSharedBookingsApi();
  const changes = useSyncExternalStore(subscribe, readVersion, readVersion);
  // A pull to refresh (or the app's own sync) re-reads these too.
  const synced = usePlayerRuntime().lastSuccessfulSyncAt;
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{
    readonly key?: string;
    readonly data?: T;
    readonly error?: string;
    readonly reference?: string;
    readonly loading: boolean;
  }>({ loading: true });
  const loader = useRef(load);
  loader.current = load;
  useEffect(() => {
    const run = loader.current;
    if (!api || !run) {
      setState({ loading: false });
      return;
    }
    let active = true;
    setState((current) =>
      current.key === key
        ? { ...current, loading: true }
        : { key, loading: true },
    );
    void run(api)
      .then((data) => {
        if (active) setState({ key, data, loading: false });
      })
      .catch((reason: unknown) => {
        if (!active) return;
        setState((current) => ({
          key,
          // What was on screen stays readable under the error.
          ...(current.key === key && current.data !== undefined
            ? { data: current.data }
            : {}),
          error: serverMessage(reason, "Duna couldn't load this."),
          reference: report(reason, { event }),
          loading: false,
        }));
      });
    return () => {
      active = false;
    };
  }, [api, attempt, changes, event, key, synced]);
  const reload = useCallback(() => setAttempt((count) => count + 1), []);
  return {
    ...(state.key === key && state.data !== undefined
      ? { data: state.data }
      : {}),
    loading: state.loading,
    ...(state.error ? { error: state.error } : {}),
    ...(state.reference ? { reference: state.reference } : {}),
    reload,
  };
}

export function useMySharedBookings(): Loaded<readonly SharedBooking[]> {
  return useLoad((api) => api.mine(), "mine", "player.shared.mine_failed");
}

export function useSharedBooking(
  bookingId: string | undefined,
): Loaded<SharedBooking> {
  return useLoad(
    bookingId ? (api) => api.booking(bookingId) : undefined,
    `booking:${bookingId ?? ""}`,
    "player.shared.booking_failed",
  );
}

export function useMatchStatus(
  pickupSessionId: string | undefined,
): Loaded<MatchStatus> {
  return useLoad(
    pickupSessionId ? (api) => api.match(pickupSessionId) : undefined,
    `match:${pickupSessionId ?? ""}`,
    "player.shared.match_failed",
  );
}

export function useJoinRequests(): Loaded<readonly JoinRequest[]> {
  return useLoad(
    (api) => api.joinRequests(),
    "requests",
    "player.shared.requests_failed",
  );
}

/** The server's quote for an open match at a slot; absent without a slot. */
export function useOpenMatchQuote(
  slot: OpenMatchSlot | undefined,
): Loaded<OpenMatchQuoteResult> {
  return useLoad(
    slot ? (api) => api.quoteOpenMatch(slot) : undefined,
    `open-match-quote:${slot ? JSON.stringify(slot) : ""}`,
    "player.shared.open_match_quote_failed",
  );
}

export function useSharedNotices(): Loaded<readonly SharedNotice[]> {
  return useLoad(
    (api) => api.notices(),
    "notices",
    "player.shared.notices_failed",
  );
}

/** A tick for countdowns: the current time, refreshed as often as needed. */
export function useNow(everyMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(timer);
  }, [everyMs]);
  return now;
}

export type PayOutcome =
  /** The server has the money: refetch and celebrate. */
  | { readonly kind: "paid" }
  /** The sheet finished; the server is still confirming. */
  | { readonly kind: "confirming" }
  /** Closed or declined: nothing was charged. */
  | { readonly kind: "not-charged" }
  | { readonly kind: "refused"; readonly message: string };

export interface PolicyAsk {
  readonly title: string;
  readonly markdown: string;
  readonly requireFullScroll: boolean;
  readonly answer: (accepted: { readonly read: boolean } | undefined) => void;
}

/**
 * Pay my share (the invitation's checkout, after the venue's policy is read
 * and accepted once) or pay a balance owed, through the native payment
 * sheet. The caller renders `policy` (the existing `PolicySheet`) and
 * `billingElement`.
 */
export function useSharedPayment(): {
  readonly pay: (booking: SharedBooking) => Promise<PayOutcome>;
  readonly policy?: PolicyAsk;
  readonly billingElement: ReturnType<typeof useBillingAddressStep>["element"];
} {
  const runtime = usePlayerRuntime();
  const client = runtime.mode === "live" ? runtime.client : undefined;
  const payments = usePaymentRunner();
  const billing = useBillingAddressStep();
  const [policy, setPolicy] = useState<PolicyAsk>();
  const customerName = runtime.dashboard?.player?.displayName;

  const pay = useCallback(
    async (booking: SharedBooking): Promise<PayOutcome> => {
      if (!client)
        return {
          kind: "refused",
          message: "Sign in to pay. Preview builds can't take payments.",
        };
      const surface = Platform.OS === "web" ? "hosted" : "native";
      const urls = {
        successUrl: `${dunaWebUrl}/app?court_checkout=success`,
        cancelUrl: `${dunaWebUrl}/app?court_checkout=cancelled`,
      };
      try {
        let result: {
          readonly checkoutUrl?: string;
          readonly paymentSheet?: Parameters<typeof payments.pay>[0]["sheet"];
          readonly charge?: Parameters<typeof payments.pay>[0]["quote"];
        };
        if (booking.nextAction.kind === "pay-balance") {
          result = await client.player.sharedBookings.payBalance.mutate({
            bookingId: booking.bookingId,
            paymentSurface: surface,
            ...urls,
            idempotencyKey: Crypto.randomUUID(),
          });
        } else {
          const inviteToken = booking.nextAction.inviteToken;
          if (!inviteToken)
            return {
              kind: "refused",
              message:
                "Your payment link isn't ready yet. Pull to refresh, or open the invitation you were sent.",
            };
          const invite = await client.public.courtBookingInvite.query({
            inviteToken,
          });
          const accepted = await new Promise<
            { readonly read: boolean } | undefined
          >((resolve) =>
            setPolicy({
              title: invite.policy.title,
              markdown: invite.policy.markdown,
              requireFullScroll: invite.policy.requireFullScroll,
              answer: resolve,
            }),
          );
          setPolicy(undefined);
          if (!accepted) return { kind: "not-charged" };
          const idempotencyKey = Crypto.randomUUID();
          result = await billing.run((billingAddress) =>
            client.player.startParticipantShareCheckout.mutate({
              inviteToken,
              paymentSurface: surface,
              billingAddress,
              policyAccepted: true,
              policyFullScrollConfirmed:
                accepted.read || !invite.policy.requireFullScroll,
              ...urls,
              idempotencyKey,
            }),
          );
        }
        if (result.paymentSheet) {
          const paid = await payments.pay({
            title:
              booking.nextAction.kind === "pay-balance"
                ? "Court balance"
                : "Your share of the court",
            sheet: result.paymentSheet,
            quote: result.charge,
            confirmTax: true,
            ...(customerName ? { customerName } : {}),
          });
          if (paid.kind === "not-charged") return { kind: "not-charged" };
          sharedBookingsChanged();
          void runtime.refresh();
          return { kind: paid.kind };
        }
        if (result.checkoutUrl && Platform.OS === "web") {
          await WebBrowser.openBrowserAsync(result.checkoutUrl);
          sharedBookingsChanged();
          return { kind: "confirming" };
        }
        // Nothing to pay (the server settled it another way): show the truth.
        sharedBookingsChanged();
        return { kind: "confirming" };
      } catch (reason) {
        setPolicy(undefined);
        report(reason, { event: "player.shared.pay_failed" });
        return {
          kind: "refused",
          message: serverMessage(
            reason,
            "Duna couldn't start the payment. Nothing was charged.",
          ),
        };
      }
    },
    [billing, client, customerName, payments, runtime],
  );

  return {
    pay,
    ...(policy ? { policy } : {}),
    billingElement: billing.element,
  };
}
