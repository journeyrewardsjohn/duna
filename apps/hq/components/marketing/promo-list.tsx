"use client";

import { report } from "@duna/observability";
import {
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  EmptyFirstUse,
  Field,
  Input,
  Notice,
  rallyStyle,
  riseClassName,
  useAction,
  useConfirm,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  deactivatePromoCodeAction,
  duplicatePromoCodeAction,
  type PromoSaved,
} from "@/app/(next)/(hq)/marketing/actions";
import {
  checkoutSyncWords,
  discountWords,
  type PromoRecord,
  promoState,
  promoStateWords,
  usageWords,
} from "./marketing-model";
import { failureMessage, unwrap } from "./marketing-result";

function money(minor: number, currency: string) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
  }).format(minor / 100);
}

function dateOf(value: string) {
  return new Intl.DateTimeFormat("en-US", { dateStyle: "medium" }).format(
    new Date(value),
  );
}

function lifecycleWords(lifecycle: string) {
  if (lifecycle === "inactive") return promoStateWords.off.label;
  if (lifecycle === "expired") return promoStateWords.ended.label;
  if (lifecycle === "scheduled") return promoStateWords.scheduled.label;
  return promoStateWords.active.label;
}

function windowWords(promo: PromoRecord) {
  if (!promo.startsAt && !promo.endsAt) return "No end date";
  if (promo.startsAt && promo.endsAt)
    return `${dateOf(promo.startsAt)} to ${dateOf(promo.endsAt)}`;
  return promo.endsAt
    ? `Until ${dateOf(promo.endsAt)}`
    : `From ${dateOf(promo.startsAt!)}`;
}

function appliesWords(promo: PromoRecord) {
  if (
    promo.appliesToAllPlans &&
    promo.appliesToAllServices &&
    promo.appliesToAllProducts
  )
    return "Everything you sell";
  if (promo.catalogItems.length)
    return promo.catalogItems.length === 1
      ? promo.catalogItems[0]!.title
      : `${promo.catalogItems.length} offerings`;
  return [
    promo.appliesToAllPlans ? "Memberships and plans" : "",
    promo.appliesToAllServices ? "Services and lessons" : "",
    promo.appliesToAllProducts ? "Products and events" : "",
  ]
    .filter(Boolean)
    .join(", ");
}

/**
 * The club's promo codes (H-MARKETING): each with its state (active,
 * scheduled, ended, all used, turned off), how many times it was used out
 * of its limit, and the sales and discounts it brought. Only people who may
 * see club money reach this list. A code is never edited in place: a new
 * version replaces it, and the old one keeps its history.
 */
