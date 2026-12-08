import { describe, expect, it } from "vitest";
import {
  COPY,
  chosenMatches,
  confirmDoneWords,
  confirmView,
  correctionDoneWords,
  correctionLogRows,
  correctionReady,
  correctionWords,
  decidedGroups,
  draftFromMatch,
  entryRuleLine,
  entryView,
  filterPeople,
  finishDoneWords,
  finishView,
  ordinal,
  parseResult,
  prizeView,
  reasonReady,
  reconcileChoices,
  reopenDoneWords,
  scoreWords,
  setChoice,
} from "./event-model";
import {
  PREVIEW_CHOICE_MATCH,
  previewConfirmPreview,
  previewCorrectionPreview,
  previewCorrections,
  previewDivisions,
  previewEntryAccess,
  previewEventFor,
  previewFinishPreview,
  previewMarkAward,
  previewPeople,
  previewPrizes,
  previewSetException,
} from "./preview-event";

const TZ = "UTC";
const semi = PREVIEW_CHOICE_MATCH;
const flipped = {
  kind: "score" as const,
  sets: [
    [18, 21],
    [19, 21],
  ] as [number, number][],
};
const same = {
  kind: "score" as const,
  sets: [
    [21, 16],
    [21, 19],
  ] as [number, number][],
};
const pool = previewDivisions("open")[0]!.matches.find(
  (match) => match.id === "pe-pool-a2",
)!;

describe("the match picker", () => {
  it("lists decided matches by division with score and corrected mark", () => {
    const [open] = decidedGroups(previewDivisions("open"), TZ);
    expect(open!.name).toBe("Open");
    expect(open!.rows.map((row) => row.match.state)).toEqual(
      Array(5).fill("decided"),
    );
    expect(open!.rows.find((row) => row.match.id === semi.id)!.line).toBe(
      "Semi-final 1 · Ortega / Lim v Haas / Brandt · 21-18, 21-19",
    );
    expect(open!.rows.find((row) => row.match.id === pool.id)!.corrected).toBe(
      "Corrected 3:32 PM",
    );
    expect(
      open!.rows.find((row) => row.match.id === "pe-pool-b3")!.line,
    ).toContain("Forfeit");
  });

  it("builds only results the contract allows", () => {
    expect(parseResult({ kind: "score", sets: [["21", "18"]] })).toEqual({
      kind: "score",
      sets: [[21, 18]],
    });
    expect(parseResult({ kind: "score", sets: [["21", ""]] })).toBeNull();
    expect(parseResult({ kind: "score", sets: [["21", "21"]] })).toBeNull();
    expect(parseResult({ kind: "score", sets: [] })).toBeNull();
    expect(
      parseResult({ kind: "score", sets: Array(6).fill(["21", "10"]) }),
    ).toBeNull();
    expect(parseResult({ kind: "forfeit", teamId: null })).toBeNull();
    expect(parseResult({ kind: "forfeit", teamId: "t" })).toEqual({
      kind: "forfeit",
      forfeitTeamId: "t",
    });
    expect(draftFromMatch(semi)).toEqual({
      kind: "score",
      sets: [
        ["21", "18"],
        ["21", "19"],
      ],
    });
  });

  it("takes a reason of 3 to 280 characters", () => {
    expect(reasonReady(" ab ")).toBe(false);
    expect(reasonReady("abc")).toBe(true);
    expect(reasonReady("a".repeat(280))).toBe(true);
    expect(reasonReady("a".repeat(281))).toBe(false);
  });
});

