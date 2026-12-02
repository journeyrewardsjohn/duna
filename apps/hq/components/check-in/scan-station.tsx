"use client";

import type { CheckInPerson, CheckInSettings, CheckInToday } from "@duna/api";
import { findPassCode, normalizeDunaMemberId } from "@duna/core";
import { hqHref } from "@duna/core/hq-routes";
import { Icon } from "@duna/ui/icons";
import {
  Avatar,
  Button,
  Chip,
  EmptyState,
  Field,
  Notice,
  OfflineBanner,
  SearchField,
  Select,
  Switch,
  toast,
  useAsyncSearch,
} from "@duna/ui/tideline";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  checkInTodayAction,
  saveCheckInSettingsAction,
  searchCheckInPeopleAction,
} from "@/app/(next)/(hq)/schedule/check-in/actions";
import { unwrap } from "../money/money-action-result";
import { PageHeader } from "../shell/page-header";
import { CameraScanner } from "./camera-scanner";
import { CheckInCard } from "./check-in-card";
import { deskPlace, timeOf, type Cue, type Method } from "./check-in-model";
import { playCue, readMuted, writeMuted } from "./check-in-sounds";
import { useCheckIn, type CheckedIn } from "./use-check-in";
import { useScanCapture } from "./use-scan-capture";

type TodayEntry = CheckInToday["entries"][number];

const PLACE_KEY = "duna.check-in.place";
const ANY_PLACE = "any";

/**
 * The front desk's scan station (CHECKIN). Open on a tablet or a laptop, it
 * is always ready: a barcode scanner types the pass code and the result is
 * on screen within a second, with one large "Check in". The camera and a
 * name do the same. Sound and colour say checked in, needs attention or not
 * found; today's check-ins run down the side.
 */
