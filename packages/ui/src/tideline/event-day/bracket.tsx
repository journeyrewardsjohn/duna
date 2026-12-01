"use client";

import {
  type ComponentProps,
  type ElementType,
  useMemo,
  useState,
} from "react";
import { cx } from "../base/cx";
import { Tab, TabList, TabPanel, Tabs } from "../tabs/tabs";
import {
  type BracketMatchData,
  type BracketRoundData,
  bracketLayout,
  bracketMatchLabel,
  defaultBracketRound,
  matchFollowed,
} from "./event-day-core";
import { NumberRoll } from "./number-roll";

export interface BracketMatchProps {
  match: BracketMatchData;
  /** The round's name, spoken before the teams. */
  roundName?: string;
  /** `li` inside a list of matches; `div` on its own. */
  as?: "li" | "div";
  /**
   * What draws the link of a match that has an `href`: `a` (the default), or
   * the app's router link so the match page opens without a full load. It is
   * given `href`, `className` and the match's sentence as children.
   */
  linkAs?: ElementType;
  className?: string;
}

/**
 * One match of a bracket: two teams, their scores, where and when. The
 * followed team's match is outlined; a match in play wears the live ring
 * (the only Solar) and says "Live" in words. Screen readers get one
 * sentence per match. A match with an `href` is one link over the whole
 * card, named by that sentence.
 */
export function BracketMatch({
  match,
  roundName,
  as: Element = "div",
  linkAs: MatchLink = "a",
  className,
}: BracketMatchProps) {
  const live = match.status === "live";
  const sentence = bracketMatchLabel(match, roundName);
  return (
    <Element
      className={cx(
        "td-match",
        `td-match--${match.status}`,
        matchFollowed(match) && "td-match--followed",
        match.href && "td-match--linked",
        className,
      )}
      data-match={match.id}
    >
      {match.href ? (
        <MatchLink className="td-match__link" href={match.href}>
          <span className="td-sr">{sentence}</span>
        </MatchLink>
      ) : (
        <span className="td-sr">{sentence}</span>
      )}
      {live || match.meta || match.note ? (
        <span aria-hidden="true" className="td-match__meta">
          <span className="td-match__where">
            {live ? (
              <span className="td-match__live">
                <i className="td-match__live-dot" />
                Live
              </span>
            ) : null}
            {match.meta}
          </span>
          {match.note ? <span>{match.note}</span> : null}
        </span>
      ) : null}
      {match.teams.map((team, index) => (
        <span
          aria-hidden="true"
          className={cx(
            "td-match__team",
            match.status === "final" && !team.winner && "td-match__team--lost",
            team.followed && "td-match__team--followed",
          )}
          key={index}
        >
          <span className="td-match__name">{team.name}</span>
          {team.score === undefined ? null : (
            <NumberRoll className="td-match__score" value={team.score} />
          )}
        </span>
      ))}
    </Element>
  );
}

export interface BracketTreeProps extends Omit<
  ComponentProps<"div">,
  "children"
> {
  rounds: readonly BracketRoundData[];
  /** Names the bracket: "Coed AA bracket". */
  label: string;
  /**
   * `tree` draws every round side by side with connectors; `list` shows one
   * round at a time behind round tabs; `auto` (the default) is the tree
   * where there is room for it and the list on a phone.
   */
  mode?: "auto" | "tree" | "list";
  /** The round the list opens on. Default: the round in play. */
  defaultRound?: string;
  /** Draws the link of each match that has an `href` (see `BracketMatch`). */
  linkAs?: ElementType;
}

/**
 * A single-elimination bracket. On a wide screen it is a tree: rounds left
 * to right, each pair of matches joined by a drawn connector to the match
 * they feed (dark along the followed team's path). On a phone it is one
 * round at a time, chosen with tabs (arrow keys move between rounds).
 * Matches feed forward by position; see `bracketLayout`.
 */
export function BracketTree({
  rounds,
  label,
  mode = "auto",
  defaultRound,
  linkAs,
  className,
  ...props
}: BracketTreeProps) {
  const layout = useMemo(() => bracketLayout(rounds), [rounds]);
  const [round, setRound] = useState(
    () => defaultRound ?? rounds[defaultBracketRound(rounds)]?.id ?? "",
  );
  const active = rounds.some((item) => item.id === round)
    ? round
    : (rounds[0]?.id ?? "");
  return (
    <div
      aria-label={label}
      className={cx("td-bracket", `td-bracket--${mode}`, className)}
      role="group"
      {...props}
    >
      <div className="td-bracket__tree">
        {layout.rounds.map((item) => (
          <section
            aria-label={item.name}
            className="td-bracket__round"
            key={item.id}
          >
            <p aria-hidden="true" className="td-bracket__round-name">
              {item.name}
            </p>
            <ol className="td-bracket__pairs">
              {item.pairs.map((pair) => (
                <li
                  className={cx(
                    "td-bracket__pair",
                    pair.feeds &&
                      (pair.matches.length === 2
                        ? "td-bracket__pair--joined"
                        : "td-bracket__pair--single"),
                    pair.won && "td-bracket__pair--won",
                  )}
                  data-feeds={pair.feeds}
                  key={pair.matches.map((match) => match.id).join("+")}
                >
                  <ol className="td-bracket__matches">
                    {pair.matches.map((match) => (
                      <BracketMatch
                        as="li"
                        key={match.id}
                        linkAs={linkAs}
                        match={match}
                        roundName={item.name}
                      />
                    ))}
                  </ol>
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>
      <Tabs
        className="td-bracket__list"
        onValueChange={(value) => setRound(String(value))}
        value={active}
      >
        <TabList aria-label={`${label}: round`}>
          {rounds.map((item) => (
            <Tab key={item.id} value={item.id}>
              {item.name}
            </Tab>
          ))}
        </TabList>
        {rounds.map((item) => (
          <TabPanel key={item.id} value={item.id}>
            <ol className="td-bracket__matches td-bracket__matches--list">
              {item.matches.map((match) => (
                <BracketMatch
                  as="li"
                  key={match.id}
                  linkAs={linkAs}
                  match={match}
                  roundName={item.name}
                />
              ))}
            </ol>
          </TabPanel>
        ))}
      </Tabs>
    </div>
  );
}
