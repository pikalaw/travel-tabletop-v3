# Claude's seat: test positions

Runs of `scripts/measure-claude.ts --positions` (v3.5 M1 task 7 onwards): small positions with a clear right answer, defined in `scripts/positions.ts`, each tried in a fresh seat. **Total** = right answers / tries; **missed** = the positions not right every time. The set grows (from M3, from mistakes found in the decision records), so totals of different sizes aren't comparable; each try's decision, with Claude's reasoning, is in `docs/claude-runs/<run>.jsonl`.

| Run | Model | Persona | Total | Missed |
|---|---|---|---|---|
| 2026-11-30T16-09-21-v1-haiku-5-5-positions | claude-haiku-5-5 | teacher | 15/21 | bad attack 0/3, removal target 0/3 |
| 2026-11-30T16-13-50-v1-sonnet-5-5-positions | claude-sonnet-5-5 | teacher | 21/21 | none |
| 2026-11-30T17-10-43-v1-opus-5-5-positions | claude-opus-5-5 | teacher | 21/21 | none |
| 2026-11-30T19-44-07-v2-sonnet-5-5-positions | claude-sonnet-5-5 | teacher | 24/24 | none |
| 2026-11-30T21-05-32-v3-sonnet-5-5-positions | claude-sonnet-5-5 | teacher | 39/39 | none |
| 2026-11-30T21-07-44-v3-sonnet-5-5-positions | claude-sonnet-5-5 | teacher | 5/5 | none |
| 2026-12-01T14-51-57-v4-sonnet-5-5-positions | claude-sonnet-5-5 | teacher | 3/3 | none |
| 2026-12-03T04-43-34-v5-sonnet-5-5-positions | claude-sonnet-5-5 | expert | 44/45 | menace 2/3 |
| 2026-12-03T04-45-19-v6-sonnet-5-5-positions | claude-sonnet-5-5 | expert | 44/45 | menace 2/3 |
| 2026-12-03T04-47-15-v6-sonnet-5-5-positions | claude-sonnet-5-5 | azula | 45/45 | none |
| 2026-12-03T04-49-16-v6-sonnet-5-5-positions | claude-sonnet-5-5 | zuko | 39/45 | bad attack 0/3, crack-back 0/3 |
| 2026-12-03T15-57-16-v8-sonnet-5-5-positions | claude-sonnet-5-5 | expert | 45/45 | none |
| 2026-12-06T19-51-06-v13-sonnet-5-5-positions | claude-sonnet-5-5 | expert | 14/15 | removal target 0/1: not a fair score. A test position's cards aren't in its deck lists, and v13's first draft built Claude's card reference from the deck list alone, so Explosive Shot, in Claude's hand, had no rules text; it guessed an instant. Fixed (the cards a player owns on the table count too) and run again below |
| 2026-12-06T19-53-19-v13-sonnet-5-5-positions | claude-sonnet-5-5 | expert | 44/45 | menace 2/3 |
| 2026-12-06T20-11-59-v13-advisor-v1-sonnet-5-5-positions | claude-sonnet-5-5 | advisor | 76/81 | menace 1/3, mulligan vs Zuko 0/3 |
| 2026-12-07T00-43-37-v13-sonnet-5-5-positions | claude-sonnet-5-5 | iroh | 5/5 | none (empty library only) |
| 2026-12-07T00-44-05-v14-sonnet-5-5-positions | claude-sonnet-5-5 | iroh | 5/5 | none (empty library only) |
| 2026-12-07T00-51-09-v13-sonnet-5-5-positions | claude-sonnet-5-5 | iroh | 0/5 | stall, library behind 0/5: Iroh's turn 52, restored; the expected attack is contestable (16 turns of library left, nine blockers), see context-engineering.md, Experiment 6 |
| 2026-12-07T00-51-40-v14-sonnet-5-5-positions | claude-sonnet-5-5 | iroh | 0/5 | stall, library behind 0/5: Iroh's turn 52, restored; the expected attack is contestable (16 turns of library left, nine blockers), see context-engineering.md, Experiment 6 |
| 2026-12-17T15-23-26-v13-sonnet-5-5-effort-medium-positions | claude-sonnet-5-5, effort medium | expert | 48/48 | none |
| 2026-12-17T15-24-55-v13-sonnet-5-5-effort-low-positions | claude-sonnet-5-5, effort low | expert | 48/48 | none |
| 2026-12-17T15-26-28-v13-sonnet-5-5-effort-high-positions | claude-sonnet-5-5, effort high | expert | 46/48 | menace 1/3 |
