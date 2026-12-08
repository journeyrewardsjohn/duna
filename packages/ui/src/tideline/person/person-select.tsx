"use client";

import {
  Combobox as UiCombobox,
  ComboboxClear as UiComboboxClear,
  ComboboxContent as UiComboboxContent,
  ComboboxEmpty as UiComboboxEmpty,
  ComboboxInput as UiComboboxInput,
  ComboboxItem as UiComboboxItem,
  ComboboxItemIndicator as UiComboboxItemIndicator,
  ComboboxList as UiComboboxList,
  ComboboxTrigger as UiComboboxTrigger,
} from "@ui-sdk/react/combobox";
import {
  Select as UiSelect,
  SelectContent as UiSelectContent,
  SelectItem as UiSelectItem,
  SelectItemIndicator as UiSelectItemIndicator,
  SelectTrigger as UiSelectTrigger,
  SelectValue as UiSelectValue,
} from "@ui-sdk/react/select";
import { useState, type ComponentProps, type ReactNode } from "react";
import { Avatar, AvatarStack, type AvatarSize } from "../avatar";
import { cx } from "../base/cx";
import { Icon } from "../base/icons";
import type { SelectOption } from "../select";
import { Checkbox } from "../toggles";

/** One person in a picker: who they are, how they look, what else to say. */
export interface PersonOption {
  /** The id the picker reports. */
  value: string;
  name: string;
  /** A photo. Without one the avatar shows initials. */
  avatarUrl?: string | null;
  /** A second line: a role, an email, "Free at 4pm". */
  detail?: string | null;
  disabled?: boolean;
}

export interface PersonLineProps {
  name: string;
  avatarUrl?: string | null;
  detail?: string | null;
  size?: AvatarSize;
  className?: string;
}

/**
 * A small avatar and a name, with an optional second line. The avatar is
 * decorative: the name is what a screen reader hears, so it is never read
 * twice. Use it for any row that names a person.
 */
export function PersonLine({
  name,
  avatarUrl,
  detail,
  size = "xs",
  className,
}: PersonLineProps) {
  return (
    <span className={cx("td-person", className)}>
      <Avatar decorative name={name} size={size} src={avatarUrl ?? undefined} />
      <span className="td-person__text">
        <span className="td-person__name">{name}</span>
        {detail ? <span className="td-person__detail">{detail}</span> : null}
      </span>
    </span>
  );
}

function toItems(
  people: ReadonlyArray<PersonOption>,
  leading: ReadonlyArray<SelectOption>,
): SelectOption[] {
  return [
    ...leading,
    ...people.map(({ value, name, disabled }) => ({
      value,
      label: name,
      disabled,
    })),
  ];
}

type UiSelectProps = ComponentProps<typeof UiSelect<string, false>>;
type ValueProps = "value" | "defaultValue" | "onValueChange";
type SelectChangeDetails = Parameters<
  NonNullable<UiSelectProps["onValueChange"]>
>[1];

export interface PersonSelectProps extends Omit<
  UiSelectProps,
  "children" | "items" | "multiple" | ValueProps
> {
  className?: string;
  /** The chosen id; `null` when nobody is chosen. */
  value?: string | null;
  defaultValue?: string | null;
  onValueChange?: (value: string | null, details: SelectChangeDetails) => void;
  people: ReadonlyArray<PersonOption>;
  /** Plain choices above the people, like "All coaches". No avatar. */
  leading?: ReadonlyArray<SelectOption>;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  id?: string;
}

/**
 * Pick one person from a popup list: Tideline Select with an avatar in the
 * trigger and in every option. Keyboard behaviour is Select's; the avatar is
 * decorative and the name is the accessible label.
 */
export function PersonSelect({
  people,
  leading = [],
  className,
  id,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
  ...props
}: PersonSelectProps) {
  const items = toItems(people, leading);
  const byValue = new Map(people.map((person) => [person.value, person]));
  return (
    <UiSelect<string, false> items={items} {...props}>
      <UiSelectTrigger
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        className={cx("td-input td-select td-select--person", className)}
        id={id}
      >
        <UiSelectValue
          className="td-select__value"
          placeholder={props.placeholder}
        >
          {(state: { value: unknown; label: string; placeholder: boolean }) => {
            const person =
              typeof state.value === "string"
                ? byValue.get(state.value)
                : undefined;
            if (person) {
              return (
                <PersonLine avatarUrl={person.avatarUrl} name={person.name} />
              );
            }
            return state.placeholder
              ? (props.placeholder ?? null)
              : state.label;
          }}
        </UiSelectValue>
        <Icon className="td-select__chevron" name="chevron-down" />
      </UiSelectTrigger>
      <UiSelectContent className="td-popup td-listbox" sideOffset={6}>
        {items.map((item) => {
          const person = byValue.get(item.value);
          return (
            <UiSelectItem
              className="td-option"
              disabled={item.disabled}
              key={item.value}
              value={item.value}
            >
              <span className="td-option__label">
                {person ? (
                  <PersonLine
                    avatarUrl={person.avatarUrl}
                    detail={person.detail}
                    name={person.name}
                    size="sm"
                  />
                ) : (
                  item.label
                )}
              </span>
              <UiSelectItemIndicator className="td-option__check">
                <Icon name="check" />
              </UiSelectItemIndicator>
            </UiSelectItem>
          );
        })}
      </UiSelectContent>
    </UiSelect>
  );
}

