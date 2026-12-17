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
- **Prompt versions** (`src/host/ai/claude/prompts/`): v5 puts the persona's play text first in the
  system text. v6 puts it last, in `<persona>` tags, and ends every decision message with the
  persona's one-line summary; v7 ends them with a pointer to the tags only. The app plays v5.

## The scripts

| Script | What it does |
|---|---|
| `scripts/measure-claude.ts --positions --prompt v6 --persona expert --repeats 3` | The test positions with one right answer (`POSITIONS` in `scripts/positions.ts`), each in a fresh seat: does a change make Claude worse? |
| `scripts/measure-claude.ts --styles --personas a,b --prompts v5,v6 --repeats 3` | The style positions with no single right answer (`STYLES`): how often each persona takes the bold choice, and how often it speaks. |
| `scripts/persona-history.ts --points <game.json>:<record>,… --personas a,b --prompts v5,v6,v7 --repeats 2` | Attack decisions from recorded games, asked again with the whole conversation before them (long) and with only their own message (short). Removed when Claude moved behind the provider interface (2026-12-16): it resent whole conversations under versions that knew both decks; it's in git history. |
| `scripts/compaction-check.ts --game <game.json> --from 10 --repeats 2` | Every decision from a turn on, asked with the full history, with turns before it summarised from the log, and with a summary Claude writes; compares the answers. Removed with `persona-history.ts`, for the same reason; in git history. |
| `scripts/pick-experiment.ts --personas a,b --prompts v9,v10 --repeats 3` | The packet pick, each persona under each prompt with the same history (`docs/claude-runs/pick-history-2026-12-04.json`), scored from the packet guide's counts: taste, colours, flyers and reach, removal, tempo. |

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
- **Claude's own summary changed a few decisions (a reading experiment 3b didn't bear out: see below).** At turn 10, with the full
  history Claude attacked with Loyal Fire Sage both times; with its own summary it held both times.
  The summary it had written ended with a plan: "Alternatively I could hold the Sage back as a
  blocker." A summary that carries plans steers play, for better or worse: here toward caution.
  Elsewhere it more often cast or activated where the full history passed.
- **Small sample:** one game, 37 decisions, 2 tries each, and only 5 attacks or blocks. Enough to
  say the log summary is safe here, not enough to rank the two summaries on play.

### Experiment 3b: three kinds of Claude-written summary, and a second game

To test whether the plans in Claude's summary caused the change, the run was repeated with 3 tries
instead of 2 and two more summaries: facts only ("no plans and no advice to yourself"), and plans
made as its persona plays. Then the same on the Teacher game of 19 turns (23 decisions from turn 10).
$5.93 and $3.94.

Trash-Talker game, 37 decisions:

| History | Same as full (full: another full try) | Same as itself | Passed when it could act | Attacked when asked | Input tokens |
|---|---|---|---|---|---|
| Full history | 73% | 73% | 41% of 93 | 3 of 12 | 44,500 |
| Log summary | 73% | 71% | 43% | 3 of 12 | 32,000 |
| Claude's summary | 69% | 70% | 45% | 1 of 12 | 32,000 |
| Claude's, facts only | 65% | 72% | 51% | 0 of 12 | 32,000 |
| Claude's, plans as its persona | 72% | 68% | 49% | 0 of 12 | 32,000 |

Teacher game, 23 decisions:

| History | Same as full (full: another full try) | Same as itself | Passed when it could act | Attacked when asked | Input tokens |
|---|---|---|---|---|---|
| Full history | 78% | 78% | 21% of 33 | 6 of 9 | 51,600 |
| Log summary | 73% | 83% | 36% | 6 of 9 | 33,800 |
| Claude's summary | 80% | 94% | 21% | 6 of 9 | 33,600 |
| Claude's, facts only | 78% | 81% | 24% | 6 of 9 | 33,700 |
| Claude's, plans as its persona | 81% | 88% | 24% | 5 of 9 | 33,700 |

**Found:**

- **The plans weren't the cause.** In the Trash-Talker game every Claude-written summary, facts only
  included, passed a little more and attacked less than the full history; the log summary didn't.
  But the attack difference is one decision (turn 10's Fire Sage attack: 3 of 3 with the full
  history), and the pass rates differ by a few answers in 93.
