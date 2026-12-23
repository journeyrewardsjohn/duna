"use client";

import { type ReactNode, useId } from "react";

/** One option's choices in the preview: "Age group" and its pills. */
export function ChoiceGroup({
  label,
  children,
}: {
  readonly label: string;
  readonly children: ReactNode;
}) {
  const id = useId();
  return (
    <div aria-labelledby={id} className="of-choice-group" role="group">
      <span className="of-choice-group__label" id={id}>
        {label}
      </span>
      <div className="of-choice-group__items">{children}</div>
    </div>
  );
}

export function Choice({
  pressed,
  onPress,
  children,
}: {
  readonly pressed: boolean;
  readonly onPress: () => void;
  readonly children: ReactNode;
}) {
  return (
    <button
      aria-pressed={pressed}
      className="of-choice"
      onClick={onPress}
      type="button"
    >
      {children}
    </button>
  );
}
