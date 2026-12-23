"use client";

import {
  Button,
  Icon,
  IconButton,
  Input,
  MoneyInput,
  Segmented,
  TokenInput,
} from "@duna/ui/tideline";
import { formatMoney } from "@duna/core";
import { useId } from "react";
import {
  filledRows,
  OPTION_PRESETS,
  suggestionsFor,
  type Combination,
  type OptionPrices,
  type OptionRow,
} from "./option-model";

const MAX_OPTIONS = 12;
/** Longer price lists scroll inside their card. */
const LONG_LIST = 8;

/** What a player chooses between: "Age group: U14, U15". */
export function OptionRows({
  rows,
  onChange,
  disabled,
}: {
  readonly rows: readonly OptionRow[];
  readonly onChange: (rows: OptionRow[]) => void;
  readonly disabled?: boolean;
}) {
  const names = rows.map((row) => row.name.trim().toLowerCase());
  const edit = (index: number, change: Partial<OptionRow>) =>
    onChange(
      rows.map((row, at) => (at === index ? { ...row, ...change } : row)),
    );
  const add = (row: OptionRow) => onChange([...filledRows(rows), row]);
  const presets = OPTION_PRESETS.filter(
    (preset) => !names.includes(preset.name.toLowerCase()),
  );
  return (
    <div className="of-options">
      {rows.length > 0 ? (
        <ul className="of-options__rows">
          {rows.map((row, index) => (
            <li className="of-options__row" key={index}>
              <Input
                aria-label={`Option ${index + 1} name`}
                disabled={disabled}
                maxLength={48}
                onValueChange={(value) =>
                  edit(index, { name: String(value ?? "") })
                }
                placeholder="Age group"
                value={row.name}
              />
              <TokenInput
                aria-label={`${row.name.trim() || `Option ${index + 1}`} choices`}
                disabled={disabled}
                onValueChange={(values) => edit(index, { values })}
                placeholder="Type one, then Enter"
                suggestions={suggestionsFor(row.name)}
                value={row.values}
              />
              <IconButton
                disabled={disabled}
                label={`Remove ${row.name.trim() || `option ${index + 1}`}`}
                onClick={() => onChange(rows.filter((_, at) => at !== index))}
              >
                <Icon name="close" />
              </IconButton>
            </li>
          ))}
        </ul>
      ) : null}
      {rows.length < MAX_OPTIONS ? (
        <div className="of-options__add">
          {presets.map((preset) => (
            <Button
              disabled={disabled}
              key={preset.id}
              onClick={() => add({ name: preset.name, values: [] })}
              size="sm"
              variant="secondary"
            >
              {preset.label}
            </Button>
          ))}
          <Button
            disabled={disabled}
            onClick={() => add({ name: "", values: [] })}
            size="sm"
            variant={rows.length === 0 ? "secondary" : "ghost"}
          >
            {rows.length === 0 ? "Something else" : "Add another option"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export type PriceMode = "same" | "each";

/** One price, or a price for each choice. */
export function PriceModeControl({
  value,
  onChange,
  disabled,
}: {
  readonly value: PriceMode;
  readonly onChange: (mode: PriceMode) => void;
  readonly disabled?: boolean;
}) {
  return (
    <Segmented
      aria-label="How options are priced"
      disabled={disabled}
      onValueChange={(mode) => onChange(mode === "each" ? "each" : "same")}
      options={[
        { value: "same", label: "One price" },
        { value: "each", label: "A price for each" },
      ]}
      value={value}
    />
  );
}

/** A price beside each choice. `showMissing` marks the empty ones. */
export function OptionPriceList({
  combinations,
  prices,
  onChange,
  currency,
  disabled,
  showMissing,
}: {
  readonly combinations: readonly Combination[];
  readonly prices: OptionPrices;
  readonly onChange: (prices: OptionPrices) => void;
  readonly currency: string;
  readonly disabled?: boolean;
  readonly showMissing: boolean;
}) {
  const labelId = useId();
  const first = combinations.find(
    (entry) => (prices[entry.key] ?? null) !== null,
  );
  const empty = combinations.filter(
    (entry) => (prices[entry.key] ?? null) === null,
  );
  const amount = first ? prices[first.key]! : null;
  return (
    <div className="of-prices">
      <ul
        aria-label="Price for each choice"
        className="of-prices__list"
        data-long={combinations.length > LONG_LIST || undefined}
      >
        {combinations.map((entry, index) => {
          const missing = showMissing && (prices[entry.key] ?? null) === null;
          return (
            <li className="of-prices__row" key={entry.key}>
              <span className="of-prices__name" id={`${labelId}-${index}`}>
                {entry.label}
              </span>
              <span className="of-prices__amount">
                <MoneyInput
                  aria-describedby={
                    missing ? `${labelId}-${index}-error` : undefined
                  }
                  aria-invalid={missing || undefined}
                  aria-labelledby={`${labelId}-${index}`}
                  currency={currency}
                  disabled={disabled}
                  onValueChange={(minor) =>
                    onChange({ ...prices, [entry.key]: minor })
                  }
                  value={prices[entry.key] ?? null}
                />
                {missing ? (
                  <span
                    className="of-prices__error"
                    id={`${labelId}-${index}-error`}
                  >
                    {`Set a price for ${entry.label}.`}
                  </span>
                ) : null}
              </span>
            </li>
          );
        })}
      </ul>
      {amount !== null && empty.length > 0 && !disabled ? (
        <Button
          onClick={() =>
            onChange({
              ...prices,
              ...Object.fromEntries(empty.map((entry) => [entry.key, amount])),
            })
          }
          size="sm"
          variant="ghost"
        >
          {`Use ${formatMoney(amount, currency)} for the other ${empty.length}`}
        </Button>
      ) : null}
    </div>
  );
}
