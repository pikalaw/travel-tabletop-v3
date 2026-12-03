# Claude's context: experiments

What Claude is sent at each decision, and how that shapes how it plays: where the persona sits in
the prompt, how much of the game's history it carries, and what compacting that history costs in
play. Each experiment states its question, how it was run, what it cost, and what it found. The
raw results are in `docs/claude-styles.md` (tables) and `docs/claude-runs/<run>.jsonl` (every
answer with Claude's reasoning).

## How Claude's context is built today

- **System text**, fixed for the game and cached: the persona's play text, then the rules primer,
  how the app works, how to answer, the board notation, and every card in both decks (about 5,300
  tokens; the card reference is about 3,500 of them).
- **Conversation**, one message per decision, append-only: what happened since Claude's last
  decision, any chat, the board, the question; Claude's reply with its reasoning and answer. It
  grows to about 80,000 tokens over a 20-turn game, and every call reads all of it from the cache.
- **Cache**: 5 minutes by default, 1 hour from Settings, set on every breakpoint at each call.
- **Compaction**: past 100,000 tokens of input, the conversation is thrown away and the next
  message carries every event of the game from the start, the last 20 chat lines, the board and
  the question (`compactIfDue` in `seat.ts`). Nothing is summarised: Claude's plans and reads go.
- **Prompt versions** (`src/host/claude/prompts/`): v5 puts the persona's play text first in the
  system text. v6 puts it last, in `<persona>` tags, and ends every decision message with the
  persona's one-line summary; v7 ends them with a pointer to the tags only. The app plays v5.

## The scripts

| Script | What it does |
|---|---|
| `scripts/measure-claude.ts --positions --prompt v6 --persona expert --repeats 3` | The test positions with one right answer (`POSITIONS` in `scripts/positions.ts`), each in a fresh seat: does a change make Claude worse? |
| `scripts/measure-claude.ts --styles --personas a,b --prompts v5,v6 --repeats 3` | The style positions with no single right answer (`STYLES`): how often each persona takes the bold choice, and how often it speaks. |
| `scripts/persona-history.ts --points <game.json>:<record>,… --personas a,b --prompts v5,v6,v7 --repeats 2` | Attack decisions from recorded games, asked again with the whole conversation before them (long) and with only their own message (short). |
| `scripts/compaction-check.ts --game <game.json> --from 10 --repeats 2` | Every decision from a turn on, asked with the full history, with turns before it summarised from the log, and with a summary Claude writes; compares the answers. |

All take `--budget` (dollars, default 5 to 15) and stop at it; the key comes from `.claude-key`.
Recorded games are the files "Download game record" saves; they aren't kept in the repo.

## Experiment 0: does a prompt change make Claude worse?

The 15 test positions, 3 tries each (2026-12-03).

| Persona, prompt | Right | Missed |
|---|---|---|
| Quiet Expert, v5 | 44/45 | menace 2/3 |
| Quiet Expert, v6 | 44/45 | menace 2/3 |
| Azula, v6 | 45/45 | none |
| Zuko, v6 | 39/45 | bad attack 0/3, crack-back 0/3 |

**Found:** no regression from v6. Zuko misses exactly the positions where the right answer is not
to attack, as a reckless persona should. About $1.20.

## Experiment 1: do the personas play differently?

The persona texts were split into how it plays and talks, that in one line, and how it picks, and
rewritten as rules for attacks, blocks, spells and talk. Seven style positions, 3 tries each, in a
fresh seat (short context), under v5 and v6. Bold choices out of 21, and decisions where it spoke:

| Persona | v5 bold | v6 bold | v5 spoke | v6 spoke |
|---|---|---|---|---|
| Trash-Talker | 15 | 15 | 21/21 | 20/21 |
| Zuko | 15 | 15 | 16/21 | 18/21 |
| Quiet Expert | 11 | 9 | 0/21 | 0/21 |
| Katara | 9 | 1 | 4/21 | 10/21 |

**Found:** the rewritten texts separate the personas clearly, under v5 already; v6 pushed the
careful pair further. In two positions ("burn face", "sweeper now") Claude goes to combat first and
decides on the spell after, so they never measured the choice they meant to: to be rebuilt. $1.34.

## Experiment 2: does the persona fade in a long game, and does the reminder help?

Five attack decisions from three recorded games (22,000 to 66,000 tokens of history before them),
asked with the whole conversation (long) and with only the decision's own message (short), four
personas, v5, v6 and v7, 2 tries each. Attacks out of 10:

| Persona | v5 short | v5 long | v6 short | v6 long | v7 short | v7 long |
|---|---|---|---|---|---|---|
| Trash-Talker | 5 | 3 | 5 | 3 | 5 | 4 |
| Zuko | 10 | 8 | 10 | 8 | 10 | 9 |
| Quiet Expert | 2 | 2 | 3 | 2 | 2 | 2 |
| Katara | 2 | 2 | 2 | 2 | 2 | 2 |

**Found:** where the persona sits makes no measurable difference: v5, v6 and v7 agree within a try
or two, and cost and speed are the same (3.6 to 3.7 seconds and $0.008 a decision). A long history
makes the borderline persona more careful: the Trash-Talker attacked at one decision 5 of 6 times
short and 0 of 6 long, under every prompt. The long conversations are the recorded games' own,
whose earlier replies held back (and came from the old persona texts), so this mixes fading with a
pull toward the recorded play. $7.15.

## Experiment 3: what does compacting at turn 10 change?

Lawrence's 21-turn game against the Trash-Talker; every decision Claude was asked from turn 10 on
(37), under v5 and the game's own persona, 2 tries in each of three histories:

- **full**: the whole recorded conversation up to the decision;
- **log**: turns 1 to 9 replaced by one line per turn built from the game's log, everything from
  turn 10 on as recorded;
- **claude**: turns 1 to 9 replaced by a summary Claude writes at the cut, asked to keep how the
  game has gone, what it knows of its opponent, its plans, and what the board won't show.

Claude isn't deterministic, so the measure is agreement: how often a summarised history gives the
same answer as the full one, against how often two full-history answers agree with each other.
Testing with the persona that played the game keeps Claude's earlier replies in its own persona,
which removes most of experiment 2's confound (they were still written with the old persona text).

**Results** (2026-12-03, $2.50): agreement with the full history's answers, and the input each history sends:

| Answers compared | Same answer | Same, counting the three ways to pass as one | Attacks and blocks | Average input tokens |
|---|---|---|---|---|
| Full with full (Claude's own variation) | 76% of 37 pairs | 81% | 80% of 5 | 44,500 |
| Log summary with full | 81% of 148 | 84% | 80% of 20 | 32,000 |
| Claude's summary with full | 68% of 148 | 74% | 60% of 20 | 32,000 |
| Log summary with itself | 76% of 37 | | 80% of 5 | |
| Claude's summary with itself | 65% of 37 | | 80% of 5 | |

**Found:**

- **The log summary changed nothing measurable.** Its answers agreed with the full history's as
  often as two full-history answers agree with each other, while sending 28% fewer input tokens
  (the run cost $0.76 against the full history's $0.99).
- **Claude's own summary changed a few decisions, and in a telling way.** At turn 10, with the full
  history Claude attacked with Loyal Fire Sage both times; with its own summary it held both times.
  The summary it had written ended with a plan: "Alternatively I could hold the Sage back as a
  blocker." A summary that carries plans steers play, for better or worse: here toward caution.
  Elsewhere it more often cast or activated where the full history passed.
- **Small sample:** one game, 37 decisions, 2 tries each, and only 5 attacks or blocks. Enough to
  say the log summary is safe here, not enough to rank the two summaries on play.

Claude's summary at the cut is in the run's file (`docs/claude-runs/<run>.jsonl`, first line); it
was accurate on life totals, the board, its hand and Lawrence's deck.

## Open questions and next steps

- **Real games under the new texts** are the clean test of fading: no recorded replies from
  another persona or text in the history.
- **Compaction**: the log summary looks safe to adopt, at a turn boundary, keeping the recent turns
  whole; repeat experiment 3 on a second game (a Teacher game) before changing the threshold. A
  notebook (an optional `notes` field on the choose tool, restated after a compaction) would keep
  plans without a summarising call, but experiment 3 suggests written plans steer play: test it the
  same way before trusting it.
- **Facts on the board, not in memory**: the board text doesn't show the cards Claude knows are on
  top of its library (after a scry or a "put on top"); that knowledge lives only in the
  conversation. Showing it needs the engine to track what each player has seen of a library.
- **Rebuild the two style positions** that don't measure their choice.
