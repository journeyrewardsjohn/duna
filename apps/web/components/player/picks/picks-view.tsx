/**
 * My picks on the web (`/app/wallet/predictions`): the balance of free-play
 * credits, the picks made with them (open, waiting, settled), matchups still
 * open to pick and every movement of the balance. Read-only, as the page
 * always was: a pick is made on its matchup's own page.
 *
 * Credits are for fun. Nothing here is a price, a value or a return in
 * money: no odds, no "current value", no profit and loss.
 */
import { Icon } from "@duna/ui/icons";
import {
  Button,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  Glass,
  Surface,
  type TidelineTone,
} from "@duna/ui/tideline";
import type { ReactNode } from "react";
import { OfflineNotice } from "@/components/player/states";
import {
  creditsText,
  CREDITS_SENTENCE,
  crowdSplit,
  ledgerKindText,
  myPicksView,
  pickHref,
  type PickRow,
  type WalletPick,
} from "./pick-model";

export interface PicksWallet {
  readonly availableCredits: number;
  readonly nextMonthlyGrantCredits: number;
  readonly positions: readonly WalletPick[];
  readonly openOrders: readonly {
    readonly id: string;
    readonly intent: "buy" | "sell";
    readonly title: string;
    readonly selectedLabel: string;
    readonly reservedCredits: number;
    readonly marketPath: string;
  }[];
  readonly activity: readonly {
    readonly id: string;
    readonly deltaCredits: number;
    readonly kind: string;
    readonly note: string;
    readonly marketPath?: string | undefined;
    readonly occurredAt: string;
  }[];
  readonly integrity: {
    readonly entryCount: number;
    readonly verified: boolean;
  };
}

export interface OpenMatchup {
  readonly id: string;
  readonly title: string;
  readonly competition: string;
  readonly reason: string;
  readonly scheduledAt?: string | undefined;
  readonly marketPath: string;
  readonly yesPriceBps: number;
  readonly participantCount: number;
}

export type Loaded<T> =
  | { readonly state: "ok"; readonly data: T }
  | { readonly state: "error"; readonly reference: string };

const CHIP_TONE: Readonly<
  Record<PickRow["chip"]["tone"], TidelineTone | "neutral">
> = { ok: "positive", warn: "warning", neutral: "neutral" };

function Section({
  id,
  title,
  note,
  children,
}: {
  readonly id: string;
  readonly title: string;
  readonly note?: string;
  readonly children: ReactNode;
}) {
  return (
    <section aria-labelledby={`${id}-title`} className="pk-section" id={id}>
      <div className="pk-stack">
        <h2 className="pk-h2" id={`${id}-title`}>
          {title}
        </h2>
        {note ? <p className="td-meta pk-quiet">{note}</p> : null}
      </div>
      {children}
    </section>
  );
}

/** One row: a link to the matchup when there is one, plain otherwise. */
function Row({
  href,
  title,
  line,
  chip,
  trailing,
}: {
  readonly href: string | undefined;
  readonly title: string;
  readonly line: string;
  readonly chip?: PickRow["chip"];
  readonly trailing?: ReactNode;
}) {
  const body = (
    <>
      <span className="pk-row__text">
        <span className="pk-row__head">
          <span className="pk-row__title">{title}</span>
          {chip ? (
            <Chip kind="status" tone={CHIP_TONE[chip.tone]}>
              {chip.text}
            </Chip>
          ) : null}
        </span>
        <span className="td-meta pk-quiet">{line}</span>
      </span>
      {trailing}
      {href ? (
        <span aria-hidden="true" className="pk-row__go">
          <Icon name="chevron-right" size="inline" />
        </span>
      ) : null}
    </>
  );
  return (
    <li>
      {href ? (
        <a className="pk-row pk-row--link" href={href}>
          {body}
        </a>
      ) : (
        <div className="pk-row">{body}</div>
      )}
    </li>
  );
}

function PickRows({ rows }: { readonly rows: readonly PickRow[] }) {
  return (
    <ul className="pk-rows">
      {rows.map((row) => (
        <Row
          chip={row.chip}
          href={row.href}
          key={row.id}
          line={row.line}
          title={row.title}
        />
      ))}
    </ul>
  );
}