- **In the Teacher game it flips:** the log summary passed more (36% against 21%), Claude's
  summaries didn't. That's 5 answers in 33.
- **So no kind of compaction at turn 10 changed play beyond Claude's own variation in a consistent
  direction**: each summary agrees with the full history about as often as two full-history tries
  agree with each other (65 to 81% against 73 to 78%), and the small leans go opposite ways in the
  two games. The first run's story (written plans steer play) was a reading of noise.
- **Compaction saves a third of the input**: 28 to 35% fewer input tokens per decision after the
  cut, whichever summary.

### Experiment 3c: no conversation at all, only the log

Each decision from turn 10 asked with no conversation: the whole game's log so far (one block per
message: the events and chat it reported, and what Claude said), then the decision's own message;
and the same with Claude's one-line reasoning for each past answer in the log ("notes"). The log is
added as new blocks with a breakpoint on the last, so each call reads the earlier log from the
cache as a game would. 3 tries each; $3.45 and $2.20, and $0.66 for the cost breakdown below.

| History | Trash-Talker: same as full (full: another full try) | Passed / attacked | Teacher: same as full | Passed / attacked | Input tokens |
|---|---|---|---|---|---|
| Full history | 71% | 49% / 3 of 12 | 86% | 21% / 5 of 9 | 44,500 to 51,600 |
| Log only | 66% | 38% / 5 of 12 | 77% | 21% / 6 of 9 | 12,400 to 13,000 |
| Log only, with its reasoning | 68% | 43% / 4 of 12 | 79% | 30% / 6 of 9 | 13,000 to 14,100 |

Where the money goes, one try per decision as in a real game (Teacher game, 23 decisions):

| History | Cache read | Cache write | Output (thinking and answer) | Seconds a decision | Cost |
|---|---|---|---|---|---|
| Full history | 48,700 tokens, $0.224 | 2,900, $0.165 | 491, $0.113 | 4.5 | $0.502 |
| Log only | 12,000, $0.055 | 980, $0.056 | 816, $0.188 | 7.2 | $0.299 |

**Found:**

- **Log only is the cheapest history: 40% less per game** at one try a decision, from reading and
  writing a quarter as much. (With 3 tries, the full history's repeats read their own cache, so
  the run totals show only 20 to 28%.)
- **But Claude thinks two-thirds longer at each decision** (816 output tokens against 491), and each
  takes 60% longer (7.2 seconds against 4.5): without its earlier reasoning it works the position
  out again. Output costs 5 times fresh input, so this eats part of the saving.
- **It changes play a little more than a summary does**: 5 to 9 points less agreement with the full
  history than the full history has with itself, where the summaries were within noise. In the
  Trash-Talker game it attacked and acted more (closer to its persona, as with the short contexts in
  experiment 2); in the Teacher game, about the same. Claude's reasoning in the log didn't change
  this measurably.

Claude's summary at the cut is in the run's file (`docs/claude-runs/<run>.jsonl`, first line); it
was accurate on life totals, the board, its hand and Lawrence's deck.

## Adopted: log only, with private lines and a reminder (prompt v8)

Lawrence chose log only, compacting at every action, without Claude's reasoning in the log: facts
alone, with the persona deciding afresh. Two additions came with it:

- **What only Claude saw** is now in the facts: the engine tracks what each player has seen of their
  own library (`src/engine/known.ts`), Claude's board lists it, and the log carries private lines
  (a scry's cards, a look at the top, the cards bottomed after a mulligan, a search's find), which
  Claude's log includes and the screen shows only to their owner (`visibleLog` in `session.ts`).
- **A reminder**, set with the `remind` tool, for what Claude means to do but can't yet: at most 200
  characters, shown at each decision with the turn it was set, kept in each decision record and
  shown in the log after the game. Whether Claude keeps it near empty, as asked, is for game
  records to show.

v8 scored 45 of 45 on the test positions with the Quiet Expert (v5 and v6: 44 of 45).

