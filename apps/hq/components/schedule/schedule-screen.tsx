"use client";

import { hqHref } from "@duna/core/hq-routes";
import { Icon } from "@duna/ui/icons";
import {
  Button,
  ConditionsLine,
  DatePicker,
  EmptyFirstUse,
  EmptyState,
  errorToast,
  Field,
  FilterChip,
  Menu,
  MenuContent,
  MenuItem,
  MenuTrigger,
  Notice,
  OfflineBanner,
  PersonLine,
  PersonSelect,
  Select,
  Sheet,
  SheetContent,
  TimeZoneNote,
  undoToast,
  useConfirm,
} from "@duna/ui/tideline";
import { addCalendarDays, localDateOf } from "@duna/scheduling";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  checkInAction,
  coachAvailabilityAction,
  moveItemAction,
  previewMoveAction,
} from "@/app/(next)/(hq)/schedule/actions";
import { SessionSheet } from "../participation/session-sheet";
import { ClosureSheet, type ClosureDraft } from "./closure-sheet";
import { CreateSheet, type CreateDraft } from "./create-sheet";
import { ItemPanel, type MoveRequest } from "./item-panel";
import { NowAndNextStrip } from "./now-next";
import { ScheduleAgenda } from "./schedule-agenda";
import type { ScheduleData } from "./schedule-data";
import { ScheduleGrid, type Lane, type SlotDraft } from "./schedule-grid";
import {
  clock,
  clockRange,
  durationWords,
  money,
  explainConflicts,
  filterItems,
  itemKey,
  itemKinds,
  kindFilterLabels,
  longDate,
  MINUTE_MS,
  namesWords,
  onDay,
  placeDay,
  plural,
  scheduleHref,
  shortDate,
  stepDate,
  viewDays,
  weekDays,
  whoIsFree,
  type ItemKind,
  type ItemPerson,
  type ScheduleItem,
  type ScheduleQuery,
  personOption,
} from "./schedule-model";
import { act, reportError, useSheetSide } from "./schedule-parts";
import {
  conflictSentence,
  handoffFor,
  recipientsWords,
  type DraftHandoff,
} from "./schedule-desk";
import { MoneyActionError } from "../money/money-action-result";
import { PageHeader } from "../shell/page-header";

export type ScheduleIntent = "book" | "who" | "date" | "close" | "weather";

interface Override {
  readonly startsAt: string;
  readonly endsAt: string;
  readonly courtId?: string;
  readonly courtName?: string;
}

/**
 * Schedule (H-SCHEDULE): the club's one calendar. Day or week, by court or
 * by coach, for one place or all; the agenda list on a phone. Everything
 * the view shows is in the address (date, view, place, court, coach, kind,
 * the open item), so it is shareable and Back works.
 */