describe("a correction preview in words", () => {
  it("says when the winner changes and what it replaces", () => {
    const words = correctionWords(
      previewCorrectionPreview(semi, flipped, []),
      TZ,
    );
    expect(words.headline).toBe("Haas / Brandt win Semi-final 1.");
    expect(words.winnerChanged).toBe(
      "The winner changes with this correction.",
    );
    expect(words.replaces).toContain("21-18, 21-19");
    expect(words.notes).toContain(
      "Duna Rating is worked out again for this match.",
    );
    const kept = correctionWords(previewCorrectionPreview(semi, same, []), TZ);
    expect(kept.winnerChanged).toBeUndefined();
    expect(kept.notes).toContain("No later match and no pool table changes.");
  });

  it("lists a later match already played as needing a choice", () => {
    const preview = previewCorrectionPreview(semi, flipped, []);
    const words = correctionWords(preview, TZ);
    expect(preview.canApply).toBe(false);
    expect(words.needsChoice).toEqual([
      {
        matchId: "pe-third",
        title: "3rd place match: Haas / Brandt v Mara Lewis / Theo Park",
        detail:
          "Already played with a team this correction moves. The corrected result puts Ortega / Lim v Mara Lewis / Theo Park there.",
      },
    ]);
    expect(words.downstream).toEqual([
      "Final changes to Haas / Brandt v Stone / Reyes (Court 1, 7:00 PM). It was Ortega / Lim v Stone / Reyes. Not started.",
    ]);
    expect(correctionReady(preview, "Wrong winner recorded")).toBe(false);
  });

  it("says what each choice does once it is made", () => {
    const replay = previewCorrectionPreview(semi, flipped, [
      { matchId: "pe-third", choice: "replay" },
    ]);
    expect(replay.needsChoice).toEqual([]);
    expect(correctionWords(replay, TZ).downstream[1]).toBe(
      "3rd place match is played again with Ortega / Lim v Mara Lewis / Theo Park. Its earlier result is set aside and it goes back in the queue.",
    );
    expect(correctionReady(replay, "Wrong winner recorded")).toBe(true);
    expect(correctionReady(replay, "no")).toBe(false);
    const stand = previewCorrectionPreview(semi, flipped, [
      { matchId: "pe-third", choice: "stand" },
    ]);
    expect(correctionWords(stand, TZ).downstream[1]).toBe(
      '3rd place match keeps its teams and result. It is marked "result corrected after play".',
    );
    expect(chosenMatches(stand).map((entry) => entry.matchId)).toEqual([
      "pe-third",
    ]);
  });

  it("writes pool standings as before and after", () => {
    const words = correctionWords(
      previewCorrectionPreview(pool, { kind: "score", sets: [[10, 21]] }, []),
      TZ,
    );
    expect(words.standings).toEqual([
      {
        pool: "Pool A",
        lines: [
          "Ana Lim / Lena Brooks: 2nd → 1st, out → advances",
          "Noa Williams / Kai Ortega: 1st → 2nd, advances → out",
        ],
      },
    ]);
    expect(words.downstream[0]).toContain("Pool B, match 6 changes to");
  });

  it("says results must be reopened when they are confirmed", () => {
    const preview = previewCorrectionPreview(semi, same, [], true);
    expect(correctionWords(preview, TZ).blocked).toBe(
      "Results are confirmed. Reopen the results before correcting a match.",
    );
    expect(correctionReady(preview, "Score entered wrong")).toBe(false);
  });

  it("keeps choices across a new preview and drops the ones it no longer needs", () => {
    let choices = setChoice([], "pe-third", "stand");
    choices = setChoice(choices, "pe-third", "replay");
    expect(choices).toEqual([{ matchId: "pe-third", choice: "replay" }]);
    // Still asked for (no choice sent yet): kept.
    expect(
      reconcileChoices(choices, previewCorrectionPreview(semi, flipped, [])),
    ).toEqual(choices);
    // Applied by the preview: kept.
    expect(
      reconcileChoices(
        choices,
        previewCorrectionPreview(semi, flipped, choices),
      ),
    ).toEqual(choices);
    // The result no longer changes the winner: the choice is dropped.
    expect(
      reconcileChoices(choices, previewCorrectionPreview(semi, same, choices)),
    ).toEqual([]);
    expect(
      reconcileChoices(
        [...choices, { matchId: "other", choice: "stand" }],
        previewCorrectionPreview(semi, flipped, choices),
      ),
    ).toEqual(choices);
  });

  it("says what a correction did", () => {
    const preview = previewCorrectionPreview(semi, flipped, []);
    expect(
      correctionDoneWords({
        correctionId: "c",
        match: { ...semi, score: { sets: flipped.sets } },
        revision: 2,
        downstream: preview.downstream,
        replays: [{ voidedMatchId: "a", replayMatchId: "b" }],
        ratingRecomputed: true,
        predictionsResettled: 2,
        notices: { sent: 6, notConfigured: 0, skipped: 1 },
      }),
    ).toBe(
      "Semi-final 1 corrected to 18-21, 19-21. 1 match will be played again. 6 people told, 1 not sent (blocked or no guardian). Duna Rating was worked out again. 2 predictions settled again.",
    );
  });

  it("writes the correction log", () => {
    expect(correctionLogRows(previewCorrections("open"), TZ)).toEqual([
      {
        id: "pe-correction-1",
        title:
          "Open Pool A, match 2 · Noa Williams / Kai Ortega v Ana Lim / Lena Brooks",
        change: "12-21, 14-21 → 21-12, 21-14",
        reason: "Teams swapped on the score sheet.",
        details: ["4 teams affected", "Duna Rating worked out again"],
        by: "Dana Cole, Dec 1, 3:32 PM",
      },
    ]);
    expect(correctionLogRows({ corrections: [] }, TZ)).toEqual([]);
  });
});

