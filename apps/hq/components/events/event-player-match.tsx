"use client";

import type { OperatorActivityDetail } from "@duna/api";
import { formatMoney, formatVenueTime } from "@duna/core";
import { hqHref } from "@duna/core/hq-routes";
import { Icon } from "@duna/ui/icons";
import {
  Button,
  Chip,
  ObjectHeader,
  OfflineBanner,
  useConfirm,
} from "@duna/ui/tideline";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { markMatchAttendanceAction } from "@/app/(next)/(hq)/events/actions";
import { unwrap } from "../money/money-action-result";
import { PageSection } from "../shell/page-header";
import { ShellPage } from "../shell/shell-context";
import { failed } from "./event-actions";
import type { EventPermissions } from "./events-model";

type Participant = OperatorActivityDetail["participants"][number];
type Attendance = "scheduled" | "attended" | "no-show";

const EXPECTED = new Set([
  "organizer",
  "accepted",
  "paid",
  "confirmed",
  "checked-in",
]);

export const isExpected = (participant: Pick<Participant, "status">) =>
  EXPECTED.has(participant.status);

/** "Reliable · 92% over 6 matches": how often they turn up, in words. */
export function reliabilityWords(
  reliability: Participant["reliability"],
): string {
  if (!reliability || reliability.label === "new") return "New to Duna";
  const label =
    reliability.label === "building"
      ? "Building a record"
      : reliability.label === "needs-context"
        ? "Has missed some"
        : reliability.label === "highly-reliable"
          ? "Very reliable"
          : "Reliable";
  return reliability.score !== undefined
    ? `${label} · ${reliability.score}% over ${reliability.tracked} matches`
    : `${label} · ${reliability.tracked} ${reliability.tracked === 1 ? "match" : "matches"} so far`;
}

const statusWords: Readonly<Record<string, string>> = {
  organizer: "Host",
  accepted: "Coming",
  paid: "Paid",
  confirmed: "Coming",
  "checked-in": "Checked in",
  invited: "Invited",
  pending: "Asked to join",
  waitlisted: "Waitlist",
  declined: "Not coming",
  cancelled: "Cancelled",
};

/**
 * A player-hosted match (pickup) from the club's side: when and where, who
 * is coming and how reliably they turn up, check-in at the desk (here or a
 * no-show, each with Undo), the court booking it belongs to, and, for
 * people who may see money, what has been paid towards it.
 */