export function ScheduleScreen({
  data,
  query,
  explicitView,
  intent,
}: {
  readonly data: ScheduleData;
  readonly query: ScheduleQuery;
  /** False when the address chose no view: the phone then shows the agenda. */
  readonly explicitView: boolean;
  readonly intent?: ScheduleIntent;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const [nowMs, setNowMs] = useState(data.nowMs);
  const [viewerZone, setViewerZone] = useState<string>();
  const [phone, setPhone] = useState(false);
  const [overrides, setOverrides] = useState<ReadonlyMap<string, Override>>(
    new Map(),
  );
  const [checks, setChecks] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  const [createDraft, setCreateDraft] = useState<CreateDraft | null>(null);
  const [closure, setClosure] = useState<ClosureDraft | null>(null);
  const [whoOpen, setWhoOpen] = useState(false);
  const [dateOpen, setDateOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  // A message prepared for the people a move or cancellation affects.
  const [handoff, setHandoff] = useState<DraftHandoff | null>(null);
  const { permissions, timeZone } = data;
  // Coaches' availability, read once when first needed (see ensureAvailability).
  const [availability, setAvailability] = useState<Readonly<
    Record<
      string,
      NonNullable<ScheduleData["coaches"][number]["availability"]> | null
    >
  > | null>(null);
  const coaches = useMemo(
    () =>
      data.coaches.map((coach) => {
        const loaded = coach.staffProfileId
          ? availability?.[coach.staffProfileId]
          : undefined;
        return loaded ? { ...coach, availability: loaded } : coach;
      }),
    [availability, data.coaches],
  );
  const availabilityMissing = availability
    ? data.coaches.filter(
        (coach) => !coach.staffProfileId || !availability[coach.staffProfileId],
      ).length
    : 0;
  // One read for the whole team, for the days on screen (and the week after,
  // where a create or move may land).
  const shownDays = viewDays(query);
  const availabilityFrom = addCalendarDays(shownDays[0]!, -1);
  const availabilityTo = addCalendarDays(shownDays.at(-1)!, 7);
  const [availabilityRange, setAvailabilityRange] = useState("");
  const ensureAvailability = useCallback(async () => {
    const range = `${availabilityFrom}:${availabilityTo}`;
    if (availability && availabilityRange === range) return availability;
    const ids = data.coaches.flatMap((coach) =>
      coach.staffProfileId ? [coach.staffProfileId] : [],
    );
    if (ids.length === 0) {
      setAvailability({});
      return {};
    }
    try {
      const loaded = await coachAvailabilityAction({
        from: availabilityFrom,
        to: availabilityTo,
        staffProfileIds: ids,
      });
      setAvailability(loaded);
      setAvailabilityRange(range);
      return loaded;
    } catch {
      setAvailability({});
      return {};
    }
  }, [
    availability,
    availabilityFrom,
    availabilityRange,
    availabilityTo,
    data.coaches,
  ]);

  useEffect(() => {
    setViewerZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
    // "Phone" follows the same rule as the stylesheet: the main column (not
    // the window) is under 768 px, as on a tablet beside the sidebar.
    const main = document.querySelector(".hqs-main") ?? document.body;
    const sync = () => {
      const style = getComputedStyle(main);
      const inline =
        main.clientWidth -
        Number.parseFloat(style.paddingLeft) -
        Number.parseFloat(style.paddingRight);
      setPhone(inline < 768);
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(main);
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => {
      window.clearInterval(timer);
      observer.disconnect();
    };
  }, []);

  // Server data replaces local guesses once it arrives.
  useEffect(() => {
    setOverrides(new Map());
    setChecks(new Map());
    setPending(new Set());
  }, [data]);

  const go = useCallback(
    (patch: Partial<ScheduleQuery>, replace = false) => {
      // A chosen view stays in the address, so a phone keeps the day grid.
      const href = scheduleHref(
        query,
        patch,
        data.today,
        explicitView || patch.view !== undefined,
      );
      if (replace) router.replace(href, { scroll: false });
      else router.push(href, { scroll: false });
    },
    [data.today, explicitView, query, router],
  );

  const refresh = useCallback(() => router.refresh(), [router]);

  // A coach without write access sees their own day unless they choose otherwise.
  const effectiveQuery: ScheduleQuery = useMemo(
    () =>
      permissions.ownDayOnly && !query.coach && data.viewerId
        ? { ...query, coach: data.viewerId }
        : query,
    [data.viewerId, permissions.ownDayOnly, query],
  );

  const places = useMemo(
    () =>
      query.place
        ? data.places.filter((place) => place.id === query.place)
        : data.places,
    [data.places, query.place],
  );
  const courts = useMemo(
    () => places.flatMap((place) => place.courts),
    [places],
  );
  const allCourts = useMemo(
    () => data.places.flatMap((place) => place.courts),
    [data.places],
  );

  const items = useMemo(
    () =>
      data.items.map((item) => {
        const moved = overrides.get(item.id);
        const people = item.people.map((person) => {
          const checked = checks.get(`${item.id}:${person.id}`);
          return checked === undefined
            ? person
            : { ...person, checkedIn: checked };
        });
        return moved
          ? {
              ...item,
              startsAt: moved.startsAt,
              endsAt: moved.endsAt,
              ...(moved.courtId
                ? { courtId: moved.courtId, courtName: moved.courtName }
                : {}),
              people,
            }
          : { ...item, people };
      }),
    [checks, data.items, overrides],
  );

  const visible = useMemo(
    () => filterItems(items, effectiveQuery),
    [effectiveQuery, items],
  );
  const openItem = query.open
    ? (items.find((item) => itemKey(item) === query.open) ?? null)
    : null;

  const openSession =
    openItem?.source === "catalog-occurrence"
      ? (data.sessions[openItem.id] ?? null)
      : null;

  const canCheckIn = useCallback(
    (item: ScheduleItem) =>
      permissions.change ||
      (permissions.checkIn &&
        item.coachId !== undefined &&
        item.coachId === data.viewerId),
    [data.viewerId, permissions.change, permissions.checkIn],
  );
  const caps = data.capabilities;
  const canMove = useCallback(
    (item: ScheduleItem) =>
      permissions.change &&
      item.movable &&
      !item.cancelled &&
      // Court bookings move only once their procedure exists.
      (item.kind !== "booking" || caps.moveBooking),
    [caps.moveBooking, permissions.change],
  );

  // Availability is read the first time something needs it ("Who is free";
  // a session's move reads it itself).
  useEffect(() => {
    if (whoOpen) void ensureAvailability();
  }, [whoOpen, ensureAvailability]);

  // Intents from the command palette (`?intent=`), handled once.
  useEffect(() => {
    if (!intent) return;
    if (intent === "book") openCreate();
    if (intent === "who") setWhoOpen(true);
    if (intent === "date") setDateOpen(true);
    if (intent === "close" && permissions.change)
      setClosure({ date: query.date, weather: false });
    if (intent === "weather" && permissions.change)
      setClosure({ date: query.date, weather: true });
    router.replace(scheduleHref(query, {}, data.today, explicitView), {
      scroll: false,
    });
    // Only when an intent arrives.
  }, [intent]);

  function openCreate(kind?: CreateDraft["kind"]) {
    if (!permissions.change || allCourts.length === 0) return;
    const day = placeDay(query.date, timeZone);
    const quarter = 15 * MINUTE_MS;
    const start =
      query.date === data.today
        ? Math.ceil((nowMs + quarter) / quarter) * quarter
        : day.startMs +
          (day.hours.find((hour) => hour.hour >= 9)?.minute ?? 540) * MINUTE_MS;
    const startsAt = new Date(start).toISOString();
    setCreateDraft({
      startsAt,
      endsAt: new Date(start + 60 * MINUTE_MS).toISOString(),
      ...(query.court ? { courtId: query.court } : {}),
      ...(kind
        ? { kind }
        : caps.createBooking
          ? {}
          : { kind: "block" as const }),
    });
  }

  const onCreateSlot = (draft: SlotDraft) => {
    if (!permissions.change) return;
    setCreateDraft({
      startsAt: draft.startsAt,
      endsAt: draft.endsAt,
      ...(draft.lane.courtId ? { courtId: draft.lane.courtId } : {}),
      ...(draft.lane.coachId ? { coachId: draft.lane.coachId } : {}),
    });
  };

  const onOpen = (item: ScheduleItem) => go({ open: itemKey(item) });

  const requestMove = async (item: ScheduleItem, next: MoveRequest) => {
    if (!canMove(item)) {
      errorToast(`${item.title} can't be moved from here.`, {
        description: permissions.change
          ? "Player matches, events and blocks stay where they are; open them to change them."
          : "Your role can see the schedule but not change it.",
      });
      return;
    }
    const courtId = next.courtId ?? item.courtId;
    const court = allCourts.find((candidate) => candidate.id === courtId);
    const loaded = item.coachId ? await ensureAvailability() : null;
    const listed = data.coaches.find(
      (candidate) => candidate.id === item.coachId,
    );
    const coach =
      listed && loaded && listed.staffProfileId && loaded[listed.staffProfileId]
        ? { ...listed, availability: loaded[listed.staffProfileId]! }
        : listed;
    const [conflict] = explainConflicts(
      {
        startsAt: next.startsAt,
        endsAt: next.endsAt,
        ...(court ? { court } : {}),
        ...(coach ? { coach } : {}),
        ignoreId: item.id,
        timeZone: item.timeZone,
      },
      items,
    );
    if (conflict) {
      errorToast(`${item.title} can't go there`, {
        description: `${conflict.sentence}. Nothing was moved.`,
      });
      return;
    }
    const zone = item.timeZone;
    const when = clock(next.startsAt, zone);
    if (
      item.kind === "booking" &&
      (item.source === "court-booking" || item.source === "demo")
    ) {
      await moveBooking(item, next, court);
      return;
    }
    const override: Override = {
      startsAt: next.startsAt,
      endsAt: next.endsAt,
      ...(court && court.id !== item.courtId
        ? { courtId: court.id, courtName: court.name }
        : {}),
    };
    const apply = () => {
      setOverrides((current) => new Map(current).set(item.id, override));
      return () =>
        setOverrides((current) => {
          const copy = new Map(current);
          copy.delete(item.id);
          return copy;
        });
    };
    const perform = ({ idempotencyKey }: { idempotencyKey: string }) =>
      act(
        moveItemAction({
          id: item.id,
          source: item.source,
          startsAt: next.startsAt,
          endsAt: next.endsAt,
          ...(override.courtId ? { courtId: override.courtId } : {}),
          kind: item.kind,
          idempotencyKey,
        }),
      );
    const reverse = () =>
      act(
        moveItemAction({
          id: item.id,
          kind: item.kind,
          source: item.source,
          startsAt: item.startsAt,
          endsAt: item.endsAt,
          ...(override.courtId && item.courtId
            ? { courtId: item.courtId }
            : {}),
          idempotencyKey: crypto.randomUUID(),
        }),
      );
    const where = override.courtName ? ` on ${override.courtName}` : "";
    const people = item.people.filter((person) => !person.noShow);
    if (people.length === 0) {
      await confirm.run({
        tier: "undo",
        title: `${item.title} moved to ${when}${where}`,
        undoneMessage: `${item.title} is back at ${clock(item.startsAt, zone)}`,
        optimistic: apply,
        perform,
        // The actions revalidate the schedule themselves; a refresh here
        // could land after Undo and show the old answer.
        reverse: () => reverse(),
        report: reportError,
      });
      return;
    }
    const names = people.map((person) => person.name);
    const outcome = await confirm.run({
      tier: "confirm",
      title: `Move ${item.title} to ${when}?`,
      description: `From ${clockRange(item.startsAt, item.endsAt, zone)}${item.courtName ? ` on ${item.courtName}` : ""} to ${clockRange(next.startsAt, next.endsAt, zone)}${override.courtName ? ` on ${override.courtName}` : item.courtName ? ` on ${item.courtName}` : ""}, ${longDate(localDateOf(Date.parse(next.startsAt), zone))}.`,
      affected: `${plural(people.length, "person", "people")} booked ${people.length === 1 ? "is" : "are"} sent the new time: ${namesWords(names)}.`,
      verb: `Move and tell ${plural(people.length, "person", "people")}`,
      cancelLabel: "Leave it where it was",
      agentConfirm: `Moves ${item.title} to ${when} and tells ${people.length} people`,
      perform,
      report: reportError,
    });
    if (outcome.status !== "done") return;
    const rollback = apply();
    undoToast(`${item.title} moved to ${when}`, {
      description: `${plural(people.length, "person", "people")} ${people.length === 1 ? "was" : "were"} sent the new time.`,
      onUndo: async () => {
        rollback();
        await reverse();
      },
    });
  };

  /**
   * A court booking's move: the API previews it (still free by the shared
   * rule? a new price? who would be told?), the person confirms (the price
   * change restated, at the strong tier), and Undo moves it back to where
   * the API says it was. A message is only ever prepared, in Inbox.
   */
  const moveBooking = async (
    item: ScheduleItem,
    next: MoveRequest,
    court: (typeof allCourts)[number] | undefined,
  ) => {
    const zone = item.timeZone;
    const when = clock(next.startsAt, zone);
    const target = {
      id: item.id,
      source: item.source,
      kind: item.kind,
      startsAt: next.startsAt,
      endsAt: next.endsAt,
      ...(court && court.id !== item.courtId ? { courtId: court.id } : {}),
    };
    setPending((current) => new Set(current).add(item.id));
    const answer = await previewMoveAction(target).catch((error: unknown) => {
      reportError(error);
      return null;
    });
    setPending((current) => {
      const copy = new Set(current);
      copy.delete(item.id);
      return copy;
    });
    if (!answer) {
      errorToast(`${item.title} couldn't be checked`, {
        description: "Something went wrong on our side. Nothing was moved.",
      });
      return;
    }
    if (!answer.ok) {
      errorToast(`${item.title} can't be moved`, {
        description: answer.message,
        ...(answer.reference ? { reference: answer.reference } : {}),
      });
      return;
    }
    const preview = answer.data;
    const toCourt = court?.name ?? preview.to.courtName;
    if (!preview.available) {
      const [conflict] = preview.conflicts;
      errorToast(`${item.title} can't go there`, {
        description: `${conflict ? conflictSentence(conflict, toCourt, zone) : "That time isn't free"}. Nothing was moved.`,
      });
      return;
    }
    const override: Override = {
      startsAt: next.startsAt,
      endsAt: next.endsAt,
      ...(court && court.id !== item.courtId
        ? { courtId: court.id, courtName: court.name }
        : {}),
    };
    const notify = (next.notify ?? true) && preview.draft.recipients.length > 0;
    const price = preview.price;
    const currency = price.currency ?? item.currency;
    const priceChange = preview.requiresPriceConfirmation;
    const amounts =
      price.currentTotalMinor !== undefined && price.newTotalMinor !== undefined
        ? {
            from: money(price.currentTotalMinor, currency),
            to: money(price.newTotalMinor, currency),
          }
        : undefined;
    const priceWords =
      price.action === "reprice"
        ? amounts
          ? `The price changes from ${amounts.from} to ${amounts.to}: the unpaid desk order takes the court's rate for the new time.`
          : "The price changes to the court's rate for the new time."
        : price.action === "kept"
          ? "The price stays as booked."
          : "";
    const outcome = await confirm.run({
      tier: priceChange ? "strong" : "confirm",
      title: `Move ${item.title} to ${when}?`,
      description: [
        `From ${clockRange(item.startsAt, item.endsAt, zone)} on ${item.courtName ?? preview.from.courtName} to ${clockRange(next.startsAt, next.endsAt, zone)} on ${toCourt}, ${longDate(localDateOf(Date.parse(next.startsAt), zone))}.`,
        priceWords,
        preview.materialChange
          ? "It moves by an hour or more, so the players may ask for a full refund."
          : "",
      ]
        .filter(Boolean)
        .join(" "),
      affected: notify
        ? `A message for ${recipientsWords(preview.draft)} is prepared in Inbox for you to review. Nothing is sent from here.`
        : "Nobody is told from here.",
      ...(priceChange
        ? {
            ...(amounts ? { amount: amounts.to } : {}),
            recipients: item.who ?? item.title,
            consequence: amounts
              ? `The booking's price changes from ${amounts.from} to ${amounts.to}.`
              : "The booking's price changes to the new time's rate.",
          }
        : {}),
      verb:
        priceChange && amounts
          ? `Move it, new price ${amounts.to}`
          : `Move to ${when}`,
      cancelLabel: "Leave it where it was",
      agentConfirm: `Moves ${item.title} to ${when} on ${toCourt}${priceChange ? " at the new price" : ""}`,
      perform: ({ idempotencyKey }) =>
        act(
          moveItemAction({
            ...target,
            previewToken: preview.previewToken,
            notify,
            ...(priceChange ? { confirmedPriceChange: true } : {}),
            idempotencyKey,
          }),
        ),
      report: reportError,
    });
    if (outcome.status !== "done") return;
    const result = outcome.result;
    const rollback = (() => {
      setOverrides((current) => new Map(current).set(item.id, override));
      return () =>
        setOverrides((current) => {
          const copy = new Map(current);
          copy.delete(item.id);
          return copy;
        });
    })();
    const drafted = notify
      ? handoffFor(
          `${item.title} moved to ${when}`,
          result.draft,
          result.conciergeDraft,
        )
      : null;
    if (drafted) setHandoff(drafted);
    const back = result.undo ?? {
      startsAt: item.startsAt,
      endsAt: item.endsAt,
      courtId: item.courtId ?? "",
    };
    undoToast(`${item.title} moved to ${when}`, {
      description: drafted
        ? "A message draft is ready in Inbox."
        : result.repriced && amounts
          ? `New price ${amounts.to}.`
          : undefined,
      onUndo: async () => {
        rollback();
        await act(
          moveItemAction({
            id: item.id,
            source: item.source,
            kind: item.kind,
            startsAt: back.startsAt,
            endsAt: back.endsAt,
            ...(back.courtId && back.courtId !== (court?.id ?? item.courtId)
              ? { courtId: back.courtId }
              : {}),
            notify: false,
            // Back to the price the person saw before the move.
            ...(result.repriced ? { confirmedPriceChange: true } : {}),
            idempotencyKey: crypto.randomUUID(),
          }),
        ).catch((error: unknown) => {
          errorToast(`${item.title} couldn't be moved back`, {
            description:
              error instanceof MoneyActionError
                ? error.userMessage
                : "Something went wrong on our side.",
            ...(error instanceof MoneyActionError && error.reference
              ? { reference: error.reference }
              : {}),
          });
          throw error;
        });
      },
    });
  };

  const checkIn = (item: ScheduleItem, person: ItemPerson) => {
    const key = `${item.id}:${person.id}`;
    void confirm.run({
      tier: "undo",
      title: `${person.name} checked in`,
      undoneMessage: `${person.name} is no longer checked in`,
      optimistic: () => {
        setChecks((current) => new Map(current).set(key, true));
        return () =>
          setChecks((current) => {
            const copy = new Map(current);
            copy.delete(key);
            return copy;
          });
      },
      perform: ({ idempotencyKey }) =>
        act(
          checkInAction({
            itemId: item.id,
            source: item.source,
            rowId: person.id,
            checkedIn: true,
            idempotencyKey,
          }),
        ),
      reverse: async () => {
        await act(
          checkInAction({
            itemId: item.id,
            source: item.source,
            rowId: person.id,
            checkedIn: false,
            idempotencyKey: crypto.randomUUID(),
          }),
        );
        // Shown as not checked in until the revalidated schedule arrives.
        setChecks((current) => new Map(current).set(key, false));
      },
      report: reportError,
    });
  };

  /* ------------------------------ lanes ------------------------------ */
  const days = viewDays(effectiveQuery).map((date) => placeDay(date, timeZone));
  const lanes: Lane[] = useMemo(() => {
    if (query.view === "week") {
      return days.map((day) => ({
        id: day.date,
        label: shortDate(day.date),
        ...(day.date === data.today ? { sublabel: "Today" } : {}),
        day,
        ...(effectiveQuery.court ? { courtId: effectiveQuery.court } : {}),
        ...(effectiveQuery.coach ? { coachId: effectiveQuery.coach } : {}),
      }));
    }
    const day = days[0]!;
    const onThisDay = visible.filter((item) => onDay(item, day));
    if (query.by === "coach") {
      const coachLanes: Lane[] = data.coaches
        .filter(
          (coach) => !effectiveQuery.coach || coach.id === effectiveQuery.coach,
        )
        .map((coach) => ({
          id: coach.id,
          label: coach.name,
          day,
          coachId: coach.id,
        }));
      // A session's own coach who is not on the team list still gets a lane.
      for (const item of onThisDay) {
        if (
          item.coachId &&
          !coachLanes.some((lane) => lane.id === item.coachId)
        ) {
          coachLanes.push({
            id: item.coachId,
            label: item.coachName ?? "Coach",
            day,
            coachId: item.coachId,
            readonly: true,
          });
        }
      }
      return coachLanes;
    }
    const result: Lane[] = courts
      .filter(
        (court) => !effectiveQuery.court || court.id === effectiveQuery.court,
      )
      .map((court) => ({
        id: court.id,
        label: court.name,
        sublabel: [
          places.length > 1 || data.places.length > 1
            ? data.places.find((place) => place.id === court.placeId)?.name
            : undefined,
          court.lit ? "Lit" : "No lights",
        ]
          .filter(Boolean)
          .join(" · "),
        day,
        courtId: court.id,
      }));
    // A session on a court this list does not hold (another place's, or one
    // not set up here yet) still shows on its own court's lane.
    for (const item of onThisDay) {
      if (
        item.courtId &&
        (!effectiveQuery.court || item.courtId === effectiveQuery.court) &&
        !result.some((lane) => lane.id === item.courtId)
      ) {
        result.push({
          id: item.courtId,
          label: item.courtName ?? "Court",
          sublabel: item.placeName,
          day,
          courtId: item.courtId,
          readonly: true,
        });
      }
    }
    // Only sessions that name no court at all.
    if (!effectiveQuery.court && onThisDay.some((item) => !item.courtId)) {
      result.push({
        id: "no-court",
        label: "No court",
        sublabel: "Not on a court yet",
        day,
        readonly: true,
      });
    }
    return result;
    // days is derived from the query.
  }, [
    courts,
    data.coaches,
    data.today,
    effectiveQuery,
    places.length,
    query.by,
    query.view,
    visible,
  ]);

  const laneItems = useCallback(
    (lane: Lane) =>
      visible.filter((item) => {
        if (query.view === "week") return true;
        if (lane.id === "no-court") return !item.courtId;
        if (query.by === "coach") return item.coachId === lane.coachId;
        return item.courtId === lane.courtId;
      }),
    [query.by, query.view, visible],
  );

  /* ---------------------------- the header --------------------------- */
  const conditions = data.conditions;
  const sunsetMs =
    conditions.state === "ready" && conditions.day.sun?.sunset
      ? conditions.day.sun.sunset
      : undefined;
  const dateLabel =
    query.view === "week"
      ? `Week of ${longDate(weekDays(query.date)[0]!)}`
      : longDate(query.date);
  const isToday = query.date === data.today;
  const placeName =
    places.length === 1
      ? places[0]!.name
      : places.length === 0
        ? data.organization
        : `${data.organization} · ${plural(places.length, "place")}`;

  const noCourts = allCourts.length === 0;
  const auto = !explicitView && query.view === "day";
  const coachView = permissions.ownDayOnly && !query.coach;
  // On a phone the unchosen view is the agenda, and the toggle says so.
  const shownView = auto && phone ? "list" : query.view;

  const conditionHour =
    conditions.state === "ready"
      ? (conditions.day.hours.reduce((best, hour) =>
          Math.abs(
            hour.at -
              (isToday
                ? nowMs
                : placeDay(query.date, timeZone).startMs + 12 * 60 * MINUTE_MS),
          ) <
          Math.abs(
            best.at -
              (isToday
                ? nowMs
                : placeDay(query.date, timeZone).startMs + 12 * 60 * MINUTE_MS),
          )
            ? hour
            : best,
        ) ?? null)
      : null;

  const kindToggle = (kind: ItemKind) =>
    go({
      kinds: query.kinds.includes(kind)
        ? query.kinds.filter((candidate) => candidate !== kind)
        : [...query.kinds, kind],
    });

  const emptyDay = permissions.change ? (
    <EmptyState
      actions={
        <Button onClick={() => openCreate()} variant="secondary">
          Add a booking
        </Button>
      }
      description="Press an empty slot on the calendar, or add one here."
      icon="schedule"
      title={`Nothing on ${longDate(query.date)}`}
    />
  ) : (
    <EmptyState icon="schedule" title={`Nothing on ${longDate(query.date)}`} />
  );

  const filterControls = (
    <>
      {data.places.length > 1 ? (
        <Select
          aria-label="Place"
          onValueChange={(value) =>
            go({
              place: value === "all" ? undefined : (value ?? undefined),
              court: undefined,
            })
          }
          options={[
            { value: "all", label: "All places" },
            ...data.places.map((place) => ({
              value: place.id,
              label: place.name,
            })),
          ]}
          value={query.place ?? "all"}
        />
      ) : null}
      {courts.length > 1 ? (
        <Select
          aria-label="Court"
          onValueChange={(value) =>
            go({ court: value === "all" ? undefined : (value ?? undefined) })
          }
          options={[
            { value: "all", label: "All courts" },
            ...courts.map((court) => ({
              value: court.id,
              label: court.name,
            })),
          ]}
          value={query.court ?? "all"}
        />
      ) : null}
      {data.coaches.length > 0 ? (
        <PersonSelect
          aria-label="Coach"
          leading={[{ value: "all", label: "All coaches" }]}
          onValueChange={(value) =>
            go({ coach: value === "all" ? undefined : (value ?? undefined) })
          }
          people={data.coaches.map(personOption)}
          value={effectiveQuery.coach ?? "all"}
        />
      ) : null}
      {itemKinds.map((kind) => (
        <FilterChip
          key={kind}
          onPressedChange={() => kindToggle(kind)}
          pressed={query.kinds.includes(kind)}
        >
          {kindFilterLabels[kind]}
        </FilterChip>
      ))}
    </>
  );
  const activeFilters =
    (query.place ? 1 : 0) +
    (query.court ? 1 : 0) +
    (query.coach ? 1 : 0) +
    query.kinds.length;

  return (
    <>
      {confirm.dialog}
      <PageHeader
        actions={
          <ScheduleActions
            canBook={caps.createBooking}
            canChange={permissions.change && !noCourts}
            hasCoaches={data.coaches.length > 0}
            onBlock={() => openCreate("block")}
            onClose={() => setClosure({ date: query.date, weather: false })}
            onNew={() => openCreate()}
            onWho={() => setWhoOpen(true)}
          />
        }
        description={`${dateLabel} · ${placeName}`}
        title="Schedule"
      />
      <OfflineBanner writes="refused" />
      {handoff ? (
        <Notice
          action={
            <span className="sch-actions">
              <Button href={handoff.href} size="sm" variant="secondary">
                Open in Inbox
              </Button>
              <Button
                onClick={() => setHandoff(null)}
                size="sm"
                variant="ghost"
              >
                Dismiss
              </Button>
            </span>
          }
          data-testid="draft-handoff"
          role="status"
          title="A message draft is ready in Inbox"
          tone="info"
        >
          <p>
            {handoff.title}. For {namesWords(handoff.recipients)}; nothing has
            been sent, so review it in Inbox and send it from there.
          </p>
          {handoff.body ? (
            <p className="sch-quiet sch-draft">“{handoff.body}”</p>
          ) : null}
        </Notice>
      ) : null}
      <div
        className="sch-bar"
        role="toolbar"
        aria-label="Choose the day and view"
      >
        <div className="sch-bar__group">
          <Button
            aria-current={isToday ? "date" : undefined}
            disabled={isToday && query.view !== "week"}
            onClick={() => go({ date: data.today })}
            size="sm"
            variant="secondary"
          >
            Today
          </Button>
          <Button
            aria-label={
              query.view === "week" ? "Previous week" : "Previous day"
            }
            onClick={() => go({ date: stepDate(query, -1) })}
            size="sm"
            variant="ghost"
          >
            <Icon name="chevron-left" size="inline" />
          </Button>
          <Button
            aria-label={query.view === "week" ? "Next week" : "Next day"}
            onClick={() => go({ date: stepDate(query, 1) })}
            size="sm"
            variant="ghost"
          >
            <Icon name="chevron-right" size="inline" />
          </Button>
          <h2 className="sch-bar__date" aria-live="polite">
            {dateLabel}
          </h2>
          <Button
            className="sch-wide-only"
            onClick={() => setDateOpen((open) => !open)}
            size="sm"
            variant="ghost"
          >
            Go to date
          </Button>
        </div>
        <span className="sch-bar__spacer" />
        <div aria-label="View" className="sch-toggle" role="group">
          {(["day", "week", "list"] as const).map((view) => (
            <button
              aria-pressed={shownView === view}
              key={view}
              onClick={() => go({ view })}
              type="button"
            >
              {view === "day" ? "Day" : view === "week" ? "Week" : "List"}
            </button>
          ))}
        </div>
        {shownView === "day" ? (
          <div aria-label="Lanes" className="sch-toggle" role="group">
            {(["court", "coach"] as const).map((by) => (
              <button
                aria-pressed={query.by === by}
                key={by}
                onClick={() => go({ by })}
                type="button"
              >
                {by === "court" ? "Courts" : "Coaches"}
              </button>
            ))}
          </div>
        ) : null}
        <Button
          className="sch-phone-only"
          onClick={() => setFiltersOpen(true)}
          size="sm"
          variant="secondary"
        >
          {activeFilters > 0 ? `Filters · ${activeFilters}` : "Filters"}
        </Button>
      </div>
      <Sheet
        holdsInput={false}
        onOpenChange={(open) => setFiltersOpen(open)}
        open={filtersOpen}
        side="bottom"
      >
        {filtersOpen ? (
          <SheetContent title="Filters">
            <div
              aria-label="Filters"
              className="sch-filters-sheet"
              role="group"
            >
              {filterControls}
            </div>
          </SheetContent>
        ) : null}
      </Sheet>

      {dateOpen ? (
        <Field label="Go to date">
          <DatePicker
            onValueChange={(value) => {
              if (value) {
                setDateOpen(false);
                go({ date: value });
              }
            }}
            value={query.date}
          />
        </Field>
      ) : null}

      <div
        aria-label="Filters"
        className="sch-filters sch-wide-only"
        role="group"
      >
        {filterControls}
      </div>

      <div className="sch-line sch-conditions">
        {conditions.state === "ready" ? (
          <section
            aria-label={`Conditions for ${longDate(query.date)}`}
            className="sch-line"
          >
            <ConditionsLine
              call={conditions.day.alert?.level === "stop" ? "stop" : undefined}
              conditions={conditionHour}
              courtIsLit={conditions.day.litCourts > 0}
              now={nowMs}
              readAt={conditions.day.readAt}
              reason={
                conditions.day.alert?.level === "stop"
                  ? conditions.day.alert.headline
                  : undefined
              }
              status="ready"
              sun={conditions.day.sun}
              timeZone={timeZone}
            />
            {conditions.day.attribution ? (
              <span className="sch-quiet">{conditions.day.attribution}</span>
            ) : null}
          </section>
        ) : (
          <p className="sch-quiet">
            {conditions.state === "not-configured"
              ? "Weather and light aren't connected for this place yet."
              : conditions.state === "many-places"
                ? "Choose a place to see its weather and light."
                : query.view === "week"
                  ? "Weather and light show on the day view."
                  : "No forecast for this day yet."}
          </p>
        )}
        {viewerZone ? (
          <TimeZoneNote
            at={placeDay(query.date, timeZone).startMs + 12 * 60 * MINUTE_MS}
            timeZone={timeZone}
            viewerTimeZone={viewerZone}
          />
        ) : null}
        {data.demo ? (
          <p className="sch-demo">
            Demo club: your changes stay in this browser.
          </p>
        ) : null}
      </div>

      {query.open && !openItem ? (
        <Notice tone="info" title="That isn't on the schedule">
          It may have been cancelled or moved to a day that isn't loaded.
          Nothing was changed.
        </Notice>
      ) : null}

      {coachView ? (
        <Notice tone="info">
          This is your day. Choose “All coaches” to see everyone; changes to
          other people's bookings are for the front desk.
        </Notice>
      ) : null}

      {isToday && query.view !== "week" && !noCourts ? (
        <NowAndNextStrip
          canCheckIn={canCheckIn}
          items={visible}
          nowMs={nowMs}
          onCheckIn={checkIn}
          onOpen={onOpen}
        />
      ) : null}

      {conditions.state === "ready" &&
      conditions.day.alert?.level === "stop" &&
      permissions.change ? (
        <Notice
          action={
            <Button
              onClick={() =>
                setClosure({
                  date: query.date,
                  weather: true,
                  reason: conditions.day.alert?.headline.split("·")[0]?.trim(),
                })
              }
              size="sm"
              variant="secondary"
            >
              Stop play…
            </Button>
          }
          title={conditions.day.alert.headline}
          tone="warning"
        >
          Stop play on the courts affected and tell the people booked.
        </Notice>
      ) : null}

      {noCourts ? (
        <EmptyFirstUse
          action={
            permissions.change ? (
              <Button href={hqHref("places")} variant="primary">
                Add places and courts
              </Button>
            ) : (
              <Button href="/" variant="secondary">
                Back to Today
              </Button>
            )
          }
          description="The schedule is drawn by court. Add the club's places and courts in Club setup first."
          icon="court"
          title="No courts yet"
        />
      ) : (
        <>
          {query.view === "list" || auto ? (
            <ScheduleAgenda
              auto={auto}
              date={query.date}
              empty={emptyDay}
              items={visible}
              nowMs={nowMs}
              onDate={(date) => go({ date })}
              onOpen={onOpen}
              timeZone={timeZone}
              today={data.today}
            />
          ) : null}
          {query.view !== "list" ? (
            lanes.length === 0 ? (
              <EmptyState
                description={
                  query.by === "coach"
                    ? "Nobody on the team coaches yet. Invite coaches in Team."
                    : "No court matches the filters."
                }
                icon="coach"
                title={
                  query.by === "coach" ? "No coaches yet" : "No courts to show"
                }
              />
            ) : (
              <ScheduleGrid
                auto={auto}
                canCreate={permissions.change}
                canMove={canMove}
                items={laneItems}
                label={`${dateLabel}, ${query.view === "week" ? "by day" : query.by === "coach" ? "by coach" : "by court"}`}
                lanes={lanes}
                nowMs={nowMs}
                onCreate={onCreateSlot}
                onMove={(item, next) =>
                  void requestMove(item, {
                    startsAt: next.startsAt,
                    endsAt: next.endsAt,
                    ...(next.lane.courtId
                      ? { courtId: next.lane.courtId }
                      : {}),
                  })
                }
                onOpen={onOpen}
                onStepDay={(direction) =>
                  go({ date: stepDate(query, direction) })
                }
                pendingIds={pending}
                sunsetMs={query.view === "day" ? sunsetMs : undefined}
              />
            )
          ) : null}
          {query.by === "coach" && query.view === "day" ? (
            <p className="sch-quiet">
              Court bookings without a coach show in the Courts view.
            </p>
          ) : null}
          {availabilityMissing > 0 && data.coaches.length > 0 ? (
            <p className="sch-quiet">
              {plural(availabilityMissing, "coach has", "coaches have")} no
              availability on file, so their conflicts can't be checked.
            </p>
          ) : null}
        </>
      )}

      {/* One session panel in HQ: an offering's group session opens Offerings' own. */}
      <SessionSheet
        currency="USD"
        now={new Date(nowMs).toISOString()}
        onOpenChange={(open) => {
          if (!open) go({ open: undefined }, true);
        }}
        open={openSession !== null}
        permissions={{
          money: permissions.refund,
          sessions: permissions.change,
        }}
        sameOffering={Object.values(data.sessions).filter(
          (session) =>
            session.catalogItemId !== undefined &&
            session.catalogItemId === openSession?.catalogItemId,
        )}
        session={openSession}
      />
      <ItemPanel
        courts={allCourts}
        inventory={data.inventory}
        item={openSession ? null : openItem}
        members={data.people}
        nowMs={nowMs}
        onChanged={refresh}
        onCheckIn={(item, person) => {
          if (canCheckIn(item)) checkIn(item, person);
        }}
        onClose={() => go({ open: undefined }, true)}
        onDrafted={setHandoff}
        onMove={(item, next) => {
          go({ open: undefined }, true);
          void requestMove(item, next);
        }}
        permissions={{
          change: permissions.change,
          checkIn: openItem ? canCheckIn(openItem) : false,
          refund: permissions.refund,
          money: permissions.money,
          collect: permissions.collect,
          move: openItem ? canMove(openItem) : false,
          cancel: openItem
            ? openItem.kind !== "booking" || caps.cancelBooking
            : false,
          deskPayment: caps.deskPayment,
          removeBlock: caps.removeBlock,
        }}
      />
      <CreateSheet
        permissions={{
          book: caps.createBooking,
          money: permissions.money,
          setPrice: permissions.refund,
        }}
        courts={courts.length > 0 ? courts : allCourts}
        draft={createDraft}
        items={items}
        nowMs={nowMs}
        onClose={() => setCreateDraft(null)}
        onCreated={() => {
          setCreateDraft(null);
          refresh();
        }}
        people={data.people}
        timeZone={timeZone}
      />
      <ClosureSheet
        courts={courts.length > 0 ? courts : allCourts}
        draft={closure}
        items={items}
        nowMs={nowMs}
        onClose={() => setClosure(null)}
        onDone={() => {
          setClosure(null);
          refresh();
        }}
        timeZone={timeZone}
      />
      <WhoIsFreeSheet
        checking={availability === null}
        coaches={coaches}
        date={query.date}
        items={items}
        onClose={() => setWhoOpen(false)}
        open={whoOpen}
        timeZone={timeZone}
      />
    </>
  );
}

/**
 * The header's actions: one primary (New booking, or Block time while
 * bookings from HQ are switched off), the rest beside it. On a phone they
 * fold into one "Add or change" menu so today's day comes first.
 */
function ScheduleActions({
  canChange,
  canBook,
  hasCoaches,
  onNew,
  onBlock,
  onClose,
  onWho,
}: {
  readonly canChange: boolean;
  readonly canBook: boolean;
  readonly hasCoaches: boolean;
  readonly onNew: () => void;
  readonly onBlock: () => void;
  readonly onClose: () => void;
  readonly onWho: () => void;
}) {
  const checkIn = (
    <Button href={hqHref("scheduleCheckIn")} variant="ghost">
      Check-in
    </Button>
  );
  return (
    <>
      <div
        aria-label="Schedule actions"
        className="sch-actions sch-actions--wide"
        role="group"
      >
        {canChange ? (
          <>
            {canBook ? (
              <Button onClick={onNew} variant="primary">
                New booking
              </Button>
            ) : null}
            <Button
              onClick={onBlock}
              variant={canBook ? "secondary" : "primary"}
            >
              Block time
            </Button>
            <Button onClick={onClose} variant="secondary">
              Close courts
            </Button>
          </>
        ) : null}
        {hasCoaches ? (
          <Button onClick={onWho} variant="ghost">
            Who is free…
          </Button>
        ) : null}
        {checkIn}
      </div>
      <div className="sch-actions--phone">
        {/* Front desks use phones: the scan station is one tap away. */}
        {checkIn}
        {canChange || hasCoaches ? (
          <Menu
            onAction={(value: unknown) => {
              if (value === "new") onNew();
              if (value === "block") onBlock();
              if (value === "close") onClose();
              if (value === "who") onWho();
            }}
          >
            <MenuTrigger variant="secondary">Add or change</MenuTrigger>
            <MenuContent>
              {canChange && canBook ? (
                <MenuItem value="new">New booking</MenuItem>
              ) : null}
              {canChange ? <MenuItem value="block">Block time</MenuItem> : null}
              {canChange ? (
                <MenuItem value="close">Close courts</MenuItem>
              ) : null}
              {hasCoaches ? (
                <MenuItem value="who">Who is free…</MenuItem>
              ) : null}
            </MenuContent>
          </Menu>
        ) : null}
      </div>
    </>
  );
}

function WhoIsFreeSheet({
  checking,
  open,
  onClose,
  coaches,
  items,
  date,
  timeZone,
}: {
  readonly checking: boolean;
  readonly open: boolean;
  readonly onClose: () => void;
  readonly coaches: ScheduleData["coaches"];
  readonly items: readonly ScheduleItem[];
  readonly date: string;
  readonly timeZone: string;
}) {
  const side = useSheetSide();
  const day = placeDay(date, timeZone);
  const [minute, setMinute] = useState(
    day.hours.find((hour) => hour.hour >= 17)?.minute ?? 1020,
  );
  const [length, setLength] = useState(60);
  const startsAt = new Date(day.startMs + minute * MINUTE_MS).toISOString();
  const endsAt = new Date(
    day.startMs + (minute + length) * MINUTE_MS,
  ).toISOString();
  const answer = whoIsFree(coaches, items, startsAt, endsAt);
  const options: { value: string; label: string }[] = [];
  for (let at = 0; at < day.minutes; at += 15) {
    options.push({
      value: String(at),
      label: clock(day.startMs + at * MINUTE_MS, timeZone),
    });
  }
  return (
    <Sheet
      holdsInput={false}
      side={side}
      onOpenChange={(next) => !next && onClose()}
      open={open}
    >
      {open ? (
        <SheetContent description={longDate(date)} title="Who is free">
          <div className="sch-form">
            <div className="sch-form__row">
              <Field label="At">
                <Select
                  onValueChange={(value) => value && setMinute(Number(value))}
                  options={options}
                  value={String(minute)}
                />
              </Field>
              <Field label="For">
                <Select
                  onValueChange={(value) => value && setLength(Number(value))}
                  options={[30, 60, 90, 120].map((value) => ({
                    value: String(value),
                    label: durationWords(value),
                  }))}
                  value={String(length)}
                />
              </Field>
            </div>
            <section aria-label="Free" aria-live="polite">
              <h3 className="td-field__label">
                Free {clockRange(startsAt, endsAt, timeZone)}
              </h3>
              {checking ? (
                <p className="sch-quiet">Checking the team's availability…</p>
              ) : answer.free.length === 0 ? (
                <p className="sch-quiet">Nobody is free for the whole time.</p>
              ) : (
                <ul className="sch-affected">
                  {answer.free.map((coach) => (
                    <li key={coach.id}>
                      <PersonLine
                        avatarUrl={coach.avatarUrl}
                        name={coach.name}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </section>
            {answer.busy.length > 0 ? (
              <section aria-label="Not free">
                <h3 className="td-field__label">Not free</h3>
                <ul className="sch-affected">
                  {answer.busy.map(({ coach, sentence }) => (
                    <li key={coach.id}>{sentence}</li>
                  ))}
                </ul>
              </section>
            ) : null}
            {answer.unknown.length > 0 ? (
              <p className="sch-quiet">
                No availability on file for{" "}
                {namesWords(answer.unknown.map((coach) => coach.name))}.
              </p>
            ) : null}
            <Button href="/team" variant="ghost">
              Team availability
            </Button>
          </div>
        </SheetContent>
      ) : null}
    </Sheet>
  );
}
