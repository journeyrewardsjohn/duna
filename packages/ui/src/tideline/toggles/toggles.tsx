import {
  Checkbox as UiCheckbox,
  CheckboxIndicator as UiCheckboxIndicator,
} from "@ui-sdk/react/checkbox";
import {
  Radio as UiRadio,
  RadioGroup as UiRadioGroup,
  RadioIndicator as UiRadioIndicator,
} from "@ui-sdk/react/radio";
import {
  Switch as UiSwitch,
  SwitchThumb as UiSwitchThumb,
} from "@ui-sdk/react/switch";
import { type ComponentProps, type ReactNode, useId } from "react";
import { cx } from "../base/cx";
import { Icon } from "../base/icons";

type UiSwitchProps = ComponentProps<typeof UiSwitch>;

export interface SwitchProps extends Omit<
  UiSwitchProps,
  "className" | "children" | "render"
> {
  className?: string;
  /** Visible text that names the switch. Without it, pass `aria-label`. */
  label?: ReactNode;
  /** A second line that describes the setting. */
  description?: ReactNode;
  /**
   * A save is in flight. The thumb stays where the person put it, the row
   * dims and takes no more input until the save settles.
   */
  pending?: boolean;
}

/**
 * An on/off setting. The whole row is the target: the words on the left, the
 * switch on the right. Space and Enter flip it. UI SDK Switch, so it posts
 * with a native form (`name`, `value`) and works as client state.
 */
export function Switch({
  label,
  description,
  className,
  pending,
  readOnly,
  ...props
}: SwitchProps) {
  const labelId = useId();
  const descriptionId = useId();
  return (
    <div
      className={cx(
        "td-switch",
        !label && "td-switch--bare",
        pending && "td-switch--pending",
        className,
      )}
    >
      <label className="td-switch__row">
        {label ? (
          <span className="td-switch__text">
            <span className="td-switch__label" id={labelId}>
              {label}
            </span>
            {description ? (
              <span className="td-switch__description" id={descriptionId}>
                {description}
              </span>
            ) : null}
          </span>
        ) : null}
        <UiSwitch
          aria-busy={pending || undefined}
          aria-describedby={label && description ? descriptionId : undefined}
          aria-labelledby={label ? labelId : undefined}
          className="td-switch__track"
          readOnly={readOnly || pending}
          {...props}
        >
          <UiSwitchThumb className="td-switch__thumb" />
        </UiSwitch>
      </label>
    </div>
  );
}

type UiCheckboxProps = ComponentProps<typeof UiCheckbox>;

export interface CheckboxProps extends Omit<
  UiCheckboxProps,
  "className" | "children" | "render"
> {
  className?: string;
  /** Visible text that names the checkbox. Without it, pass `aria-label`. */
  label?: ReactNode;
  description?: ReactNode;
}

/** A choice that waits for a confirming button. UI SDK Checkbox. */
export function Checkbox({
  label,
  description,
  className,
  ...props
}: CheckboxProps) {
  const descriptionId = useId();
  return (
    <div className={cx("td-check", className)}>
      <label className="td-check__row">
        <UiCheckbox
          aria-describedby={description ? descriptionId : undefined}
          className="td-check__box"
          {...props}
        >
          <UiCheckboxIndicator className="td-check__mark">
            <Icon className="td-check__tick" name="check" />
            <Icon className="td-check__dash" name="minus" />
          </UiCheckboxIndicator>
        </UiCheckbox>
        {label ? <span className="td-check__label">{label}</span> : null}
      </label>
      {description ? (
        <p className="td-check__description" id={descriptionId}>
          {description}
        </p>
      ) : null}
    </div>
  );
}

export interface ChoiceProps extends CheckboxProps {
  /**
   * `chip`: a pill among pills (days, tags). `row`: a full-width row (people,
   * places). `mark`: the round mark alone, for picking rows of a table; name
   * it with `aria-label`.
   */
  variant?: "chip" | "row" | "mark";
}

/**
 * One of several things that can be picked together: a day of the week, a
 * coach, a venue, a row of a table. The whole chip or row is the control and
 * shows its chosen state with a fill and a check. For a single on/off setting
 * use `Switch`.
 */
export function Choice({
  label,
  description,
  className,
  variant = "chip",
  ...props
}: ChoiceProps) {
  const descriptionId = useId();
  return (
    <UiCheckbox
      aria-describedby={description ? descriptionId : undefined}
      className={cx("td-pick", `td-pick--${variant}`, className)}
      {...props}
    >
      {label && variant !== "mark" ? (
        <span className="td-pick__text">
          <span className="td-pick__label">{label}</span>
          {description ? (
            <span className="td-pick__description" id={descriptionId}>
              {description}
            </span>
          ) : null}
        </span>
      ) : null}
      <span aria-hidden="true" className="td-pick__mark">
        <Icon className="td-pick__tick" name="check" />
        <Icon className="td-pick__dash" name="minus" />
      </span>
    </UiCheckbox>
  );
}

export interface ChoiceGroupProps extends Omit<
  ComponentProps<"div">,
  "role" | "className"
> {
  className?: string;
  /** How the choices sit: wrapping pills, or stacked rows. */
  layout?: "chips" | "rows";
}

/** Lays out a set of `Choice`s and names it (`aria-label`). */
export function ChoiceGroup({
  className,
  layout = "chips",
  ...props
}: ChoiceGroupProps) {
  return (
    <div
      className={cx("td-picks", `td-picks--${layout}`, className)}
      role="group"
      {...props}
    />
  );
}

type UiRadioGroupProps = ComponentProps<typeof UiRadioGroup<string>>;

export interface RadioGroupProps extends Omit<
  UiRadioGroupProps,
  "className" | "render"
> {
  className?: string;
  /** Lays the options out in a row instead of a column. */
  inline?: boolean;
}

/**
 * One choice from a few visible options. Name it with `aria-label`, or put it
 * in a `Field`. UI SDK Radio: arrow keys move and select.
 */
export function RadioGroup({ className, inline, ...props }: RadioGroupProps) {
  return (
    <UiRadioGroup
      className={cx(
        "td-radiogroup",
        inline && "td-radiogroup--inline",
        className,
      )}
      {...props}
    />
  );
}

export interface RadioOptionProps {
  value: string;
  label: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
  className?: string;
}

/** One option of a `RadioGroup`. */
export function RadioOption({
  value,
  label,
  description,
  disabled,
  className,
}: RadioOptionProps) {
  const descriptionId = useId();
  return (
    <div className={cx("td-radio", className)}>
      <label className="td-radio__row">
        <UiRadio
          aria-describedby={description ? descriptionId : undefined}
          className="td-radio__dot"
          disabled={disabled}
          value={value}
        >
          <UiRadioIndicator className="td-radio__mark" />
        </UiRadio>
        <span className="td-radio__label">{label}</span>
      </label>
      {description ? (
        <p className="td-radio__description" id={descriptionId}>
          {description}
        </p>
      ) : null}
    </div>
  );
}
