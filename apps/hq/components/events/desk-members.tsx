"use client";

import {
  Button,
  ConfirmSlot,
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  ErrorState,
  Field,
  Notice,
  SearchField,
  Skeleton,
  Textarea,
  useAsyncSearch,
  useConfirm,
} from "@duna/ui/tideline";
import { useCallback, useEffect, useState } from "react";
import {
  searchPlayersAction,
  type PlayerMatch,
} from "@/app/(next)/(hq)/events/actions";
import {
  allowNonMemberAction,
  entryAccessAction,
} from "@/app/(next)/(hq)/events/live-event-actions";
import { unwrap } from "../money/money-action-result";
import { failed } from "./event-actions";
import type { EntryAccess } from "./live-words";

type Load =
  | { readonly state: "loading" }
  | { readonly state: "ready"; readonly data: EntryAccess }
  | {
      readonly state: "failed";
      readonly message: string;
      readonly reference?: string;
    };

/**
 * From the desk's find-a-player: let a named non-member enter a
 * members-only event by hand, with a reason, and see or take back the
 * people already let in. Audited on the server; a team already in stays in.
 */
export function NonMemberEntry({
  eventId,
  onDone,
  fixture,
  control,
}: {
  readonly eventId: string;
  readonly onDone: (words: string) => Promise<void>;
  /** Opened from the desk's More menu: no button of its own. */
  readonly control?: {
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
  };
  /** The component gallery: the rules to show, with nothing read or saved. */
  readonly fixture?: EntryAccess;
}) {
  const [own, setOwn] = useState(Boolean(fixture));
  const open = control ? control.open : own;
  const setOpen = control ? control.onOpenChange : setOwn;
  const [load, setLoad] = useState<Load>(
    fixture ? { state: "ready", data: fixture } : { state: "loading" },
  );
  const [picked, setPicked] = useState<PlayerMatch | null>(null);
  const [reason, setReason] = useState("");
  const inline = useConfirm({ presentation: "inline" });
  const search = useAsyncSearch<PlayerMatch>({
    minLength: 2,
    debounceMs: 200,
    getKey: (player) => player.id,
    search: async (query) =>
      unwrap(
        await searchPlayersAction({ sessionId: eventId, query }),
      ) as PlayerMatch[],
  });

  const read = useCallback(async () => {
    if (fixture) return;
    setLoad({ state: "loading" });
    try {
      const answer = await entryAccessAction({ sessionId: eventId });
      setLoad(
        answer.ok
          ? { state: "ready", data: answer.data }
          : {
              state: "failed",
              message: answer.message,
              ...(answer.reference ? { reference: answer.reference } : {}),
            },
      );
    } catch {
      setLoad({
        state: "failed",
        message: "We couldn't reach Duna. Check your connection and try again.",
      });
    }
  }, [eventId, fixture]);
  useEffect(() => {
    if (open) {
      setPicked(null);
      setReason("");
      void read();
    }
  }, [open, read]);

  const change = (
    person: { readonly id: string; readonly name: string },
    allowed: boolean,
    why: string,
  ) =>
    void inline
      .run({
        tier: "confirm",
        title: allowed
          ? `Let ${person.name} enter as a non-member?`
          : `Take back ${person.name}'s entry as a non-member?`,
        description: allowed
          ? `${person.name} can enter the members-only divisions of this event without a membership. Your name, the time and the reason are recorded.`
          : `${person.name} needs a membership again to enter. A team that is already in stays in.`,
        affected: allowed
          ? "Nobody is sent a message: tell them they can enter now. Every other entry rule (division limits, the fee, waivers) still applies to them."
          : "Nobody is sent a message, and nobody is removed from the event.",
        verb: allowed ? "Let them enter" : "Take it back",
        cancelLabel: "Go back",
        agentConfirm: `${allowed ? "Lets" : "Stops letting"} ${person.name} enter this event as a non-member`,
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await allowNonMemberAction({
              sessionId: eventId,
              personId: person.id,
              allowed,
              reason: why,
              idempotencyKey,
            }),
          ),
        success: allowed
          ? `${person.name} can enter`
          : `${person.name} needs a membership again`,
        report: failed("hq.events.desk_non_member_failed"),
      })
      .then((outcome) => {
        if (outcome.status !== "done") return;
        setPicked(null);
        setReason("");
        void read();
        void onDone(
          allowed
            ? `${person.name} can enter this event as a non-member.`
            : `${person.name} is no longer let in as a non-member.`,
        );
      });

  const holdsInput =
    picked !== null || search.query.trim() !== "" || reason.trim() !== "";
  const rules = load.state === "ready" ? load.data : undefined;
  const members = rules
    ? [
        ...(rules.event.access === "members_only" ? ["the whole event"] : []),
        ...rules.divisions
          .filter(
            (division) =>
              division.access === "members_only" && !division.inherited,
          )
          .map((division) => division.name),
      ]
    : [];
  return (
    <>
      {control ? null : (
        <Button onClick={() => setOpen(true)} variant="ghost">
          Let a non-member enter
        </Button>
      )}
      <Dialog
        {...inline.hostProps}
        // On a phone this is a bottom sheet that closes when it is swiped or
        // scrolled out of view. Its content changes height at every step
        // (results arrive, a person is chosen, the review), and a scroll
        // that lands in that moment used to close it with the person's
        // input. While it holds input only its own buttons close it (the
        // shared rule; here the sheet says exactly when it holds input).
        holdsInput={holdsInput}
        onOpenChange={setOpen}
        open={open}
      >
        <DialogContent
          description="For a members-only event or division: let one named person enter without a membership."
          title="Let a non-member enter"
        >
          <ConfirmSlot confirm={inline}>
            <div className="ev-form ev-members">
              {load.state === "loading" ? (
                <div aria-busy>
                  <Skeleton label="Loading who can enter" lines={3} />
                </div>
              ) : load.state === "failed" ? (
                <ErrorState
                  action={
                    <Button onClick={() => void read()}>Try again</Button>
                  }
                  message={load.message}
                  reference={load.reference}
                  title="Who can enter didn't load"
                />
              ) : (
                <>
                  {members.length === 0 ? (
                    <Notice tone="info">
                      No part of this event is members only, so everyone can
                      already enter. You can still record an allowance for
                      later.
                    </Notice>
                  ) : (
                    <p className="ev-quiet">
                      Members only: {members.join(", ")}.
                      {rules && rules.event.memberships.length
                        ? ` Qualifying memberships: ${rules.event.memberships.join(", ")}.`
                        : ""}
                    </p>
                  )}
                  {picked ? (
                    <>
                      <p>
                        <strong>{picked.name}</strong>{" "}
                        <span className="ev-quiet">{picked.handle}</span>{" "}
                        <button
                          className="ev-linkish"
                          onClick={() => setPicked(null)}
                          type="button"
                        >
                          Choose someone else
                        </button>
                      </p>
                      <Field
                        hint="Kept in the audit log. 3 to 280 characters."
                        label="Why"
                      >
                        <Textarea
                          maxLength={280}
                          onChange={(event) => setReason(event.target.value)}
                          rows={2}
                          value={reason}
                        />
                      </Field>
                    </>
                  ) : (
                    <SearchField
                      label="Find a person"
                      messages={{
                        empty: () =>
                          "Nobody matches. They need a Duna account first.",
                      }}
                      onSubmit={search.submit}
                      onValueChange={search.setQuery}
                      placeholder="A name"
                      resultCount={search.results.length}
                      stale={search.stale}
                      status={search.status}
                      value={search.query}
                    >
                      {search.results.length > 0 ? (
                        <ul aria-label="People" className="ev-desk__found">
                          {search.results.map((person) => (
                            <li className="ev-desk__hit" key={person.id}>
                              <span className="ev-desk__who">
                                <strong>{person.name}</strong>
                                <span className="ev-desk__quiet">
                                  {person.handle}
                                </span>
                              </span>
                              <Button
                                aria-label={`Choose ${person.name}`}
                                onClick={() => setPicked(person)}
                                size="sm"
                                variant="secondary"
                              >
                                Choose
                              </Button>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </SearchField>
                  )}
                  <section aria-label="Non-members let in">
                    <h3 className="ev-desk__h">
                      <span>Let in by hand</span>
                      <span className="ev-num">
                        {rules?.exceptions.length ?? 0}
                      </span>
                    </h3>
                    {rules && rules.exceptions.length > 0 ? (
                      <ul className="ev-desk__decided">
                        {rules.exceptions.map((entry) => (
                          <li key={entry.personId}>
                            <span className="ev-desk__who">
                              <strong>{entry.name}</strong>
                              <span className="ev-quiet">{entry.reason}</span>
                            </span>
                            <Button
                              aria-label={`Take back ${entry.name}'s allowance`}
                              onClick={() =>
                                change(
                                  { id: entry.personId, name: entry.name },
                                  false,
                                  "Allowance taken back at the desk.",
                                )
                              }
                              size="sm"
                              variant="ghost"
                            >
                              Take back
                            </Button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="ev-quiet">
                        Nobody has been let in by hand for this event.
                      </p>
                    )}
                  </section>
                </>
              )}
            </div>
            <DialogActions>
              <DialogClose>Close</DialogClose>
              {picked ? (
                <Button
                  disabled={reason.trim().length < 3}
                  onClick={() => change(picked, true, reason)}
                  variant="primary"
                >
                  Review
                </Button>
              ) : null}
            </DialogActions>
          </ConfirmSlot>
        </DialogContent>
      </Dialog>
    </>
  );
}
