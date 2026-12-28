# Travel Tabletop v3

<p align="center">
  <img src="docs/images/readme-board.jpg" width="240" alt="A game against Claude playing Katara, turn 12: Lawrence about to attack with Earth Rumble Wrestlers and Kyoshi Warrior Exemplars">
  <img src="docs/images/readme-chat.jpg" width="240" alt="The chat with Claude's Katara from the same game: 'Don't count me out yet. The tide always comes back in.'">
  <img src="docs/images/readme-replay.jpg" width="240" alt="Watching the finished game again, stopped on turn 14, with the replay buttons">
</p>

A rules-enforcing Magic: The Gathering game for phones and tablets that runs as an offline web app.
You can play it two ways: two people sharing one device, or one person against a bot, Claude or
Gemini, playing a character. The app runs every turn, step and priority pass. It pays mana, resolves combat and
tallies every number, and it only allows legal moves. It plays the Avatar card pool: each deck is
three of the 76 twenty-card Beginner Box and Jumpstart packets, and all 76 are playable.

**Site:** https://pikalaw.github.io/travel-tabletop-v3/. Open it once online and it then works
offline. Add it to the home screen to use it as an app. The home screen shows the version and commit.

The pictures are from a real game, Lawrence against Claude playing Katara, and the chat lines are
the ones Claude wrote in that game.

## What it does

- **The rules, enforced.**
  - Casting, costs and the mana solver;
  - targets, the stack and triggers;
  - combat with first strike, deathtouch, trample and menace;
  - state-based actions, and every keyword in the pool.

  You choose what to do, and the engine does the rest.
- **One device, two people.** The phone changes hands only when the other player has a decision.
  Hands are hidden at every hand-off, and the board turns to face whoever acts. Seven principles in
  the [PRD](docs/prd.md) decide who is asked, what shows and when the phone passes. A property test
  plays random games to check them.
- **Play against Claude or Gemini.** Pick one of 12 personas, or write your own:
  - The Teacher, The Trash-Talker and The Quiet Expert;
  - nine Avatar characters: Aang, Katara, Sokka, Toph, Zuko, Azula, Iroh, Bumi and Wan Shi Tong.

  The bot takes the persona's name, picks its own packets to suit the persona, plays and talks in
  character, and answers when you chat. It plays through the same engine and questions as a person,
  so it can only make legal moves. You see each of its moves played out, one step at a time.
- **Undo** back to any earlier decision. Against a bot, it also takes back what the bot did after it.
- **Watch a finished game again**, stop by stop or turn by turn (« ‹ › »). Every hand is open.
- **A packet guide** ([docs/packets.md](docs/packets.md), and in the app from setup):
  - a table of each packet's flyers, reach, removal and tempo;
  - a description of how each packet plays.

  It is written for both people and the bots, and a bot reads the same descriptions when it picks.
- **Game records.** A game downloads as one file, with the bot's reasoning at each of its decisions,
  and which model, prompt version and thinking level it played on, for analysing afterwards.

<p align="center">
  <img src="docs/images/readme-landscape.jpg" width="740" alt="The same game on a tablet held sideways: the log and the chat box beside the board, the prompt and footer under them">
  <br>
  <img src="docs/images/readme-setup.jpg" width="240" alt="Setup against Claude: the persona picker with Katara chosen, and Claude picking its own packets">
</p>

### Playing against Claude or Gemini

Each bot needs its own API key, added in Settings: an Anthropic key for Claude, a Google AI Studio
key for Gemini. Setup offers a bot for each key you've added. A key stays on your device, and the
app sends it only to its own provider's API.

- **Claude** plays on Claude Sonnet 5.5. Every game measured so far has cost under a dollar
  ([measurements](docs/claude-measurements.md)).
