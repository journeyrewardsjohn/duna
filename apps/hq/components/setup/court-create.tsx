"use client";

import type { OperatorWorkspace } from "@duna/api";
import { COURT_SURFACE_OPTIONS, type CourtSurface } from "@duna/core";
import { hqHref } from "@duna/core/hq-routes";
import { report } from "@duna/observability";
import {
  Button,
  Field,
  Input,
  NumberInput,
  Select,
  Switch,
  useAction,
  useLeaveGuard,
  useOnline,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { bookingAudiences, parseLengths } from "./court-model";
import { createCourtAction } from "./place-actions";
import { PictureField } from "./place-fields";
import { ratePlanPrice } from "./place-prices";
import { unwrap } from "./setup-result";

type RatePlan = OperatorWorkspace["ratePlans"][number];

interface CourtDraft {
  name: string;
  surface: CourtSurface;
  capacity: number;
  bookingPolicy: (typeof bookingAudiences)[number]["value"];
  lit: boolean;
  imageUrl: string;
  ratePlanId: string;
  minimum: string;
  maximum: string;
  lengths: string;
  increment: string;
  bufferBefore: string;
  bufferAfter: string;
  notice: string;
  advance: string;
}

const initial: CourtDraft = {
  name: "",
  surface: "sand",
  capacity: 12,
  bookingPolicy: "public",
  lit: false,
  imageUrl: "",
  ratePlanId: "",
  minimum: "60",
  maximum: "120",
  lengths: "60, 90, 120",
  increment: "30",
  bufferBefore: "0",
  bufferAfter: "0",
  notice: "60",
  advance: "90",
};

/** Adds one court to a place, as a draft with its booking guardrails. */
export function CourtCreate({
  venueId,
  venueName,
  ratePlans,
  membershipConfigured,
  organizationId,
}: {
  readonly venueId: string;
  readonly venueName: string;
  readonly ratePlans: readonly RatePlan[];
  readonly membershipConfigured: boolean;
  readonly organizationId: string;
}) {
  const router = useRouter();
  const online = useOnline();
  const [draft, setDraft] = useState<CourtDraft>(initial);
  const [uploading, setUploading] = useState(false);
  const [tried, setTried] = useState(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const leave = useLeaveGuard(dirty);
  const set = <K extends keyof CourtDraft>(key: K, value: CourtDraft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));
  const lengths = parseLengths(draft.lengths);
  const problems = [
    ...(draft.name.trim() ? [] : ["Give the court a name."]),
    ...(draft.capacity >= 1 ? [] : ["Capacity is at least one player."]),
    ...(lengths.length > 0
      ? []
      : ["Add at least one booking length, in minutes."]),
    ...(Number(draft.maximum) >= Number(draft.minimum)
      ? []
      : ["The longest booking can't be shorter than the shortest."]),
  ];
  const save = useAction(
    async ({ idempotencyKey }) =>
      unwrap(
        await createCourtAction(
          {
            venueId,
            name: draft.name.trim(),
            surface: draft.surface,
            imageUrl: draft.imageUrl.trim() || undefined,
            lit: draft.lit,
            capacity: draft.capacity,
            bookingPolicy: draft.bookingPolicy,
            ratePlanId: draft.ratePlanId || undefined,
            minimumDurationMinutes: Number(draft.minimum),
            maximumDurationMinutes: Number(draft.maximum),
            durationOptionsMinutes: lengths,
            bookingIncrementMinutes: Number(draft.increment),
            bufferBeforeMinutes: Number(draft.bufferBefore),
            bufferAfterMinutes: Number(draft.bufferAfter),
            minimumNoticeMinutes: Number(draft.notice),
            maximumAdvanceDays: Number(draft.advance),
          },
          idempotencyKey,
        ),
      ),
    {
      messages: {
        success: "Court saved as a draft",
        error: "The court wasn't saved. Your details are still here.",
      },
      report: (error) =>
        void report(error, { event: "hq.places.court_create_failed" }),
      onSuccess: (result) => {
        setDraft(initial);
        router.push(
          `${hqHref("placeCourt", { venueId, courtId: result.id })}?created=true`,
        );
      },
    },
  );
  const select = (
    key: keyof CourtDraft,
    options: readonly { value: string; label: string }[],
  ) => (
    <Select
      onValueChange={(next) => set(key, (next ?? "") as never)}
      options={options}
      value={String(draft[key])}
    />
  );
  return (
    <form
      aria-label={`New court at ${venueName}`}
      className="pl-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        setTried(true);
        if (problems.length === 0) void save.run();
      }}
    >
      <section aria-labelledby="pl-new-court" className="pl-block">
        <h2 className="pl-block__title" id="pl-new-court">
          The court
        </h2>
        <div className="pl-grid">
          <Field className="pl-grid__wide" label="Name">
            <Input
              maxLength={100}
              onChange={(event) => set("name", event.currentTarget.value)}
              placeholder="Court 3"
              value={draft.name}
            />
          </Field>
          <Field label="Surface">
            {select(
              "surface",
              COURT_SURFACE_OPTIONS.map((option) => ({
                value: option.id,
                label: option.label,
              })),
            )}
          </Field>
          <Field hint="Players at once, comfortably" label="Capacity">
            <NumberInput
              min={1}
              onValueChange={(next) => set("capacity", Number(next ?? 1))}
              value={draft.capacity}
            />
          </Field>
          <Field
            className="pl-grid__wide"
            hint={
              membershipConfigured
                ? undefined
                : "Members and tiers need a published membership first."
            }
            label="Who can book it"
          >
            <Select
              onValueChange={(next) =>
                set(
                  "bookingPolicy",
                  (next ?? "public") as CourtDraft["bookingPolicy"],
                )
              }
              options={bookingAudiences.map((option) => ({
                value: option.value,
                label: option.label,
                disabled:
                  !membershipConfigured &&
                  (option.value === "members" || option.value === "tiers"),
              }))}
              value={draft.bookingPolicy}
            />
          </Field>
        </div>
        <Switch
          checked={draft.lit}
          description="Keeps evening hours open after sunset."
          label="Lit after dark"
          onCheckedChange={(checked) => set("lit", checked)}
        />
        <PictureField
          hint="A wide, recognisable photo helps players find the right court."
          label="Court picture"
          onBusy={setUploading}
          onChange={(url) => set("imageUrl", url)}
          organizationId={organizationId}
          purpose="court"
          value={draft.imageUrl}
        />
      </section>
      <section aria-labelledby="pl-new-court-rules" className="pl-block">
        <h2 className="pl-block__title" id="pl-new-court-rules">
          How it's booked
        </h2>
        <div className="pl-grid">
          <Field
            className="pl-grid__wide"
            hint="It needs a price before it can be booked"
            label="Price"
            optional
          >
            <Select
              onValueChange={(next) => set("ratePlanId", next ?? "")}
              options={[
                { value: "", label: "Choose later" },
                ...ratePlans.map((rate) => ({
                  value: rate.id,
                  label: `${rate.name} · ${ratePlanPrice(rate)}`,
                })),
              ]}
              value={draft.ratePlanId}
            />
          </Field>
          <Field label="Shortest booking">
            {select("minimum", [
              { value: "30", label: "30 minutes" },
              { value: "60", label: "60 minutes" },
              { value: "90", label: "90 minutes" },
            ])}
          </Field>
          <Field label="Longest booking">
            {select("maximum", [
              { value: "60", label: "60 minutes" },
              { value: "90", label: "90 minutes" },
              { value: "120", label: "2 hours" },
              { value: "180", label: "3 hours" },
            ])}
          </Field>
          <Field
            hint="Minutes, separated by commas"
            label="Lengths people can book"
          >
            <Input
              onChange={(event) => set("lengths", event.currentTarget.value)}
              value={draft.lengths}
            />
          </Field>
          <Field label="Start times">
            {select("increment", [
              { value: "15", label: "Every 15 minutes" },
              { value: "30", label: "Every 30 minutes" },
              { value: "60", label: "Every hour" },
            ])}
          </Field>
          <Field hint="Before each booking" label="Setup time">
            {select("bufferBefore", [
              { value: "0", label: "None" },
              { value: "10", label: "10 minutes" },
              { value: "15", label: "15 minutes" },
              { value: "30", label: "30 minutes" },
            ])}
          </Field>
          <Field hint="After each booking" label="Reset time">
            {select("bufferAfter", [
              { value: "0", label: "None" },
              { value: "10", label: "10 minutes" },
              { value: "15", label: "15 minutes" },
              { value: "30", label: "30 minutes" },
            ])}
          </Field>
          <Field label="Book at least this far ahead">
            {select("notice", [
              { value: "0", label: "No notice needed" },
              { value: "60", label: "1 hour" },
              { value: "240", label: "4 hours" },
              { value: "1440", label: "24 hours" },
            ])}
          </Field>
          <Field label="Book up to this far ahead">
            {select("advance", [
              { value: "14", label: "14 days" },
              { value: "30", label: "30 days" },
              { value: "90", label: "90 days" },
              { value: "365", label: "1 year" },
            ])}
          </Field>
        </div>
      </section>
      {tried && problems.length > 0 ? (
        <ul className="pl-error" role="status">
          {problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      ) : null}
      <div className="pl-submit">
        <span className="td-meta pl-submit__note">
          {online
            ? "It stays a draft until you make it bookable."
            : "You're offline. Save when you're back online."}
        </span>
        <Button
          onClick={() =>
            void leave.guard(() => router.push(hqHref("place", { venueId })))
          }
          variant="ghost"
        >
          Cancel
        </Button>
        <Button
          disabled={!online || uploading}
          loading={save.pending}
          type="submit"
          variant="primary"
        >
          Save court as a draft
        </Button>
      </div>
    </form>
  );
}