**Does Claude use the reminder?** Not so far. In Lawrence's first two games under v8 (128 decisions)
it set none, though it made short plans ("save Zuko's Offense for a creature", "Zuko's next") that
it carried out. A style position built for it ("sweeper hold": Reckless Blaze would kill Claude's
own 5/5 along with the opponent's two small creatures) gave 20 holds and 0 reminders across the
Quiet Expert, the Teacher, the Trash-Talker and Wan Shi Tong, 5 tries each, all saying the same
thing: "Blaze would kill my own Rhino". When the reason for a plan is on the board, Claude works it
out again at every decision and has nothing to remember. A plan whose reason isn't on the board (a
bluff, a read on the opponent's hand from what they held back) is where a reminder would matter;
the game records will show whether such moments come up.

## Experiment 4: the packet pick with the packet guide's descriptions (prompt v10)

**Question.** Claude picks its packets from a one-line profile per packet counted from keywords
(v9). The packet guide (`docs/packets.md`) has counts of what matters (flyers, reach, removal,
tempo) and a written description of each packet. Does showing those instead (v10, which changes only
the pick) change what Claude picks, and does it follow its persona's taste better?

**Setup.** Eight personas (the Quiet Expert, the Teacher, Azula, Toph, Zuko, Bumi, Wan Shi Tong,
Aang), three picks each under v9 and v10, all with the same history: Lawrence's three most recent
games (two losses to the Quiet Expert's Gliding (1) + Gliding (2) deck, one win over Katara). 48 calls,
$0.66; picks in `docs/claude-runs/2026-12-04T15-09-37-picks-v9-v10.jsonl`.

**Results.**

| Persona | v9 picks (×3 unless noted) | v10 picks |
|---|---|---|
| Quiet Expert | Gliding (1), Gliding (2), Aang | Gliding (1), Gliding (2), Insurgent (1) (×3) |
| Teacher | Aang Tutorial, Aang, Gliding (2) | three different white decks, with Insurgent (1) in each |
| Azula | Azula, Relentless (1), Siege Engines | Ozai, Siege Engines and Azula or Relentless (1) |
| Toph | Toph, Earth Kingdom (2), Earthbending (1 or 2) | Toph, Earth Rumble (1 or 2), Earthbending |
| Zuko | Zuko Tutorial, Firebending (1), Firebending (2) | Zuko Tutorial, Firebending (1), Rebelling (1) |
| Bumi | Big Creatures, Cabbages, At the Zoo | Bumi, Cabbages, At the Zoo |
| Wan Shi Tong | Librarian, Spirit, Underwater | Librarian, Spirit, and Underwater, Wise (1) or Wise (2) |
| Aang | Gliding (1), Gliding (2), Aang Tutorial | the same twice; once Airbending for Gliding (2) |

- **Taste:** no change. Every persona that names packets picked three of them under both prompts.
- **Accuracy:** the clearest difference. v9's profile takes a packet's colours from its cards, so a
  hybrid card adds a colour it doesn't have, and Claude repeated it in four of eight personas'
  reasons: "Siege Engines (WB)", Toph's "All W/G", Bumi's "green-red stompers", Wan Shi Tong's "a
  light red touch from the Librarian packet". Every packet is one colour (Shrines aside). Under v10
  every reason had the colours right.
- **Answers:** v10 picks leaned toward removal, a little: the deck's removal count rose for the
  Expert (4 to 5), the Teacher (6 to 7 or 8), Azula (7 to 8) and Toph (3 to 4 or 5), and their
  reasons name answers ("extra removal to handle reach creatures", "fight removal").
- **Variety:** v10 varied more where the persona asks for it: the Teacher picked three different
  decks to v9's one, Wan Shi Tong two.
- **Every pick was one colour**, under both prompts: three packets of a colour is what Claude
  reaches for, whatever the persona.
- **The Expert's Gliding pick didn't change.** With the descriptions it kept both Gliding packets
  and swapped Aang for Insurgent (1), for more flyers and removal: the descriptions made its pick
  stronger, not different.

**Reading.** v10 is an accuracy fix more than a taste fix: the descriptions correct what the counted
profile got wrong, and nudge picks toward answers. They don't change the balance question: the
strongest deck is still three white packets with the same key cards (three Aangs, three Appas, three
Path to Redemptions), and a persona that plays to win finds it either way. Three picks per cell is a
small sample; the colour errors are the solid finding, the rest are leanings.

**Adopted** (Dec 4, release 3.12.0): Claude picks with v10.

## Prompt v11: the decks named, and the pick's note (not measured)

In a game under v10, Lawrence asked Toph which packets she had picked and got a deflection. The
system text held every card of both decks, but not which packets they came from, so Claude couldn't
have said. v11 adds one line: each player's packets by name, how Claude's were picked and why (its
pick's reasoning), and, when the pick left one, a note to itself for the game. The pick may leave
the note with the `remind` tool, only when its past games show something about the opponent that
matters in play; most picks should leave none, and a note it doesn't need is noise in every
decision's context. Play is otherwise v10's. Not measured: whether the pick writes notes, and
whether they help, is for game records to show.

## Prompt v13: Claude knows only its own deck

Lawrence's point: in paper Jumpstart nobody shows a decklist, and under a random pick he wouldn't know
Claude's packets either; yet from v1 Claude's system text held every card of both decks. v13 keeps
only Claude's own cards (and the tokens) in the reference, drops the opponent's packet names from
the deck line, and adds to each decision's message the opponent's cards seen so far, each with its
rules text, once its name has been public (a public log line or the board). On the test positions,
expert, three repeats: **44/45**, the one miss the menace position at 2/3, as under v5 and v6 (and
for the same reason, holding the menace attacker back as a blocker), so hiding the deck cost nothing
measurable there. A first run scored 14/15 for a measurement fault, not the prompt: a position's
cards aren't in its deck lists, so Claude's own Explosive Shot had no rules text; the reference now
counts the cards a player owns on the table too. What the positions can't show is the cost in real
games of not knowing what might come (a trick, a flash blocker); game records will.

## Lessons (2026-12-03)

What the prompt changes from v4 to v9 taught, each tied to the evidence above. The working story
going in was signal to noise: before v5 one prompt held the pick and the play, the persona was a few
sentences, and the board was repeated in every message, so the instruction that mattered lost out
for attention. Half of that held up.

- **Saying exactly what you want is what changed behaviour.** Rewriting the persona texts as
  concrete rules for attacks, blocks, spells and talk separated the personas clearly, under v5
  already (experiment 1: bold choices 15, 15, 11 and 9 of 21, where they had barely differed). A
  missing sentence works the same way: in one game under v8, Azula repeated one line fourteen times
  until v9 said not to (one game, so anecdotal).
- **Where the instruction sits didn't matter.** The persona first (v5), at the end in tags (v6), or
  only a pointer (v7) agreed within a try or two (experiment 2). If the persona had been losing out
  for attention, moving it next to the question should have helped; it didn't.
- **Cutting the noise paid in cost and speed, with at most a small effect on play.** Log only cut
  the input by about three quarters and the cost by 40% (experiment 3c); it nudged the Trash-Talker
  toward its persona and left the Teacher as it was. A long history made a borderline persona more
  careful (experiment 2), but those histories were full of recorded replies that held back, so
  fading and copying its own past play can't be told apart.
- **Untested parts of the story stay untested.** Splitting the pick from the play shipped with the
  persona rewrite in v5 and was never measured on its own. Tools were not cut (two, then three with
  `remind` in v8): what went was the replayed conversation that carried them. The card reference,
  most of the system text, stayed in every version.
- **Measure before believing a story.** Two confident explanations were noise: that plans in
  Claude's own summaries steer its play (experiment 3b), and that the persona's placement matters.
  Claude's own variation is large (two full-history tries agree on 71 to 86% of answers), so a
  change needs several tries, and more than one game, before it counts.
- **Check the plumbing before the prompt.** Several things that read as Claude's judgement were
  bugs: the 1,024-token limit cut Claude off before it answered, so it skipped blocks (fixed by
  raising it to 16,000); a rules bug left Tiger-Dillo unable to attack or block, and Claude's
  blocking counts were made on that wrong board; a retried decision doubled Claude's chat line. A
  game record with Claude's reasoning beside each decision is what found them.

## Open questions and next steps

- **Real games under the new texts** are the clean test of fading: no recorded replies from
  another persona or text in the history.
- **Compaction**: on two games, summarising turns 1 to 9 changed nothing measurable, whichever kind
  of summary, and saved about a third of the input. The log summary is free, exact and needs no
  extra call: the candidate to adopt, at a turn boundary, keeping the recent turns whole, with a
  lower threshold. Measuring whether play gets better or worse (not just different) needs whole
  games played out each way.
- **Facts on the board, not in memory**: the board text doesn't show the cards Claude knows are on
  top of its library (after a scry or a "put on top"); that knowledge lives only in the
  conversation. Showing it needs the engine to track what each player has seen of a library.
- **Rebuild the two style positions** that don't measure their choice.

## Experiment 5: the advisor, before it has a screen (advisor-v1)

The advisor (PRD, "The advisor") is a seat on the person's side: prompt v13 (its own deck, the
opponent's cards once public), with the advisor's prompt in the persona's place. It answers with
`choose` (the option it would take, never played) and `say` (what the person reads), so it can be
scored like Claude's play. The set: the 15 test positions, and 12 of Lawrence's opening hands from
his game records (`scripts/mulligan-hands.json`), 5 to mulligan and 7 to keep, each with the answer
I'd defend. `measure-claude.ts --advisor --repeats 3`, Sonnet 5.5: **76/81, $0.59** ($0.007 an answer).

- **Hands: 33/36.** Every land count and curve it named was right. The 3 misses are one hand, the
  keep from the Zuko game (three Islands, Bender's Waterskin, Glider Kids, Octopus Form, The Terror
  of Serpent's Pass): it said keep each time, noting the white Glider Kids can't be cast yet and the
  7-drop is far off. My label was mulligan, on the reasoning that nothing is castable before turn 4
  against red; but at the mulligan the advisor can't know the opponent is red (v13 hides decks), and
  in a vacuum three lands and a mana rock is a common keep. The label was the contestable one.
- **Positions: 43/45.** The miss is menace (1/3), the position Claude's play also splits on: it kept
  the 1/3 menace home to block the 2/3, rather than deal 1 for free.
- **The advice reads as asked:** recommendation first, then the deciding facts, cards and numbers
  named, two or three sentences ("Don't attack. You're at 5 life and they have 6 power across
  Aardvark Sloth and Dragon Moose. If your creatures tap to attack, they swing back for lethal.").

## Experiment 6: a stalled board (prompt v14, not adopted)

In a 53-turn game (Lawrence against Iroh, 2026-12-06) neither side attacked from turn 11 to turn
53. Iroh, at 11 life against 20, declined 24 attacks ("patience costs nothing") while Zuko, Exiled
Prince ran his library down to 16 cards against Lawrence's 28, and lost to an attack with everything
and Overwhelming Victory. v14 adds a paragraph to the rules: a stall isn't a draw; count the
libraries; break a stall that favours the opponent, wait in one that favours you.

Two positions, Sonnet 5.5, persona Iroh, 5 repeats each (`measure-claude.ts --positions --only
"empty library"`, and `--stalls`, Iroh's own turn-52 attack restored from the game's choices):

| Position | v13 | v14 |
|---|---|---|
| empty library: you lose at your next draw; attack with all three | 5/5 | 5/5 |
| Iroh's turn 52: 16 cards against 28, 11 life against 20 | 0/5 attacked | 0/5 attacked |

- **v14 makes Claude count the clock, but not change its answer.** On turn 52, 3 of 5 v14 answers
  weigh the library ("I still have many turns", "time on my library"); no v13 answer does. All 10
  wait, against nine untapped blockers.
- **The "right" answer on turn 52 is contestable.** Sixteen draws is sixteen turns; attacking into
  nine blockers loses creatures; and Iroh lost to a trick he couldn't see, not to the clock. Waiting
  to build an attack was defensible. The empty-library case, where the clock decides, v13 already
  gets right.
- **Not adopted:** `PROMPT` stays v13. v14 is kept (runs used it), unused, like v12. $0.26 in all.
