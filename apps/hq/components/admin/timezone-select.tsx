"use client";

import { Button, Field, Select } from "@duna/ui/tideline";
import { useEffect, useMemo, useState } from "react";

const fallbackTimeZones = [
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/New_York",
  "America/Phoenix",
  "America/Toronto",
  "America/Vancouver",
  "Asia/Dubai",
  "Asia/Tokyo",
  "Australia/Sydney",
  "Europe/Berlin",
  "Europe/London",
  "Europe/Paris",
  "Pacific/Auckland",
] as const;

function availableTimeZones(): readonly string[] {
  try {
    return Intl.supportedValuesOf("timeZone");
  } catch {
    return fallbackTimeZones;
  }
}

function timeZoneLabel(timeZone: string): string {
  return timeZone.replaceAll("_", " ").replace("/", " · ");
}

/** An event's time zone: the venue's is recommended; the browser's is one press away. */
export function TimezoneSelect({
  value,
  onChange,
  recommended,
  name = "timezone",
}: {
  readonly value: string;
  readonly onChange: (timeZone: string) => void;
  readonly recommended?: string;
  readonly name?: string;
}) {
  const [browserTimeZone, setBrowserTimeZone] = useState("");
  const options = useMemo(() => {
    const choices = new Set(availableTimeZones());
    if (value) choices.add(value);
    if (recommended) choices.add(recommended);
    const rest = [...choices]
      .filter((timeZone) => timeZone !== recommended)
      .sort((left, right) => left.localeCompare(right));
    return [...(recommended ? [recommended] : []), ...rest].map((timeZone) => ({
      value: timeZone,
      label:
        timeZone === recommended
          ? `${timeZoneLabel(timeZone)} (recommended for this venue)`
          : timeZoneLabel(timeZone),
    }));
  }, [recommended, value]);

  useEffect(() => {
    setBrowserTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone ?? "");
  }, []);

  return (
    <div className="adm-stack">
      <Field
        hint={
          recommended && recommended === value
            ? "Recommended from the venue."
            : "Times publish in the event's local timezone."
        }
        label="Event timezone"
      >
        <Select
          name={name}
          onValueChange={(next) => onChange(next ?? "")}
          options={options}
          required
          value={value || null}
        />
      </Field>
      {browserTimeZone && browserTimeZone !== value ? (
        <div className="adm-actions">
          <Button
            onClick={() => onChange(browserTimeZone)}
            size="sm"
            type="button"
            variant="ghost"
          >
            Use {timeZoneLabel(browserTimeZone)}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