describe("finishing and confirming", () => {
  it("blocks finishing while a match is in play", () => {
    const preview = {
      ...previewFinishPreview("live"),
      inPlay: [semi],
      canFinish: false,
    };
    const view = finishView(preview, true);
    expect(view.blocked).toBe(true);
    expect(view.ready).toBe(false);
    expect(view.blockedWords).toBe(
      "1 match is still in play. End or stop it before finishing the event.",
    );
    expect(view.inPlay).toEqual([
      "Open Semi-final 1: Ortega / Lim v Haas / Brandt",
    ]);
  });

  it("needs the explicit choice to leave matches unplayed", () => {
    const preview = previewFinishPreview("live");
    const before = finishView(preview, false);
    expect(before.blocked).toBe(false);
    expect(before.leaveLabel).toBe(
      "Leave 2 matches unplayed: their teams get no final place",
    );
    expect(before.ready).toBe(false);
    expect(before.hint).toBe(COPY.finish.leaveHint);
    expect(before.needsDecision).toHaveLength(1);
    const after = finishView(preview, true);
    expect(after.ready).toBe(true);
    expect(after.hint).toBeUndefined();
  });

  it("finishes at once when every match is decided", () => {
    const view = finishView(
      { ...previewFinishPreview("live"), undecided: [], needsDecision: [] },
      false,
    );
    expect(view.ready).toBe(true);
    expect(view.leaveLabel).toBeUndefined();
  });

  it("does not offer finishing an event that is not live", () => {
    const view = finishView(previewFinishPreview("finished"), false);
    expect(view.blocked).toBe(true);
    expect(view.blockedWords).toBe(COPY.finish.notLive);
  });

  it("lists the placings a confirmation fixes, shared places marked", () => {
    const view = confirmView(previewConfirmPreview("finished"));
    expect(view.ready).toBe(true);
    expect(
      view.divisions[0]!.placings.map(
        (row) => `${row.place}${row.shared ? " shared" : ""} ${row.team}`,
      ),
    ).toEqual([
      "1st Ortega / Lim",
      "2nd Stone / Reyes",
      "3rd shared Haas / Brandt",
      "3rd shared Mara Lewis / Theo Park",
    ]);
    // The place chip is drawn from the number, not the word.
    expect(view.divisions[0]!.placings.map((row) => row.placeNumber)).toEqual([
      1, 2, 3, 3,
    ]);
    const blocked = confirmView({
      ...previewConfirmPreview("finished"),
      needsDecision: [semi],
      canConfirm: false,
      divisions: [
        { ...previewConfirmPreview("finished").divisions[0]!, unplaced: 2 },
      ],
    });
    expect(blocked.ready).toBe(false);
    expect(blocked.hint).toBe(COPY.confirm.blockedHint);
    expect(blocked.divisions[0]!.unplaced).toBe(
      "2 teams have no final place: a match of theirs was never played.",
    );
  });

  it("says what finishing, confirming and reopening did", () => {
    expect(
      finishDoneWords({
        phase: "finished",
        finishedAt: "2026-12-01T20:00:00.000Z",
        leftUndecided: 2,
        scorekeepersEnded: 1,
      }),
    ).toBe(
      "The event is finished. Scoring is closed. 2 matches were left unplayed. 1 scorekeeper was told their turn ended.",
    );
    expect(
      confirmDoneWords({
        phase: "confirmed",
        version: 2,
        confirmedAt: "2026-12-01T20:00:00.000Z",
        teamsPlaced: 8,
        prizeAwards: 4,
        prizeAwardsToReview: 1,
        notices: { sent: 16, notConfigured: 0, skipped: 0 },
      }),
    ).toBe(
      "Results are confirmed. 8 teams placed. 4 prize awards recorded as owed. No money moved. 1 award marked paid needs a look. 16 people told.",
    );
    expect(reopenDoneWords({ phase: "live", version: 1 })).toContain(
      "play has resumed",
    );
    expect(reopenDoneWords({ phase: "finished", version: 1 })).toContain(
      "reopened for correction",
    );
  });
});