export function PromoList({
  codes,
  canChange,
}: {
  readonly codes: readonly PromoRecord[];
  readonly canChange: boolean;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const [copying, setCopying] = useState<PromoRecord>();
  const [copyCode, setCopyCode] = useState("");
  const copy = useAction<[PromoRecord, string], PromoSaved>(
    async ({ idempotencyKey }, source, code) =>
      unwrap(
        await duplicatePromoCodeAction({
          promoCodeId: source.id,
          code,
          idempotencyKey,
        }),
      ),
    {
      report,
      messages: { success: (saved) => `${saved.code} created and turned on` },
      onSuccess: () => {
        setCopying(undefined);
        router.refresh();
      },
    },
  );

  if (codes.length === 0)
    return (
      <EmptyFirstUse
        action={
          canChange ? (
            <Button href="/marketing/promo-codes/create" variant="primary">
              New promo code
            </Button>
          ) : undefined
        }
        description={
          canChange
            ? "A code people type at checkout for money off: on everything, on chosen offerings, for a few days, or for chosen people."
            : "Nobody at the club has made a promo code yet."
        }
        icon="pass"
        title="No promo codes yet"
      />
    );

  const live = codes.filter((promo) => {
    const newer = promo.lineage.some(
      (version) => version.supersedesPromoCodeId === promo.id,
    );
    return !newer;
  });

  const turnOff = (promo: PromoRecord) =>
    void confirm
      .run({
        tier: "confirm",
        destructive: true,
        title: `Turn off ${promo.code}?`,
        description:
          "Nobody can use it from now on. Orders that already used it keep their discount, and its history stays here.",
        verb: `Turn off ${promo.code}`,
        cancelLabel: "Keep it on",
        agentConfirm: `Turns off the ${promo.code} promo code`,
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await deactivatePromoCodeAction({
              promoCodeId: promo.id,
              idempotencyKey,
            }),
          ),
        success: `${promo.code} turned off`,
        report,
      })
      .then((outcome) => {
        if (outcome.status === "done") router.refresh();
      });

  return (
    <>
      <ul aria-label="Promo codes" className="mk-rows">
        {live.map((promo, index) => {
          const state = promoState(promo);
          const words = promoStateWords[state];
          return (
            <li
              className={`mk-row mk-row--promo ${riseClassName()}`}
              key={promo.id}
              style={rallyStyle(index)}
            >
              <div className="mk-row__text">
                <p className="mk-row__label">
                  <span className="mk-code">{promo.code}</span>
                  <Chip tone={words.tone}>{words.label}</Chip>
                </p>
                <p className="mk-row__description">
                  {promo.name} ·{" "}
                  {discountWords(
                    promo.discountType as "percent" | "amount",
                    promo.discountValue,
                    promo.currency,
                  )}{" "}
                  {appliesWords(promo).toLowerCase()}
                </p>
                <p className="mk-row__meta">
                  <span className="td-num">{usageWords(promo)}</span>
                  <span>{windowWords(promo)}</span>
                  {promo.members.length ? (
                    <span>
                      {promo.members.length === 1
                        ? `Only ${promo.members[0]!.displayName}`
                        : `${promo.members.length} chosen people`}
                    </span>
                  ) : null}
                  <span>{checkoutSyncWords[promo.stripeSyncStatus] ?? ""}</span>
                </p>
                <dl className="mk-figures">
                  <div>
                    <dt>Sales with it</dt>
                    <dd className="td-num">
                      {money(promo.metrics.grossSalesMinor, promo.currency)}
                    </dd>
                  </div>
                  <div>
                    <dt>Discounts given</dt>
                    <dd className="td-num">
                      {money(promo.metrics.discountsMinor, promo.currency)}
                    </dd>
                  </div>
                </dl>
                {promo.lineage.length > 1 ? (
                  <details className="mk-history">
                    <summary>
                      Earlier versions ({promo.lineage.length - 1})
                    </summary>
                    <ol>
                      {promo.lineage
                        .filter((version) => version.id !== promo.id)
                        .map((version) => (
                          <li key={version.id}>
                            <span className="mk-code">{version.code}</span>{" "}
                            <span className="mk-quiet">
                              Version {version.revision} ·{" "}
                              {lifecycleWords(version.lifecycle)} ·{" "}
                              {dateOf(version.createdAt)}
                            </span>
                          </li>
                        ))}
                    </ol>
                  </details>
                ) : null}
              </div>
              {canChange ? (
                <div className="mk-row__buttons">
                  <Button
                    href={`/marketing/promo-codes/create?revise=${promo.id}`}
                    size="sm"
                    variant="secondary"
                  >
                    New version
                  </Button>
                  <Button
                    onClick={() => {
                      setCopyCode(`${promo.code.slice(0, 43)}-COPY`);
                      setCopying(promo);
                      copy.reset();
                    }}
                    size="sm"
                    variant="ghost"
                  >
                    Duplicate
                  </Button>
                  {promo.active ? (
                    <Button
                      onClick={() => turnOff(promo)}
                      size="sm"
                      variant="ghost"
                    >
                      Turn off
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      <Dialog
        onOpenChange={(open) => {
          if (!open) setCopying(undefined);
        }}
        open={Boolean(copying)}
      >
        {copying ? (
          <DialogContent
            description={`Same discount, rules and limits as ${copying.code}, under a new code. It is turned on as soon as it is created.`}
            title={`Duplicate ${copying.code}`}
          >
            <form
              className="mk-form"
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                void copy.run(copying, copyCode);
              }}
            >
              <Field
                hint="3 to 48 capital letters, numbers or dashes."
                label="New code"
              >
                <Input
                  maxLength={48}
                  onValueChange={(value) =>
                    setCopyCode(
                      String(value ?? "")
                        .toUpperCase()
                        .replace(/\s+/g, ""),
                    )
                  }
                  value={copyCode}
                />
              </Field>
              {copy.status === "error" ? (
                <Notice role="alert" tone="danger">
                  {failureMessage(copy.error, "The copy wasn't created.")}
                  {copy.reference ? ` Reference: ${copy.reference}.` : ""}
                </Notice>
              ) : null}
              <DialogActions>
                <DialogClose>Cancel</DialogClose>
                <Button
                  loading={copy.showPending}
                  type="submit"
                  variant="primary"
                >
                  Create {copyCode || "the copy"}
                </Button>
              </DialogActions>
            </form>
          </DialogContent>
        ) : null}
      </Dialog>
      {confirm.dialog}
    </>
  );
}
