"use client";

import { type KeyboardEvent, useId, useRef, useState } from "react";
import { cx } from "../base/cx";
import { Icon } from "../base/icons";
import { addTokens } from "./token-core";

export interface TokenInputProps {
  /** The short answers so far, in the order the person gave them. */
  value: readonly string[];
  onValueChange: (value: string[]) => void;
  /** Names the box: "Age group values". */
  "aria-label": string;
  placeholder?: string;
  /** One-press answers, offered under the box until they are added. */
  suggestions?: readonly string[];
  max?: number;
  maxLength?: number;
  disabled?: boolean;
  className?: string;
}

/**
 * Several short answers in one field: sizes, age groups, levels. Enter, a
 * comma or leaving the box adds what was typed; pasting "S, M, L" adds all
 * three; Backspace in the empty box takes the last one off.
 */
export function TokenInput({
  value,
  onValueChange,
  "aria-label": label,
  placeholder,
  suggestions = [],
  max = 100,
  maxLength = 96,
  disabled,
  className,
}: TokenInputProps) {
  const [draft, setDraft] = useState("");
  const [said, setSaid] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const left = suggestions.filter((entry) => !value.includes(entry));

  const add = (text: string) => {
    const next = addTokens(value, text, { max, maxLength });
    setDraft("");
    if (next.added.length === 0) return;
    setSaid(`${next.added.join(", ")} added`);
    onValueChange(next.value);
  };
  const remove = (token: string) => {
    setSaid(`${token} removed`);
    onValueChange(value.filter((entry) => entry !== token));
    input.current?.focus();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter" && draft.trim()) {
      // Adds the answer instead of sending the form.
      event.preventDefault();
      add(draft);
    } else if (event.key === "Backspace" && draft === "" && value.length > 0) {
      event.preventDefault();
      remove(value[value.length - 1]!);
    }
  };

  return (
    <div className={cx("td-tokens", className)}>
      <div
        className="td-input td-tokens__box"
        data-disabled={disabled ? "" : undefined}
        onPointerDown={(event) => {
          if (event.target !== event.currentTarget) return;
          event.preventDefault();
          input.current?.focus();
        }}
      >
        {value.map((token) => (
          <span className="td-tokens__token" key={token}>
            {token}
            <button
              aria-label={`Remove ${token}`}
              className="td-tokens__remove"
              disabled={disabled}
              onClick={() => remove(token)}
              type="button"
            >
              <Icon name="close" size="inline" />
            </button>
          </span>
        ))}
        <input
          aria-describedby={hintId}
          aria-label={label}
          autoComplete="off"
          className="td-tokens__input"
          disabled={disabled || value.length >= max}
          enterKeyHint="done"
          maxLength={2_000}
          onBlur={() => add(draft)}
          onChange={(event) => {
            const text = event.target.value;
            if (/[,;\n]/.test(text)) add(text);
            else setDraft(text);
          }}
          onKeyDown={onKeyDown}
          placeholder={value.length === 0 ? placeholder : "Add another"}
          ref={input}
          value={draft}
        />
      </div>
      <span className="td-sr" id={hintId}>
        Press Enter or a comma after each one.
      </span>
      <span aria-live="polite" className="td-sr">
        {said}
      </span>
      {left.length > 0 && !disabled && value.length < max ? (
        <div
          aria-label={`Suggestions for ${label}`}
          className="td-tokens__more"
          role="group"
        >
          {left.map((entry) => (
            <button
              aria-label={`Add ${entry}`}
              className="td-tokens__suggestion"
              key={entry}
              onClick={() => add(entry)}
              type="button"
            >
              <Icon name="plus" size="inline" />
              {entry}
            </button>
          ))}
          {left.length > 1 ? (
            <button
              className="td-tokens__suggestion td-tokens__suggestion--all"
              onClick={() => add(left.join(","))}
              type="button"
            >
              Add all
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
