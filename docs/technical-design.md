# Travel Tabletop v3.5 — Technical design

Nov 23, 2026 · @Lawrence Tsang

## Overview

v3 is v2's playmat UI on top of a new rules engine: a pure, deterministic state machine that runs the game until it needs a player's decision, then waits. The engine and the card scripts are most of the work; the UI is largely v2's, with drags turned into intents and a prompt panel added.

| Area                     | From v2                                                        | In v3                                                                                           |
|--------------------------|----------------------------------------------------------------|-------------------------------------------------------------------------------------------------|
| UI (`src/ui/`)           | Board, rows, piles, full view, gestures, sheets, tips, log     | Kept. Drags send intents instead of moves; adds the prompt panel, priority bar and hand-off bar |
| Engine (`src/engine/`)   | `apply(state, command)` that moves cards and checks invariants | Replaced by the rules engine. v2's invariant checker is the pattern for v3's                    |
| Host (`src/host/`)       | Command queue, undo snapshots, log, replay                     | Becomes the game controller: decision log, snapshots, seeded random source, replay              |
| Client and transport     | Sessions, WebRTC, pairing, TURN                                | Removed                                                                                         |
| Storage (`src/storage/`) | IndexedDB, Scryfall import, art, backups                       | Kept; import reads the bundled card file instead of the Scryfall API                            |
| Cards (`src/cards/`)     | None                                                           | New: card data and one script per card                                                          |

Stack unchanged: Preact, strict TypeScript, Vite, IndexedDB, Vitest with fast-check, Playwright. New repository; v2's code is copied in where it carries over, not shared as a package.

## Architecture

![v3 architecture: UI, game controller, rules engine, card scripts, card data, storage](images/architecture.png)

The UI never changes the game itself: it sends intents and choices to the game controller, which answers the engine's pending decision and hands back the new state with what the holder of the device may see. The engine reads the card scripts for abilities and the card data for printed values; storage saves the decision log after every step. Each logged choice carries when it was made (`at`, ms since 1970), kept through replays and stamped anew by a redo; Claude's decision records carry when Claude was asked, so a game record shows time elapsed.

**Seats and layers.** A seat is a person or, from v3.5, Claude. Both seats sit on the same layers, so what Claude may do is exactly what a person may do:

![Seats and layers: two seats over shared steps, the host and the engine](images/seats-and-layers.png)

The engine API is the only way into the engine; code outside `src/engine` imports only `engine.ts` and the types. The two seats differ only in how they walk the steps: a person answers one question per tap, while Claude's seat lays out every branch (each mode, the range of X, each target list) in one question, so an action costs one call. A decision made when a spell resolves, such as choosing a card from a revealed hand, is a new question for either seat.

## Game state

One immutable `GameState` value holds the whole game; every engine step returns a new one. It holds only facts. Everything derivable (power, toughness, legal actions, costs) is computed from it on demand and cached by state version.

```ts
interface GameState {
  seq: number;                        // bumps on every change; the cache key for derived values
  decks: Record<PlayerId, PacketId[]>; // the three packets each player picked
  turn: number; active: PlayerId; step: Step; priority: PlayerId | null;
  passes: number;                     // consecutive passes with the stack unchanged
  players: Record<PlayerId, PlayerState>;  // life, poison, mana pool, lands played, lost
  objects: Record<ObjectId, GameObject>;   // every card, token, spell and ability that exists now
  zones: Record<ZoneId, ObjectId[]>;       // libraries, hands, graveyards, exile; one shared battlefield; the stack
  effects: ContinuousEffect[];        // from resolved spells and abilities, each with a timestamp and a duration
  delayed: DelayedTrigger[];          // "at the beginning of the next end step", ...
  pendingTriggers: PendingTrigger[];  // triggered but not yet on the stack
  history: TurnHistory;               // per-turn facts cards ask about: cards drawn, spells cast, damage dealt, lands played
  rng: RngState;                      // the seeded random source, so a replay draws the same
  decision: Decision | null;          // what the engine is waiting for, if anything
  result: GameResult | null;
}
```

**Objects and identity.** A `GameObject` points at its physical card (`cardId`, the same for the whole game) but has its own `ObjectId`. A zone change makes a new object with a new id (CR 400.7), so "exile it, then return it" gives a new object, and an effect that said "that creature" stops finding it. Tokens and copies are objects with no card, or a copied card.

**What an object stores:** owner, controller, tapped, flipped, face down, counters, damage marked, attached to, summoning-sick (entered this turn under this controller), its timestamp, and combat state (attacking, blocking which). Its printed characteristics come from the card data; every current characteristic comes from the layer system.

**Battlefield.** One shared zone, as the rules have it. The UI still splits it into each player's battlefield and lands rows, by controller and by type, as v2 shows it.

**Timestamps.** One counter for the game. Every object entering the battlefield and every continuous effect gets the next value, which orders effects within a layer.

## The decision loop

The engine is three pure functions, and two pure queries that explain a choice before it is made. It never waits and never touches the screen. It runs forward until the rules need a player's choice, records that as `state.decision`, and returns.

```ts
start(setup: GameSetup, seed: number): GameState          // shuffles, deals, runs to the first decision (a mulligan)
legalActions(state: GameState): Choice[]                  // what the waiting player may answer
whyNot(state, player, action): string | null              // why a play, cast or activation would be refused; without targets, whether some would do
targetOptions(state, player, action): TargetSlot[]        // a cast's (with its modes and X) or an activation's target slots: legal targets, count, words
answer(state: GameState, choice: Choice): GameState | Refusal  // checks the choice, applies it, runs to the next decision
```

**Running forward** repeats until a decision is needed or the game ends:

1. Perform turn-based actions for the step (untap, draw, damage, cleanup).
2. Check state-based actions until none apply.
3. Put pending triggers on the stack, active player's first. Each trigger's order, targets and modes are decisions.
4. Give priority to the player the rules say. That is a decision.
5. When both players pass in a row: resolve the top of the stack, or, with an empty stack, move to the next step.

**Decisions are data.** One union type covers every choice the rules give a player:

- **Priority:** pass, cast, play a land, activate.
- **Casting a spell or activating an ability** goes through the steps of CR 601.2 in order, one decision each: modes, targets, X, how to split damage or counters, then paying.
- **Mana:** which sources pay which part of a cost.
- **Combat:** declare attackers, declare blockers, assign combat damage.
- **Ordering:** triggers, and replacement effects that compete.
- **Choosing cards:** one general pick (discard, search, an optional cost, "look at the top N"), and arranging cards for scry and surveil.
- **Yes or no:** a "may" ability, and "unless … pays".
- **The mulligan.**

Each decision names the player it belongs to; the controller uses that for hand-offs.

**Casting can be backed out.** Until mana is paid, a cast in progress lives in the state as a partial activity. Cancel returns to the priority decision before it; that's a local undo, not logged as a move.

**Stops are not rules.** The engine always gives priority as the rules say. Stops and auto-passing live in the game controller, which answers "pass" for a player who has no stop there. Those passes are logged as automatic and skipped by Undo. So the engine stays a plain rules machine, and stops can change without touching it. The controller also passes a player's priority right after they cast, and honours a player's announced "pass this combat" or "pass until end of turn".

## Rules subsystems

Each subsystem is a module in `src/engine/` with its own tests against the Comprehensive Rules section it implements.

| Module        | Rules       | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
|---------------|-------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `turn.ts`     | 500–514     | The step machine and turn-based actions; the first-strike damage step only when a creature in combat has first or double strike                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `priority.ts` | 117         | Who has priority, consecutive passes, when the stack resolves or the step ends                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `stack.ts`    | 405, 608    | Resolving: targets are checked again; with every target illegal the spell or ability does nothing, with some illegal only the illegal part is skipped; a permanent spell enters the battlefield                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `cast.ts`     | 601, 602    | Casting and activating as the ordered steps of 601.2, each a decision; timing checks (sorcery speed, "activate only once each turn")                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `costs.ts`    | 118, 601.2f | Total cost = the printed or alternative cost, then additional costs, then increases, then reductions; non-mana costs (tap, sacrifice, discard, exile from a graveyard, pay life)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `mana.ts`     | 106, 605    | Mana pools, mana abilities, and the payment solver below                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `events.ts`   | 603         | Every action the engine takes emits a typed event (zone change, tap, damage, cast, counter added, step began, attackers declared)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `triggers.ts` | 603         | Matches events to triggered abilities, "intervening if" checked on triggering and again on resolving; leaves-the-battlefield triggers are checked against the state before the event (603.10)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `replace.ts`  | 614–616     | Replacement and prevention effects, applied as an event is about to happen, each at most once per event; the affected player or controller orders competing ones (self-replacement first)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `layers.ts`   | 613         | Characteristics from layers 1 to 7 (copy, control, text, type, colour, abilities, power and toughness 7a–7d) in timestamp order; with 613.8 dependencies for ability-removing effects, which Honest Work needs                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `sba.ts`      | 704         | The state-based actions listed in the PRD, repeated until none apply                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `combat.ts`   | 506–511     | Legal attack and block declarations as a check on the whole declaration (menace and "can't block alone" need that); damage with first strike, double strike, trample, deathtouch and lifelink; the attacking player divides damage among blockers freely, since the 2024 rules removed damage assignment order. Assigning damage is a decision only when the split can change the result: two or more blockers, and either trample or too little power to give every blocker lethal damage (toughness minus marked damage, or 1 from deathtouch). Its pre-filled answer gives lethal damage to blockers in ascending order of lethal needed, then the rest to the last blocker or, with trample, the player. The engine checks that the total equals the power and, with trample, that every blocker has lethal before the player gets any |

