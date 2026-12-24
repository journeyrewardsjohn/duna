"use client";

import {
  Field as UiField,
  FieldDescription as UiFieldDescription,
  FieldError as UiFieldError,
  FieldLabel as UiFieldLabel,
} from "@ui-sdk/react/field";
import {
  Input as UiInput,
  InputClear as UiInputClear,
  InputGroup as UiInputGroup,
} from "@ui-sdk/react/input";
import {
  NumberInput as UiNumberInput,
  NumberInputControl as UiNumberInputControl,
  NumberInputDecrement as UiNumberInputDecrement,
  NumberInputGroup as UiNumberInputGroup,
  NumberInputIncrement as UiNumberInputIncrement,
} from "@ui-sdk/react/number-input";
import { Textarea as UiTextarea } from "@ui-sdk/react/textarea";
import {
  type ComponentProps,
  type FocusEvent,
  type InputEvent,
  type ReactNode,
  useCallback,
  useRef,
  useState,
} from "react";
import { cx } from "../base/cx";
import { Icon } from "../base/icons";
import { Popover, PopoverContent, PopoverTrigger } from "../popover/popover";
import { isFieldComplete } from "./field-core";

type UiFieldProps = ComponentProps<typeof UiField>;

export interface FieldProps extends Omit<
  UiFieldProps,
  "className" | "children" | "render"
> {
  className?: string;
  /** Names the control inside. */
  label: ReactNode;
  /** Help text, announced with the control. */
  hint?: ReactNode;
  /**
   * An error your code decided, like one from the server. Without it the
   * field shows the browser's own message once a submit finds it invalid.
   */
  error?: ReactNode;
  /**
   * Marks the label "Optional". Without it, a field whose control is
   * `required` says "Required" beside its label, with no prop needed.
   */
  optional?: boolean;
  /**
   * More help behind an info button beside the label: what the field is for,
   * where to find the answer, why Duna asks. Opens on press, never on hover.
   */
  info?: ReactNode;
  /** Names the info button. Default: "About this field". */
  infoLabel?: string;
  /**
   * Shows a green check once the field holds a valid answer and the person
   * has left it. On by default; turn off for search boxes and filters.
   */
  confirm?: boolean;
  /** The control: Input, Textarea, NumberInput, Select, Combobox and so on. */
  children: ReactNode;
}

/**
 * A label, hint and error wired to the control inside. UI SDK Field supplies
 * the ids, `aria-describedby`, `aria-invalid` and native validation.
 */
export function Field({
  label,
  hint,
  error,
  optional,
  info,
  infoLabel = "About this field",
  confirm = true,
  className,
  children,
  invalid,
  onBlur,
  onInput,
  ...props
}: FieldProps) {
  const [complete, setComplete] = useState(false);
  const touched = useRef(false);
  const measure = useCallback(
    (root: HTMLElement) =>
      setComplete(
        isFieldComplete(
          // `validity.valid`, not `checkValidity()`: that fires `invalid`,
          // which UI SDK takes as a submit and shows the error early.
          Array.from(
            // A helper control beside the answer, like a phone's country,
            // is marked aside and never counts as the answer.
            root.querySelectorAll<HTMLInputElement>(
              ":is(input, textarea, select):not([data-field-aside] *)",
            ),
            (control) => ({
              type: control.type,
              value: control.value,
              checked: control.checked,
              disabled: control.disabled,
              checkValidity: () => control.validity.valid,
            }),
          ),
          { error: Boolean(error) || Boolean(invalid) },
        ),
      ),
    [error, invalid],
  );
  const showCheck = confirm && complete && !error && !invalid;
  return (
    <UiField
      className={cx("td-field", className)}
      data-complete={showCheck ? "" : undefined}
      invalid={error ? true : invalid}
      // The check waits for the person to leave the field, then follows
      // every edit, so it never flickers on while they are still typing.
      onBlur={(event: FocusEvent<HTMLDivElement>) => {
        onBlur?.(event);
        const root = event.currentTarget;
        if (root.contains(event.relatedTarget as Node | null)) return;
        touched.current = true;
        measure(root);
      }}
      onInput={(event: InputEvent<HTMLDivElement>) => {
        onInput?.(event);
        // Autofill never leaves the field, so it counts as having left it.
        const { inputType } = event.nativeEvent as globalThis.InputEvent;
        if (!inputType || inputType === "insertReplacementText") {
          touched.current = true;
        }
        if (!touched.current) return;
        const root = event.currentTarget;
        measure(root);
        // Again once the control has settled: a phone number moves its code
        // to the country and only then knows it is whole.
        requestAnimationFrame(() => measure(root));
      }}
      {...props}
    >
      <div className="td-field__head">
        <UiFieldLabel className="td-field__label">
          {label}
          {optional ? (
            <span className="td-field__optional">Optional</span>
          ) : null}
        </UiFieldLabel>
        {optional ? null : (
          // Beside the label, not in it, so the control's name stays its
          // label. Shown by CSS only when the control is required; the
          // control itself announces "required", so this word stays visual.
          <span aria-hidden="true" className="td-field__required">
            Required
          </span>
        )}
        {info ? (
          <Popover>
            <PopoverTrigger
              aria-label={infoLabel}
              className="td-field__info"
              size="sm"
              variant="ghost"
            >
              <Icon name="info" size="inline" />
            </PopoverTrigger>
            <PopoverContent className="td-field__infopop" title={label}>
              <div className="td-field__infobody">{info}</div>
            </PopoverContent>
          </Popover>
        ) : null}
        <span aria-hidden="true" className="td-field__check">
          <Icon name="check" size="inline" />
        </span>
      </div>
      {children}
      {hint ? (
        <UiFieldDescription className="td-field__hint">
          {hint}
        </UiFieldDescription>
      ) : null}
      {error ? (
        <UiFieldError className="td-field__error" match>
          <Icon name="alert" />
          <span>{error}</span>
        </UiFieldError>
      ) : (
        <UiFieldError className="td-field__error" />
      )}
    </UiField>
  );
}

