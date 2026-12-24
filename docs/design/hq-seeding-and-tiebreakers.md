# HQ: seeding, who advances, and pool tiebreakers

John, 22 December 2026: "We need a way to clearly define how seeding will work AND then after pool play how seeding will work and what the tie breakers are going to be. Default should be matches won, then sets won, then point differential, then head to head, then point differential head to head, then point differential similar opponents (optional), then coin flip usually OR golden set (they play). These are all options to be set. Sometimes … it may define WHO makes it out of pool play … Sometimes you can not lose (aka not make it out of pool) on points, so you would play a tiebreaker set to "X" points … maybe … a full tiebreaker match (2 out of 3 games)."

Checked against production (`6266046`). The play-off rule is modelled in `docs/state-machines/tla/PoolCut.tla`. The prototype is the **Seeding and advancing** step of the tournament in the HQ prototype.

## What HQ does today

| Question                            | Today                                                                                                                                                                                                                                   | Where                                                   |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Seeding into pools                  | A choice per event: first to pay, Duna Rating, best 8 results, 52-week peak, or the director. Then Recalculate and Finalize seeds.                                                                                                      | `studio-model.ts` `SEEDING_WORDS`, `event-division.tsx` |
| How many leave each pool            | One number for every pool ("teams advancing").                                                                                                                                                                                          | `poolPlay.teamsAdvancing`, `advancePerPoolOf`           |
| Seeding the bracket after pools     | Fixed. Pool winners take the top seeds in pool order. The next places are crossed so a winner meets another pool's qualifier, and two teams from one pool go in opposite halves (A1 v B4, B2 v A3, B1 v A4, A2 v B3).                   | `generatePoolPlayoff`                                   |
| Pool tiebreakers                    | Fixed for every event, never shown as a setting. The order is matches won, then head to head, set ratio, point ratio, points scored, fewest forfeits, then a coin flip. The coin flip is a hash of the team id, not a toss anyone sees. | `defaultPoolTiebreakers`, `computeStandings`            |
| A tie at the advancement line       | Always broken by points, then the hashed coin flip. Nobody plays it off. TLA+ `poolcut-asbuilt-*` fails `NeverOutOnPoints`.                                                                                                             |                                                         |
| Three teams tied                    | Head to head is a mini-table among teams level on wins. The list is not started again when a three-way tie becomes a two-way one.                                                                                                       | `computeStandings`                                      |
| Best third-placed teams (wildcards) | Not possible.                                                                                                                                                                                                                           |                                                         |

## The design: four settings, one place

All four settings live in one step, **Seeding and advancing**. Each is set per division, has a default, and is shown to players on the event page before they register. Each setting can be changed until the first pool match starts, which is when it locks. When a later change would move a team, HQ says which team before saving.

### 1. Seeding into pools

These are the methods that already exist: Duna Rating (the default), best 8 results, 52-week peak, first to pay, or by hand. Two things are new:

- A **same-club rule**: keep two teams from one club apart where the seeds allow.
- A **preview** of the pools the rule makes.

### 2. Who comes out of pool play

- **Teams from each pool**: 1, 2 or 3, or all of them (every team plays the bracket).
- **Wildcards** (optional): "and the best N teams in place X across all pools". For example, 3 pools of 4 send 2 each plus the 2 best third-placed teams, which makes a bracket of 8. Wildcards are ranked across pools with the same list (see 4). The "similar opponents" step matters most here.
- HQ shows the result in words: "8 teams go to the bracket: 2 from each pool and the 2 best third places. 4 teams finish in pools."

### 3. Seeding the bracket after pools

There are two methods:

- **By pool place** (the default, and what HQ does today). All the pool winners are seeded first, then all the second places, and so on. Within each place, pools are ordered by the list in 4, or by pool letter if the director prefers. Teams from the same pool go in opposite halves.
- **Re-seed everyone**: every qualifier is ranked on one table by the list in 4, from 1 to N.

There is one option on top: **avoid a first-round rematch** from the same pool. It is on by default, and HQ moves the lower seed by as little as it can. The bracket step shows the seeded bracket with each team's seed and where it came from ("A1", "Best 3rd").

