"use client";

import { formatMoney } from "@duna/core";
import { hqHref } from "@duna/core/hq-routes";
import { report } from "@duna/observability";
import {
  Button,
  Field,
  FormStatus,
  Icon,
  Input,
  MoneyInput,
  RadioGroup,
  RadioOption,
  Rise,
  useFormBehaviour,
  useLeaveGuard,
  useOnline,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { createOfferingAction } from "@/app/(next)/(hq)/offerings/actions";
import { unwrap } from "../money/money-action-result";
import { NewOfferingPreview } from "./new-offering-preview";
import {
  OFFERING_KINDS,
  templateCover,
  mediaDisplayUrl,
  templateFor,
  templatesFor,
  type OfferingKindId,
} from "./offering-model";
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
  priceRange,
  unpriced,
  type OptionPrices,
  type OptionRow,
} from "./option-model";

/**
 * "New offering" (ia-hq.md: objects instead of wizards): what it is, a name,
 * the options players choose between and what each costs, on one page beside
 * the card players will see. It is saved as a private draft; every other
 * setting has a default and its own short section.
 */
export function NewOffering({
  initialKind,
  initialTemplate,
  currency,
  clubName,
}: {
  readonly initialKind?: OfferingKindId;
  readonly initialTemplate?: string;
  readonly currency: string;
  readonly clubName: string;
}) {
  const router = useRouter();
  const online = useOnline();
  const headings = {
    kind: useId(),
    name: useId(),
    options: useId(),
    price: useId(),
  };
  const [kind, setKind] = useState<OfferingKindId>(initialKind ?? "services");
  const type = OFFERING_KINDS.find((entry) => entry.id === kind)!.type;
  const [templateId, setTemplateId] = useState(
    initialTemplate && templateFor(initialTemplate)?.type === type
      ? initialTemplate
      : templatesFor(type)[0]!.id,
  );
  const template = templateFor(templateId) ?? templatesFor(type)[0]!;
  const [title, setTitle] = useState(template.title);
  const [titleEdited, setTitleEdited] = useState(false);
  const [summary, setSummary] = useState("");
  const [rows, setRows] = useState<OptionRow[]>([]);
  const [mode, setMode] = useState<PriceMode>("same");
  const [price, setPrice] = useState<number | null>(null);
  const [prices, setPrices] = useState<OptionPrices>({});
  const [tried, setTried] = useState(false);
  const [created, setCreated] = useState(false);

  const { combinations, problem } = combinationsOf(rows);
  const each = mode === "each" && combinations.length > 0;
  const missing = each ? unpriced(combinations, prices) : [];
  const amounts = each
    ? combinations.map((entry) => prices[entry.key])
    : [price];
  const edited =
    titleEdited || summary !== "" || price !== null || rows.length > 0;
  useLeaveGuard(edited && !created);

  const pick = (id: string) => {
    setTemplateId(id);
    const next = templateFor(id);
    if (next && !titleEdited) setTitle(next.title);
  };

  const form = useFormBehaviour({
    validate: () => {
      setTried(true);
      return {
        ...(title.trim().length < 2
          ? { title: "Give it a name players recognise." }
          : {}),
        ...(problem ? { options: problem } : {}),
        ...(!each && price === null
          ? { price: "Set a price. You can change it later." }
          : {}),
        ...(missing.length > 0
          ? {
              prices: `Set a price for ${missing
                .slice(0, 3)
                .map((entry) => entry.label)
                .join(
                  ", ",
                )}${missing.length > 3 ? ` and ${missing.length - 3} more` : ""}.`,
            }
          : {}),
      };
    },
    submit: async (_values, { idempotencyKey }) => {
      const saved = unwrap(
        await createOfferingAction({
          templateId: template.id,
          title: title.trim(),
          ...(summary.trim() ? { shortSummary: summary.trim() } : {}),
          ...(each
            ? priceInput(combinations, prices)
            : { priceMinor: price ?? 0 }),
          options: filledRows(rows),
          idempotencyKey,
        }),
      );
      setCreated(true);
      router.push(`${hqHref("offering", { itemId: saved.id })}?created=1`);
      return saved;
    },
    report: (error) =>
      void report(error, { event: "hq.offerings.create_failed" }),
  });
  const cover = templateCover(template);

  return (
    <form {...form.formProps} className="of-split of-new">
      <div className="of-split__main">
        <FormStatus form={form} />
        <section aria-labelledby={headings.kind} className="hqs-section">
          <div className="hqs-section__head">
            <h2 className="hqs-section__title" id={headings.kind}>
              What are you offering?
            </h2>
          </div>
          <div className="hqs-section__body of-form">
            <RadioGroup
              aria-labelledby={headings.kind}
              className="of-kinds"
              onValueChange={(value) => {
                const next = OFFERING_KINDS.find(
                  (entry) => entry.id === value,
                )!;
                setKind(next.id);
                pick(templatesFor(next.type)[0]!.id);
              }}
              value={kind}
            >
              {OFFERING_KINDS.map((entry) => (
                <RadioOption
                  className="of-kind"
                  description={entry.description}
                  key={entry.id}
                  label={
                    <span className="of-kind__label">
                      <span aria-hidden="true" className="of-kind__icon">
                        <Icon name={entry.icon} />
                      </span>
                      {entry.label}
                    </span>
                  }
                  value={entry.id}
                />
              ))}
            </RadioGroup>
            <RadioGroup
              aria-label="Start from"
              className="of-starts"
              key={kind}
              onValueChange={(value) => pick(String(value))}
              value={template.id}
            >
              {templatesFor(type).map((entry) => (
                <RadioOption
                  className="of-start"
                  key={entry.id}
                  label={entry.label}
                  value={entry.id}
                />
              ))}
            </RadioGroup>
            <p aria-live="polite" className="pt-quiet">
              {template.summary}
            </p>
          </div>
        </section>
        <section aria-labelledby={headings.name} className="hqs-section">
          <div className="hqs-section__head">
            <h2 className="hqs-section__title" id={headings.name}>
              Name it
            </h2>
          </div>
          <div className="hqs-section__body of-new__fields">
            <Field error={form.errors.title} label="Name">
              <Input
                maxLength={140}
                name="title"
                onValueChange={(value) => {
                  setTitle(String(value ?? ""));
                  setTitleEdited(true);
                }}
                required
                value={title}
              />
            </Field>
            <Field
              hint="Shown under the name wherever players find it."
              label="One-line summary"
              optional
            >
              <Input
                maxLength={240}
                onValueChange={(value) => setSummary(String(value ?? ""))}
                value={summary}
              />
            </Field>
          </div>
        </section>
        <section aria-labelledby={headings.options} className="hqs-section">
          <div className="hqs-section__head">
            <h2 className="hqs-section__title" id={headings.options}>
              Do players choose an option?
            </h2>
          </div>
          <div className="hqs-section__body of-form">
            {rows.length === 0 ? (
              <p className="pt-quiet">
                Skip this if everyone buys the same thing.
              </p>
            ) : null}
            <OptionRows onChange={setRows} rows={rows} />
            {tried && problem ? (
              <p className="of-issue" role="alert">
                {problem}
              </p>
            ) : null}
          </div>
        </section>
        <section aria-labelledby={headings.price} className="hqs-section">
          <div className="hqs-section__head">
            <h2 className="hqs-section__title" id={headings.price}>
              What does it cost?
            </h2>
          </div>
          <div className="hqs-section__body of-form">
            {combinations.length > 0 ? (
              <PriceModeControl
                onChange={(next) => {
                  // The price already typed carries over to every option.
                  if (next === "each" && price !== null) {
                    setPrices((current) => ({
                      ...Object.fromEntries(
                        combinations.map((entry) => [entry.key, price]),
                      ),
                      ...current,
                    }));
                  }
                  setMode(next);
                }}
                value={mode}
              />
            ) : null}
            {each ? (
              <Rise from="bottom" key="each">
                <OptionPriceList
                  combinations={combinations}
                  currency={currency}
                  onChange={setPrices}
                  prices={prices}
                  showMissing={tried}
                />
                <p className="pt-quiet">
                  Players see Duna's service fee added at checkout.
                </p>
              </Rise>
            ) : (
              <div className="of-new__fields">
                <Field
                  error={form.errors.price}
                  hint="Players see Duna's service fee added at checkout."
                  label={template.priceLabel}
                >
                  <MoneyInput
                    currency={currency}
                    name="price"
                    onValueChange={setPrice}
                    required
                    value={price}
                  />
                </Field>
              </div>
            )}
          </div>
        </section>
        <div className="of-footer">
          <p className="pt-quiet of-new__note">
            {online
              ? "Saved as a private draft. You can change everything before you publish."
              : "You're offline. Create it when you're back online."}
          </p>
          <div className="pt-actions">
            <Button href={hqHref("offerings")} variant="ghost">
              Cancel
            </Button>
            <Button
              disabled={!online}
              loading={form.showPending}
              type="submit"
              variant="primary"
            >
              Create draft
            </Button>
          </div>
        </div>
      </div>
      <div className="of-split__side">
        <NewOfferingPreview
          clubName={clubName}
          combinations={combinations}
          key={`${template.id}:${filledRows(rows).length}`}
          options={problem ? [] : filledRows(rows)}
          price={(key) =>
            priceRange(
              key === undefined ? amounts : [each ? prices[key] : price],
              (minor) => formatMoney(minor, currency),
            )
          }
          recurring={template.recurring}
          summary={summary.trim() || undefined}
          title={title.trim() || template.title}
          {...(cover
            ? { coverUrl: mediaDisplayUrl(cover.url), coverAlt: cover.alt }
            : {})}
        />
      </div>
    </form>
  );
}