- **Gemini** plays on Gemini 3.8 Flash, from its own prompts (begun as a copy of Claude's). It is
  cheaper per move but slower, and its wait varies more from move to move
  ([measurements](docs/gemini-positions.md)).

Settings also sets how hard each bot thinks: low, medium or high, medium for Claude and low for
Gemini by default. On the test positions, Claude took a median of 1.8 seconds a move at medium and
Gemini 4.4 seconds at low, and both were right on 47 or more of 48 answers. A game keeps the level
it started with.

Each game stops at a dollar limit, $3 unless you change it, and asks you before spending past it.
A bot needs a connection; everything else works offline.

## How Claude's play was tuned

Claude's seat wasn't prompted once and shipped. Each change to what Claude is sent was measured
before it went in, and each version of the prompts is kept (`src/host/ai/claude/prompts/v1.ts` to
`v14.ts`). Every run is saved with Claude's reasoning beside every answer (`docs/claude-runs/`).
The findings:

- **Test positions with one right answer** catch any change that makes Claude play worse. There
  are 45 of them: lethal attacks, forced blocks, trades, trample, deathtouch, menace, flash
  blockers, and a crack-back a turn ahead.
  - Haiku 5.5 was dropped after the first run: it got 15 of 21 right, and once attacked into a
    blocker right after reasoning that it shouldn't, because it answered before it reasoned.
  - Sonnet got 39 of 39 by prompt v3. With the set grown to 45, prompt v8 scored 45 of 45 with the
    Quiet Expert. Zuko misses exactly the positions where the right answer is not to attack, as a
    reckless persona should.
  - ([positions](docs/claude-positions.md), [mistakes](docs/claude-mistakes.md))
- **Style positions with no single right answer** check that the personas really play differently.
  - Once the persona texts were rewritten as concrete rules for attacks, blocks, spells and talk,
    the personas took the bold choice 15, 15, 11 and 9 times out of 21.
  - The Quiet Expert spoke at 0 of 21 decisions; the Trash-Talker spoke at 21.
- **Context engineering**
  ([experiments](docs/context-engineering.md)).
  - *Where the persona sits in the prompt made no measurable difference.* First, last, or only a
    pointer all gave the same play.
  - *Summarising the game history changed play no more than Claude's own variation.* Two tries
    with the full history agree on only 71 to 86% of answers, so that is the noise level.
  - *Sending the game's log instead of the whole conversation* cut what a game costs by 40%, for a
    small, measured change in play. That log is what Claude gets now.
  - Two confident explanations turned out to be noise once measured: that plans in Claude's own
    summaries steer its play, and that where the persona sits matters.
- **Reading real games.**
  - Lawrence's game records, with Claude's reasoning beside each move, found problems that looked
    like Claude's judgement but were the app's:
    - an output limit that cut Claude off before it answered;
    - a cast cost shown as printed rather than as charged;
    - a cache that expired during long turns;
    - a rules bug that wouldn't let one creature attack.
  - A persona that repeated one line fourteen times in one game led to a rule in the prompt.
- **The packet pick** was tested on eight personas, with the packet guide's descriptions against
  counted profiles. With only the profiles, Claude got a packet's colours wrong for four of the eight
  personas; with the descriptions, it got every one right. The descriptions are now what Claude
  picks with.

The [lessons](docs/context-engineering.md#lessons-2026-12-03) section sums up what held:
- say exactly what you want;
- cut noise for cost, not for quality;
- measure before believing a story;
- check the plumbing before the prompt.

And from a game against the Quiet Expert:

> **Lawrence:** Hemingway would love your sentences\
> **The Quiet Expert:** Brevity is a courtesy.

### How an AI plays a seat

Claude plays through an interface any model can implement, and Gemini is the second provider,
beside Claude, not in its place. What a seat may know, what counts as a legal answer, the
retries, the spending limit and the records are shared, and enforced the same whichever model plays:
a provider sees the game only through what its seat may know, never the game itself. How a model is
asked is the provider's own: its prompts, tools and caching, so each is tuned against its own model
rather than a compromise between two. Moving Claude behind the interface changed nothing it sends:
a scripted game sends the same 219 requests, byte for byte, before and after. Gemini's prompts
started as a copy of Claude's, rewritten for its API (function declarations, thought signatures
sent back as they came), and from here are tuned on their own.

## Docs

- [Product requirements](docs/prd.md): the format, the rules, the board, the shared-device
  principles, playing against Claude
- [Technical design](docs/technical-design.md), with the invariants and where each is enforced
- [Adding cards and mechanics](docs/technical-design.md#adding-cards-and-mechanics): a card is one
  script file and its test; a new mechanic is one effect module
- [Claude's context: experiments](docs/context-engineering.md), and the
  [measurements](docs/claude-measurements.md), [test positions](docs/claude-positions.md),
  [style positions](docs/claude-styles.md) and [mistakes](docs/claude-mistakes.md)
- [The packet guide](docs/packets.md)
- [All docs and assets](docs/README.md)

[v2](https://github.com/pikalaw/travel-tabletop) is the rules-free playmat.

## Analysis

Questions about playing the game, answered with measurements rather than guesses, in
[analysis/](analysis/README.md):

- [Army growth](analysis/army-growth.md): which decks put the most creatures on the battlefield,
  fastest, from simulated games.
- [Deck log](analysis/deck-log.md): the decks played, their pros and cons, and who won.

## Run it

```sh
npm install
npm run dev          # development server with hot reload
npm run build        # type check, then build into dist/
npm run preview      # serve dist/ at http://localhost:4173/travel-tabletop-v3/, as GitHub Pages will
```

## Card data

The card pool is committed:
- `src/cards/cards.json`: packets, printed values, tokens and rulings;
- `public/cards/`: each card's large image.

Both are built from the v2 deck export, and only need rebuilding when the export changes:

```sh
node scripts/build-cards.ts path/to/unzipped-v2-export
```

The packet guide is generated from the pool and `src/cards/guide.ts`:
`npx vite-node scripts/packet-guide.ts`.

## Check it

```sh
npm run typecheck && npm run lint && npm test && npm run e2e
```

No test calls a provider's API: stand-ins play Claude's and Gemini's seats in unit and browser
tests.

A failure says where it happened, so it can be acted on:
- **Property tests** (random games, random payments) log each failure to
  `test-failures/properties.jsonl`, with its seed, its smallest failing input, and the command that
  replays it exactly (`FC_SEED=… FC_PATH=… npx vitest run …`).
- **Checks inside loops** name the game seed, decision, turn and step they failed at.
- **A game that stops replaying the same** names the first choice where the replay parts from the
  game, and which parts of the state differ.
- **A failing browser test** keeps a trace: screenshots, the page at each step, and the console.

On GitHub, a failing run uploads both as the `test-failures` artifact. Every
push runs the same checks on GitHub Actions, and a push to `main` that passes them is published to
GitHub Pages. A push that bumps `package.json`'s version is a release, and its first passing build
is tagged (`v3.12.0`).

The README's pictures are retaken with
`npx playwright test --config scripts/screenshots/playwright.config.ts`.

Strict TypeScript, built with Vite; Preact for the UI; Vitest with fast-check, and Playwright.
