"use client";

import {
  callingCodeOf,
  type PhoneCountry,
  phoneCountries,
  phoneCountryFor,
} from "@duna/core/phone";
import {
  Select as UiSelect,
  SelectContent as UiSelectContent,
  SelectEmpty as UiSelectEmpty,
  SelectInput as UiSelectInput,
  SelectItem as UiSelectItem,
  SelectItemIndicator as UiSelectItemIndicator,
  SelectList as UiSelectList,
  SelectTrigger as UiSelectTrigger,
} from "@ui-sdk/react/select";
import { Field as UiField } from "@ui-sdk/react/field";
import { Input as UiInput } from "@ui-sdk/react/input";
import {
  createContext,
  type CSSProperties,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { cx } from "../base/cx";
import { Icon } from "../base/icons";
import type { InputProps } from "./field";
import {
  arrivedWhole,
  contactKind,
  contactProblem,
  countryRank,
  draftFrom,
  land,
  type PhoneDraft,
  problemOf,
  settle,
  typeInto,
  valueOf,
  withCountry,
} from "./phone-core";
import { flagCell } from "./phone-flags";

const CountryContext = createContext<string | null | undefined>(undefined);

/**
 * Where phone numbers start inside: the club's country code ("US", "BR").
 * A field's own `defaultCountry` still wins.
 */
export function PhoneCountryProvider({
  country,
  children,
}: {
  readonly country: string | null | undefined;
  readonly children: ReactNode;
}) {
  return (
    <CountryContext.Provider value={country}>
      {children}
    </CountryContext.Provider>
  );
}

const countries = phoneCountries.map((country) => ({
  value: country.code as string,
  label: `${country.name} ${country.callingCode}`,
  name: country.name,
  callingCode: country.callingCode,
}));
type CountryItem = (typeof countries)[number];

/** A country's flag. Decoration: the country's name is always beside it. */
function Flag({ country }: { readonly country: string }) {
  const cell = flagCell(country);
  return (
    <span
      aria-hidden="true"
      className="td-phone__flag"
      style={
        cell
          ? ({ "--td-flag-x": cell.x, "--td-flag-y": cell.y } as CSSProperties)
          : undefined
      }
    >
      {cell ? null : country}
    </span>
  );
}

/** Opens the list with the chosen country in the middle, once it has its size. */
function showChosen(list: HTMLElement | null) {
  if (!list) return;
  requestAnimationFrame(() => {
    const chosen = list.querySelector('[aria-selected="true"]');
    if (!chosen) return;
    const row = chosen.getBoundingClientRect();
    const box = list.getBoundingClientRect();
    list.scrollTop += row.top - box.top - (box.height - row.height) / 2;
  });
}

function CountrySelect({
  value,
  onValueChange,
  disabled,
}: {
  readonly value: PhoneCountry;
  readonly onValueChange: (value: PhoneCountry) => void;
  readonly disabled?: boolean;
}) {
  const code = callingCodeOf(value);
  const name = countries.find((item) => item.value === value)?.name ?? value;
  return (
    // Its own field, so the outer label names the number box and not this
    // button; the outer green check skips it too (a country is no answer).
    <UiField className="td-phone__aside" data-field-aside="">
      <UiSelect<string, false>
        disabled={disabled}
        filter={(item, query) => countryRank(item as CountryItem, query)}
        items={countries}
        onValueChange={(next) => {
          if (next) onValueChange(next as PhoneCountry);
        }}
        value={value}
      >
        <UiSelectTrigger
          aria-label={`Country code, ${name} ${code}`}
          className="td-phone__country"
        >
          <Flag country={value} />
          <span className="td-phone__code">{code}</span>
          <Icon className="td-select__chevron" name="chevron-down" />
        </UiSelectTrigger>
        <UiSelectContent
          className="td-popup td-listbox td-phone__popup"
          sideOffset={10}
        >
          <UiSelectInput
            aria-label="Search countries"
            // A search, not a question about the person: a browser filling
            // the form's address must leave it alone.
            autoComplete="off"
            className="td-input td-phone__search"
            placeholder="Country or code"
          />
          <UiSelectList
            className="td-listbox__list td-phone__list"
            ref={showChosen}
          >
            {(state) =>
              (state.items as CountryItem[]).map((item) => (
                <UiSelectItem
                  className="td-option td-phone__option"
                  key={item.value}
                  label={item.label}
                  value={item.value}
                >
                  <Flag country={item.value} />
                  <span className="td-option__label">{item.name}</span>
                  <span className="td-phone__optioncode">
                    {item.callingCode}
                  </span>
                  <UiSelectItemIndicator className="td-option__check">
                    <Icon name="check" />
                  </UiSelectItemIndicator>
                </UiSelectItem>
              ))
            }
          </UiSelectList>
          <UiSelectEmpty className="td-listbox__empty">
            No country matches
          </UiSelectEmpty>
        </UiSelectContent>
      </UiSelect>
    </UiField>
  );
}

export interface PhoneInputProps extends Omit<
  InputProps,
  | "value"
  | "defaultValue"
  | "onValueChange"
  | "onChange"
  | "type"
  | "inputMode"
  | "icon"
  | "clearable"
  | "clearLabel"
> {
  /** E.164 ("+13105550142"), or "" for none. */
  value: string;
  /**
   * E.164 once the number is whole and "" when empty. A number still being
   * written comes back as typed, behind its code, and the field is invalid.
   */
  onValueChange: (value: string) => void;
  /** Where to start: a country code. Default: the club's, then the US. */
  defaultCountry?: string | null;
}

/** What the box holds, kept in step with the form's value. */
function useDraft(
  value: string,
  onValueChange: (value: string) => void,
  read: (value: string, fallback: PhoneCountry) => PhoneDraft,
  store: (draft: PhoneDraft) => string,
  problem: (draft: PhoneDraft) => string,
  arrive: (draft: PhoneDraft, text: string) => PhoneDraft,
  defaultCountry: string | null | undefined,
) {
  const club = useContext(CountryContext);
  const fallback = phoneCountryFor(defaultCountry ?? club);
  const [draft, setDraft] = useState(() => read(value, fallback));
  const [sent, setSent] = useState(value);
  const input = useRef<HTMLInputElement>(null);
  // A value this field did not send (a reset, a person picked elsewhere).
  if (value !== sent) {
    setSent(value);
    setDraft(read(value, value ? fallback : draft.country));
  }
  const message = problem(draft);
  // The browser's own validity, so a half-written number stops a submit and
  // never earns the green check.
  useEffect(() => {
    input.current?.setCustomValidity(message);
  }, [message]);
  const commit = (next: PhoneDraft) => {
    setDraft(next);
    const stored = store(next);
    if (stored === value) return;
    setSent(stored);
    onValueChange(stored);
  };
  // Filled in before the page was ready: the browser kept it in the box but
  // no event reached the form, so read it once.
  const early = useRef(() => {
    const text = input.current?.value ?? "";
    if (text && text !== draft.text) commit(arrive(draft, text));
  });
  useEffect(() => early.current(), []);
  return { draft, commit, input };
}

const edit = (
  event: {
    readonly currentTarget: HTMLInputElement;
    readonly nativeEvent: Event;
  },
  before: string,
) => {
  const box = event.currentTarget;
  const kind = (event.nativeEvent as InputEvent).inputType || undefined;
  return {
    text: box.value,
    whole: arrivedWhole(before, box.value, kind),
    how: {
      atEnd: box.selectionStart === box.value.length,
      deleting: Boolean(kind?.startsWith("delete")),
    },
  };
};

/**
 * A phone number: the country's code from a searchable list, then the number
 * as people write it there. Pasting "+44 …" changes the country by itself,
 * and so does autofill (`autoComplete="tel"`, on by default). Pass
 * `autoComplete="off"` when the number is somebody else's.
 * Goes inside a `Field`, like `Input`.
 */
export function PhoneInput({
  value,
  onValueChange,
  defaultCountry,
  className,
  disabled,
  onBlur,
  ...props
}: PhoneInputProps) {
  const { draft, commit, input } = useDraft(
    value,
    onValueChange,
    draftFrom,
    valueOf,
    problemOf,
    land,
    defaultCountry,
  );
  return (
    <div
      className={cx("td-inputgroup td-phone", className)}
      data-disabled={disabled ? "" : undefined}
    >
      <CountrySelect
        disabled={disabled}
        onValueChange={(country) => {
          commit(withCountry(draft, country));
          requestAnimationFrame(() => input.current?.focus());
        }}
        value={draft.country}
      />
      <UiInput
        autoComplete="tel"
        {...props}
        className="td-inputgroup__input td-phone__number"
        disabled={disabled}
        inputMode="tel"
        onBlur={(event) => {
          onBlur?.(event);
          commit(settle(draft));
        }}
        onChange={(event) => {
          const { text, whole, how } = edit(event, draft.text);
          commit(whole ? land(draft, text) : typeInto(draft, text, how));
        }}
        ref={input}
        type="tel"
        value={draft.text}
      />
    </div>
  );
}

export type ContactInputProps = PhoneInputProps;

/**
 * One box for an email address or a phone number. It is a plain box until a
 * number is started; then the country's code slides in beside it, so nobody
 * has to know to write "+1". The value is the email as typed, or E.164.
 */
export function ContactInput({
  value,
  onValueChange,
  defaultCountry,
  className,
  disabled,
  onBlur,
  ...props
}: ContactInputProps) {
  const { draft, commit, input } = useDraft(
    value,
    onValueChange,
    (stored, fallback) =>
      contactKind(stored) === "phone"
        ? draftFrom(stored, fallback)
        : { country: fallback, text: stored },
    (next) => (contactKind(next.text) === "phone" ? valueOf(next) : next.text),
    contactProblem,
    (current, text) =>
      contactKind(text) === "phone"
        ? land(current, text)
        : { ...current, text },
    defaultCountry,
  );
  const phone = contactKind(draft.text) === "phone";
  return (
    <div
      className={cx("td-inputgroup td-phone", className)}
      data-contact={phone ? "phone" : "text"}
      data-disabled={disabled ? "" : undefined}
    >
      {phone ? (
        <CountrySelect
          disabled={disabled}
          onValueChange={(country) => {
            commit(withCountry(draft, country));
            requestAnimationFrame(() => input.current?.focus());
          }}
          value={draft.country}
        />
      ) : null}
      <UiInput
        autoCapitalize="none"
        autoComplete="off"
        placeholder="name@example.com or a phone number"
        spellCheck={false}
        {...props}
        className="td-inputgroup__input td-phone__number"
        disabled={disabled}
        inputMode="email"
        onBlur={(event) => {
          onBlur?.(event);
          if (phone) commit(settle(draft));
        }}
        onChange={(event) => {
          const { text, whole, how } = edit(event, draft.text);
          commit(
            contactKind(text) !== "phone"
              ? { ...draft, text }
              : whole
                ? land(draft, text)
                : typeInto(draft, text, how),
          );
        }}
        ref={input}
        type="text"
        value={draft.text}
      />
    </div>
  );
}
