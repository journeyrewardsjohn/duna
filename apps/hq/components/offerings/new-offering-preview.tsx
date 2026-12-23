"use client";

import { RallyOnChange } from "@duna/ui/tideline";
import { useState } from "react";
import { Choice, ChoiceGroup } from "./option-choice";
import type { Combination, OptionRow } from "./option-model";

/**
 * The card players will see, beside the form that makes it. The options are
 * live: pressing one shows its price, as it does for a player.
 */
export function NewOfferingPreview({
  title,
  summary,
  clubName,
  coverUrl,
  coverAlt,
  options,
  combinations,
  price,
  recurring,
}: {
  readonly title: string;
  readonly summary?: string;
  readonly clubName: string;
  readonly coverUrl?: string;
  readonly coverAlt?: string;
  readonly options: readonly OptionRow[];
  readonly combinations: readonly Combination[];
  /** The price of one combination, or of all of them without a key. */
  readonly price: (key?: string) => string | undefined;
  readonly recurring?: "month" | "year";
}) {
  const [picked, setPicked] = useState<readonly (string | undefined)[]>([]);
  const chosen = options.map((option, index) =>
    option.values.includes(picked[index] ?? "") ? picked[index] : undefined,
  );
  const key =
    chosen.length > 0 && chosen.every((value) => value !== undefined)
      ? JSON.stringify(chosen)
      : undefined;
  const known = combinations.some((entry) => entry.key === key)
    ? key
    : undefined;
  const shown = price(known);
  return (
    <aside aria-label="What players see" className="of-preview">
      <p className="of-label">What players see</p>
      <article className="of-preview__card">
        {coverUrl ? (
          <img
            alt={coverAlt ?? ""}
            className="of-preview__cover"
            src={coverUrl}
          />
        ) : (
          <div
            aria-hidden="true"
            className="of-preview__cover of-preview__cover--empty"
          />
        )}
        <div className="of-preview__body">
          <p className="of-preview__line">{clubName}</p>
          <h3 className="of-preview__title">{title}</h3>
          {summary ? <p className="of-preview__summary">{summary}</p> : null}
          {options.map((option, index) => (
            <ChoiceGroup key={option.name} label={option.name}>
              {option.values.map((value) => (
                <Choice
                  key={value}
                  onPress={() =>
                    setPicked(
                      options.map((_, at) =>
                        at === index ? value : chosen[at],
                      ),
                    )
                  }
                  pressed={chosen[index] === value}
                >
                  {value}
                </Choice>
              ))}
            </ChoiceGroup>
          ))}
          <RallyOnChange value={shown ?? ""}>
            <p className="of-preview__amount" data-empty={!shown || undefined}>
              {shown
                ? `${shown}${recurring ? ` a ${recurring}` : ""}`
                : "Set a price"}
            </p>
          </RallyOnChange>
        </div>
      </article>
    </aside>
  );
}