describe("prize awards", () => {
  it("shows the pool, the table and the awards with their status", () => {
    const view = prizeView(
      previewPrizes("classic", "confirmed", true),
      TZ,
      true,
    );
    expect(view.notice).toBe(
      "The club pays winners itself. Duna records who is owed what; marking an award paid moves no money.",
    );
    expect(view.showsAwards).toBe(true);
    expect(view.awardsNote).toBeUndefined();
    const open = view.divisions[0]!;
    expect(open.pool).toBe("$950.00");
    expect(open.poolNote).toBe("Fixed");
    expect(open.table).toEqual([
      { places: "1st", amount: "$500.00" },
      { places: "2nd", amount: "$250.00" },
      { places: "3rd to 4th", amount: "$100.00" },
    ]);
    expect(open.fees).toBeUndefined();
    expect(open.awards[0]).toEqual({
      id: "pe-award-1",
      team: "Ortega / Lim",
      place: "1st",
      placeNumber: 1,
      amount: "$500.00",
      split: ["Ortega $250.00", "Lim $250.00"],
      status: "paid",
      statusText: "Marked paid",
      paidLine: "By Dana Cole, Dec 1, 8:15 PM. Cash at the event.",
      action: "mark-not-paid",
    });
    expect(open.awards[1]).toMatchObject({
      team: "Stone / Reyes",
      status: "owed",
      statusText: "Owed",
      action: "mark-paid",
    });
  });

  it("offers no action to a viewer who may only read, and none on a void award", () => {
    const answer = previewPrizes("classic", "confirmed", true);
    // Awards exist on confirmed results: each carries its place for the medal.
    expect(
      prizeView(answer, TZ, true).divisions[0]!.awards.map(
        (row) => `${row.placeNumber}:${row.place}`,
      ),
    ).toEqual(
      answer.awards!.map((award) => `${award.place}:${ordinal(award.place)}`),
    );
    const read = prizeView(answer, TZ, false);
    expect(read.divisions[0]!.awards.every((row) => !row.action)).toBe(true);
    const voided = prizeView(
      {
        ...answer,
        awards: answer.awards!.map((award, index) =>
          index === 1
            ? { ...award, status: "void" as const }
            : index === 0
              ? { ...award, paidBeforeCorrection: true }
              : award,
        ),
      },
      TZ,
      true,
    );
    const rows = voided.divisions[0]!.awards;
    expect(rows.at(-1)).toMatchObject({
      status: "void",
      statusText: "No longer stands",
    });
    expect(rows.at(-1)!.action).toBeUndefined();
    expect(rows[0]!.flag).toBe("Marked paid before a correction: check it");
  });

  it("shows a percentage pool as projected, with fee totals only when sent", () => {
    const money = prizeView(previewPrizes("open", "live", true), TZ, true);
    expect(money.total).toBe("$320.00 projected");
    expect(money.divisions[0]!.poolNote).toBe(
      "50% of entry fees. Projected at 8 entries",
    );
    expect(money.divisions[0]!.fees).toEqual([
      { label: "Entries counted", value: "8" },
      { label: "Entry fees collected", value: "$720.00" },
      { label: "Refunded", value: "$80.00" },
      { label: "Counted for the pool", value: "$640.00" },
    ]);
    expect(money.awardsNote).toBe(
      "Awards are recorded when results are confirmed.",
    );
  });

  it("shows a refused division's words and nothing else", () => {
    const juniors = prizeView(previewPrizes("open", "live", true), TZ, true)
      .divisions[1]!;
    expect(juniors.refusal).toContain("adult divisions only");
    expect(juniors.pool).toBeUndefined();
    expect(juniors.table).toEqual([]);
    expect(juniors.awards).toEqual([]);
  });

  it("renders nothing money-like when the answer has no awards and no fees", () => {
    for (const event of ["open", "classic"] as const) {
      const answer = previewPrizes(event, "confirmed", false);
      expect("awards" in answer).toBe(false);
      expect(answer.divisions.some((division) => "fees" in division)).toBe(
        false,
      );
      const view = prizeView(answer, TZ, true);
      expect(view.showsAwards).toBe(false);
      expect(view.awardsNote).toBeUndefined();
      for (const division of view.divisions) {
        expect(division.awards).toEqual([]);
        expect(division.fees).toBeUndefined();
        expect("fees" in division).toBe(false);
      }
      expect(JSON.stringify(view)).not.toMatch(
        /Owed|Marked paid|collected|Refunded|\$0\.00/,
      );
    }
  });

  it("marks an award paid and owed again in a preview", () => {
    const answer = previewPrizes("classic", "confirmed", true);
    const paid = previewMarkAward(
      answer,
      "pe-award-2",
      true,
      "Cheque",
      "2026-12-01T21:00:00.000Z",
    );
    expect(prizeView(paid, TZ, true).divisions[0]!.awards[1]).toMatchObject({
      status: "paid",
      paidLine: "By You, Dec 1, 9:00 PM. Cheque.",
    });
    const owed = previewMarkAward(paid, "pe-award-2", false, undefined, "");
    expect(owed.awards![1]!.status).toBe("owed");
    expect(owed.awards![1]!.markedPaid).toBeUndefined();
  });
});

