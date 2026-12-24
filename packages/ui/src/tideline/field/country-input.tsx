"use client";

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
import { cx } from "../base/cx";
import { Icon } from "../base/icons";
import { Flag, showChosen } from "./flag";
import { countryRank } from "./phone-core";

export interface CountryOption {
  /** Two-letter code: "US". */
  readonly value: string;
  readonly label: string;
}

export interface CountryInputProps {
  /** Two-letter code, or "" for none. */
  readonly value: string;
  readonly onValueChange: (value: string) => void;
  /** In the order to show them. */
  readonly options: readonly CountryOption[];
  readonly placeholder?: string;
  readonly disabled?: boolean;
  readonly className?: string;
  /** Names it when it is not inside a `Field`. */
  readonly "aria-label"?: string;
}

/** A country, with its flag, from a list a person can search. */
export function CountryInput({
  value,
  onValueChange,
  options,
  placeholder = "Choose a country",
  disabled,
  className,
  "aria-label": ariaLabel,
}: CountryInputProps) {
  const chosen = options.find((option) => option.value === value);
  return (
    <UiSelect<string, false>
      disabled={disabled}
      filter={(item, query) =>
        countryRank(
          {
            value: (item as CountryOption).value,
            name: (item as CountryOption).label,
            callingCode: "",
          },
          query,
        )
      }
      items={options as CountryOption[]}
      onValueChange={(next) => {
        if (next) onValueChange(next);
      }}
      value={value || null}
    >
      <UiSelectTrigger
        aria-label={ariaLabel}
        className={cx("td-input td-select td-country", className)}
      >
        {chosen ? (
          <span className="td-country__value">
            <Flag country={chosen.value} />
            <span>{chosen.label}</span>
          </span>
        ) : (
          <span className="td-country__value" data-placeholder="">
            {placeholder}
          </span>
        )}
        <Icon className="td-select__chevron" name="chevron-down" />
      </UiSelectTrigger>
      <UiSelectContent
        className="td-popup td-listbox td-phone__popup"
        sideOffset={6}
      >
        <UiSelectInput
          aria-label="Search countries"
          autoComplete="off"
          className="td-input td-phone__search"
          placeholder="Search countries"
        />
        <UiSelectList
          className="td-listbox__list td-phone__list"
          ref={showChosen}
        >
          {(state) =>
            (state.items as CountryOption[]).map((item) => (
              <UiSelectItem
                className="td-option td-phone__option"
                key={item.value}
                label={item.label}
                value={item.value}
              >
                <Flag country={item.value} />
                <span className="td-option__label">{item.label}</span>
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
  );
}
