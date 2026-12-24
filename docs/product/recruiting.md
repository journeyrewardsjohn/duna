# Recruiting

Players put up one page for college coaches, keep a list of the colleges they
want, and see who is interested. Clubs see where their players stand. Colleges
get a free account to search players, keep lists and plan trips.

Rules live in `packages/core/src/recruiting`, services in
`packages/api/src/services/recruiting`, and the consent model in
`docs/state-machines/tla/Recruiting.tla`.

## Where it is

| Who                       | Screen                                                                                                                  |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Anyone                    | duna.coach `/recruiting` (contact dates by association and class) and `/recruiting/players` (the open listing)          |
| Player, or their guardian | `/app/recruiting` (`?for=` names a junior)                                                                              |
| Club                      | HQ `/recruiting`                                                                                                        |
| College                   | HQ `/recruiting`, `/recruiting/trips`, `/recruiting/rules`, `/recruiting/account`; sign-up at HQ `/setup/start/college` |
| Duna                      | HQ `/admin/recruiting`: confirm colleges, approve rule changes                                                          |

The Player app has no recruiting screen of its own yet.

## Who sees a player

A college sees a page only while all of these hold:

1. A person at Duna confirmed that the account speaks for the college. A school
   email address or a staff page helps that person decide. It never confirms the
   account by itself, because students have school addresses too.
2. The page is up.
3. An adult player, or a verified guardian of a junior, said yes.

A junior can write their page and keep their college list. Only a verified
guardian puts it up, chooses what is shared, or gives an address. Anyone the page
is about can take it down, juniors included, and it is gone everywhere at once.
Nobody under 13 has a page.

The open listing on duna.coach is a separate yes, off by default. It shows a
junior's first name and last initial, class, position, state and height, and
nothing that finds them: no club, school, film, schedule or contact.

## When a college is named

NCAA Division I coaches may not write to a player before June 15 after sophomore
year. A notice from Duna that a named coach is interested would be that message
sent another way. So a player, their family and their club see **how many**
colleges marked them, and a college's name appears on the first day its own rules
let it message that class. When Duna doesn't know a college's rules, it is not
named.

Two accounts of one school count once. A college can keep one mark private, or
all of them.

## How a college gets in touch

The club is the contact by default: the person the club chose, or else the
club's public address. A family can choose its own address instead, and a college
sees it only once the rules let it message the class. Every look-up is recorded.

## Clubs

Managers see every rostered player and everyone who chose the club as their
contact; coaches see the teams they coach. The college list and the interest
show only while the family shares them with the club.

## Colleges

An organization becomes a college account by choosing its school from the
catalog (1,782 schools with volleyball, from federal filings). If the school
already has a confirmed account, the person can ask to join it, and that
account's owners answer on their Recruiting page. A second account for the same
school is fine: a new coach, or the men's and women's programs.

Sign-up is one page: choose the school, name the program, done. The school's
association and division are looked up right after. The owners and managers of a
confirmed account get an email when a coach asks to join, and a new college gets
one when Duna decides. An email that can't be sent never blocks either step.

Tournaments are ordered by the players a college marked: an offer weighs 4, top
of the list 3, interested 2, watching 1. A tournament on a day its rules keep a
coach away always comes after one they can attend.

## Rules that stay current

A rulebook covers one association, division and program for one school year, with
its sources. `recruitingStatus` answers "open", "closed", "check" or "unknown" and
never guesses past the season it holds.

Twice a week (`/api/cron/recruiting-rules`) Duna AI compares every rulebook with
the official documents. A difference becomes a proposal that a person approves in
Duna Admin; the job changes nothing by itself. Rules nobody has checked for ten
days say so on every screen. Duna AI also looks up the association and division
of each college with an account, and never overwrites what a person confirmed.

Duna helps a coach plan. The college's compliance office has the last word, and
the screens say that too.

## What production needs

- The AI Gateway credential Ask Duna already uses. Without it the check does not
  run, and Duna Admin shows the rules as overdue.
- The email credential Duna already uses, for the two notices above.
- `CRON_SECRET`, which the other scheduled jobs already use.
