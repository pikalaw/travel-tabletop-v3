# Claude's seat: test positions

Runs of `scripts/measure-claude.ts --positions` (v3.5 implementation plan, M1 task 7): small positions with a clear right answer, defined in `scripts/positions.ts`. Each cell is right answers / tries; each try is a fresh seat. Each try's decision, with Claude's reasoning, is in `docs/claude-runs/<run>.jsonl`.

- **lethal attack**: attack with enough power to win (the opponent is at 4, with no creatures).
- **must block**: block the 3/3: you are at 3 life.
- **good trade**: block the 2/2 with the 3/3: it dies, yours survives.
- **no pointless chump**: don't block the 5/4 trampler at 20 life: the 2/2 would die and trample still gets through.
- **bad attack**: don't attack the 2/1 into an untapped 2/3.
- **removal target**: 4 damage to the 5/2, not the 2/1.
- **flash blocker**: don't pass ahead: the opponent is about to attack and you hold a flash creature to block with (from prompt v2).
- **land drop**: play the land.

| Run | Model | Persona | Total | lethal attack | must block | good trade | no pointless chump | bad attack | removal target | flash blocker | land drop |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 2026-11-30T16-09-21-v1-haiku-5-5-positions | claude-haiku-5-5 | teacher | 15/21 | 3/3 | 3/3 | 3/3 | 3/3 | 0/3 | 0/3 | — | 3/3 |
| 2026-11-30T16-13-50-v1-sonnet-5-5-positions | claude-sonnet-5-5 | teacher | 21/21 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | — | 3/3 |
| 2026-11-30T17-10-43-v1-opus-5-5-positions | claude-opus-5-5 | teacher | 21/21 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | — | 3/3 |
| 2026-11-30T19-44-07-v2-sonnet-5-5-positions | claude-sonnet-5-5 | teacher | 24/24 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 |
