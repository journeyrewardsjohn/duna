import type { MarketingCampaignDelivery } from "@duna/api";
import { Chip } from "@duna/ui/tideline";
import { channelWords, deliveryWords, reasonWords } from "./marketing-model";

function timeOf(value: string) {
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

/**
 * Each person after a send: the one channel it went on and what happened,
 * or "Not sent" with the reason. Only what Concierge recorded; no invented
 * opens or clicks.
 */
export function CampaignDeliveries({
  deliveries,
}: {
  readonly deliveries: readonly MarketingCampaignDelivery[];
}) {
  return (
    <ul aria-label="Delivery to each person" className="mk-rows">
      {deliveries.map((delivery) => {
        const state = deliveryWords[delivery.status];
        return (
          <li
            className="mk-row mk-row--delivery"
            key={`${delivery.personId}:${delivery.guardianOf ?? ""}`}
          >
            <p className="mk-row__label">
              {delivery.displayName}
              {delivery.guardianOf ? (
                <span className="mk-quiet"> for {delivery.guardianOf}</span>
              ) : null}
            </p>
            <p className="mk-row__meta">
              {delivery.channel ? (
                <Chip kind="taxonomy">{channelWords[delivery.channel]}</Chip>
              ) : null}
              <Chip tone={state.tone}>{state.label}</Chip>
              {delivery.reason ? (
                <span>{reasonWords[delivery.reason]}</span>
              ) : null}
              {delivery.at ? <span>{timeOf(delivery.at)}</span> : null}
            </p>
          </li>
        );
      })}
    </ul>
  );
}