export function ScanStation({
  clubName,
  timeZone,
  dateLabel,
  canManage,
  canSearch,
  initialSettings,
  initialToday,
  places,
}: {
  readonly clubName: string;
  readonly timeZone: string;
  readonly dateLabel: string;
  /** May change the club's check-in settings (staff who manage sessions). */
  readonly canManage: boolean;
  /** May find people by name (the desk). */
  readonly canSearch: boolean;
  readonly initialSettings: CheckInSettings;
  readonly initialToday: readonly TodayEntry[];
  /** The club's places; the picker shows when there is more than one. */
  readonly places: readonly { readonly id: string; readonly name: string }[];
}) {
  const [muted, setMuted] = useState(false);
  const [autoConfirm, setAutoConfirm] = useState(initialSettings.autoConfirm);
  const [byArrival, setByArrival] = useState(initialSettings.arrivalCheckIn);
  const [byTap, setByTap] = useState(initialSettings.selfCheckIn);
  const [savingAuto, setSavingAuto] = useState(false);
  const [served, setServed] = useState(initialToday);
  const [mine, setMine] = useState<readonly CheckedIn[]>([]);
  // Which place this desk is at, remembered on this device. Its matches
  // rank first; "any" ranks by time only.
  const [placeId, setPlaceId] = useState<string>();
  useEffect(() => {
    setMuted(readMuted());
    try {
      setPlaceId(deskPlace(places, window.localStorage.getItem(PLACE_KEY)));
    } catch {
      // Nothing remembered: the desk chooses again.
    }
  }, [places]);
  const choosePlace = (value: string | null) => {
    const next = value && value !== ANY_PLACE ? value : undefined;
    setPlaceId(next);
    try {
      if (next) window.localStorage.setItem(PLACE_KEY, next);
      else window.localStorage.removeItem(PLACE_KEY);
    } catch {
      // Kept for this visit only.
    }
  };

  const onCue = useCallback((cue: Cue) => playCue(cue, readMuted()), []);
  const onCheckedIn = useCallback((entry: CheckedIn) => {
    setMine((current) => [entry, ...current]);
    // The club's own list, when Duna has it (other desks' check-ins too).
    void checkInTodayAction()
      .then((answer) => {
        if (answer.ok) setServed(answer.data.entries);
      })
      .catch(() => undefined);
  }, []);
  const { view, scan, confirm, retry, reset } = useCheckIn({
    placeId: deskPlace(places, placeId),
    onCue,
    onCheckedIn,
  });

  const submit = useCallback(
    (input: { code?: string; personId?: string; method: Method }) =>
      void scan(input),
    [scan],
  );
  useScanCapture(
    useCallback(
      (found) => submit({ code: found.code, method: "scanner" }),
      [submit],
    ),
  );

  // Back to "Ready to scan" by itself once a check-in is done.
  const done = view.kind === "done";
  useEffect(() => {
    if (!done) return;
    const timer = window.setTimeout(reset, 6000);
    return () => window.clearTimeout(timer);
  }, [done, reset]);

  const search = useAsyncSearch<CheckInPerson>({
    minLength: 2,
    debounceMs: 200,
    getKey: (person) => person.id,
    search: async (query) => {
      // A pass code typed or scanned into the box is not a name.
      if (findPassCode(query) || normalizeDunaMemberId(query)) return [];
      return [...unwrap(await searchCheckInPeopleAction(query))];
    },
  });
  const typedCode =
    findPassCode(search.query)?.code ?? normalizeDunaMemberId(search.query);
  const submitSearch = () => {
    if (typedCode) {
      submit({ code: typedCode, method: "typed-code" });
      search.setQuery("");
      return;
    }
    search.submit();
  };

  // The switch on this page wins over what a resolve answers, so the desk
  // sees the change at once.
  const shown = useMemo(
    () =>
      view.kind === "result"
        ? {
            ...view,
            resolve: {
              ...view.resolve,
              settings: { ...view.resolve.settings, autoConfirm },
            },
          }
        : view,
    [view, autoConfirm],
  );

  const today = useMemo(() => {
    const seen = new Set<string>();
    const rows = [
      ...mine.map((entry) => ({
        id: entry.id,
        person: entry.person,
        title: entry.match.title,
        checkedInAt: entry.checkedInAt,
        overridden: entry.overridden,
        role: entry.match.role,
      })),
      ...served,
    ];
    return rows
      .filter((row) => {
        const key = `${row.person.id}:${row.title}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .sort((left, right) => right.checkedInAt.localeCompare(left.checkedInAt));
  }, [mine, served]);

  /** How members may check themselves in from their own phone (ARRIVAL). */
  const changeSelf = async (
    patch: { arrivalCheckIn: boolean } | { selfCheckIn: boolean },
  ) => {
    setSavingAuto(true);
    try {
      const saved = unwrap(
        await saveCheckInSettingsAction({
          ...patch,
          idempotencyKey: crypto.randomUUID(),
        }),
      );
      setByArrival(saved.arrivalCheckIn);
      setByTap(saved.selfCheckIn);
      toast.success(
        "arrivalCheckIn" in patch
          ? saved.arrivalCheckIn
            ? "Members can check in by arrival"
            : "Check-in by arrival is off"
          : saved.selfCheckIn
            ? "Members can check in with a tap"
            : "Check-in with a tap is off",
      );
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "The setting was not saved. Try again.",
      );
    } finally {
      setSavingAuto(false);
    }
  };

  const changeAuto = async (next: boolean) => {
    setSavingAuto(true);
    try {
      const saved = unwrap(
        await saveCheckInSettingsAction({
          autoConfirm: next,
          idempotencyKey: crypto.randomUUID(),
        }),
      );
      setAutoConfirm(saved.autoConfirm);
      toast.success(
        saved.autoConfirm
          ? "Auto check-in is on for the club"
          : "Auto check-in is off",
      );
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "The setting was not saved. Try again.",
      );
    } finally {
      setSavingAuto(false);
    }
  };

  return (
    <div className="ci">
      <PageHeader
        actions={
          <Button href={hqHref("schedule")} variant="ghost">
            Open Schedule
          </Button>
        }
        description={`${clubName} · ${dateLabel}`}
        title="Check-in"
      />
      <OfflineBanner writes="queued" />
      <div className="ci-layout">
        <section aria-label="Scan" className="ci-main">
          <div aria-live="polite" className="ci-live">
            <CheckInCard
              clubName={clubName}
              idle={
                <div className="ci-ready" data-testid="check-in-ready">
                  <span aria-hidden="true" className="ci-ready__mark">
                    <Icon name="member-card" />
                  </span>
                  <p className="ci-ready__title">Ready to scan</p>
                  <p className="ci-quiet">
                    Scan a pass with the scanner, hold it up to the camera, or
                    find someone by name. No need to click anything first.
                  </p>
                </div>
              }
              onConfirm={(match, reason) => void confirm(match, reason)}
              onReset={reset}
              onRetry={retry}
              timeZone={timeZone}
              view={shown}
            />
          </div>

          <div className="ci-tools">
            {canSearch ? (
              <SearchField
                label="Find someone by name"
                messages={{
                  empty: () =>
                    "Nobody at this club matches. Check the spelling, or scan their pass.",
                }}
                onSubmit={submitSearch}
                onValueChange={search.setQuery}
                placeholder="A name, or a pass code"
                resultCount={search.results.length}
                stale={search.stale}
                status={typedCode ? "idle" : search.status}
                value={search.query}
              >
                {typedCode ? (
                  <p className="ci-quiet">Press Enter to look up this code.</p>
                ) : search.results.length > 0 ? (
                  <ul aria-label="People" className="ci-found">
                    {search.results.map((person) => (
                      <li key={person.id}>
                        <button
                          className="ci-hit"
                          onClick={() => {
                            submit({ personId: person.id, method: "search" });
                            search.setQuery("");
                          }}
                          type="button"
                        >
                          <Avatar
                            decorative
                            name={person.displayName}
                            size="sm"
                            src={person.photoUrl}
                          />
                          <span>{person.displayName}</span>
                          {person.isJunior ? (
                            <Chip kind="taxonomy">Junior</Chip>
                          ) : null}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </SearchField>
            ) : (
              <Notice title="Scan a pass to check someone in" tone="warning">
                You can check in the people on sessions you coach, and mark
                yourself arrived. The front desk can find anyone by name.
              </Notice>
            )}
            <CameraScanner
              onScan={(code) => submit({ code, method: "camera" })}
              paused={view.kind !== "idle" && view.kind !== "done"}
            />
          </div>

          <div className="ci-settings">
            {places.length > 1 ? (
              <Field
                hint="Things at this place come first on the card. Remembered on this device."
                label="This desk is at"
              >
                <Select
                  onValueChange={choosePlace}
                  options={[
                    { value: ANY_PLACE, label: "Any place" },
                    ...places.map((place) => ({
                      value: place.id,
                      label: place.name,
                    })),
                  ]}
                  value={placeId ?? ANY_PLACE}
                />
              </Field>
            ) : null}
            <Switch
              checked={!muted}
              description="A sound for checked in, needs attention and not found."
              label="Sounds"
              onCheckedChange={(on: boolean) => {
                setMuted(!on);
                writeMuted(!on);
                if (on) playCue("success", false);
              }}
            />
            {canManage ? (
              <Switch
                checked={autoConfirm}
                description="When a scan matches exactly one thing and nothing is in the way, check in after a short countdown you can stop. For the whole club."
                disabled={savingAuto}
                label="Check in by itself"
                onCheckedChange={(on: boolean) => void changeAuto(on)}
              />
            ) : null}
            {canManage ? (
              <Switch
                checked={byArrival}
                description={`A member's own phone checks them in when it is at the club (within ${initialSettings.arrivalRadiusMeters} m), inside the check-in window. Duna checks the position; a phone can be made to report a false one, so the desk can always undo a check-in. For the whole club.`}
                disabled={savingAuto}
                label="Members check in by arrival"
                onCheckedChange={(on: boolean) =>
                  void changeSelf({ arrivalCheckIn: on })
                }
              />
            ) : null}
            {canManage ? (
              <Switch
                checked={byTap}
                description="From their own phone with one tap and no location. Duna cannot tell where the phone is. For the whole club."
                disabled={savingAuto}
                label="Members check in with a tap"
                onCheckedChange={(on: boolean) =>
                  void changeSelf({ selfCheckIn: on })
                }
              />
            ) : null}
          </div>
        </section>

        <aside aria-label="Checked in today" className="ci-side">
          <h2 className="ci-h">
            <span>Checked in today</span>
            <span className="ci-num">{today.length}</span>
          </h2>
          {today.length === 0 ? (
            <EmptyState icon="member-card" title="Nobody yet today" />
          ) : (
            <ol className="ci-today">
              {today.map((entry) => (
                <li className="ci-today__row" key={entry.id}>
                  <span className="ci-num ci-today__time">
                    {timeOf(entry.checkedInAt, timeZone)}
                  </span>
                  <span className="ci-today__who">
                    <strong>{entry.person.displayName}</strong>
                    <span className="ci-quiet">{entry.title}</span>
                  </span>
                  {entry.role === "coach" ? (
                    <Chip kind="taxonomy">Coach</Chip>
                  ) : entry.overridden ? (
                    <Chip kind="status" tone="warning">
                      Checked in anyway
                    </Chip>
                  ) : null}
                </li>
              ))}
            </ol>
          )}
        </aside>
      </div>
    </div>
  );
}