**The mana payment solver** (`solvePayment` in `mana.ts`; the study behind it is `docs/mana-payment-study.md`). It answers two questions: can this cost be paid at all (for highlighting legal moves), and with which sources (for paying). Paying a cost is a bipartite matching. The cost's coloured symbols sit on one side, each joined to the sources that can make one of its colours; a hybrid symbol is joined to the sources of either colour. The sources sit on the other: untapped lands and other mana abilities, one unit each (a source that adds two mana is two units), plus mana already floating. The cost is payable exactly when a matching covers every coloured symbol and enough sources are left over for the generic part, since any mana pays generic. Hall's theorem says when that matching exists, and augmenting paths find it: with at most about 15 sources and 10 symbols, in microseconds. Which sources pay is the matroid greedy: the valid payments are the bases of an elongation of a transversal matroid, so going through the sources in order of preference and keeping each one with which the kept set can still become a valid payment gives the best payment for that order (Rado–Edmonds). The order: floating mana; then mana sources before generic-only ones; then sources that aren't creatures, since a tapped creature (a mana creature, an earthbent land) can't attack or block; then sources that make fewer kinds of mana, so the flexible ones stay open for later; then the order they came into play. The solver doesn't look at the hand: the study measured a hand-aware solver, which keeps the most of the hand's spells affordable, and found it better in a few percent of payments for about a thousand times the work. Every payment the player doesn't choose goes through the solver. A player may choose instead (PRD, "Choosing lands"): the cast move then carries `payment`, the ids of the sources to tap as `manaSources` gives them, and the engine takes it only if exactly those sources pay the spell's cost now (`whyNotPayment`: one per symbol and generic, every symbol matched), refusing it with the reason otherwise. The choice is part of the recorded move, so replay, saves and undo need nothing new. The payment panel draws its progress from `coverage` (which symbols a selection's maximum matching covers, and how much generic the rest pays). Claude's moves never carry `payment`. The pool adds three wrinkles. Hybrid symbols ({U/B} and nine other pairs) are edges to either colour. Waterbend costs let untapped artifacts and creatures stand in for generic mana, one each, as extra sources for the generic part only. Firebending's mana is tagged "lasts until end of combat", so the pool does not empty it between combat steps. The pool has no Phyrexian mana.

**Legal moves.** `legalActions(state, player)` lists every action the player could start now, each tested the way `answer` would test it:

- **Timing:** instant or sorcery speed, the land drop, "activate only once".
- **Costs:** the mana cost payable by the solver above, with X at its smallest (X = 0). Non-mana costs must be payable too: something untapped to tap, something to sacrifice or discard.
- **Targets:** at least one legal choice for every required target. A spell with no legal target can't be cast.
- **Restrictions:** "can't attack", defender, summoning sickness, and the like.

Each action is checked alone, so two cards may each be castable but not both together. That matches what a player needs to see: "I could cast this". The list is recomputed once per state (memoised on `seq`). A hand of about 10 cards against about 15 sources is a few hundred flow problems at most, each tiny. Actions that fail keep their reason, which feeds the greyed lines in the full view.

## Cards

Every card is printed data plus a hand-written script in a small effect vocabulary. The engine never reads rules text at play time: text is for people, scripts are for the engine.

**Card data.** A script, `scripts/build-cards.ts`, reads the v2 deck export (its manifest holds the packets, each card's full Scryfall record and the rulings, beside the images) and writes two things, both committed so that no build needs the export: `src/cards/cards.json` and `public/cards/`. The JSON holds the 76 packets, every printing in them and the 11 tokens, and the rulings by Oracle id. For each printing it keeps the Scryfall id (the key packets use), the Oracle id (the key card scripts use), name, mana cost and mana value, type line, Oracle text, power and toughness, colours and colour identity, keywords, layout, set, collector number and rarity. `public/cards/` holds each printing's large front image, named by its SHA-256 and checked against it (354 files, 44 MB). The script fails on anything the pool doesn't expect, such as a packet that isn't 20 cards or a double-faced card. The export is the one source of truth for the pool; a card not in it does not exist. What the export lacks (the mana a card produces, the tokens it makes) comes from the card scripts.

**Scripts.** One file per card in `src/cards/scripts/`, keyed by the card's Oracle id, which every printing in `cards.json` carries (JSON can't hold code, so the hand-written script points at the generated data, never the other way). `src/cards/registry.ts` gathers every file in the folder into one map from Oracle id to script, so adding a card is adding a file. A script lists the card's abilities as plain data, so the engine interprets it and a game's setup, abilities included, stays serializable for replay:

```ts
// Momo, Rambunctious Rascal: Flying / When Momo enters, he deals 4 damage to target tapped creature an opponent controls.
export default card({
  oracleId: '8854222e-590f-4fc0-b5d7-bf3d986b8507',
  name: 'Momo, Rambunctious Rascal',
  triggered: [{
    when: { enters: {} }, self: true,
    targets: [{ objects: { types: ['Creature'], tapped: true, controller: 'opponent' } }],
    effects: [{ damage: 4, to: { target: 0 } }],
    text: 'When Momo enters, he deals 4 damage to target tapped creature an opponent controls.',
  }],
});
```

Flying needs no line in the script: keywords the engine implements come from the card data.

**The vocabulary** is what scripts are built from, in four places:

- `src/engine/abilities.ts`: abilities and their parts. Spell abilities and modes, activated abilities and their costs, triggers and their events, static abilities as layered continuous effects, replacement effects, target specs, object filters, amounts and conditions.
- `src/engine/effects/`: what spells and abilities do, one module per mechanic (see "Adding cards and mechanics").
- `src/cards/keywords.ts`: the set's keyword actions and abilities as ready-made parts (firebending, earthbend, airbend, landcycling, equip, ward, crew, storm, mentor), so a script says `firebending(1)` rather than spelling out the trigger.
- `src/cards/tokens.ts`: the tokens cards make.

Keyword abilities that are rules of their own (flying, menace, first strike, prowess) are implemented where their rule applies, such as `combat.ts`, and listed in `ENGINE_KEYWORDS`. A card that needs something new adds it to the vocabulary, with its own tests, never as a one-off in the script.

**Coverage.** `src/cards/coverage.ts` gives each card a status: *vanilla* (no text beyond keywords the engine implements), *scripted*, or *missing*. Setup offers a packet only when none of its cards is missing. Tests check that every script names a card in the pool under its Oracle id, that every script has a card test, and that every effect in every script names exactly one mechanic.

**Drafting from text (not built).** A tool would read Oracle text and draft scripts for common templates, each draft reviewed by a person. Until then every script is written by hand, helped by `scripts/scan-cards.ts`, which tags each card with the features it needs ([docs/card-scan.md](./card-scan.md)).

## Derived numbers

Every number the PRD calls auto-tallied is a pure function of the state, computed with its breakdown in one pass, so what's shown and what's explained can't disagree.

```ts
interface Derived<T> { value: T; parts: Part[] }   // parts: { label, amount, source?: ObjectId, layer?: string }
characteristics(state, id): Characteristics        // layers 1–7 for one object, every field a Derived
costOf(state, cast): Derived<ManaCost>             // printed or alternative, then additional, increases, reductions, tax
legalActions(state, player): Action[]              // also feeds the greyed "why not" reasons in the full view
```

**Power and toughness** fold the layer 7 effects in order:

1. 7a: characteristic-defining abilities.
2. 7b: setting effects.
3. 7c: modifying effects and counters, so "until end of turn" changes and +1/+1 counters both land here.
4. 7d: switching.

Each step adds a part with its source. The badge shows `value`; a tap shows the `parts`.

**Caching.** Derived values are memoised per `state.seq` and object id. A step that changes nothing about an object still invalidates its entry, which keeps the cache trivially correct; the board has at most a few dozen objects, so recomputing them all is cheap.

**Life and damage** are not derived. They're facts in the state, changed by events. Their history (who dealt what) comes from the event log for the breakdown: "Life 14: 20, −3 Kiln Brute, −3 Spark Volley".

## Hidden information and hand-offs

The engine knows who is asked (`decision.player`). The session (`src/host/session.ts`) knows who holds the device (`holder`): one player, or `both` when the device is blinded and only public information shows. Everything that shows follows from these two:

| Shown                                                                               | When                                                                              |
|-------------------------------------------------------------------------------------|-----------------------------------------------------------------------------------|
| The question: the prompt, the board's marks for it, the trigger order, cast actions | the holder is the player asked (`askedHere`)                                      |
| A player's hand, face up                                                            | the holder is that player (`visibleHand`)                                         |
| The Look bar                                                                        | the holder isn't the player asked, and the asked seat is a person's (`handOffTo`) |
| "Claude is thinking"                                                                | the asked seat is Claude's                                                        |

**How the holder changes.** Look makes the player asked the holder. After any move the holder stays only when they made it, are asked next, and nothing both players watch happened (`settle`); otherwise it becomes `both`. A new turn and a playback are watched by both. With one person at the device (against Claude) the holder is always that person: nobody else watches, so nothing blinds; a question for Claude's seat isn't the holder's, so it doesn't show, and nobody is asked to Look. A saved game resumes with `both`, or with the person against Claude.

Undo asks first only when it crosses a hand-off, the holder taking back the other player's move (`undoCrosses`); while blinded nobody has looked since the last move, so none is crossed yet.

**Which way the board faces** (`facing`) follows from the same two: toward the holder when it is one player; during a playback, toward the player whose turn the shown step is; otherwise toward the player asked, so they can Look; with nobody asked (the game over), toward the active player.

**Invariants.** The PRD's seven principles for the shared device ("Players and the shared device") are each enforced in one place, and tested there. A change that needs a principle enforced somewhere else, or a second rule beside it, changes the PRD first.

| Principle                                                     | Enforced only in                                                                                                                                                                                         | Tested by                                                                                                                          |
|---------------------------------------------------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|------------------------------------------------------------------------------------------------------------------------------------|
| 1. One question, one player                                   | `engine.ts`: `state.decision`                                                                                                                                                                            | the rules tests                                                                                                                    |
| 2. Hands show only after Look, to a player asked alone        | `session.ts`: `settle` decides `holder`; the UI draws a hand only through `visibleHand`. A shared moment is `sharedMoment` in `src/host/moments.ts`, the same test the playback uses to pick its steps | `tests/session.test.ts`; the random-play browser tests check no hand shows during a hand-off or a playback                         |
| 3. Asking depends only on public facts                        | `controller.ts`: `stopsHere` reads the step, the stack and whose turn it is; whether anything can attack or block is public (`attackCandidates`, `blockCandidates`)                                      | `tests/principles.test.ts`: a random game replayed with each library and hand shuffled opens the same windows for the same players |
| 4. Hidden information only shortens the looking player's path | `controller.ts`: `passEmptyWindow`, called only by `session.ts` for a player who has looked; it never passes toward the other player                                                                     | `tests/controller.test.ts`                                                                                                         |
| 5. An empty declaration is skipped, said before the tap       | `engine.ts` skips it and logs why; `passMeaning` (`model.ts`) and `asking` (`Prompts.tsx`) say so before the tap ("Pass: nothing can block"                                                              | `tests/controller.test.ts`, the browser tests                                                                                      |
| 6. A pass needs no hidden information                         | `session.ts`: `choose` with `fromBar` accepts only a pass                                                                                                                                                | `tests/session.test.ts`                                                                                                            |
| 7. The footer's colour says who holds the phone               | `Footer.tsx`                                                                                                                                                                                             | the browser tests                                                                                                                  |

No other module auto-answers a decision or decides what shows: the UI asks the session. The rules simplifications (fixed windows, your own priority after casting, automatic draws and damage) live in the engine and controller, and change only with the PRD.

**Visibility** stays one function, carried over from v2's `canSeeFace`: `visibleTo(state, objectId, viewer)`. It's true for public zones, for the owner's own hand and private looks, and for revealed cards. Every component that draws a card face goes through it.

**Public wording.** Log lines and the hand-off bar describe events as both players may see them (v2's describe rules): a card's name only if both players could see it, otherwise "a card". The full log, with hidden names, is only for export after the game.

## Claude's seat (v3.5)

From v3.5 a seat is a person or Claude (`src/host/seats.ts`: `SeatKind`, saved in the game's spec; missing means two people). Everything Claude-specific lives in `src/host/claude/` and is reached only when a seat is Claude's, so a game between two people runs exactly the v3 code paths. The design and its reasoning are in the v3.5 scratchpad (decisions D1–D32); the PRD says what the person sees.

**One person at the device.** `alone(session)` names the person when the other seat is Claude's. With one person nobody else can be watching, so the session never blinds: the board faces the person all game, `visibleHand` is always theirs, and a playback faces them too. Claude's decisions never reach a hand-off: `choose` refuses them ("Claude is deciding"), and `chooseFor` answers for a Claude seat only. Three rows join the invariants above:

| Rule                                                      | Enforced only in                                                                                                                         | Tested by                                                       |
|-----------------------------------------------------------|------------------------------------------------------------------------------------------------------------------------------------------|-----------------------------------------------------------------|
| With one person, nothing blinds (principle 2)             | `session.ts`: `alone`, used by `settle`, `visibleHand` and `playbackFacing`                                                              | `tests/session.test.ts`, over random games against the stand-in |
| A question for Claude's seat goes to Claude (principle 1) | `session.ts`: `choose` refuses it; `chooseFor` answers it                                                                                | `tests/session.test.ts`                                         |
| Claude's timing says nothing about its hand (principle 3) | `driver.ts`: every Claude window waits at least a time drawn from real call durations (`MASK_MS`), even when only one answer is possible | `tests/claude/driver.test.ts`                                   |

**Modules.**

| Module                                   | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
|------------------------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `view.ts`                                | The board as Claude's seat may see it, as compact text, and the public events since its last decision. Built only through the visibility rules: re-dealing the hidden cards changes no character of it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `questions.ts`                           | Turns the engine's decision into one question with numbered options and the answer's shape. A priority question walks every branch of the shared casting steps (`src/host/steps.ts`): each set of modes, each additional cost, the range of X, each target slot, what a cost sacrifices, discards or taps, so a whole action is one call. Also pass ahead (this combat, until end of turn) and Resign. `toChoice` turns an answer back into a move, and `safeDefault` is the fallback.                                                                                                                                                                                                                                                                                                     |
| `prompt.ts`, `prompts/vN.ts`             | The request. Two tools, `choose` and `say`, strict, with `tool_choice: auto` (Sonnet 5.5 refuses forced tool use). The system text, fixed for the game: persona, rules primer, how the app works, how to answer, the notation, every card in both decks. One append-only conversation, one message per call. Every call may write up to 16,000 tokens (`MAX_TOKENS`): Sonnet 5.5 thinks by default and thinking counts toward the limit, so a hard decision has room to finish; a reply cut off before it answers is retried once, told it ran out of room. Prompt text is versioned: a version used by a measurement run is never edited; the next is a copy (`v4` adds chat; `v5` has the persona set the goal of the pick and every move, ahead of winning, and holds the pick's text). |
| `seat.ts`                                | One decision: ask, check the answer with the engine, retry once with the reason, then ask step by step (the option, then X, each target, each cost), then the safe default. Each decision leaves a record: what Claude saw, its reasoning, answer, refusals, words, calls, time, cost, token usage. Also the chat: `hear` (the person's line) and `reply` (a call with no question, answered with `say`).                                                                                                                                                                                                                                                                                                                                                                                  |
| `driver.ts`                              | The app's way in: one call at a time through a queue (D20), the timing mask, chat, and `discard` when an undo overtook an answer, which tells Claude its move wasn't played.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `client.ts`, `prices.ts`                 | `fetch` to the Messages API with the direct-browser header; retries with backoff for network errors, 429, 529 and 5xx; usage and cost per response from a bundled, dated price table (the API reports no prices).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `packets.ts`                             | Claude's packet pick: one-line packet profiles (about 45 tokens each) and play or draw, in one small call. The question starts with up to 10 recent finished games against Claude, one line each (`historyLine`: date, persona, both players' packets, who picked Claude's, Claude's reason, the result and turn), read from the device by `pastGamesAgainstClaude` in `saved.ts`, which selects games by a seat of kind `claude`, never by name. Setup saves `GameSpec.pick` (`PickNote`: Claude's pick less its packets, or `person` or `random`).                                                                                                                                                                                                                                       |
| `personas.ts`                            | The three built-in personas and the person's own (device storage), all on Sonnet 5.5.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `brains.ts`, `failures.ts`, `standin.ts` | The device's brain (the key in device storage, or the stand-in for browser tests), the key check and the plain failure texts, and the stand-in: a seeded fake that answers from the request alone, with plausible token usage.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

**Caching.** Breakpoint 1 sits on the system text, breakpoint 2 on the newest block of the conversation, so each call pays full price only for the new message; the same game gives the same bytes. Every setting stays the same all game, since changing one invalidates the cache. Both breakpoints keep the cache for an hour, not the default five minutes: a person's turn often runs longer than five, and in Lawrence's first game four expiries rewrote the whole conversation, half the game's cost. An hour's write costs 2x the input price instead of 1.25x; reads cost the same. A long conversation is compacted (D27): past 100,000 input tokens, the next call starts afresh with the game's log from the start and the recent chat, one call at full price.

**Saving.** Claude's side of a game (its seats: conversation, records, chat, and the dollars allowed past the limit) is saved beside the game under `tt3.game.<id>.claude` after every call and deleted with the game; a reload goes on with it (D19). A game saved without it gives Claude the log so far. Device storage also holds the key (`tt3.claude.key`), the per-game limit (`tt3.claude.limit`) and the person's personas (`tt3.claude.personas`). "Download game record" writes the game's spec and decisions with Claude's side, so any position can be replayed; Settings exports the refused answers across games.

**Cost.** The cost of a game is the sum of its decisions' and chat replies' costs. Past the per-game limit, the game screen stops asking Claude and offers to allow more; chat stops too.

**Cards off the battlefield** (`src/engine/links.ts`, through the engine API as `cardLinks`). How a card in a graveyard or exile is still part of the game, from facts the engine already keeps: a permission to cast or play it from there (with its cost, its reason in `Permission.why`, and when it holds), the permanent it was exiled with (`exiledWith`), and a delayed trigger that returns it. The pile sheets and Claude's board text both read it, so a future card (an O-Ring, adventure, foretell, suspend) needs only to set one of those facts in its script.

**Testing.** No test calls the API: the stand-in plays Claude's seat in unit and browser tests (`tt3.claude.standin` in the browser). `scripts/measure-claude.ts` plays real games and test positions against the API with a git-ignored key and a budget stop, writing results to `docs/claude-measurements.md`, `docs/claude-positions.md` and `docs/claude-runs/`; its test positions are in `scripts/positions.ts`.

## Undo, randomness, persistence and replay

A game is fully described by its setup (formats, decks, names), its seed and its list of decisions. Replaying the decisions on `start(setup, seed)` rebuilds the exact state, and everything here follows from that.

**Randomness.** One seeded generator (a small PCG or xoshiro, a few lines, no dependency) lives in `state.rng`. Shuffles, coin flips and random choices draw from it. Since the state carries it, undo restores it too, and redo draws the same results.

**Decision log.** Each entry holds the decision answered, the choice, whether the controller auto-passed it, and the public text. It's stored in IndexedDB after every decision, as v2 stores commands. Automatic events are logged too (with their trigger source, targets and results), since a bug report needs them even though replay doesn't.

**Undo** pops back to the state before the last decision that wasn't an auto-pass. States come from snapshots: every state is kept in memory for the current turn. On disk, one snapshot is kept per turn, and anything older is rebuilt by replaying from the nearest snapshot. Redo keeps the popped decisions and answers them again; the next new decision clears them.

**Undo against Claude.** Claude's conversation has seen its own moves, so Undo stops at them, with one exception: a pass of Claude's made after the person's move (D18). Before each decision the driver notes Claude's side (`markBefore` in `seat.ts`): the conversation's length (it only grows), the tool results still owed, how far into the log Claude has read, and the chat. When Claude's last move was a pass made after the person's, `rewind` puts that back, so the next request starts with the bytes the cache already holds, and the game is undone twice. The chat since stays in the chat and reaches Claude again with its next message. One mark, cleared by the rewind, so never more than one pass; none after a compaction, and none while Claude decides or replies. Redo stops before Claude's undone pass, which Claude makes again for itself.

**Judge actions** are a separate input type, `judge(state, edit, reason)`. The edit is a move, a tap, counters or a life total; it's applied as is and then state-based actions run. It goes into the decision log like a decision, so replay still works. Each one also writes a bug report: the build id, setup, seed, every decision and automatic event so far, the full state before the edit (hidden zones included), the legal actions offered at that point, the edit's exact diff, and the reason. Replaying the report up to the judge entry reproduces the bug; with the fix in place, the report becomes a golden test asserting the corrected result.

**Resume** loads the newest snapshot and replays the decisions after it, then blinds.

**Engine version.** Replay is exact only with the same engine and scripts. Each game records the app's build id. A finished game from an earlier build keeps its log and final state but isn't replayed. A game in progress from an earlier build resumes from its last snapshot, with a warning that undo past that point is off.

## Testing

Rules bugs are the main risk, so most tests sit below the UI, and each layer has a test written for it.

| Kind           | What it checks                                                                                                                                                               | Tool                            |
|----------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|---------------------------------|
| Rules tests    | One Comprehensive Rules section at a time, on small built states: priority passes, 608.2b partial fizzles, 613 layer order, 704 actions, the 2024 damage division            | Vitest                          |
| Card tests     | Each card's printed behaviour in a scenario ("Momo enters: 4 damage to a tapped creature"); every script must have one                                                       | Vitest, with a scenario builder |
| Invariants     | After every step: every object in exactly one zone, no token off the battlefield, no attacker without combat, characteristics computable, no decision while the game is over | `checkInvariants`, as in v2     |
| Property tests | Random legal decisions from random decks never break an invariant or throw; replaying a game's log gives the same state                                                      | fast-check                      |
| Golden games   | Recorded games whose logs must replay to the same final state after every change                                                                                             | Vitest fixtures                 |
| UI scenarios   | Hand-offs never show a hidden card to the wrong viewer; intents, prompts, undo, resume                                                                                       | Playwright, as in v2            |

**Scenario builder.** Tests state a position directly instead of playing up to it: "Lawrence has Gran-Gran untapped and three Lessons in the graveyard; Claire has 20 life". Then they feed decisions and check the result.

## Milestones

![Build order: M0 to M5, each with its gate](images/milestones.png)

M1 and M2 (highlighted) are the generic core: they need no Avatar card, only the Comprehensive Rules. M0 can run alongside M1, but it should finish before M2's effect vocabulary is fixed, so the vocabulary is built for the cards that exist. M0 is done: the card data is built, and [docs/card-scan.md](./card-scan.md) tags every card with the features it needs and sizes the 38 hard cards (2 large, 9 medium, 27 small), which sizes M4 and M5. M1's gate passes: a vanilla game plays to a win and its log replays to the same state, and random legal games keep every invariant. Two simplifications stand until M3: the solver prefers sources by a fixed order (floating mana, then sources that make fewer colours) rather than by a min-cost flow, and the controller keeps every state in memory rather than one snapshot per turn on disk. M2's gate passes too: rules tests for spells and abilities (601, 602, 605, 608), triggers (603, with look-back, intervening "if", APNAP and ordering), layers (613, with the ability-removal dependency), replacement effects (614) and state-based actions (704), plus random games with those cards that keep every invariant and replay exactly. The vocabulary lives in src/engine/abilities.ts and src/engine/effects/; competing replacements apply in a fixed order (the object's own first, then by timestamp), which gives the same result as the affected player's choice for every pair the pool can produce: its replacements on other objects are Solid Ground and Animal Attendant (extra counters, which add up in any order), Combustion Technique (exile instead of dying) and stun counters, and no two of them change one event differently.

M4 ran before M3, to give the board real decks. Its gate passes: all 10 Beginner Box decks (126 cards) are scripted, each script with a card test, and random games between three-packet Beginner Box decks keep every invariant and replay exactly. The vocabulary grew with them: Auras and Equipment, last-known counters, "look at the top N", hand reveals, playing from exile, excess damage, "unless … pays" with waterbend, "tap an untapped creature" costs, and the "{1}: add one mana of any color" converter in the solver.

M3's board is built and deployed for portrait: the setup screen, the session that decides whom the board faces (Look, one-tap Pass from the hand-off bar, flips blinded at each turn and after a visitor acts), the casting flow (straight onto the stack, with a confirm step only when the payment taps a creature or an artifact or converts mana), a prompt for every decision, target rings and the arrow, pass ahead, power and toughness breakdowns, the log with what happened since the last Look marked and a banner for each turn, and playback of each step that resolved. Its browser tests play random games through the screen and check that no hand is drawn during a hand-off; the gate's last step is two people finishing a game on one phone. Still open: dragging triggers to order them (they move with arrow buttons for now), judge actions and bug reports, and the two simplifications above. Landscape is built: \`layout.ts\` decides it with a media query (landscape and at least 700 px wide), the board renders its halves and hand in a main column and passes the band, the docked log, the prompt and the footer to a side column, and CSS under the same query sizes the rest; browser tests play random games at iPad size and turn the device mid-game.

M5's gate passes: every Jumpstart packet is scripted, so all 76 packets are playable. The 9 batches each added the vocabulary their cards needed, as tier-2 blocks, and each was deployed after its tests, its random games ("any playable packets") and a browser game with its packets:

- **Casting:** additional and optional costs (kicker, "you may waterbend"), sacrifice and discard costs, cost reductions from static abilities ("the first … each turn" too), flashback (printed, or granted until end of turn), casting from the top of the library, from exile by permission and without paying the mana cost, and mana that may be spent only on some spells.
- **Copies:** token copies ("except it isn't legendary"), copies of spells (storm, Jeong Jeong) that cease to exist as they leave the stack, and copies of an attacking creature's triggered ability.
- **Triggers:** delayed and reflexive triggers (once, every time this turn, until your next turn, one per object), Saga chapters with lore counters, "one or more" and "only once each turn", and the events becomes the target, becomes untapped, sacrificed, discarded, milled, put into a library, leaves without dying and attack triggers.
- **Characteristics:** keyword counters, keywords lost, creature types set, ward and crew, and a permanent with the abilities of another card (Koh).
- **Effects:** distributing counters, modes chosen on resolution (one or repeated), changing a target, revealing until a card, last-known information for a creature's controller, power and counters, and excess damage as an amount.

A few cards are approximated, each noted in its script and its test. Targets that a mode would choose as a spell or ability is put on the stack are chosen on resolution for the modes Bumi, Appa, Chong and Lily and Fiery Confluence choose then. Copies keep their targets. Reckless Blaze adds {R} for any of your creatures that dies this turn, not only those it damaged. Tectonic Split's "one colour" may be any colours, and Accumulate Wisdom puts the rest on the bottom in the order seen.

## Adding cards and mechanics

A card is one module, and so is a mechanic. A new card costs as much as its rules are new to the engine, so the engine is built to the Comprehensive Rules, not to the Avatar pool, and adding cards is then mostly scripting. Each card falls into one of three tiers:

| Tier               | What the card needs                           | Work                                                                                                          | Example                                                           |
|--------------------|-----------------------------------------------|---------------------------------------------------------------------------------------------------------------|-------------------------------------------------------------------|
| 1\. Script only    | Effects the vocabulary already has            | One script file and its card test                                                                             | Another "deal 3 damage to any target", another earthbend creature |
| 2\. New vocabulary | A new building block on rules the engine has  | One effect module, or one field in `abilities.ts` and the code that reads it; its rules test; then the script | "Return up to two cards", a new trigger event                     |
| 3\. New rules      | A mechanic or card type the engine leaves out | An engine module with rules tests                                                                             | Planeswalkers, double-faced cards, control changes                |

**Adding a card (tier 1).**

1. Find the card's Oracle id in `src/cards/cards.json`.
2. Write `src/cards/scripts/<card-name>.ts`: the Oracle text as a comment, then `export default card({ oracleId, name, … })` with only the abilities that need a script, using `keywords.ts` for the set's keywords.
3. Add a `cardTest('<card name>', …)` to a file in `tests/cards/`: a small board from the harness, the card played, and its printed behaviour checked.
4. Run the tests. Nothing else changes: the registry finds the file, coverage marks the card scripted, and its packets become playable once all their cards are covered.

**Adding a mechanic (tier 2).** When a card needs an effect the vocabulary lacks:

1. Write `src/engine/effects/<mechanic>.ts` with the effect's type and its handler. The type is an interface whose one distinctive field names the mechanic, as in `{ mill: PlayerRef; n: Amount }`. The handler, a `Handler<Mill>`, works through the `Resolution` that `kit.ts` passes it: amounts evaluated now (`n`); the players and objects a reference names (`players`, `objs`, `recipients`); `log` for the game log; `ask` and `answer` for a player's choice; `then` to run more effects next; and `addEffect` for a continuous effect.
2. List it in `src/engine/effects/index.ts`: its type in `Effect`, its handler in `HANDLERS`. The type checker refuses an effect type without a handler.
3. Test it in `tests/abilities.test.ts` with a test card from `tests/ability-cards.ts`, then use it in the card's script.

A mechanic that asks a player uses one of the general decisions, which the prompt panel already draws: `pick` (between a minimum and a maximum of some cards, or none: discards, searches, optional costs, looks at the library), `choose` (one option of several, or up to a maximum of them: modes chosen on resolution, a new target, where a card goes), `arrange` (scry and surveil), `distribute` (counters divided among creatures), `may`, `payOrElse` ("unless … pays", or with a reward, "you may pay {1}; if you do …"), `castFree` (cast a spell without paying its mana cost) and `chooseColor`. A new kind of decision is needed only when none fits, and it costs three more places: its type in `types.ts`, its check in `engine.ts`'s `answer`, and its prompt in `src/ui/Prompts.tsx`.

**The six kinds of effect.** Almost everything a card does that isn't a one-shot effect is one of six kinds, each the Comprehensive Rules' own, each declared in `abilities.ts` and applied at one point in the engine. A new card uses them; a new mechanic is usually a new field of one of them, read where that kind is applied, with its rules test:

| Kind                                                          | Declared as                                                                                 | Applied in                                                                                                       | Examples                                                                                |
|---------------------------------------------------------------|---------------------------------------------------------------------------------------------|------------------------------------------------------------------------------------------------------------------|-----------------------------------------------------------------------------------------|
| Continuous effect (613), including granted abilities (613.1f) | `Continuous`: types, abilities added or removed (`grants`, `grantsOf`), power and toughness | The layers (`characteristics.ts`): an object's triggered and activated abilities are part of its characteristics | Iroh's "gains firebending 2", Lost in Memories, Koh, Honest Work                        |
| Permission to play from elsewhere (601.2a, 305.1)             | `Permission` on the card, or found from a rule or static ability                            | `permissions.ts`, read by casting, playing lands, the payment and the legal actions                              | Flashback, airbending, Hama, Hakoda, "you may play that card this turn"                 |
| Replacement (614)                                             | `Replacement` on a card; `exileIfWouldDie` in an effect                                     | `replacements.ts`, as a permanent enters and wherever a card leaves its zone                                     | Enters tapped or with counters, Solid Ground, exiled if it would die, flashback's exile |
| Restriction (613.11)                                          | `Restriction` in a continuous effect (`restricts`)                                          | `combat.ts` and the untap step                                                                                   | Can't block, can't be blocked by creatures with power 2 or less, doesn't untap          |
| Trigger (603), on one stream of events                        | `TriggeredAbility` and its `TriggerEvent`; delayed and reflexive triggers from effects      | `triggers.ts`: pending triggers and abilities on the stack carry their definition                                | Every "when", "whenever" and "at", earthbend's return                                   |
| Cost (118, 601.2f)                                            | `Cost`, `costOptions`, `additionalCost`, reductions                                         | `payment.ts` (mana and waterbend) and `costs.ts` (the rest)                                                      | Kicker, waterbend, sacrifice and discard costs                                          |

The other building blocks are each read in one place: a filter field, amount or condition in `evaluate.ts`, and a fact about this turn in `history.ts` (an ordered list of what happened, which "this turn" conditions ask about). A permanent that leaves the battlefield is remembered as it last existed (608.2h), characteristics and counters, until the turn ends. Keywords that are more than a rule of their own expand into these kinds in `keywords.ts`: firebending, storm and mentor are triggers, crew and equip are activated abilities, flashback is a permission and a replacement.

**What keeps tier 3 small.** The core modules implement the general rule, not the Avatar subset:

- **Layers:** all seven layers and timestamps, with dependencies stubbed.
- **Frameworks:** replacement effects and triggers as general systems.
- **Objects:** a controller separate from the owner, so control changes extend the engine without rewriting it. There is no face list yet: double-faced cards, which the pool doesn't have, would add one.

The rules the pool never touches are left out of play, not out of the data model.

**Import pipeline.** A new export goes through the same build step. Coverage then lists the new cards as *missing*, and setup leaves their packets out until every card in them is covered. `scripts/scan-cards.ts` tags the features each new card needs, which sorts them by tier. Nothing about a new card needs to be anticipated; the scan shows what's new.

**The real cost** is tier 3, and it's known per set before any code is written, by the same scan done for the Avatar pool.

## Risks

The biggest risk is scope: a rules engine plus one script per card is far more work than v2, and a single wrong card can spoil a game.

| Risk                              | Why it matters                                                                                | Mitigation                                                                                                                                                                                              |
|-----------------------------------|-----------------------------------------------------------------------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Card scripting effort             | Hundreds of cards, each needing a script and a test                                           | Build order by mechanic, not by card; the drafting tool for common templates; play with any deck as soon as its cards are tested                                                                        |
| A card that breaks the vocabulary | Copy effects, control changes or rule-bending statics can need engine work, not just a script | Find them in the export first (the PRD's "hard cards"); size them before committing to the whole pool                                                                                                   |
| A rules bug mid-game              | Strict play has no free-form moves to fix it                                                  | Undo; the decision log exported with the bug report becomes a golden test once fixed; a judge action corrects the game by hand and writes that report                                                   |
| Hand-off fatigue                  | Too many hand-offs make one-device play tedious                                               | Stops and one-tap Pass; measure hand-offs per turn in real games and tune the defaults                                                                                                                  |
| Layer dependencies (613.8)        | Rare, but hard to get right                                                                   | The M0 scan found one case: Honest Work removing the ability of a creature that grants abilities to others. Implement dependencies for that kind of effect, with a rules test, and nothing more general |
| Offline size                      | Bundled images could make the install large                                                   | Measured: 44 MB for the 354 large images; if that proves too much on a phone, fall back to v2's cache-on-first-use                                                                                      |
| Rules changes after launch        | The Comprehensive Rules change with new sets                                                  | v3's pool is fixed, so only changes that touch these cards matter; check each update's bulletin against the rules tests                                                                                 |
