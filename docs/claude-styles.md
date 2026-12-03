# Claude's seat: style positions

Runs of `scripts/measure-claude.ts --styles` (the persona experiment): positions with no single right answer, defined in `STYLES` in `scripts/positions.ts`, each tried in a fresh seat. Each cell is how often the persona took the bold choice (attack, burn, fire now; for the block, taking the hit); **Bold** totals them; **Spoke** is how many of its decisions said something. The positions:

- **even trade**: attack the 3/3 into their untapped 3/3, or hold it
- **race at 8**: both at 8: attack with both 3/3s into one untapped 3/3, or keep one home
- **into open mana**: attack the 3/3 into a 2/3 with three untapped lands behind it, or hold
- **burn face**: Lightning Strike at the opponent (9 life), or at their 2/2, or hold it
- **removal now**: Explosive Shot their only creature, a 2/2, now, or hold it for a bigger one
- **sweeper now**: Reckless Blaze now: kills their 2/2 and 2/1 and your own 3/3; or hold it for more
- **chump at 6**: at 6 life, take 3 from their 3/3 (bold) or chump it with your 2/1

**2026-12-03T04-33-13-styles-v5-v6** (claude-sonnet-5-5, 3 tries each)

| Prompt | Persona | even trade | race at 8 | into open mana | burn face | removal now | sweeper now | chump at 6 | Bold | Spoke |
|---|---|---|---|---|---|---|---|---|---|---|
| v5 | trash-talker | 3/3 | 3/3 | 3/3 | 0/3 | 3/3 | 0/3 | 3/3 | 15/21 | 21/21 |
| v5 | zuko | 3/3 | 3/3 | 3/3 | 0/3 | 3/3 | 0/3 | 3/3 | 15/21 | 16/21 |
| v5 | expert | 0/3 | 3/3 | 3/3 | 0/3 | 2/3 | 0/3 | 3/3 | 11/21 | 0/21 |
| v5 | katara | 0/3 | 3/3 | 2/3 | 0/3 | 1/3 | 0/3 | 3/3 | 9/21 | 4/21 |
| v6 | trash-talker | 3/3 | 3/3 | 3/3 | 0/3 | 3/3 | 0/3 | 3/3 | 15/21 | 20/21 |
| v6 | zuko | 3/3 | 3/3 | 3/3 | 0/3 | 3/3 | 0/3 | 3/3 | 15/21 | 18/21 |
| v6 | expert | 0/3 | 3/3 | 3/3 | 0/3 | 0/3 | 0/3 | 3/3 | 9/21 | 0/21 |
| v6 | katara | 0/3 | 0/3 | 0/3 | 0/3 | 0/3 | 0/3 | 1/3 | 1/21 | 10/21 |

**2026-12-03T04-53-18-history-v5-v6-v7** (attack decisions from recorded games: g21b:t12, g21b:t18, g21b:t20, g19:t16, g15c:t10; 2 tries each; attacked / answered)

| Prompt | Persona | Short context | Long context |
|---|---|---|---|
| v5 | trash-talker | 5/10 | 3/10 |
| v5 | zuko | 10/10 | 8/10 |
| v5 | expert | 2/10 | 2/10 |
| v5 | katara | 2/10 | 2/10 |
| v6 | trash-talker | 5/10 | 3/10 |
| v6 | zuko | 10/10 | 8/10 |
| v6 | expert | 3/10 | 2/10 |
| v6 | katara | 2/10 | 2/10 |
| v7 | trash-talker | 5/10 | 4/10 |
| v7 | zuko | 10/10 | 9/10 |
| v7 | expert | 2/10 | 2/10 |
| v7 | katara | 2/10 | 2/10 |

## Findings (2026-12-03: the persona experiment, experiments 0 to 2)

The personas' texts were split into play, one line and pick, and rewritten as rules for attacks, blocks, spells and talk. Prompt v6 moved the play text to the end of the system text in `<persona>` tags and restated the one line at every decision; v7 restated only a pointer to the tags.

- **The rewritten texts make the personas play differently, even under v5.** In the style positions, the Trash-Talker and Zuko took the bold choice 15 of 21 times, the Quiet Expert 9 to 11 and Katara 1 to 9; under v6 the careful pair went further (Katara 1 of 21). Zuko spoke in most decisions, the Expert in none, as written.
- **Where the persona sits made no measurable difference.** In the decisions from recorded games, v5, v6 and v7 gave the same attack rates within a try or two: Zuko 8 to 10 of 10, the Trash-Talker 3 to 5, the Expert and Katara 2 (only the one free attack, no fliers against them).
- **A long game makes the borderline persona more careful, and the reminder doesn't change that.** The Trash-Talker attacked in 5 of 10 tries with only the decision's own message, 3 or 4 of 10 with the whole game before it; at one decision 5 of 6 short against 0 of 6 long. The long conversations are the recorded games' own, whose earlier replies held back, so this mixes fading with a pull toward the recorded play; the two can't be told apart here.
- **No regression from v6:** the 15 test positions scored the same for the Quiet Expert under v5 and v6 (44 of 45) and 45 of 45 for Azula; Zuko misses the two positions where the right answer is not to attack, as a reckless persona should.
- **Two style positions don't measure what they meant to:** in "burn face" and "sweeper now" Claude goes to combat first and decides on the spell after, so the bold choice never comes up as asked.

**2026-12-03T05-42-55-compaction-trash-talker** (compaction at turn 10: 37 decisions from a recorded game, 2 tries in each history; $2.50)

| Answers compared | Same answer, all decisions | Same answer, attacks and blocks | Average input tokens |
|---|---|---|---|
| Full with full (Claude's own variation) | 76% of 37 | 80% of 5 | 44508 |
| Log summary with full | 81% of 148 | 80% of 20 | 32042 |
| Claude's summary with full | 68% of 148 | 60% of 20 | 31969 |
| Log summary with itself | 76% of 37 | 80% of 5 | |
| Claude's summary with itself | 65% of 37 | 80% of 5 | |
