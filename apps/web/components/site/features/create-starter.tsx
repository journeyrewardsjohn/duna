import { ORGANIZATION_PLANS } from "@duna/core";
import {
  buttonClassName,
  Icon,
  type IconName,
  SectionHeadline,
} from "@duna/ui/tideline";
import {
  dollars,
  percent,
  PROCESSING_FEE_LABEL,
} from "@/components/site/pricing/pricing-data";

const free = ORGANIZATION_PLANS.coach;

const KINDS: ReadonlyArray<{
  readonly value: "tournament" | "league";
  readonly icon: IconName;
  readonly name: string;
  readonly body: string;
}> = [
  {
    value: "tournament",
    icon: "trophy",
    name: "Tournament",
    body: "Divisions, pools, brackets and tickets",
  },
  {
    value: "league",
    icon: "league",
    name: "League",
    body: "Recurring play, teams and standings",
  },
];

/**
 * The event starter (`/create`): a plain form the browser sends to Duna HQ's
 * guided event setup (`/events/create`) with the first details in the
 * address, so it works without script. Prices come from the plan table.
 */
export function CreateStarter({ hqUrl }: { readonly hqUrl: string }) {
  return (
    <section aria-labelledby="create-title" className="site-wrap ft-create">
      <div className="ft-create__copy">
        <SectionHeadline className="td-rise" id="create-title" level={1}>
          Put your event on Duna.
        </SectionHeadline>
        <p className="site-lead td-rise">
          Start here without learning a new system. Your first details carry
          into the full guided setup in Duna HQ.
        </p>
        <ul className="ft-create__terms td-rise">
          <li>
            <span>Monthly software, {free.name} plan</span>
            <b className="td-num">{dollars(free.monthlyPriceMinor)}</b>
          </li>
          <li>
            <span>Organization transaction fee</span>
            <span className="site-fee">
              <b className="td-num">{percent(free.defaultCommissionBps)}</b>{" "}
              <small>{PROCESSING_FEE_LABEL}</small>
            </span>
          </li>
        </ul>
        <p className="site-meta td-rise">
          Players see their full total, with any service fee, before they pay.
        </p>
        <ul aria-label="Included" className="ft-create__includes td-rise">
          <li>
            <Icon name="check" size="inline" /> Public event page
          </li>
          <li>
            <Icon name="check" size="inline" /> Entries, teams and tickets
          </li>
          <li>
            <Icon name="check" size="inline" /> Pools, brackets and live play
          </li>
        </ul>
      </div>

      <form
        action={`${hqUrl}/events/create`}
        aria-labelledby="draft-title"
        className="ft-form td-rise"
        method="get"
      >
        <h2 className="site-h3" id="draft-title">
          Just enough to begin.
        </h2>
        <input name="source" type="hidden" value="public-create" />
        <fieldset className="ft-kinds">
          <legend>What are you running?</legend>
          {KINDS.map((kind, index) => (
            <label className="ft-kind" key={kind.value}>
              <input
                defaultChecked={index === 0}
                name="type"
                type="radio"
                value={kind.value}
              />
              <Icon name={kind.icon} size="nav" />
              <span>
                <b>{kind.name}</b>
                <small>{kind.body}</small>
              </span>
            </label>
          ))}
        </fieldset>
        <div className="ft-fields">
          <div className="td-field ft-fields__wide">
            <label className="td-field__label" htmlFor="create-name">
              Name
            </label>
            <input
              className="td-input"
              id="create-name"
              maxLength={140}
              minLength={3}
              name="title"
              placeholder="Sunset Open"
              required
            />
          </div>
          <div className="td-field ft-fields__wide">
            <label className="td-field__label" htmlFor="create-summary">
              One-line summary
            </label>
            <input
              className="td-input"
              id="create-summary"
              maxLength={180}
              minLength={3}
              name="summary"
              placeholder="What makes this worth joining?"
              required
            />
          </div>
          <div className="td-field">
            <label className="td-field__label" htmlFor="create-starts">
              Starts
              <span className="td-field__optional">Optional</span>
            </label>
            <input
              className="td-input"
              id="create-starts"
              name="starts"
              type="datetime-local"
            />
          </div>
          <div className="td-field">
            <label className="td-field__label" htmlFor="create-venue">
              Venue or city
              <span className="td-field__optional">Optional</span>
            </label>
            <input
              className="td-input"
              id="create-venue"
              name="venue"
              placeholder="Manhattan Beach Pier"
            />
          </div>
        </div>
        <button
          className={buttonClassName({ variant: "primary", size: "lg" })}
          type="submit"
        >
          <span className="td-btn__label">Continue the guided setup</span>
          <span className="td-btn__icon">
            <Icon name="chevron-right" size="inline" />
          </span>
        </button>
        <p className="ft-form__fine">
          Your event stays private until you publish it. Paid events need
          payment setup in Duna HQ.
        </p>
      </form>
    </section>
  );
}
