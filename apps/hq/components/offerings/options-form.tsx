"use client";

import type { VariantPriceInput } from "@duna/core";
import { useState } from "react";
import { savePriceAction } from "@/app/(next)/(hq)/offerings/actions";
import {
  OptionPriceList,
  OptionRows,
  PriceModeControl,
  type PriceMode,
} from "./option-editor";
import {
  combinationsOf,
  filledRows,
  priceInput,
  pricesFromSaved,
  unpriced,
  type OptionPrices,
  type OptionRow,
} from "./option-model";
import { SectionFooter, useSectionSave } from "./section-save";

/**
 * Price › Options: what a player chooses between (age group, size, level)
 * and what each choice costs. Every combination is a variant; taking a
 * choice away retires it, and past orders keep it.
 */
export function OptionsForm({
  itemId,
  title,
  live,
  options,
  saved,
  priceMinor,
  yearlyPrice,
  takesMoney,
  tracksStock,
  stockOnHand,
  currency,
  canWrite,
}: {
  readonly itemId: string;
  readonly title: string;
  readonly live: boolean;
  readonly options: readonly OptionRow[];
  /** The options that don't cost the offering's price. */
  readonly saved: readonly VariantPriceInput[];
  readonly priceMinor?: number;
  /** A membership with a yearly price keeps one price for every option. */
  readonly yearlyPrice: boolean;
  /** Card or desk payments are on, so there is a price to set. */
  readonly takesMoney: boolean;
  readonly tracksStock: boolean;
  readonly stockOnHand: number;
  readonly currency: string;
  readonly canWrite: boolean;
}) {
  const [rows, setRows] = useState<OptionRow[]>(() =>
    options.map((option) => ({ ...option })),
  );
  const [prices, setPrices] = useState<OptionPrices>(() =>
    pricesFromSaved(combinationsOf(options).combinations, saved, priceMinor),
  );
  const [mode, setMode] = useState<PriceMode>(
    saved.length > 0 ? "each" : "same",
  );
  const { combinations, problem } = combinationsOf(rows);
  const canPriceEach = takesMoney && !yearlyPrice;
  const each = mode === "each" && canPriceEach && combinations.length > 0;
  const missing = each ? unpriced(combinations, prices) : [];
  const priced = each
    ? priceInput(combinations, prices)
    : { priceMinor: undefined, variantPrices: [] };
  const filled = filledRows(rows);
  const state = JSON.stringify({ filled, each, priced });
  const [initial] = useState(state);
  const dirty = state !== initial;
  const changesStock =
    tracksStock &&
    stockOnHand > 0 &&
    JSON.stringify(filled) !== JSON.stringify(options);
  const { button, online, dialog } = useSectionSave({
    what: "Options",
    dirty: dirty && !problem && missing.length === 0,
    live,
    title,
    republishes: true,
    perform: (idempotencyKey) =>
      savePriceAction({
        itemId,
        change: {
          options: filled,
          variantPrices: priced.variantPrices,
          ...(priced.priceMinor !== undefined
            ? { priceMinor: priced.priceMinor }
            : {}),
        },
        idempotencyKey,
      }),
  });
  const disabled = !canWrite;
  return (
    <form className="of-form" onSubmit={(event) => event.preventDefault()}>
      <p className="pt-quiet">
        {rows.length === 0
          ? "Everyone buys the same thing. Add options when players choose an age group, a size or a level."
          : "Players choose one of these when they buy."}
      </p>
      <OptionRows disabled={disabled} onChange={setRows} rows={rows} />
      {combinations.length > 0 && canPriceEach ? (
        <>
          <PriceModeControl
            disabled={disabled}
            onChange={(next) => {
              if (next === "each" && priceMinor !== undefined) {
                setPrices((current) =>
                  Object.fromEntries(
                    combinations.map((entry) => [
                      entry.key,
                      current[entry.key] ?? priceMinor,
                    ]),
                  ),
                );
              }
              setMode(next);
            }}
            value={mode}
          />
          {each ? (
            <OptionPriceList
              combinations={combinations}
              currency={currency}
              disabled={disabled}
              onChange={setPrices}
              prices={prices}
              showMissing={dirty}
            />
          ) : null}
        </>
      ) : null}
      {combinations.length > 0 && yearlyPrice ? (
        <p className="pt-quiet">
          Every option costs the same while members can pay yearly.
        </p>
      ) : null}
      {problem && dirty ? (
        <p className="of-issue" role="alert">
          {problem}
        </p>
      ) : null}
      {changesStock && !problem ? (
        <p className="pt-quiet">
          Stock is counted for each choice. New choices start at zero: receive
          stock for them in Settings.
        </p>
      ) : null}
      {canWrite ? (
        <SectionFooter online={online}>{button("Save options")}</SectionFooter>
      ) : null}
      {dialog}
    </form>
  );
}