type UiInputProps = ComponentProps<typeof UiInput>;

export interface InputProps extends Omit<UiInputProps, "className" | "render"> {
  className?: string;
  /** A decorative icon at the start of the field. */
  icon?: ReactNode;
  /** Adds a button that empties the field. */
  clearable?: boolean;
  /** The clear button's name. */
  clearLabel?: string;
}

/** A single line of text. UI SDK Input, inside a `Field` or with `aria-label`. */
export function Input({
  className,
  icon,
  clearable = false,
  clearLabel = "Clear",
  ...props
}: InputProps) {
  if (!icon && !clearable) {
    return <UiInput className={cx("td-input", className)} {...props} />;
  }
  return (
    <UiInputGroup className={cx("td-inputgroup", className)}>
      {icon ? <span className="td-inputgroup__icon">{icon}</span> : null}
      <UiInput className="td-inputgroup__input" {...props} />
      {clearable ? (
        <UiInputClear aria-label={clearLabel} className="td-inputgroup__clear">
          <Icon name="close" />
        </UiInputClear>
      ) : null}
    </UiInputGroup>
  );
}

type UiTextareaProps = ComponentProps<typeof UiTextarea>;

export interface TextareaProps extends Omit<
  UiTextareaProps,
  "className" | "render"
> {
  className?: string;
}

/** Several lines of text. UI SDK Textarea; `autoResize` grows it as you type. */
export function Textarea({ className, ...props }: TextareaProps) {
  return (
    <UiTextarea className={cx("td-input td-textarea", className)} {...props} />
  );
}

type UiNumberInputProps = ComponentProps<typeof UiNumberInput>;

export interface NumberInputProps extends Omit<
  UiNumberInputProps,
  "className" | "children"
> {
  className?: string;
  placeholder?: string;
  decrementLabel?: string;
  incrementLabel?: string;
}

/**
 * A number with step buttons. UI SDK Number Input: arrow keys step, Page keys
 * take large steps, and the value is clamped and formatted on commit.
 */
export function NumberInput({
  className,
  placeholder,
  decrementLabel = "Decrease",
  incrementLabel = "Increase",
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
  ...props
}: NumberInputProps) {
  return (
    <UiNumberInput className={cx("td-number", className)} {...props}>
      <UiNumberInputGroup className="td-number__group">
        <UiNumberInputDecrement
          aria-label={decrementLabel}
          className="td-number__step"
        >
          <Icon name="minus" />
        </UiNumberInputDecrement>
        <UiNumberInputControl
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy}
          className="td-number__control"
          placeholder={placeholder}
        />
        <UiNumberInputIncrement
          aria-label={incrementLabel}
          className="td-number__step"
        >
          <Icon name="plus" />
        </UiNumberInputIncrement>
      </UiNumberInputGroup>
    </UiNumberInput>
  );
}