type UiComboboxProps = ComponentProps<typeof UiCombobox<string, false>>;
type ComboboxChangeDetails = Parameters<
  NonNullable<UiComboboxProps["onValueChange"]>
>[1];

export interface PersonComboboxProps extends Omit<
  UiComboboxProps,
  "children" | "items" | "multiple" | ValueProps
> {
  className?: string;
  value?: string | null;
  defaultValue?: string | null;
  onValueChange?: (
    value: string | null,
    details: ComboboxChangeDetails,
  ) => void;
  people: ReadonlyArray<PersonOption>;
  placeholder?: string;
  emptyText?: ReactNode;
  toggleLabel?: string;
  clearLabel?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  id?: string;
}

/**
 * Search people and choose one: Tideline Combobox with an avatar beside the
 * chosen name and in every option.
 */
export function PersonCombobox({
  people,
  className,
  placeholder,
  emptyText = "No matches",
  toggleLabel = "Show options",
  clearLabel = "Clear",
  id,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
  value,
  defaultValue,
  onValueChange,
  ...props
}: PersonComboboxProps) {
  const items = toItems(people, []);
  const byValue = new Map(people.map((person) => [person.value, person]));
  // Track the choice so the avatar follows it, controlled or not.
  const [own, setOwn] = useState<string | null>(defaultValue ?? null);
  const chosen = value !== undefined ? value : own;
  const person = chosen ? byValue.get(chosen) : undefined;
  return (
    <UiCombobox<string, false>
      defaultValue={defaultValue}
      items={items}
      onValueChange={(next, details) => {
        setOwn(next);
        onValueChange?.(next, details);
      }}
      value={value}
      {...props}
    >
      <div
        className={cx(
          "td-combobox",
          person && "td-combobox--person",
          className,
        )}
      >
        {person ? (
          <Avatar
            className="td-combobox__avatar"
            decorative
            name={person.name}
            size="xs"
            src={person.avatarUrl ?? undefined}
          />
        ) : null}
        <UiComboboxInput
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy}
          className="td-input td-combobox__input"
          id={id}
          placeholder={placeholder}
        />
        <UiComboboxClear aria-label={clearLabel} className="td-combobox__clear">
          <Icon name="close" />
        </UiComboboxClear>
        <UiComboboxTrigger
          aria-label={toggleLabel}
          className="td-combobox__toggle"
        >
          <Icon name="chevron-down" />
        </UiComboboxTrigger>
      </div>
      <UiComboboxContent className="td-popup td-listbox" sideOffset={6}>
        <UiComboboxList className="td-listbox__list">
          {(state) =>
            (state.items as SelectOption[]).map((item) => {
              const row = byValue.get(item.value);
              return (
                <UiComboboxItem
                  className="td-option"
                  disabled={item.disabled}
                  key={item.value}
                  value={item.value}
                >
                  <span className="td-option__label">
                    {row ? (
                      <PersonLine
                        avatarUrl={row.avatarUrl}
                        detail={row.detail}
                        name={row.name}
                        size="sm"
                      />
                    ) : (
                      item.label
                    )}
                  </span>
                  <UiComboboxItemIndicator className="td-option__check">
                    <Icon name="check" />
                  </UiComboboxItemIndicator>
                </UiComboboxItem>
              );
            })
          }
        </UiComboboxList>
        <UiComboboxEmpty className="td-listbox__empty">
          {emptyText}
        </UiComboboxEmpty>
      </UiComboboxContent>
    </UiCombobox>
  );
}

export interface PersonChecklistProps {
  people: ReadonlyArray<PersonOption>;
  /** The chosen ids. */
  value: ReadonlyArray<string>;
  onValueChange: (value: string[]) => void;
  /** Names the group. Shown as a legend unless `hideLegend`. */
  legend: string;
  hideLegend?: boolean;
  disabled?: boolean;
  /** Stack the chosen people's avatars above the list. Default on. */
  showSummary?: boolean;
  className?: string;
}

/**
 * Choose several people from a short list: a checkbox row for each, with an
 * avatar, and the chosen faces stacked above. Each checkbox is named by the
 * person's name.
 */
export function PersonChecklist({
  people,
  value,
  onValueChange,
  legend,
  hideLegend = false,
  disabled = false,
  showSummary = true,
  className,
}: PersonChecklistProps) {
  const chosen = people.filter((person) => value.includes(person.value));
  return (
    <fieldset className={cx("td-personlist", className)}>
      <legend className={hideLegend ? "td-sr" : "td-personlist__legend"}>
        {legend}
      </legend>
      {showSummary && chosen.length > 0 ? (
        <AvatarStack
          className="td-personlist__summary"
          label={`${legend}: ${chosen.map((person) => person.name).join(", ")}`}
          people={chosen.map((person) => ({
            name: person.name,
            src: person.avatarUrl ?? undefined,
          }))}
        />
      ) : null}
      {people.map((person) => (
        <Checkbox
          checked={value.includes(person.value)}
          disabled={disabled || person.disabled}
          key={person.value}
          label={
            <PersonLine
              avatarUrl={person.avatarUrl}
              detail={person.detail}
              name={person.name}
            />
          }
          onCheckedChange={(checked) =>
            onValueChange(
              checked
                ? [...value, person.value]
                : value.filter((id) => id !== person.value),
            )
          }
        />
      ))}
    </fieldset>
  );
}
