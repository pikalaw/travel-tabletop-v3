# Claude's seat: measurements

Runs of `scripts/measure-claude.ts` (v3.5 implementation plan, M1 task 6 onwards). Prices as of 2026-11-29. Each run's decisions, with what Claude saw, its reasoning and its answer, are in `docs/claude-runs/<run>.jsonl`.

Columns: **cost** per game; **cache** = share of input tokens read from the cache; **s/call** = average seconds per API call; **wait/turn** = what a person waits per game turn for Claude, timing mask included; **wait/turn, pass-ahead** = the same with passing ahead simulated (meaningful for v1 runs only: from prompt v2, Claude passes ahead for real, so its saving is already in wait/turn); **wait/game** in minutes; **decisions** = asked / skipped (one answer) / default (no question for the kind) / answered on the retry / fallback (the safe default), with any answered step by step after two refusals; **passed ahead** = announcements (from v2). Decisions with a refused answer are also in `docs/claude-runs/<run>.errors.jsonl`.

| Run | Model | Persona | Opponent | Games | Claude won | Cost/game | Cache | s/call | Wait/turn | Wait/turn, pass-ahead | Wait/game | Decisions a/s/d/r/f | Passed ahead |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 2026-11-30T16-10-03-v1-haiku-5-5-simple | claude-haiku-5-5 | teacher | simple | 3 | 3/3 | $0.017 | 96% | 1.4 s | 6.4 s | 5.4 s | 2.0 min | 122/100/15/0/0 | — |
| 2026-11-30T16-14-59-v1-sonnet-5-5-simple | claude-sonnet-5-5 | teacher | simple | 3 | 3/3 | $0.293 | 96% | 2.5 s | 12.4 s | 9.7 s | 3.8 min | 115/110/22/1/0 | — |
| 2026-11-30T17-11-57-v1-opus-5-5-simple | claude-opus-5-5 | teacher | simple | 2 | 1/2 | $0.498 | 95% | 3.0 s | 13.8 s | 10.1 s | 4.3 min | 69/96/6/0/0 | — |
| 2026-11-30T19-45-19-v2-sonnet-5-5-simple | claude-sonnet-5-5 | teacher | simple | 3 | 3/3 | $0.423 | 97% | 2.0 s | 7.9 s | 7.9 s | 2.0 min | 171/0/0/1/0 | 40 |
| 2026-11-30T19-51-17-v2-sonnet-5-5-simple | claude-sonnet-5-5 | trash-talker | simple | 2 | 1/2 | $0.682 | 98% | 2.0 s | 7.9 s | 7.9 s | 2.8 min | 152/0/0/2/2 | 33 |
| 2026-11-30T20-18-32-v2-sonnet-5-5-simple | claude-sonnet-5-5 | trash-talker | simple | 2 | 2/2 | $0.469 | 97% | 1.9 s | 8.2 s | 8.2 s | 2.1 min | 124/0/0/4/0 | 18 |