export function EventPlayerMatch({
  detail,
  permissions,
}: {
  readonly detail: OperatorActivityDetail;
  readonly permissions: EventPermissions;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const activity = detail.activity;
  const [marks, setMarks] = useState<Readonly<Record<string, Attendance>>>({});
  const attendanceOf = (participant: Participant): Attendance => {
    const marked = marks[participant.id];
    if (marked) return marked;
    return participant.attendanceStatus === "attended" ||
      participant.attendanceStatus === "no-show"
      ? participant.attendanceStatus
      : "scheduled";
  };
  const expected = detail.participants.filter(isExpected);
  const here = expected.filter(
    (participant) => attendanceOf(participant) === "attended",
  ).length;
  const started = Date.now() >= Date.parse(activity.startsAt);
  const cancelled = activity.status === "cancelled";
  const when = formatVenueTime(activity.startsAt, activity.timezone, "en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  const mark = (participant: Participant, status: Attendance) => {
    const before = attendanceOf(participant);
    if (before === status) return;
    void confirm
      .run({
        tier: "undo",
        title:
          status === "attended"
            ? `${participant.displayName} is here`
            : status === "no-show"
              ? `${participant.displayName} marked as a no-show`
              : `${participant.displayName} is expected again`,
        undoneMessage: `${participant.displayName} is back to ${before === "attended" ? "here" : before === "no-show" ? "a no-show" : "expected"}`,
        optimistic: () => {
          setMarks((current) => ({ ...current, [participant.id]: status }));
          return () =>
            setMarks((current) => ({ ...current, [participant.id]: before }));
        },
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await markMatchAttendanceAction({
              activityId: activity.id,
              participantId: participant.id,
              status,
              idempotencyKey,
            }),
          ),
        reverse: async () =>
          unwrap(
            await markMatchAttendanceAction({
              activityId: activity.id,
              participantId: participant.id,
              status: before,
              idempotencyKey: crypto.randomUUID(),
            }),
          ),
        report: failed("hq.events.match_attendance_failed"),
      })
      .then((outcome) => {
        if (outcome.status === "done") router.refresh();
      });
  };
  const facts: { label: string; value: string; numeric?: boolean }[] = [
    { label: "When", value: when },
    {
      label: "Where",
      value: [activity.venueName, activity.courtName]
        .filter(Boolean)
        .join(", "),
    },
    { label: "Players", value: `${expected.length} of ${activity.capacity}` },
    { label: "Checked in", value: `${here} of ${expected.length}` },
  ];
  if (
    permissions.money &&
    activity.totalAmountMinor !== undefined &&
    activity.fundedAmountMinor !== undefined
  ) {
    facts.push({
      label: "Paid",
      value: `${formatMoney(activity.fundedAmountMinor, activity.currency)} of ${formatMoney(activity.totalAmountMinor, activity.currency)}`,
      numeric: true,
    });
  }
  const linkedHref = detail.linkedActivity
    ? detail.linkedActivity.type === "pickup"
      ? `/events/matches/${detail.linkedActivity.id}`
      : `${hqHref("schedule")}?open=${encodeURIComponent(`court-booking:${detail.linkedActivity.id}`)}`
    : undefined;
  return (
    <div className="ev">
      <ShellPage
        askLabel={`${activity.title} (player match ${activity.id})`}
        askStarters={[
          "Who hasn't turned up yet?",
          "Who usually misses matches like this?",
        ]}
        crumb={activity.title}
        parentHref={hqHref("events")}
      />
      <ObjectHeader
        actions={
          <Button href={`${hqHref("schedule")}`} variant="ghost">
            Open the schedule
          </Button>
        }
        back={{ href: hqHref("events"), label: "Events" }}
        className="ev-objhead"
        description={`Player match hosted by ${activity.organizerName}`}
        facts={facts}
        mark={
          <span className="ev-mark">
            <Icon name="match-point" size="nav" />
          </span>
        }
        status={{
          label: cancelled
            ? "Cancelled"
            : activity.status
                .replaceAll("-", " ")
                .replace(/^./, (c) => c.toUpperCase()),
          tone: cancelled ? "neutral" : "positive",
        }}
        title={activity.title}
      />
      <OfflineBanner writes="refused" />
      {detail.linkedActivity && linkedHref ? (
        <p className="ev-quiet">
          <Icon name="court" size="inline" /> Booked with{" "}
          <Link className="ev-link" href={linkedHref}>
            {detail.linkedActivity.title}
          </Link>{" "}
          ({detail.linkedActivity.status.replaceAll("-", " ")})
        </p>
      ) : null}
      <PageSection
        aside={
          <span className="ev-quiet">
            Scan a player&apos;s Duna card, or mark them here.
          </span>
        }
        flush
        id="match-players"
        title="Players and check-in"
      >
        {detail.participants.length === 0 ? (
          <p className="ev-quiet ev-pad">
            Nobody has joined yet. Players join from the match in the Duna app,
            where the host can invite them.
          </p>
        ) : (
          <ul aria-label="Players" className="ev-list">
            {detail.participants.map((participant) => {
              const attendance = attendanceOf(participant);
              const can =
                permissions.checkIn &&
                !cancelled &&
                isExpected(participant) &&
                Boolean(participant.personId);
              return (
                <li className="ev-item" key={participant.id}>
                  <span className="ev-item__main">
                    <span className="ev-item__title">
                      {participant.displayName}
                    </span>
                    <span className="ev-quiet">
                      {[
                        statusWords[participant.status] ??
                          participant.status.replaceAll("-", " "),
                        reliabilityWords(participant.reliability),
                        permissions.money &&
                        participant.shareAmountMinor !== undefined
                          ? `share ${formatMoney(participant.shareAmountMinor, activity.currency)}`
                          : undefined,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  <span className="ev-item__side">
                    {attendance === "attended" ? (
                      <Chip tone="positive">Here</Chip>
                    ) : attendance === "no-show" ? (
                      <Chip tone="warning">No-show</Chip>
                    ) : null}
                    {can ? (
                      <span className="ev-actions">
                        <Button
                          aria-pressed={attendance === "attended"}
                          onClick={() =>
                            mark(
                              participant,
                              attendance === "attended"
                                ? "scheduled"
                                : "attended",
                            )
                          }
                          size="sm"
                          variant={
                            attendance === "attended" ? "secondary" : "ghost"
                          }
                        >
                          {attendance === "attended"
                            ? `Undo ${participant.displayName.split(" ")[0]} here`
                            : `${participant.displayName.split(" ")[0]} is here`}
                        </Button>
                        {started ? (
                          <Button
                            aria-pressed={attendance === "no-show"}
                            onClick={() =>
                              mark(
                                participant,
                                attendance === "no-show"
                                  ? "scheduled"
                                  : "no-show",
                              )
                            }
                            size="sm"
                            variant="ghost"
                          >
                            {attendance === "no-show"
                              ? "Undo no-show"
                              : "No-show"}
                          </Button>
                        ) : null}
                      </span>
                    ) : null}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        {!started && !cancelled ? (
          <p className="ev-quiet ev-pad">
            No-shows can be marked once the match has started.
          </p>
        ) : null}
      </PageSection>
      {confirm.dialog}
    </div>
  );
}
