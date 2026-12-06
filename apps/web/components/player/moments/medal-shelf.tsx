import type { MomentsShelfOutput } from "@duna/api";
import { PlaceMedal } from "@duna/ui/tideline";

const METALS = ["gold", "silver", "bronze"] as const;
const PLACE = { gold: 1, silver: 2, bronze: 3 } as const;

/** "2 gold, 1 bronze": only the metals the person holds. */
export function shelfCountWords(counts: MomentsShelfOutput["counts"]): string {
  return METALS.filter((metal) => counts[metal] > 0)
    .map((metal) => `${counts[metal]} ${metal}`)
    .join(", ");
}

/**
 * The medal shelf on the profile (`player.moments.shelf`): a count per
 * metal, then every medal, most recent first, as the server lists them.
 * Medals come from final, confirmed results only. Nothing is drawn when the
 * profile is hidden from the viewer or there is no medal yet.
 */
export function MedalShelf({
  shelf,
  timeZone,
}: {
  readonly shelf: MomentsShelfOutput;
  readonly timeZone: string;
}) {
  if (!shelf.visible || shelf.medals.length === 0) return null;
  const day = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone,
  });
  return (
    <section aria-labelledby="pp-medals" className="pp-section pp-shelf">
      <div className="pp-section__head">
        <h2 className="pp-h2" id="pp-medals">
          Medals
        </h2>
        <ul
          aria-label={shelfCountWords(shelf.counts)}
          className="pp-shelf__counts"
        >
          {METALS.filter((metal) => shelf.counts[metal] > 0).map((metal) => (
            <li aria-hidden key={metal}>
              <PlaceMedal final place={PLACE[metal]} size="sm" />
              <span className="td-num">{shelf.counts[metal]}</span>
            </li>
          ))}
        </ul>
      </div>
      <ul className="pp-shelf__list">
        {shelf.medals.map((medal) => (
          <li className="pp-shelf__medal" key={medal.key}>
            <PlaceMedal
              final
              place={medal.place}
              ribbon={medal.organization?.colour}
              size="lg"
            />
            <span className="pp-shelf__words">
              <strong>{medal.event}</strong>
              <span>
                {[medal.label, medal.division].filter(Boolean).join(" · ")}
              </span>
              <span className="pp-shelf__when">
                {[
                  medal.organization?.name,
                  day.format(new Date(medal.occurredAt)),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