describe("members-only entry", () => {
  it("writes each rule in a line", () => {
    expect(
      entryRuleLine("Open", {
        access: "members_only",
        memberships: ["Club membership", "Founders"],
        teamRule: "every_player",
      }),
    ).toBe("Open: members only (Club membership, Founders), every player");
    expect(
      entryRuleLine("Masters", {
        access: "members_only",
        memberships: [],
        teamRule: "captain_only",
      }),
    ).toBe("Masters: members only (any membership), the captain only");
    expect(
      entryRuleLine("Whole event", {
        access: "everyone",
        memberships: [],
        teamRule: "every_player",
      }),
    ).toBe("Whole event: everyone");
  });

  it("lists the rules and the people already let in", () => {
    const view = entryView(previewEntryAccess("open"), TZ);
    expect(view.openToAll).toBe(false);
    expect(view.lines).toEqual([
      "Whole event: everyone",
      "Open: members only (Club membership, Founders), every player",
    ]);
    expect(view.exceptions).toEqual([
      {
        personId: "pe-person-rivera",
        name: "Nico Rivera",
        detail: "Guest of a member. Dec 1, 2:02 PM",
      },
    ]);
  });

  it("says when entry is open to everyone and still lists exceptions", () => {
    const open = previewSetException(
      previewEntryAccess("classic"),
      previewPeople[1]!,
      true,
      "Trial visit",
      "2026-12-01T10:00:00.000Z",
    );
    const view = entryView(open, TZ);
    expect(view.openToAll).toBe(true);
    expect(view.exceptions).toHaveLength(1);
    expect(
      entryView(
        previewSetException(open, previewPeople[1]!, false, "x", ""),
        TZ,
      ).exceptions,
    ).toEqual([]);
  });

  it("finds people by name and leaves out those already let in", () => {
    expect(filterPeople(previewPeople, "n", new Set())).toEqual([]);
    expect(
      filterPeople(previewPeople, "ri", new Set()).map((p) => p.name),
    ).toEqual(["Nico Rivera"]);
    expect(
      filterPeople(previewPeople, "ri", new Set(["pe-person-rivera"])),
    ).toEqual([]);
    expect(
      filterPeople(previewPeople, "elena cr", new Set()).map((p) => p.name),
    ).toEqual(["Elena Cruz"]);
  });
});

