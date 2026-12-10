"use client";

import type { PromoCodeWorkspace } from "@duna/api";
import { report } from "@duna/observability";
import {
  Button,
  Choice,
  ChoiceGroup,
  Field,
  Input,
  Notice,
  Segmented,
  useConfirm,
  useLeaveGuard,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import {
  type PromoSaved,
  savePromoCodeAction,
} from "@/app/(next)/(hq)/marketing/actions";
import {
  emptyPromoDraft,
  type PromoDraft,
  type PromoProblems,
  promoProblems,
  promoSummary,
} from "./marketing-model";
import { unwrap } from "./marketing-result";

function savedWords(saved: PromoSaved, revising?: string): string {
  if (revising && saved.previousRetired === false)
    return `${saved.code} is saved but not on yet: ${revising} stays on until checkout picks the new version up. Try again from the list.`;
  if (saved.checkout === "synced")
    return revising
      ? `${saved.code} is on and works at checkout. ${revising} is turned off.`
      : `${saved.code} is on and works at checkout.`;
  if (saved.checkout === "not-applicable")
    return `${saved.code} is saved and on. Online checkout isn't set up for the club yet, so it can't be used there until it is.`;
  return `${saved.code} is saved, but checkout hasn't picked it up yet. It shows "Checkout needs attention" in the list until it does.`;
}

/**
 * Create a promo code, or a new version of one (H-MARKETING): the offer,
 * what it applies to, when and how often, and who can use it, with a plain
 * summary of what the code does and to what. Turning it on is confirmed
 * first; a new version replaces the old code, which keeps its history.
 */
export function PromoEditor({
  workspace,
  revise,
}: {
  readonly workspace: PromoCodeWorkspace;
  /** The code this is a new version of, with its rules as the start. */
  readonly revise?: {
    readonly id: string;
    readonly code: string;
    readonly draft: PromoDraft;
  };
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const currency = workspace.organization.currency;
  const start = revise?.draft ?? emptyPromoDraft;
  const [draft, setDraft] = useState<PromoDraft>(start);
  const [problems, setProblems] = useState<PromoProblems>({});
  const [saved, setSaved] = useState(false);
  const [offeringQuery, setOfferingQuery] = useState("");
  const [memberQuery, setMemberQuery] = useState("");
  useLeaveGuard(!saved && JSON.stringify(draft) !== JSON.stringify(start));
  const update = (patch: Partial<PromoDraft>) =>
    setDraft((before) => ({ ...before, ...patch }));

  const offeringTitles = useMemo(
    () => new Map(workspace.catalog.map((item) => [item.id, item.title])),
    [workspace.catalog],
  );
  const memberNames = useMemo(
    () =>
      new Map(
        workspace.members.map((member) => [member.id, member.displayName]),
      ),
    [workspace.members],
  );
  const summary = promoSummary(draft, {
    currency,
    offeringTitles,
    memberNames,
  });
  const shownOfferings = workspace.catalog.filter((item) =>
    `${item.title} ${item.type}`
      .toLowerCase()
      .includes(offeringQuery.toLowerCase()),
  );
  const shownMembers = workspace.members.filter((member) =>
    member.displayName.toLowerCase().includes(memberQuery.toLowerCase()),
  );
  const toggle = (list: readonly string[], id: string, on: boolean) =>
    on ? [...new Set([...list, id])] : list.filter((x) => x !== id);

  const save = () => {
    const found = promoProblems(draft);
    setProblems(found);
    if (Object.keys(found).length) return;
    void confirm
      .run({
        tier: "confirm",
        title: revise
          ? `Replace ${revise.code} with ${draft.code}?`
          : `Turn on ${draft.code}?`,
        description: summary.join(" "),
        affected: revise
          ? `${revise.code} is turned off once ${draft.code} is ready. Orders that used ${revise.code} keep their discount.`
          : draft.window === "now"
            ? "People can use it at checkout as soon as it is created."
            : undefined,
        verb: revise ? `Replace with ${draft.code}` : `Create ${draft.code}`,
        cancelLabel: "Keep editing",
        agentConfirm: revise
          ? `Replaces the ${revise.code} promo code with ${draft.code}`
          : `Creates and turns on the ${draft.code} promo code`,
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await savePromoCodeAction({
              draft,
              currency,
              ...(revise ? { revisePromoCodeId: revise.id } : {}),
              idempotencyKey,
            }),
          ),
        success: (result) => savedWords(result, revise?.code),
        report,
      })
      .then((outcome) => {
        if (outcome.status === "done") {
          setSaved(true);
          router.push("/marketing/promo-codes");
        }
      });
  };

  const count = Object.keys(problems).length;
  return (
    <form
      aria-label={revise ? `New version of ${revise.code}` : "New promo code"}
      className="mk-form mk-editor"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <div className="mk-editor__main">
        {count ? (
          <Notice
            role="alert"
            title="Check the highlighted answers"
            tone="warning"
          >
            {count === 1
              ? "One answer needs attention."
              : `${count} answers need attention.`}
          </Notice>
        ) : null}

        <fieldset className="mk-fieldset">
          <legend>The offer</legend>
          <Field
            error={problems.name}
            hint="For your staff; people at checkout see the code."
            label="Name"
          >
            <Input
              maxLength={120}
              onValueChange={(value) => update({ name: String(value ?? "") })}
              placeholder="Spring members' offer"
              value={draft.name}
            />
          </Field>
          <Field
            error={problems.code}
            hint="What people type at checkout."
            label="Code"
          >
            <Input
              maxLength={48}
              onValueChange={(value) =>
                update({
                  code: String(value ?? "")
                    .toUpperCase()
                    .replace(/\s+/g, ""),
                })
              }
              placeholder="SPRING20"
              value={draft.code}
            />
          </Field>
          <Field label="Kind of discount">
            <Segmented
              onValueChange={(value) =>
                update({ discountType: value as "percent" | "amount" })
              }
              options={[
                { value: "percent", label: "Percentage" },
                { value: "amount", label: `Amount (${currency})` },
              ]}
              value={draft.discountType}
            />
          </Field>
          <Field
            error={problems.discountValue}
            label={
              draft.discountType === "percent"
                ? "Percent off"
                : `Amount off (${currency})`
            }
          >
            <Input
              inputMode="decimal"
              onValueChange={(value) =>
                update({ discountValue: String(value ?? "") })
              }
              placeholder={draft.discountType === "percent" ? "20" : "15.00"}
              value={draft.discountValue}
            />
          </Field>
          {draft.discountType === "percent" ? (
            <Field
              error={problems.maximumDiscount}
              hint="Leave empty for no limit."
              label={`Most it takes off one order (${currency})`}
              optional
            >
              <Input
                inputMode="decimal"
                onValueChange={(value) =>
                  update({ maximumDiscount: String(value ?? "") })
                }
                value={draft.maximumDiscount}
              />
            </Field>
          ) : null}
          <Field
            error={problems.minimumPurchase}
            hint="Leave empty for any order."
            label={`Smallest order it works on (${currency})`}
            optional
          >
            <Input
              inputMode="decimal"
              onValueChange={(value) =>
                update({ minimumPurchase: String(value ?? "") })
              }
              value={draft.minimumPurchase}
            />
          </Field>
        </fieldset>

        <fieldset className="mk-fieldset">
          <legend>What it applies to</legend>
          <Field error={problems.scope} label="Purchases">
            <Segmented
              block
              onValueChange={(value) =>
                update({ scope: value as PromoDraft["scope"] })
              }
              options={[
                { value: "everything", label: "Everything" },
                { value: "categories", label: "Kinds" },
                { value: "offerings", label: "Chosen offerings" },
              ]}
              value={draft.scope}
            />
          </Field>
          {draft.scope === "categories" ? (
            <ChoiceGroup aria-label="Kinds" layout="chips">
              <Choice
                checked={draft.plans}
                label="Memberships and plans"
                onCheckedChange={(checked) =>
                  update({ plans: checked === true })
                }
              />
              <Choice
                checked={draft.services}
                label="Services and lessons"
                onCheckedChange={(checked) =>
                  update({ services: checked === true })
                }
              />
              <Choice
                checked={draft.products}
                label="Products and events"
                onCheckedChange={(checked) =>
                  update({ products: checked === true })
                }
              />
            </ChoiceGroup>
          ) : null}
          {draft.scope === "offerings" ? (
            workspace.catalog.length === 0 ? (
              <p className="mk-quiet">
                The club has no offerings yet. Add them in Offerings, or apply
                the code to everything.
              </p>
            ) : (
              <>
                <Field label="Find an offering">
                  <Input
                    onValueChange={(value) =>
                      setOfferingQuery(String(value ?? ""))
                    }
                    type="search"
                    value={offeringQuery}
                  />
                </Field>
                <div className="mk-checks mk-checks--scroll">
                  {shownOfferings.map((item) => (
                    <Choice
                      variant="row"
                      checked={draft.catalogItemIds.includes(item.id)}
                      description={item.type.replaceAll("-", " ")}
                      key={item.id}
                      label={item.title}
                      onCheckedChange={(checked) =>
                        update({
                          catalogItemIds: toggle(
                            draft.catalogItemIds,
                            item.id,
                            checked === true,
                          ),
                        })
                      }
                    />
                  ))}
                </div>
              </>
            )
          ) : null}
        </fieldset>

        <fieldset className="mk-fieldset">
          <legend>When and how often</legend>
          <Field label="When it works">
            <Segmented
              onValueChange={(value) =>
                update({ window: value as "now" | "dates" })
              }
              options={[
                { value: "now", label: "From now on" },
                { value: "dates", label: "Between dates" },
              ]}
              value={draft.window}
            />
          </Field>
          {draft.window === "dates" ? (
            <div className="mk-pair">
              <Field error={problems.startsAt} label="Starts">
                <Input
                  onValueChange={(value) =>
                    update({ startsAt: String(value ?? "") })
                  }
                  type="datetime-local"
                  value={draft.startsAt}
                />
              </Field>
              <Field error={problems.endsAt} label="Ends">
                <Input
                  onValueChange={(value) =>
                    update({ endsAt: String(value ?? "") })
                  }
                  type="datetime-local"
                  value={draft.endsAt}
                />
              </Field>
            </div>
          ) : null}
          <div className="mk-pair">
            <Field
              error={problems.redemptionCap}
              hint="Leave empty for no limit."
              label="Uses in all"
              optional
            >
              <Input
                inputMode="numeric"
                onValueChange={(value) =>
                  update({ redemptionCap: String(value ?? "") })
                }
                value={draft.redemptionCap}
              />
            </Field>
            <Field
              error={problems.perPersonLimit}
              hint="Leave empty for no limit."
              label="Uses per person"
              optional
            >
              <Input
                inputMode="numeric"
                onValueChange={(value) =>
                  update({ perPersonLimit: String(value ?? "") })
                }
                value={draft.perPersonLimit}
              />
            </Field>
          </div>
        </fieldset>

        <fieldset className="mk-fieldset">
          <legend>Who can use it</legend>
          <Field error={problems.memberPersonIds} label="People">
            <Segmented
              onValueChange={(value) =>
                update({ who: value as "anyone" | "chosen" })
              }
              options={[
                { value: "anyone", label: "Anyone" },
                { value: "chosen", label: "Chosen people" },
              ]}
              value={draft.who}
            />
          </Field>
          {draft.who === "chosen" ? (
            <>
              <Field label="Find a person">
                <Input
                  onValueChange={(value) => setMemberQuery(String(value ?? ""))}
                  type="search"
                  value={memberQuery}
                />
              </Field>
              <div className="mk-checks mk-checks--scroll">
                {shownMembers.map((member) => (
                  <Choice
                    variant="row"
                    checked={draft.memberPersonIds.includes(member.id)}
                    key={member.id}
                    label={member.displayName}
                    onCheckedChange={(checked) =>
                      update({
                        memberPersonIds: toggle(
                          draft.memberPersonIds,
                          member.id,
                          checked === true,
                        ),
                      })
                    }
                  />
                ))}
                {workspace.members.length === 0 ? (
                  <p className="mk-quiet">
                    Nobody is connected to the club yet.
                  </p>
                ) : null}
              </div>
            </>
          ) : null}
        </fieldset>
      </div>

      <aside
        aria-label="What this code does"
        aria-live="polite"
        className="mk-editor__aside"
      >
        <p className="mk-eyebrow">What this code does</p>
        <p className="mk-code mk-code--large">{draft.code || "YOURCODE"}</p>
        {summary.map((line) => (
          <p className="mk-words" key={line}>
            {line}
          </p>
        ))}
        <Button type="submit" variant="primary">
          {revise ? "Review the new version" : "Review and turn on"}
        </Button>
        <Button href="/marketing/promo-codes" variant="ghost">
          Cancel
        </Button>
      </aside>
      {confirm.dialog}
    </form>
  );
}
