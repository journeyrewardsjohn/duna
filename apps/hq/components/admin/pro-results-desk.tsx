"use client";

import type { ProResultsReview } from "@duna/api";
import { report } from "@duna/observability";
import {
  Button,
  Chip,
  EmptyState,
  Select,
  errorToast,
  successToast,
  useConfirm,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import {
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { unwrap } from "../setup/setup-result";
import { PlayerCombobox } from "./player-combobox";
import {
  acceptProSuggestionAction,
  bulkAcceptProSuggestionsAction,
  linkProMatchSeatAction,
  rejectProSuggestionAction,
  runProAutomationAction,
  undoProAutoApprovalAction,
} from "./pro-results-actions";

type Suggestion = ProResultsReview["suggestions"][number];
type QueuedMatch = ProResultsReview["matchQueue"][number];
type AutoApproval = ProResultsReview["recentAutoApprovals"][number];

const sourceLabels: Readonly<Record<string, string>> = {
  "fivb-12ndr": "FIVB",
  "avp-tournaments": "AVP Tour",
  "avp-league": "AVP League",
  bvbinfo: "BVBInfo",
  "volleyball-life": "VolleyballLife",
  "volleyball-world": "World rankings",
  "duna-legacy-archive": "Duna archive",
};

const sourceLabel = (slug: string) => sourceLabels[slug] ?? slug;
const percent = (bps: number) => `${Math.round(bps / 100)}%`;
const day = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});
const when = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
const sets = (values: readonly { readonly a: number; readonly b: number }[]) =>
  values.map((set) => `${set.a}–${set.b}`).join(" · ");

const heldLabels: Readonly<Record<string, string>> = {
  "claimed-account": "A claimed account: a person decides",
  "close-runner-up": "Another player scores close",
  "name-only": "Name only, nothing else agrees yet",
  "below-threshold": "Below the automatic threshold",
  "single-name": "The source gives one name",
  "already-linked-in-this-source": "Already linked in this source",
  "candidate-is-minor": "The candidate is a minor",
  "birth-date-differs": "Birth dates differ",
  "gender-differs": "Genders differ",
  "auto-link-switched-off": "Automatic linking is switched off",
  "normalized-name": "Name match from the import",
};

const signalWords: Readonly<Record<string, string>> = {
  match: "Agrees",
  conflict: "Differs",
  unknown: "Not known",
  exact: "Exact",
  reversed: "Reversed",
  initial: "Surname and initial",
  surname: "Surname only",
  none: "Different",
};

/** Sand data's sub-navigation, with Pro results. */
export function SandDataNav({
  current,
}: {
  readonly current: "overview" | "sources" | "reviews" | "pro-results";
}) {
  const links = [
    ["overview", "Overview"],
    ["pro-results", "Pro results"],
    ["sources", "Sources + settings"],
    ["reviews", "Evidence reviews"],
  ] as const;
  return (
    <nav aria-label="Sand data operations">
      {links.map(([tool, label]) => (
        <a
          aria-current={current === tool ? "page" : undefined}
          className={current === tool ? "active" : undefined}
          href={`/admin/sand-data?tool=${tool}`}
          key={tool}
        >
          {label}
        </a>
      ))}
    </nav>
  );
}

/**
 * The pro results desk: what the automation did, and the few decisions it
 * leaves to a person. Calm by default: counts first, then the queues with
 * the highest leverage at the top.
 */
export function ProResultsDesk({ data }: { readonly data: ProResultsReview }) {
  return (
    <div className="adm-stack adm-pro">
      <SandDataNav current="pro-results" />
      <AutomationStatus data={data} />
      <SourceCounts counts={data.counts} />
      <SuggestionQueue suggestions={data.suggestions} />
      <MatchQueue
        matches={data.matchQueue}
        total={data.needsPersonTotal}
        autoApprove={data.switches.autoApprove}
      />
      <RecentAutoApprovals approvals={data.recentAutoApprovals} />
    </div>
  );
}