describe("copy", () => {
  const strings: string[] = [];
  const walk = (value: unknown): void => {
    if (typeof value === "string") strings.push(value);
    else if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === "object")
      Object.values(value).forEach(walk);
  };
  walk(COPY);
  for (const event of ["open", "classic"] as const) {
    walk(
      decidedGroups(previewDivisions(event), TZ).map((g) =>
        g.rows.map((r) => [r.line, r.corrected]),
      ),
    );
    walk(correctionLogRows(previewCorrections(event), TZ));
    walk(entryView(previewEntryAccess(event), TZ));
    for (const money of [true, false])
      walk(prizeView(previewPrizes(event, "confirmed", money), TZ, money));
  }
  for (const choices of [
    [],
    [{ matchId: "pe-third", choice: "replay" as const }],
    [{ matchId: "pe-third", choice: "stand" as const }],
  ])
    walk(correctionWords(previewCorrectionPreview(semi, flipped, choices), TZ));
  walk(
    correctionWords(
      previewCorrectionPreview(
        pool,
        { kind: "score", sets: [[10, 21]] },
        [],
        true,
      ),
      TZ,
    ),
  );
  walk(finishView(previewFinishPreview("live"), false));
  walk(
    finishView(
      { ...previewFinishPreview("live"), inPlay: [semi], canFinish: false },
      false,
    ),
  );
  walk(confirmView(previewConfirmPreview("finished")));
  walk(reopenDoneWords({ phase: "live", version: 1 }));
  walk(reopenDoneWords({ phase: "finished", version: 1 }));

  it("has no em dash, no en dash and no vendor name", () => {
    expect(strings.length).toBeGreaterThan(150);
    for (const text of strings) {
      expect(text).not.toMatch(/[–—]/);
      expect(text).not.toMatch(
        /stripe|workos|neon|vercel|cloudflare|mux|expo|twilio|sendgrid|postgres|trpc/i,
      );
    }
  });

  it("writes Duna Rating as two words and never calls prize money a payout", () => {
    for (const text of strings) {
      expect(text).not.toMatch(/sandrating|sand-rating|duna-rating/i);
      expect(text).not.toMatch(/payout/i);
      expect(text).not.toMatch(/Duna (will )?pays?\b/);
    }
  });

  it("is in sentence case", () => {
    for (const text of [
      ...Object.values(COPY.rows).map((row) => row.title),
      COPY.finish.verb,
      COPY.confirm.verb,
      COPY.reopen.verb,
      COPY.correct.verb,
      COPY.entry.verb,
    ])
      expect(text).toMatch(/^[A-Z][^A-Z]*$/);
  });

  it("names the example events and helpers", () => {
    expect(previewEventFor("live")).toBe("open");
    expect(previewEventFor("confirmed")).toBe("classic");
    expect(ordinal(1)).toBe("1st");
    expect(ordinal(2)).toBe("2nd");
    expect(ordinal(3)).toBe("3rd");
    expect(ordinal(11)).toBe("11th");
    expect(ordinal(22)).toBe("22nd");
    expect(scoreWords({ sets: [], forfeit: true })).toBe("Forfeit");
  });
});