export function PicksView({
  wallet,
  matchups,
}: {
  readonly wallet: PicksWallet;
  /** Matchups still open to pick; its own failure does not hide the picks. */
  readonly matchups: Loaded<readonly OpenMatchup[]>;
}) {
  const view = myPicksView(wallet.positions);
  const waiting = wallet.openOrders.filter(
    (order) => order.intent === "buy" && order.reservedCredits > 0,
  );
  const offered = wallet.openOrders.filter((order) => order.intent === "sell");
  const activity = wallet.activity.slice(0, 30);
  return (
    <div className="pp pk">
      <OfflineNotice />
      <header className="pp-head">
        <div className="pp-head__text">
          <h1 className="td-display pp-title">My picks</h1>
          <p className="td-lead">
            Your picks on pro events and competitive Duna events
          </p>
        </div>
        <div className="pp-head__actions">
          <Button
            href="/app/wallet"
            icon={<Icon name="chevron-left" size="control" />}
            variant="ghost"
          >
            Wallet
          </Button>
        </div>
      </header>

      <Surface className="pk-band" variant="night-court">
        <Glass className="pk-balance">
          <p className="pk-balance__row">
            <span className="td-num pk-balance__value">
              {Math.floor(wallet.availableCredits).toLocaleString("en-US")}
            </span>
            <span className="pk-balance__unit">free-play credits</span>
          </p>
          {view.record ? (
            <p className="pk-balance__record">{`Record: ${view.record}`}</p>
          ) : null}
          <p className="pk-balance__note">
            <span className="td-num">
              {wallet.nextMonthlyGrantCredits.toLocaleString("en-US")}
            </span>{" "}
            more arrive each month, free.
          </p>
        </Glass>
        <p className="pk-band__sentence">{CREDITS_SENTENCE}</p>
      </Surface>

      <Section id="pk-open" title="Open">
        {view.open.length ? (
          <PickRows rows={view.open} />
        ) : (
          <EmptyState
            actions={
              <Button href="/pro" variant="primary">
                Open Pro Tour
              </Button>
            }
            description="A pick is made on a matchup: open a pro event and choose an answer."
            icon="podium"
            title="No open picks"
          />
        )}
      </Section>

      {waiting.length || offered.length ? (
        <Section
          id="pk-waiting"
          note="Credits waiting for someone to take the other side. They come back if nobody does."
          title="Waiting"
        >
          <ul className="pk-rows">
            {waiting.map((order) => (
              <Row
                href={pickHref(order.marketPath)}
                key={order.id}
                line={`${order.selectedLabel} · ${creditsText(order.reservedCredits)} credits waiting`}
                title={order.title}
              />
            ))}
            {offered.map((order) => (
              <Row
                href={pickHref(order.marketPath)}
                key={order.id}
                line={`${order.selectedLabel} · a pick you offered to give up. It stays yours until someone takes it.`}
                title={order.title}
              />
            ))}
          </ul>
        </Section>
      ) : null}

      {view.settled.length ? (
        <Section id="pk-settled" title="Settled">
          <PickRows rows={view.settled} />
        </Section>
      ) : null}

      {matchups.state === "error" ? (
        <Section id="pk-discover" title="Open to pick">
          <ErrorState
            compact
            message="The matchups you can still pick didn’t load. Your picks and your balance above are complete."
            reference={matchups.reference}
            title="Matchups didn’t load"
          />
        </Section>
      ) : matchups.data.length ? (
        <Section
          id="pk-discover"
          note="Matchups you can still pick, on their own pages."
          title="Open to pick"
        >
          <ul className="pk-rows">
            {matchups.data.slice(0, 6).map((item) => {
              const split = crowdSplit(item);
              return (
                <Row
                  href={pickHref(item.marketPath)}
                  key={item.id}
                  line={[
                    item.competition,
                    ...(item.scheduledAt
                      ? [
                          new Intl.DateTimeFormat("en-US", {
                            month: "short",
                            day: "numeric",
                            hour: "numeric",
                            minute: "2-digit",
                          }).format(new Date(item.scheduledAt)),
                        ]
                      : []),
                    split
                      ? `${split.yes} to ${split.no} out of 100`
                      : "Nobody has picked yet",
                    item.reason,
                  ].join(" · ")}
                  title={item.title}
                />
              );
            })}
          </ul>
        </Section>
      ) : null}

      {activity.length ? (
        <Section
          id="pk-activity"
          note="Every movement of your balance, the latest first."
          title="Activity"
        >
          <ul className="pk-rows">
            {activity.map((entry) => (
              <Row
                href={pickHref(entry.marketPath)}
                key={entry.id}
                line={[
                  entry.note,
                  new Date(entry.occurredAt).toLocaleDateString("en-US", {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  }),
                ].join(" · ")}
                title={ledgerKindText(entry.kind)}
                trailing={
                  <span className="td-num pk-row__amount">
                    {`${entry.deltaCredits > 0 ? "+" : ""}${creditsText(entry.deltaCredits)}`}
                  </span>
                }
              />
            ))}
          </ul>
          <p className="td-meta pk-quiet">
            {wallet.integrity.verified
              ? "Balance history checked: "
              : "Balance history is being reviewed: "}
            <span className="td-num">
              {wallet.integrity.entryCount.toLocaleString("en-US")}
            </span>{" "}
            {wallet.integrity.entryCount === 1 ? "entry" : "entries"}, none of
            which can be edited.
          </p>
        </Section>
      ) : null}

      <Card className="pk-rules" variant="flat">
        <h2 className="pk-h3">Playful by design. Never money.</h2>
        <p className="pk-body">
          Prediction credits cannot be purchased, transferred, redeemed, or
          exchanged for cash or prizes. Correct shares settle at one credit.
          Orders are final and your handle is public after matching.
        </p>
      </Card>
    </div>
  );
}