### 4. Ranking a pool: the tiebreak list

John's default, in order:

1. Matches won
2. Sets won
3. Point differential
4. Head to head
5. Point differential head to head
6. Point differential against similar opponents (optional; off by default)
7. A coin flip on the desk, or a golden set they play (the director picks which)

How the list is applied:

- **Ties of three or more.** Each step is applied to the whole group that is tied. When the group splits, the list starts again from the top for every smaller group that is still tied. Head to head counts only when every tied team has played every other.
- **Head to head between two teams** is their match. Point differential head to head is the points in the matches among the tied teams.
- **Similar opponents** is point differential in matches against opponents all the tied teams played. It is meant for wildcards across pools and for pools left uneven by a withdrawal. Within a full round robin it adds little.
- **A forfeit** counts as a loss 0 sets to 2 and as 0–21 in points, or it is left out of points. The director picks which.
- **The coin flip** is done on the desk and recorded with who tossed it. It is never a hidden hash.
- The director can reorder the list, turn steps off, or swap sets won for set ratio when pools have different sizes.

### The advancement line: no one goes out on points

The line is the place between the last team that advances and the first that doesn't. This setting is on by default:

> **A tie at the line is played off.** Only earned results decide who advances: matches won, sets won and head to head. If teams are still tied at the line, they play off. Points (and the coin) still order teams on the same side of the line, for seeding.

Play-off formats:

- **One set to 15** (the default), win by 2.
- **One set to X**, with a cap if the director sets one.
- **Best of 3** (21, 21, 15).
- For three teams tied for fewer spots: a **mini round robin** of single sets to X. If it ends circular, the points within the play-off decide, then the coin.

The flow on the day:

1. The last pool match ends. Duna finds the tie at the line and puts it on **Needs you**: "Kona Wind and Shorebreak are tied for the last place out of Pool B. Play off: one set to 15." The bracket slots for that pool show "Winner of the Pool B play-off".
2. The play-off is a real match. It is called to the pool's court, scored like any other match, and given a ref by the same rules.
3. When it ends, the winner takes the slot and the bracket is seated. A play-off decides the line only. It never changes the pool's results or points.
4. If a correction changes who is tied before the bracket starts, the play-off is set aside and a new one is made. A correction after the bracket started is handled like any other: replay or let it stand.
5. Planning: Courts and times keeps a play-off slot (20 minutes for a set to 15) after each pool's last match. The quarterfinal times allow for it.

There is also an option to play off a tie for **first place** when it decides a bye.

## What the TLA+ checks say

`PoolCut.tla`: a pool of four, one or two teams advancing, the engine resolving the pool, the play-off, and one correction before or after the bracket starts.

| Check                                          | Result                                                                                                                                                                                                               |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `poolcut-fixed-adv1`, `poolcut-fixed-adv2`     | pass: nobody goes through or out on points, the right number advance, and the pool is always resolved                                                                                                                |
| `poolcut-asbuilt-adv1`, `poolcut-asbuilt-adv2` | violate `NeverOutOnPoints`: today a tie at the line is broken by points or the hashed coin                                                                                                                           |
| `poolcut-nostale-*`                            | pass in this bound. With wins and head to head only, one correction can't move a pool of four from one tie to a different one. The guard against a stale play-off stays in the design for larger pools and sets won. |

## What changes in code

- `Tiebreaker` gains `sets-won`, `point-difference`, `head-to-head-points`, `similar-opponents`, `desk-coin` and `play-off`. The current ratio steps stay as options. `computeStandings` applies the list group by group, starting again when a group splits.
- `PoolRule` gains `advanceLine: "play-off" | "points"`, `playOffFormat`, `wildcards`, `bracketSeeding: "pool-place" | "reseed"` and `avoidRematch`. `generatePoolPlayoff` takes the bracket seeding and the wildcards.
- `resolveCompetition` emits a play-off match when a pool closes with a tie at the line. It holds the pool's `pool-rank` sources until that match is decided, and voids the play-off when a correction changes who is tied.
- `defaultPoolTiebreakers` becomes John's default. Existing events keep the rule they were created with, written into each division's settings, so standings that are already shown never change.
