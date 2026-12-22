"use client";

import type { PublicCatalogItem } from "@duna/api";
import { variantChoiceGroups } from "@duna/core";
import { useId } from "react";
import { offeringPrice } from "@/components/club/offers";

type Variant = PublicCatalogItem["variants"][number];

/**
 * The options a buyer chooses from: one row of choices per option ("Age
 * group", "Level"), each a real radio, so arrow keys move within a row. The
 * price sits on a choice only when the choices cost different amounts.
 */
export function VariantPicker({
  item,
  selectedId,
  onSelect,
}: {
  readonly item: PublicCatalogItem;
  readonly selectedId: string | undefined;
  readonly onSelect: (variant: Variant) => void;
}) {
  const name = useId();
  const groups = variantChoiceGroups(item.options, item.variants, selectedId);
  return groups.map((group) => {
    const prices = group.choices.map((choice) =>
      choice.variant
        ? offeringPrice(item, choice.variant.id).card?.label
        : undefined,
    );
    const priced = new Set(prices.filter(Boolean)).size > 1;
    return (
      <fieldset className="ck-choices" key={group.code}>
        <legend className="td-field__label">{group.name}</legend>
        <div className="ck-choices__row">
          {group.choices.map((choice, index) => (
            <label className="ck-choice" key={choice.value}>
              <input
                checked={choice.selected}
                className="td-sr"
                disabled={choice.soldOut}
                name={`${name}-${group.code}`}
                onChange={() => {
                  if (choice.variant) onSelect(choice.variant);
                }}
                type="radio"
                value={choice.value}
              />
              <span className="ck-choice__name">{choice.value}</span>
              {choice.soldOut ? (
                <small>Sold out</small>
              ) : priced && prices[index] ? (
                <small>{prices[index]}</small>
              ) : null}
            </label>
          ))}
        </div>
      </fieldset>
    );
  });
}
