# Claude's seat: mistakes

Mistakes found in the decision records (`docs/claude-runs/`), one per line: what happened, the test position it became, and the change it led to (v3.5 M3). Mistakes of the app's own, where Claude played well and the app got in the way, are listed too: they cost games just the same.

## Claude's play

| Found | Run | Mistake | Position | Change |
|---|---|---|---|---|
| 2026-11-30 | v1 Haiku 5.5, positions | Attacked a 2/1 into an untapped 2/3 after reasoning it shouldn't: the answer came before the reasoning | bad attack | Prompt v2: reasoning first. Haiku dropped (one model) |
| 2026-11-30 | v1 Haiku 5.5, positions | Didn't cast removal with the mana to do it, on a turn-1 board it called odd | removal target | Positions rebuilt on turn 7 with a hidden opponent hand |
| 2026-11-30 | v1 Sonnet 5.5, games | One reasoning line mixed up two cards ("Cast Raven Eagle, exile Aang for a Clue"); the move was fine | none | none yet |
| 2026-11-30 | v2 Sonnet 5.5, games (30 sampled decisions read) | No clear mistakes. The records then had no board, so close calls (Battle Fan over Rocky Rebuke) couldn't be judged | none | Records keep the board Claude saw (M3) |
| 2026-12-01 | Lawrence's game (v4, teacher; won turn 16, all 52 decisions read) | Never recast its airbended Koala-Sheep (in exile turns 11 to 16); on turn 14 it passed with exactly the {2} to cast it. Its question said "for {2}{W}" | recast the airbended card (3/3 once fixed) | The app's: see below |
| 2026-12-01 | Lawrence's game | Turn 8: held back a 4/3 against an opponent tapped out with one 3/3 blocker (an even trade at worst). Passive, minor | none | none yet |

## The app's

| Found | Run | Mistake | Change |
|---|---|---|---|
| 2026-11-30 | v1 Sonnet 5.5 | Forced tool use isn't supported by Sonnet 5.5 | `tool_choice: auto`, strict tools; a text reply is a refusal |
| 2026-11-30 | v2 Sonnet 5.5, games | Crashing Wave for X = 0 (stun counters on tapped creatures, legal and clever) refused: an empty "up to X" slot was required | An "up to" slot may be empty (answer and fallback); prompt v3 |
| 2026-11-30 | v2 Sonnet 5.5, packet picks | Valid packets without play-or-draw fell back to random packets | Valid packets are kept, playing first; the question gives an example |
| 2026-11-30 | v2 Sonnet 5.5, trash-talker | Replies in plain text (3%), each a retry | Prompt v3: every answer, talk too, through the tool |
| 2026-12-01 | Lawrence's game | A cast option gave the printed cost, not what casting costs now: an airbended card read "for {2}{W}" where the engine charges {2} | Cast options give the cost now ("for {2} (instead of its mana cost {2}{W})"), as the person's prompt does |
| 2026-12-01 | Lawrence's game | Every stack line named its id twice ("Lightning Strike [o140] [o140]"); a target that had left play showed as a bare id | One id per line; a gone target is "a card that has left play, no longer a legal target" |
| 2026-12-01 | Lawrence's game | Four calls missed the cache entirely ($0.29 of the game's $0.58): the five-minute cache expired while Lawrence's turns ran long | The game's breakpoints keep an hour (2x input to write, not 1.25x) |

## The ceiling so far

Sonnet 5.5 with prompt v3 answers every single-decision test position right: 39/39 over 13 positions (lethal attacks, forced blocks, trades, trample, a trick after blocks, deathtouch, menace, a flash blocker), and 5/5 on one that looks a turn ahead (crack-back). Beating the scripted opponents saturated in M1. What's left to measure is play over a whole game, which needs a stronger opponent than the scripted ones: Claude itself (head to head), or a person.