function AutomationStatus({ data }: { readonly data: ProResultsReview }) {
  const router = useRouter();
  const confirm = useConfirm();
  const runNow = async () => {
    const outcome = await confirm.run({
      tier: "confirm",
      title: "Run pro results automation now?",
      description:
        "Duna re-scores open source players, links the overwhelming ones to unclaimed profiles, then admits up to 400 fully linked results and replays ratings once.",
      affected:
        "Admitted results appear in player histories and ratings. Each one is logged and can be undone below.",
      verb: "Run automation",
      cancelLabel: "Not now",
      agentConfirm:
        "Runs identity linking and automatic approval over the pro results queues",
      perform: async () => unwrap(await runProAutomationAction()),
      success: (result) =>
        `${result.linked} players linked, ${result.approved} of ${result.considered} ready results admitted.`,
      report,
    });
    if (outcome.status === "done") router.refresh();
  };
  return (
    <section aria-labelledby="pro-status" className="adm-card">
      {confirm.dialog}
      <header className="adm-card__head">
        <div>
          <span className="td-meta">Pro results</span>
          <h2 id="pro-status">Results reach players on their own</h2>
        </div>
        <Button
          loading={confirm.open}
          onClick={() => void runNow()}
          size="sm"
          variant="secondary"
        >
          Run now
        </Button>
      </header>
      <p>
        After every import Duna links source players it is sure of and admits
        results whose four seats are linked, with a winner, valid sets and a
        past date, and no copy already in. Claimed accounts are never linked
        without you.
      </p>
      <dl className="adm-metrics">
        <div className="adm-metric">
          <dt className="td-meta">Automatic linking</dt>
          <dd>
            <Chip
              kind="status"
              tone={data.switches.autoLink ? "positive" : "warning"}
            >
              {data.switches.autoLink ? "On" : "Off"}
            </Chip>
          </dd>
        </div>
        <div className="adm-metric">
          <dt className="td-meta">Automatic approval</dt>
          <dd>
            <Chip
              kind="status"
              tone={data.switches.autoApprove ? "positive" : "warning"}
            >
              {data.switches.autoApprove ? "On" : "Off"}
            </Chip>
          </dd>
        </div>
        <div className="adm-metric">
          <dt className="td-meta">Ready to admit now</dt>
          <dd className="adm-metric__value td-num">{data.approvableNow}</dd>
        </div>
        <div className="adm-metric">
          <dt className="td-meta">Need a person</dt>
          <dd className="adm-metric__value td-num">{data.needsPersonTotal}</dd>
        </div>
      </dl>
      <p className="adm-quiet">
        Switch either off in <a href="/admin/flags">Feature flags</a>
        (sandData.autoLink, sandData.autoApprove).
      </p>
    </section>
  );
}

