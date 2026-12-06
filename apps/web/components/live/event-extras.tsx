import { Icon } from "@duna/ui/icons";
import { Chip, PlaceMedal } from "@duna/ui/tideline";
import Link from "@/components/site/site-link";
import {
  membersOnlyWords,
  placeRange,
  placingRows,
  prizeMoney,
  projectedWords,
} from "./event-extras-model";
import type {
  LiveDivisionPrize,
  LiveEntryAccess,
  LiveEntryRule,
  LiveFinalResults,
} from "./live-types";

/** The "Members only" chip. A word, never a colour alone. */
export function MembersOnlyChip() {
  return (
    <Chip kind="status" tone="neutral">
      <Icon name="member-card" size="chip" />
      Members only
    </Chip>
  );
}

/**
 * Who may enter and where to join: the memberships by name and a link to
 * the club's page. Never a price: the server sends none here.
 */
export function MembersOnlyNote({
  rule,
  club,
  refusal,
}: {
  readonly rule: LiveEntryRule;
  readonly club: LiveEntryAccess["club"];
  /** The server's own words to this signed-in person, when it refused them. */
  readonly refusal?: string;
}) {
  return (
    <p className="live-members" data-members-only>
      <span>{refusal ?? membersOnlyWords(rule, club)}</span>{" "}
      <Link className="live-members__join" href={club.joinPath}>
        Join {club.name}
        <Icon name="chevron-right" size="inline" />
      </Link>
    </p>
  );
}

/**
 * A division's prize table: the pool, "Projected at N entries" exactly as
 * the server says it, and what each place takes. Numbers the club chose to
 * publish; nothing here is worked out.
 */
export function PrizeTable({
  prize,
  heading = true,
}: {
  readonly prize: LiveDivisionPrize;
  readonly heading?: boolean;
}) {
  const projected = projectedWords(prize);
  return (
    <div className="live-prize" data-prize={prize.divisionId}>
      {heading ? <h3 className="live-h3">{prize.name}</h3> : null}
      <p className="live-prize__pool">
        <span className="live-prize__label">Prize pool</span>
        <span className="live-prize__amount td-num">
          {prizeMoney(prize.poolMinor, prize.currency)}
        </span>
        {projected ? (
          <span className="live-prize__basis">{projected}</span>
        ) : null}
      </p>
      <table className="live-prize__table">
        <caption className="td-sr">{prize.name} prize money by place</caption>
        <thead>
          <tr>
            <th scope="col">Place</th>
            <th scope="col">Each team</th>
          </tr>
        </thead>
        <tbody>
          {prize.table.map((row) => (
            <tr key={`${row.from}-${row.to}`}>
              <th scope="row">{placeRange(row)}</th>
              <td className="td-num">
                {prizeMoney(row.amountMinor, prize.currency)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * A division's final placings as the last confirmation stored them: places
 * in order, shared places said in words, and the published prize beside a
 * place when there is one.
 */
export function PlacingsTable({
  division,
  prize,
  own = [],
}: {
  readonly division: LiveFinalResults["divisions"][number];
  readonly prize?: LiveDivisionPrize;
  /** The viewer's own teams, marked in the list. */
  readonly own?: readonly string[];
}) {
  const rows = placingRows(division, prize);
  const withPrize = rows.some((row) => row.prize);
  if (rows.length === 0) {
    return (
      <p className="live-lead">
        No final places were settled in this division.
      </p>
    );
  }
  return (
    <table className="live-placings" data-division={division.id}>
      <caption className="td-sr">{division.name} final results</caption>
      <thead>
        <tr>
          <th scope="col">Place</th>
          <th scope="col">Team</th>
          {withPrize ? <th scope="col">Prize</th> : null}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr
            data-champion={row.champion ? "" : undefined}
            data-own={own.includes(row.teamId) ? "" : undefined}
            key={row.teamId}
          >
            <td className="live-placings__place td-num">
              {/* These are final, confirmed places: 1st to 3rd wear a medal
                  beside the place in words, the rest a clean place chip. */}
              <span className="live-placings__rank">
                {row.rank <= 3 ? (
                  <>
                    <span aria-hidden>
                      <PlaceMedal final place={row.rank} size="sm" />
                    </span>
                    <span>{row.place}</span>
                  </>
                ) : (
                  <PlaceMedal final place={row.rank} size="sm" />
                )}{" "}
                {row.shared ? (
                  <span className="live-placings__shared">shared</span>
                ) : null}
              </span>
            </td>
            <th scope="row">
              <span className="live-placings__team">
                {row.team}
                {row.champion ? (
                  <span className="td-sr"> (champions)</span>
                ) : null}
                {own.includes(row.teamId) ? (
                  <span className="live-placings__own">Your team</span>
                ) : null}
              </span>
            </th>
            {withPrize ? <td className="td-num">{row.prize ?? ""}</td> : null}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
