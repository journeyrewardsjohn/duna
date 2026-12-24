"use client";

import { Icon, Segmented, Surface } from "@duna/ui/tideline";
import { createContext, type ReactNode, useContext, useState } from "react";
import { LinkButton } from "../link-button";
import { clubSignupHref, siteLinks } from "../links";
import {
  clubPlanCards,
  dollars,
  type PlanCardModel,
  PROCESSING_FEE_LABEL,
  playerPlanCards,
  yearlySavingMinor,
} from "./pricing-data";

type Interval = "month" | "year";

const IntervalContext = createContext<
  readonly [Interval, (next: Interval) => void]
>(["month", () => undefined]);

/**
 * Holds the Monthly / Yearly choice for the pricing page, so the switch in
 * the hero changes which price leads in the club plans and the player rows.
 * The other price is always written underneath: nothing is hidden from a
 * visitor without script.
 */
export function PricingInterval({
  children,
}: {
  readonly children: ReactNode;
}) {
  const state = useState<Interval>("month");
  return (
    <IntervalContext.Provider value={state}>
      {children}
    </IntervalContext.Provider>
  );
}

/** The Monthly / Yearly switch. */
export function IntervalSwitch() {
  const [interval, setInterval] = useContext(IntervalContext);
  return (
    <Segmented
      aria-label="Billing period"
      onValueChange={(value) => setInterval(value as Interval)}
      options={[
        { value: "month", label: "Monthly" },
        { value: "year", label: "Yearly" },
      ]}
      value={interval}
    />
  );
}

function altLine(card: PlanCardModel, interval: Interval): string {
  if (card.monthlyMinor === 0 && card.annualMinor === 0) {
    return "No monthly fee";
  }
  const saving = yearlySavingMinor(card);
  return interval === "month"
    ? `or ${dollars(card.annualMinor)} a year${saving > 0 ? `, saving ${dollars(saving)}` : ""}`
    : `or ${dollars(card.monthlyMinor)} a month`;
}

function Price({
  card,
  interval,
}: {
  readonly card: PlanCardModel;
  readonly interval: Interval;
}) {
  return (
    <>
      <span className="td-num" data-testid={`price-${card.id}`}>
        {dollars(interval === "month" ? card.monthlyMinor : card.annualMinor)}
      </span>{" "}
      <small>{interval === "month" ? "a month" : "a year"}</small>
    </>
  );
}

function ClubPlan({
  card,
  interval,
}: {
  readonly card: PlanCardModel;
  readonly interval: Interval;
}) {
  const free = card.monthlyMinor === 0;
  const content = (
    <>
      <div className="site-pplan__head">
        <h2 className="site-h3" id={`plan-${card.id}`}>
          {card.name}
        </h2>
        <p className="site-meta">{card.tagline}</p>
      </div>
      <p className="site-pplan__amount">
        <Price card={card} interval={interval} />
      </p>
      <p className="site-meta">{altLine(card, interval)}</p>
      <p className="site-fee" data-testid={`fee-${card.id}`}>
        <b className="td-num">{card.feeRate}</b>{" "}
        <small>{PROCESSING_FEE_LABEL}</small>
      </p>
      <LinkButton
        className={free ? "site-wide-only" : undefined}
        href={clubSignupHref(card.id, interval, "pricing")}
        variant={free ? "primary" : "secondary"}
      >
        {card.cta.label}
      </LinkButton>
      <ul className="site-pplan__list">
        {card.inclusions.map((item) => (
          <li key={item}>
            <Icon name="check" size="control" />
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </>
  );
  const props = {
    "aria-labelledby": `plan-${card.id}`,
    className: "site-pplan",
    "data-plan": card.id,
  };
  // Free sits on First light and holds the page's one dark button; the paid
  // plans are quiet grey with outline buttons.
  return free ? (
    <Surface as="article" variant="first-light" {...props}>
      {content}
    </Surface>
  ) : (
    <article {...props}>{content}</article>
  );
}

/** The three club and coach plans, side by side, from the plan table. */
export function ClubPlans() {
  const [interval] = useContext(IntervalContext);
  return (
    <div aria-live="polite" className="site-pplans" id="plans-clubs">
      {clubPlanCards((id) => clubSignupHref(id)).map((card) => (
        <ClubPlan card={card} interval={interval} key={card.id} />
      ))}
    </div>
  );
}

/** The player plans as plain rows: the name, what it changes, the price. */
export function PlayerPlans() {
  const [interval] = useContext(IntervalContext);
  const players = playerPlanCards(siteLinks.premium, siteLinks.signUp);
  return (
    <ul aria-live="polite" className="site-rows" id="plans-players">
      {players.map((card) => (
        <li className="site-row" data-plan={card.id} key={card.id}>
          <span className="site-row__text">
            <b className="site-h4">{card.name}</b>
            <span className="site-meta">
              {card.monthlyMinor > 0
                ? `${card.inclusions[1]}, ${altLine(card, interval)}`
                : card.inclusions[0]}
            </span>
          </span>
          <span className="site-row__price">
            {card.monthlyMinor === 0 ? (
              <span className="td-num" data-testid={`price-${card.id}`}>
                {dollars(0)}
              </span>
            ) : (
              <Price card={card} interval={interval} />
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}