function SourceCounts({
  counts,
}: {
  readonly counts: ProResultsReview["counts"];
}) {
  const shown = counts.filter(
    (row) =>
      Object.keys(row.matches).length > 0 ||
      Object.keys(row.players).length > 0,
  );
  const n = (value: number | undefined) =>
    value ? value.toLocaleString() : "–";
  return (
    <section aria-labelledby="pro-counts" className="adm-card">
      <header className="adm-card__head">
        <div>
          <span className="td-meta">By source</span>
          <h2 id="pro-counts">Players and results</h2>
        </div>
      </header>
      <div className="adm-table-wrap">
        <table className="adm-table">
          <thead>
            <tr>
              <th scope="col">Source</th>
              <th scope="col">Players linked</th>
              <th scope="col">Suggested</th>
              <th scope="col">Unresolved</th>
              <th scope="col">Results in</th>
              <th scope="col">Ready</th>
              <th scope="col">Needs mapping</th>
              <th scope="col">Staged</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => (
              <tr key={row.source}>
                <th scope="row">
                  {sourceLabel(row.source)}{" "}
                  {!row.automated && (
                    <Chip kind="taxonomy">Reviewed by a person</Chip>
                  )}
                </th>
                <td className="td-num">{n(row.players.linked)}</td>
                <td className="td-num">{n(row.players.suggested)}</td>
                <td className="td-num">{n(row.players.unresolved)}</td>
                <td className="td-num">{n(row.matches.approved)}</td>
                <td className="td-num">{n(row.matches.ready)}</td>
                <td className="td-num">{n(row.matches["needs-mapping"])}</td>
                <td className="td-num">{n(row.matches.staged)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/* ---------------- Player link suggestions ---------------- */

const thresholds = [9_500, 9_000, 8_500, 8_000] as const;

function SuggestionQueue({
  suggestions,
}: {
  readonly suggestions: readonly Suggestion[];
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [threshold, setThreshold] = useState<string>("9500");
  const listRef = useRef<HTMLUListElement>(null);
  const visible = useMemo(
    () =>
      suggestions.filter(
        (suggestion) => !hidden.has(suggestion.externalProfileId),
      ),
    [hidden, suggestions],
  );
  const eligible = visible.filter(
    (suggestion) =>
      suggestion.bulkEligible && suggestion.scoreBps >= Number(threshold),
  ).length;
  const done = (id: string) => {
    setHidden((current) => new Set([...current, id]));
    router.refresh();
  };
  const bulk = async () => {
    const minScoreBps = Number(threshold);
    const outcome = await confirm.run({
      tier: "strong",
      title: `Accept every suggestion at ${percent(minScoreBps)} or above?`,
      description:
        "Each source player is linked to the Duna profile Duna suggested, and their results can then be admitted automatically.",
      scope: `Up to 100 suggestions at ${percent(minScoreBps)} or above, unclaimed profiles only (${eligible} on this page).`,
      consequence:
        "Claimed accounts and anything with a conflict are skipped; decide those one at a time. A wrong link is changed in Player mapping.",
      verb: `Accept at ${percent(minScoreBps)} and above`,
      cancelLabel: "Keep reviewing",
      agentConfirm: `Links up to 100 suggested source players at ${percent(minScoreBps)} or above to unclaimed Duna profiles`,
      perform: async () =>
        unwrap(await bulkAcceptProSuggestionsAction({ minScoreBps })),
      success: (result) =>
        `${result.linked} players linked${result.skipped ? `, ${result.skipped} left for you` : ""}.`,
      report,
    });
    if (outcome.status === "done") router.refresh();
  };
  const moveFocus = (from: HTMLElement, step: 1 | -1) => {
    const cards = [
      ...(listRef.current?.querySelectorAll<HTMLElement>("[data-card]") ?? []),
    ];
    const index = cards.indexOf(from);
    cards[Math.min(cards.length - 1, Math.max(0, index + step))]?.focus();
  };
  return (
    <section aria-labelledby="pro-suggestions" className="adm-card">
      {confirm.dialog}
      <header className="adm-card__head">
        <div>
          <span className="td-meta">Identity</span>
          <h2 id="pro-suggestions">Player link suggestions</h2>
        </div>
        <Chip kind="metric" tone={visible.length ? "attention" : "positive"}>
          {visible.length}
        </Chip>
      </header>
      <p>
        The evidence Duna weighed, side by side. Use J and K (or the arrow keys)
        to move, A to accept and R to reject.
      </p>
      <div className="adm-actions">
        <Select
          aria-label="Bulk accept threshold"
          onValueChange={(value) => setThreshold(value ?? "9500")}
          options={thresholds.map((value) => ({
            value: String(value),
            label: `${percent(value)} and above`,
          }))}
          value={threshold}
        />
        <Button
          disabled={eligible === 0 || confirm.open}
          onClick={() => void bulk()}
          size="sm"
          variant="secondary"
        >
          Accept {eligible} at {percent(Number(threshold))}+
        </Button>
      </div>
      {visible.length === 0 ? (
        <EmptyState
          description="New suggestions appear after the next import or run."
          title="No player links wait for you"
        />
      ) : (
        <ul
          aria-label="Player link suggestions"
          className="adm-cases"
          ref={listRef}
        >
          {visible.map((suggestion) => (
            <li key={suggestion.externalProfileId}>
              <SuggestionCard
                onDone={done}
                onMove={moveFocus}
                suggestion={suggestion}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function SuggestionCard({
  suggestion,
  onDone,
  onMove,
}: {
  readonly suggestion: Suggestion;
  readonly onDone: (id: string) => void;
  readonly onMove: (from: HTMLElement, step: 1 | -1) => void;
}) {
  const confirm = useConfirm();
  const [pending, setPending] = useState<"accept" | "reject" | undefined>();
  const card = useRef<HTMLElement>(null);
  const { subject, candidate, signals } = suggestion;
  const claimed = candidate.claimStatus !== "unclaimed";
  const next = () => {
    if (card.current) onMove(card.current, 1);
  };
  const accept = async () => {
    if (pending) return;
    const input = {
      externalProfileId: suggestion.externalProfileId,
      personId: candidate.personId,
    };
    if (claimed) {
      const outcome = await confirm.run({
        tier: "confirm",
        title: `Link ${subject.displayName} to ${candidate.displayName}'s account?`,
        description: `${sourceLabel(suggestion.source)} results for this player will count in ${candidate.displayName}'s history and rating.`,
        affected: `${candidate.displayName} has a claimed Duna account (@${candidate.handle}).`,
        verb: "Link to this account",
        cancelLabel: "Not yet",
        agentConfirm: `Links a ${sourceLabel(suggestion.source)} player to the claimed account @${candidate.handle}`,
        perform: async () => unwrap(await acceptProSuggestionAction(input)),
        success: `${subject.displayName} linked to @${candidate.handle}`,
        report,
      });
      if (outcome.status === "done") {
        next();
        onDone(suggestion.externalProfileId);
      }
      return;
    }
    setPending("accept");
    const result = await acceptProSuggestionAction(input);
    setPending(undefined);
    if (result.ok) {
      successToast(`${subject.displayName} linked to @${candidate.handle}`);
      next();
      onDone(suggestion.externalProfileId);
    } else {
      errorToast(result.message, { reference: result.reference });
    }
  };
  const reject = async () => {
    if (pending) return;
    setPending("reject");
    const result = await rejectProSuggestionAction({
      externalProfileId: suggestion.externalProfileId,
      personId: candidate.personId,
    });
    setPending(undefined);
    if (result.ok) {
      successToast(
        `Duna won't suggest @${candidate.handle} for this player again`,
      );
      next();
      onDone(suggestion.externalProfileId);
    } else {
      errorToast(result.message, { reference: result.reference });
    }
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (
      event.target !== event.currentTarget ||
      event.metaKey ||
      event.ctrlKey
    ) {
      return;
    }
    const key = event.key.toLowerCase();
    if (key === "j" || key === "arrowdown") {
      event.preventDefault();
      onMove(event.currentTarget, 1);
    } else if (key === "k" || key === "arrowup") {
      event.preventDefault();
      onMove(event.currentTarget, -1);
    } else if (key === "a") {
      event.preventDefault();
      void accept();
    } else if (key === "r") {
      event.preventDefault();
      void reject();
    }
  };
  const held = suggestion.heldBecause
    ? (heldLabels[suggestion.heldBecause] ?? suggestion.heldBecause)
    : undefined;
  return (
    <article
      aria-label={`${subject.displayName} may be ${candidate.displayName}, ${percent(suggestion.scoreBps)}`}
      className="adm-case adm-pro__card"
      data-card=""
      onKeyDown={onKeyDown}
      ref={card}
      tabIndex={0}
    >
      {confirm.dialog}
      <header className="adm-case__head">
        <strong>
          {subject.displayName} <span className="adm-quiet">may be</span>{" "}
          {candidate.displayName}
        </strong>
        <span className="adm-chips">
          <Chip
            kind="metric"
            tone={suggestion.scoreBps >= 9_000 ? "positive" : "info"}
          >
            {percent(suggestion.scoreBps)}
          </Chip>
          {claimed && (
            <Chip kind="status" tone="attention">
              Claimed account
            </Chip>
          )}
          {held && <Chip kind="taxonomy">{held}</Chip>}
        </span>
      </header>
      <div className="adm-pro__compare">
        <dl className="adm-facts" aria-label="Source player">
          <div>
            <dt className="td-meta">{sourceLabel(suggestion.source)} player</dt>
            <dd>
              {subject.profileUrl ? (
                <a href={subject.profileUrl} rel="noreferrer" target="_blank">
                  {subject.displayName}
                </a>
              ) : (
                subject.displayName
              )}
            </dd>
          </div>
          <div>
            <dt className="td-meta">Country · born</dt>
            <dd>
              {subject.countryCode ?? "–"} · {subject.birthDate ?? "–"}
            </dd>
          </div>
          <div>
            <dt className="td-meta">Partners here</dt>
            <dd>
              {subject.partners.length
                ? subject.partners
                    .map((partner) => `${partner.name} (${partner.matches})`)
                    .join(", ")
                : "None recorded"}
            </dd>
          </div>
        </dl>
        <dl className="adm-facts" aria-label="Duna profile">
          <div>
            <dt className="td-meta">Duna profile</dt>
            <dd>
              {candidate.displayName}{" "}
              <span className="adm-quiet">@{candidate.handle}</span>
            </dd>
          </div>
          <div>
            <dt className="td-meta">Country · born</dt>
            <dd>
              {candidate.countries.join(", ") || "–"} ·{" "}
              {candidate.birthDate ?? "–"}
            </dd>
          </div>
          <div>
            <dt className="td-meta">Partners on Duna</dt>
            <dd>
              {candidate.partners.length
                ? candidate.partners
                    .map((partner) => `${partner.name} (${partner.matches})`)
                    .join(", ")
                : "None recorded"}
            </dd>
          </div>
          <div>
            <dt className="td-meta">Linked sources</dt>
            <dd>
              {candidate.sources.map(sourceLabel).join(", ") || "None yet"}
            </dd>
          </div>
        </dl>
      </div>
      <ul aria-label="Evidence" className="adm-chips adm-pro__signals">
        <li>
          <Chip kind="taxonomy">
            Name: {signalWords[signals.nameRule] ?? signals.nameRule}
          </Chip>
        </li>
        <li>
          <Chip
            kind="taxonomy"
            tone={signals.country === "conflict" ? "warning" : undefined}
          >
            Country: {signalWords[signals.country] ?? signals.country}
          </Chip>
        </li>
        <li>
          <Chip
            kind="taxonomy"
            tone={signals.birthDate === "conflict" ? "danger" : undefined}
          >
            Born: {signalWords[signals.birthDate] ?? signals.birthDate}
          </Chip>
        </li>
        <li>
          <Chip kind="taxonomy">
            Shared partners:{" "}
            <span className="td-num">{signals.sharedPartnerMatches}</span>
          </Chip>
        </li>
        <li>
          <Chip kind="taxonomy">
            Same seat elsewhere:{" "}
            <span className="td-num">{signals.seatMatches}</span>
          </Chip>
        </li>
      </ul>
      <div className="adm-actions">
        <Button
          disabled={Boolean(pending) || confirm.open}
          loading={pending === "reject"}
          onClick={() => void reject()}
          size="sm"
          variant="ghost"
        >
          Not this player
        </Button>
        <Button
          disabled={Boolean(pending)}
          loading={pending === "accept" || confirm.open}
          onClick={() => void accept()}
          size="sm"
          variant="primary"
        >
          Accept link
        </Button>
      </div>
    </article>
  );
}

/* ---------------- Matches that need a person ---------------- */

function MatchQueue({
  matches,
  total,
  autoApprove,
}: {
  readonly matches: readonly QueuedMatch[];
  readonly total: number;
  readonly autoApprove: boolean;
}) {
  return (
    <section aria-labelledby="pro-matches" className="adm-card">
      <header className="adm-card__head">
        <div>
          <span className="td-meta">Results</span>
          <h2 id="pro-matches">Results that need a person</h2>
        </div>
        <Chip kind="metric" tone={total ? "attention" : "positive"}>
          {total}
        </Chip>
      </header>
      <p>
        Results one link away come first, then the seats that unblock the most
        results. Link a seat here and
        {autoApprove
          ? " the result is admitted at once if everything else agrees."
          : " the result waits for automatic approval to be switched back on."}
      </p>
      {matches.length === 0 ? (
        <EmptyState
          description="Every open pro result is linked and admitted."
          title="Nothing needs a person"
        />
      ) : (
        <ul aria-label="Results that need a person" className="adm-cases">
          {matches.map((match) => (
            <li key={match.importedMatchId}>
              <MatchCard match={match} />
            </li>
          ))}
        </ul>
      )}
      {total > matches.length && (
        <p className="adm-quiet">
          Showing {matches.length} of {total.toLocaleString()}. Each link you
          make clears every result that player is in.
        </p>
      )}
    </section>
  );
}

function MatchCard({ match }: { readonly match: QueuedMatch }) {
  const side = (name: "A" | "B") =>
    match.seats.filter((seat) => seat.side === name);
  return (
    <article aria-label={match.title} className="adm-case">
      <header className="adm-case__head">
        <strong>
          {match.title}
          {match.roundLabel ? ` · ${match.roundLabel}` : ""}
        </strong>
        <span className="adm-chips">
          <Chip kind="taxonomy">{sourceLabel(match.source)}</Chip>
          {match.blockers.map((blocker) => (
            <Chip
              key={blocker.code}
              kind="status"
              tone={blocker.code === "seat-unlinked" ? "attention" : "warning"}
            >
              {blocker.label}
            </Chip>
          ))}
        </span>
      </header>
      <p className="adm-quiet">
        {match.playedAt ? day.format(new Date(match.playedAt)) : "No date"} ·{" "}
        <span className="td-num">{sets(match.sets) || "No score"}</span>
        {match.winnerSide ? ` · side ${match.winnerSide} won` : ""}
      </p>
      {match.heldReason && <p>{match.heldReason}</p>}
      <div className="adm-pro__sides">
        {(["A", "B"] as const).map((name) => (
          <ul aria-label={`Side ${name}`} className="adm-list" key={name}>
            {side(name).map((seat) => (
              <li key={seat.externalPersonId}>
                {seat.linked ? (
                  <span>
                    {seat.name}{" "}
                    <Chip kind="status" tone="positive">
                      {seat.personName && seat.personName !== seat.name
                        ? `Linked: ${seat.personName}`
                        : "Linked"}
                    </Chip>
                  </span>
                ) : (
                  <SeatLinker match={match} seat={seat} />
                )}
              </li>
            ))}
          </ul>
        ))}
      </div>
    </article>
  );
}

function SeatLinker({
  match,
  seat,
}: {
  readonly match: QueuedMatch;
  readonly seat: QueuedMatch["seats"][number];
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;
    const personId = String(
      new FormData(event.currentTarget).get("personId") ?? "",
    );
    if (!personId) {
      errorToast("Choose the Duna player for this seat first.");
      return;
    }
    setPending(true);
    const result = await linkProMatchSeatAction({
      importedMatchId: match.importedMatchId,
      externalPersonId: seat.externalPersonId,
      personId,
    });
    setPending(false);
    if (!result.ok) {
      errorToast(result.message, { reference: result.reference });
      return;
    }
    successToast(
      result.data.approved
        ? `${seat.name} linked. The result is in.`
        : `${seat.name} linked.${seat.blocksMatches > 1 ? ` ${seat.blocksMatches - 1} other results move forward too.` : ""}`,
    );
    router.refresh();
  };
  const suggested = seat.suggestion
    ? {
        id: seat.suggestion.personId,
        displayName: seat.suggestion.displayName,
        handle: seat.suggestion.handle,
      }
    : undefined;
  return (
    <form className="adm-pro__seat" onSubmit={(event) => void submit(event)}>
      <span>
        <strong>{seat.name}</strong>{" "}
        <span className="adm-quiet">
          not linked
          {seat.blocksMatches > 1
            ? ` · holds ${seat.blocksMatches} results`
            : ""}
        </span>
      </span>
      <PlayerCombobox
        autoOpenOnSearchHint={false}
        initialOptions={suggested ? [suggested] : []}
        label={`Duna player for ${seat.name}`}
        searchHint={seat.name}
        suggestedConfidence={
          seat.suggestion
            ? Math.round(seat.suggestion.scoreBps / 100)
            : undefined
        }
        suggestedOption={suggested}
      />
      <Button loading={pending} size="sm" type="submit" variant="secondary">
        Link seat
      </Button>
    </form>
  );
}

/* ---------------- Recent automatic approvals ---------------- */

const undoReasons = [
  {
    value: "wrong-player",
    label: "A player is linked wrongly",
    reason: "A seat was linked to the wrong player.",
  },
  {
    value: "wrong-result",
    label: "The score or winner is wrong",
    reason: "The source result (score or winner) is wrong.",
  },
  {
    value: "duplicate",
    label: "It duplicates another result",
    reason: "This result duplicates one already in the record.",
  },
  {
    value: "not-pro",
    label: "Not a professional match",
    reason: "This is not a professional competition result.",
  },
] as const;

function RecentAutoApprovals({
  approvals,
}: {
  readonly approvals: readonly AutoApproval[];
}) {
  return (
    <section aria-labelledby="pro-recent" className="adm-card">
      <header className="adm-card__head">
        <div>
          <span className="td-meta">Log</span>
          <h2 id="pro-recent">Recent automatic approvals</h2>
        </div>
        <Chip kind="metric">{approvals.length}</Chip>
      </header>
      <p>
        Every result Duna admitted on its own, newest first. Undo removes the
        match and its rating effect and holds the result for you.
      </p>
      {approvals.length === 0 ? (
        <EmptyState
          description="Results admitted automatically are listed here with an undo."
          title="No automatic approvals yet"
        />
      ) : (
        <ul aria-label="Recent automatic approvals" className="adm-list">
          {approvals.map((approval) => (
            <li key={approval.importedMatchId}>
              <UndoRow approval={approval} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function UndoRow({ approval }: { readonly approval: AutoApproval }) {
  const router = useRouter();
  const confirm = useConfirm();
  const [why, setWhy] = useState<string>(undoReasons[0].value);
  const undo = async () => {
    const reason =
      undoReasons.find((option) => option.value === why)?.reason ??
      undoReasons[0].reason;
    const outcome = await confirm.run({
      tier: "confirm",
      destructive: true,
      title: "Undo this automatic approval?",
      description: `${approval.sideA.join(" / ")} v ${approval.sideB.join(" / ")} leaves player histories, and ratings replay without it.`,
      affected: "The result returns to the queue, held for a person.",
      reference: approval.title,
      verb: "Undo approval",
      cancelLabel: "Keep it",
      agentConfirm: `Removes the automatically approved match ${approval.title} and replays ratings`,
      perform: async () =>
        unwrap(
          await undoProAutoApprovalAction({
            importedMatchId: approval.importedMatchId,
            reason,
          }),
        ),
      success: "Approval undone. The result is held for review.",
      report,
    });
    if (outcome.status === "done") router.refresh();
  };
  return (
    <div className="adm-pro__undo">
      {confirm.dialog}
      <div className="adm-row-main">
        <strong>
          {approval.sideA.join(" / ")} v {approval.sideB.join(" / ")}
        </strong>
        <span className="adm-quiet">
          {sourceLabel(approval.source)} · {approval.title}
          {approval.playedAt
            ? ` · ${day.format(new Date(approval.playedAt))}`
            : ""}{" "}
          · <span className="td-num">{sets(approval.sets)}</span>
          {approval.approvedAt
            ? ` · admitted ${when.format(new Date(approval.approvedAt))}`
            : ""}
        </span>
      </div>
      <div className="adm-actions">
        <Select
          aria-label="Why undo"
          onValueChange={(value) => setWhy(value ?? undoReasons[0].value)}
          options={undoReasons.map(({ value, label }) => ({ value, label }))}
          value={why}
        />
        <Button
          loading={confirm.open}
          onClick={() => void undo()}
          size="sm"
          variant="ghost"
        >
          Undo
        </Button>
      </div>
    </div>
  );
}
