"use client";

import {
  DatePicker as UiDatePicker,
  DatePickerContent as UiDatePickerContent,
  DatePickerInput as UiDatePickerInput,
  DatePickerTrigger as UiDatePickerTrigger,
} from "@ui-sdk/react/date-picker";
import { Field as UiField } from "@ui-sdk/react/field";
import {
  Radio as UiRadio,
  RadioGroup as UiRadioGroup,
} from "@ui-sdk/react/radio";
import { TimeInput as UiTimeInput } from "@ui-sdk/react/time-input";
import { type ComponentProps, useState } from "react";
import { cx } from "../base/cx";
import { Icon } from "../base/icons";
import { Button } from "../button/button";
import { CalendarParts } from "./calendar";
import {
  joinDateTime,
  nearestSlot,
  splitDateTime,
  type DateTimeDraft,
  type IsoDateTime,
} from "./date-time";
import { formatTimeLabel, timeSlots, type IsoTime } from "./date-utils";

export interface DateTimePickerMessages {
  /** Names the date box when the picker is not inside a `Field`. */
  date: string;
  time: string;
  open: string;
  times: string;
  previousMonth: string;
  nextMonth: string;
  clear: string;
  done: string;
}

const defaultMessages: DateTimePickerMessages = {
  date: "Date",
  time: "Time",
  open: "Choose date and time",
  times: "Times",
  previousMonth: "Previous month",
  nextMonth: "Next month",
  clear: "Clear",
  done: "Done",
};

export interface DateTimePickerProps extends Pick<
  ComponentProps<typeof UiDatePicker>,
  "min" | "max" | "unavailable" | "disabled" | "required" | "locale" | "today"
> {
  /** `YYYY-MM-DDTHH:MM` on the wall clock of the place, or `null`. */
  value: IsoDateTime | null;
  /**
   * Called with a whole value, or `null` while either half is missing. A date
   * without a time stays on screen and is never given a made-up time.
   */
  onValueChange: (value: IsoDateTime | null) => void;
  /** Minutes between the times listed. Any minute can still be typed. */
  stepMinutes?: number;
  /** The first time listed. */
  dayStart?: IsoTime;
  /** Times are listed up to, but not including, this one. */
  dayEnd?: IsoTime;
  /** Whose clock this is, like "Honolulu time". Say it when it may differ. */
  timeZoneLabel?: string;
  messages?: Partial<DateTimePickerMessages>;
  className?: string;
}

/** Brings the slot that matters into view when the list opens. */
function showSlot(list: HTMLElement | null) {
  if (!list) return;
  requestAnimationFrame(() => {
    const slot = list.querySelector<HTMLElement>("[data-near]");
    if (!slot) return;
    const row = slot.getBoundingClientRect();
    const box = list.getBoundingClientRect();
    list.scrollTop += row.top - box.top - (box.height - row.height) / 2;
  });
}

/**
 * A date and a time as one answer: type either, or choose both from one
 * popup with the month beside the times. The popup stays open until Done, so
 * a person can change their mind. UI SDK Date Picker, Time Input and Radio.
 */
export function DateTimePicker({
  value,
  onValueChange,
  stepMinutes = 30,
  dayStart = "06:00",
  dayEnd = "23:00",
  timeZoneLabel,
  messages,
  className,
  disabled,
  required,
  locale,
  ...calendar
}: DateTimePickerProps) {
  const text = { ...defaultMessages, ...messages };
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<DateTimeDraft>(() => splitDateTime(value));
  // Follow the value when it changes from outside, but keep a half answer.
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    if (value !== joinDateTime(draft)) setDraft(splitDateTime(value));
  }

  const change = (next: DateTimeDraft) => {
    setDraft(next);
    const joined = joinDateTime(next);
    if (joined !== value) onValueChange(joined);
  };
  const slots = timeSlots({ start: dayStart, end: dayEnd, stepMinutes });
  const near = nearestSlot(slots, draft.time);

  return (
    <UiDatePicker
      className={cx("td-datetime", className)}
      closeOnSelect={false}
      disabled={disabled}
      locale={locale}
      mode="single"
      onOpenChange={setOpen}
      onValueChange={(next) =>
        change({ ...draft, date: typeof next === "string" ? next : null })
      }
      open={open}
      required={required}
      value={draft.date}
      {...calendar}
    >
      <div
        className="td-inputgroup td-datetime__box"
        data-disabled={disabled ? "" : undefined}
      >
        <UiDatePickerInput
          className="td-inputgroup__input td-datetime__date"
          placeholder={text.date}
        />
        {/* Its own field, so the outer label names the date and not this. */}
        <UiField className="td-datetime__aside">
          <UiTimeInput
            aria-label={text.time}
            className="td-timeinput td-datetime__time"
            disabled={disabled}
            locale={locale}
            onValueChange={(next) => change({ ...draft, time: next || null })}
            required={required || draft.date !== null}
            value={draft.time ?? ""}
          />
        </UiField>
        <UiDatePickerTrigger
          aria-label={text.open}
          className="td-datepicker__trigger"
        >
          <Icon name="calendar" />
        </UiDatePickerTrigger>
      </div>
      <UiDatePickerContent
        className="td-popup td-datetime__popup"
        sideOffset={8}
      >
        <div className="td-datetime__panes">
          <div className="td-datetime__month">
            <CalendarParts
              nextLabel={text.nextMonth}
              previousLabel={text.previousMonth}
            />
          </div>
          <UiField className="td-datetime__aside" data-field-aside="">
            <UiRadioGroup
              aria-label={text.times}
              className="td-datetime__times"
              onValueChange={(next) => {
                if (typeof next === "string") change({ ...draft, time: next });
              }}
              ref={showSlot}
              value={draft.time ?? ""}
            >
              {slots.map((slot) => (
                <UiRadio
                  className="td-datetime__slot"
                  data-near={slot === near ? "" : undefined}
                  key={slot}
                  value={slot}
                >
                  {formatTimeLabel(slot, locale)}
                </UiRadio>
              ))}
            </UiRadioGroup>
          </UiField>
        </div>
        <div className="td-datetime__foot">
          {timeZoneLabel ? (
            <span className="td-datetime__zone">{timeZoneLabel}</span>
          ) : null}
          <Button
            onClick={() => change({ date: null, time: null })}
            size="sm"
            variant="ghost"
          >
            {text.clear}
          </Button>
          <Button onClick={() => setOpen(false)} size="sm">
            {text.done}
          </Button>
        </div>
      </UiDatePickerContent>
    </UiDatePicker>
  );
}
