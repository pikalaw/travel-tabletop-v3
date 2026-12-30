# Travel Tabletop v3.5 — Product requirements

Nov 23, 2026 · @Lawrence Tsang

## Overview

v3 turns the v2 playmat into a rules-enforcing game: two people share one device, the app runs every turn, step and priority pass, and only legal moves happen. It plays the Avatar card pool only, in two-player constructed games with decks of three 20-card packets, and it tallies every number a player would otherwise track by hand.

What changes from v2:

|           | v2                                               | v3                                                                                                 |
|-----------|--------------------------------------------------|----------------------------------------------------------------------------------------------------|
| Rules     | None: a playmat, players move anything anywhere  | Enforced: the app knows turn structure, costs, timing, combat and every card in the pool           |
| Devices   | One device, or two over local Wi-Fi              | One device only; no networking, pairing or TURN                                                    |
| Card pool | Any card imported from Scryfall                  | The Avatar cards in the user's Scryfall export; nothing else is playable                           |
| Numbers   | Counters and "This turn" changes entered by hand | Power, toughness, counters, life and mana computed by the engine                                   |
| A drag    | Moves the card                                   | States an intent (cast, play a land, attack); the engine checks it, asks for choices, then does it |
| Undo      | Reverts the last action                          | Reverts the last decision, back to any earlier one                                                 |

v3 lives in its own GitHub repository, so v2 stays as it is. It keeps v2's stack (an offline PWA in Preact and TypeScript) and its look: the role colours, the full-screen card view, the log and the footer. The board layout is new (see Board layout).

**v3.5** adds Claude as an opponent: one person plays against Claude on the same device, through the Anthropic API with their own key, and nothing else changes for two people. Claude plays by the same rules and through the same questions as a person, in one of several personas, and chats during the game. See Playing Claude (v3.5).

## Goals and non-goals

**Goals**

- Every rule that the Avatar cards touch is enforced: an illegal action is never offered, or is refused with the reason.
- Every card in the pool works as printed. A card the engine does not support yet cannot go in a deck.
- Nothing is tallied by hand: the engine computes power and toughness, counters, life and mana.
- Two people can play a whole game on one phone or tablet without seeing each other's hidden cards.
- Any decision can be undone, so a mis-tap or a misunderstood rule never ruins a game.
- It still works offline, as v2 does. A game against Claude needs a connection.

**Non-goals**

- Cards outside the Avatar pool, and rules only other sets need (for example sagas, planeswalkers or day/night, unless an Avatar card uses them).
- Two devices, an online opponent or spectators.
- A scripted computer opponent. From v3.5 the computer opponents are bots played by a model, Claude through the Anthropic API and Gemini through Google's (see Playing Claude).
- Moving cards freely as in v2. There is no manual mode; undo is the escape hatch.
- Commander, in any form, and games of three or more players.
- Deck building beyond importing a list and checking it is legal.

## Players and the shared device

Two players share one phone. Seven principles decide everything the app does with it: who is asked, what shows, and when the phone changes hands. Every behaviour in this section follows from them. A change that can't be explained by them changes the principles here first, so the rules don't drift into exceptions.

**Principles.**

1. **One question at a time, belonging to one player.** The engine always knows whose question it is: priority, a declaration, or a choice (a target, a mode, a discard, a scry). The screen serves that player, except during the shared moments below.
2. **Hidden cards, and what one player alone has seen, show only to their owner, after Look, while that owner alone is being asked.** Anything both players watch blinds both hands: a hand-off, a pass from the hand-off bar, a playback of what just happened, a new turn, the game's end. After a shared moment the next player taps Look again, even if they were holding the phone. Once the game has ended nothing is hidden: every line shows, and a replay of the game shows both hands.
3. **Whether the app asks, and whom, depends only on public information.** The response windows are fixed (the table below), and whether anything can attack or block is public too. A window opening, or the hand-off bar's words, never hint at anyone's hand.
4. **Hidden information may only shorten the looking player's own path.** After Look, a question whose only legal answer is Pass is answered for that player, but only when the next question is theirs too: a defender with nothing to cast goes from Look straight to declaring blockers, and an active player with nothing to do in the first main phase goes straight to declaring attackers. The app never skips toward the other player, so nobody finds a screen missing. This is the only automatic answer that reads a hand.
5. **A declaration with no legal choice is skipped, and the tap before it says so.** When nothing can block, the defender's Pass reads "Pass: nothing can block" and the hand-off bar says so too ("Lawrence attacks with Momo, nothing can block"); when nothing can attack, the active player's Pass reads "Pass: skip combat, nothing can attack". The log records it ("Claire has no creature that can block"). Nothing a player expects disappears without being told first.
6. **A pass needs no hidden information.** It costs one tap on the hand-off bar, without Look, so the phone can stay flat on the table. Passing ahead is said out loud to both players.
7. **The footer's colour says who should hold the phone:** a player's colour for their question, neutral gold for a shared moment both watch. Undo that would take back the other player's decision asks first and names them ("Undo Claire's block").

**One person against Claude (v3.5).** A seat is a person or Claude; with two people the principles above read exactly as written. With one, the other seat Claude's, nobody else may be watching the device, so: a question for Claude's seat goes to Claude, never to a hand-off (1); nothing blinds, the board faces the person all game and their hand stays shown, while Claude's cards never show and Claude sees only what its seat may (2); every Claude window takes a short random delay, so its timing says nothing about its hand (3); and Claude plays under a person's rules: only legal options, its choices in the decision log like anyone's.

**Rules simplifications.** These change how the rules are presented, not who sees what, so they are not exceptions to the principles:

- **Windows open only where instants matter** (the table below); the engine passes for both players in every other step. The pool's 55 instants and 5 flash cards are nearly all combat tricks, removal and three counterspells; almost nothing wants upkeep or the draw step.
- **Your own priority after casting is passed for you.** There is no Hold priority: nothing in the pool needs a response to your own spell before the other player can act, and a spell cast in response to yours gives you a window over it anyway.
- **Draws, combat damage and state-based actions happen by themselves.** The app asks only real choices, such as how an attacker splits its damage among several blockers.

**Hand-offs.** When the question passes to the other player, or after a shared moment, the board shows the public view, turned to the player who acts next, and the hand-off bar: "Claire to act: Lawrence cast Fists of Flame". It has the menu, Undo, Pass (›), pass ahead (») and Look (an eye). Most hand-offs end with Pass, in one tap; Look shows her hand and the full choice. Passing the turn blinds the device and hands it to the next player, as in v2.

The windows (a step with neither player's window passes by itself):

| Window                               | Who gets the one-tap choice                        |
|--------------------------------------|----------------------------------------------------|
| Something goes on the stack          | The player who didn't put it there                 |
| Attackers declared                   | The active player first, then the defending player |
| Blockers declared                    | The active player first, then the defending player |
| The active player's end step         | The other player                                   |
| Each main phase, with an empty stack | The active player (to cast at sorcery speed)       |

A typical turn then has the blocking decision and about four one-tap windows, plus one per spell. The attacker's window after attacking is where "can't be blocked this turn" goes, as at a table. The phone moves only when someone responds.

**Passing ahead, out loud.** At any window a player may tap » to pass until end of turn. Since that is a statement about one's own hand, the app shows it to both players ("Claire passes until end of turn"), as saying "no responses" would at a table. It's chosen, not inferred, and it takes one tap with no question, since that is the common case: a player with nothing to do for the rest of the turn. A player who wants a window later in the turn (a trick after combat, an instant at the end step) passes with › instead. The hand-off bar offers it too (»), beside Pass and Look, since it needs no hidden cards. It ends early when the other player puts a spell, ability or trigger on the stack, since what was said didn't cover it: the player gets the window to respond, and play goes on with the usual stops. Their own spells and triggers don't end it. Claude, which answers each window in a call anyway, may also announce "Pass this combat", which ends with the combat.

**Choices that belong to the other player** always hand off, whether or not they need hidden cards: blocking, discarding, choosing a mode for their own trigger, ordering their triggers, and the mulligan. Private looks (search, scry, "look at the top N") happen only on the owner's screen; the other player sees that a look happened and how many cards.

## Format

One format: two-player games under the standard rules of play, with each deck made of exactly three different packets out of the 76 twenty-card packets (60 cards). Commander is out of scope.

| Rule          | v3                                                                                                                                                                                                                                                       |
|---------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Deck          | Three different packets shuffled together: 60 cards. Both players may pick the same packets, and Beginner Box decks mix with Jumpstart packets                                                                                                           |
| Copies        | Within the standard limits by construction: no packet holds two copies of any card, so three different packets hold at most three copies of a card other than basic lands, and the deck meets the 60-card minimum. The legend rule still applies in play |
| Starting life | 20                                                                                                                                                                                                                                                       |
| First player  | Chosen by a seeded coin flip, whose winner chooses to play or draw; in a rematch, the loser of the last game chooses. Whoever plays first skips the draw on turn 1                                                                                       |
| Mulligan      | London mulligan: draw 7, put one card on the bottom per mulligan taken                                                                                                                                                                                   |
| Lands         | Each packet brings 6 to 8 basic lands, so lands stay about a third of any deck, plus any Thriving lands                                                                                                                                                  |

**Choosing packets.** The game setup lists the packets with their colours and themes ("Avatar JS: Firebending (1)"); holding a packet opens its cards in the full view, each once with its count, to swipe through before picking. Packets in three or more colours are legal but harder to cast, so the setup shows the deck's colours and size as packets are picked. A pick can be saved and named for next time. "Which packets? Read the guide" opens the packet guide, a page the app ships and keeps offline: per colour, a table of each packet's theme, creatures, flyers, reach, removal (a creature dealt with for good), tempo (airbending, bouncing, tapping, countering) and average mana value, then a few sentences on how each plays, its answers and what troubles it, and its cards. The counts come from the card data; the descriptions were written from reading every card, for people and for Claude. scripts/packet-guide.ts builds the page and docs/packets.md from the card data and src/cards/guide.ts, and a test fails while either is stale.

**Player colours.** Each player picks a colour from a fixed palette: red, blue, green, purple, teal and pink (red and blue by default). The colour the other player took is dimmed and marked with their initial, so the two can never match. Gold is left out, since it means "selected" and "your move". Picking red with green shows a note that some colour-blind players can't tell them apart. The colours are kept with the game, so a reload or a rematch keeps them, and the next setup starts with the last picks. On the board, each player's colour is their half, hand, name, footer, target rings and arrows, undo button, log banners and turn sweep.

## Rules the app enforces

The engine follows the Magic Comprehensive Rules (at least the 14 November 2025 edition, which added the Avatar mechanics), limited to what the card pool can reach. Every rule below is applied without asking; the players only make the choices the rules give them.

**Turn structure.** Untap, upkeep, draw; first main phase; combat (beginning, declare attackers, declare blockers, combat damage, with a first-strike damage step when needed, end of combat); second main phase; end step; cleanup (discard to seven, damage wears off, "until end of turn" effects end). Steps where nothing can happen and no one has a stop pass by themselves.

**Priority and the stack.** Players get priority as the rules say: the active player first, then the other after each pass. Spells and abilities go on the shared stack and resolve top first once both players pass in a row. Mana abilities don't use the stack.

**Casting and costs.** The engine allows only what's legal now:

- **Timing:** sorcery speed versus instant speed, and one land per turn.
- **Costs:** the full cost, with additional and alternative costs, cost increases and reductions (Gran-Gran's discount, affinity for Allies) and X.
- **Choices:** targets, modes, and how damage or counters are divided.

Mana is paid automatically: players don't tap lands one by one. The app taps plain lands before creatures (a mana creature, an earthbent land), and a land the spell or ability targets after the other lands (so the land Earthbending Lesson makes a creature with haste stays untapped), and of the lands, those making fewer colours first, so the flexible ones stay open for later spells; it doesn't look at the hand (the study is docs/mana-payment-study.md). It asks only when paying would tap a creature (a mana creature, an earthbent land, or a creature helping a waterbend cost), since that creature then can't attack or block, or the land the spell targets, which it does only when nothing else pays. Then the payment panel shows which sources will be tapped, and the player can choose others (see Choosing lands).

**Draws happen by themselves.** The draw for the turn and every "draw a card" effect move the card straight to the hand. The app asks only for the real choices: a "may draw", which cards to keep from "look at the top three", what to discard after "draw, then discard". A choice that belongs to the other player hands off.

**Abilities.** Activated abilities with their costs and timing. Triggered abilities go on the stack the next time a player would get priority. When several trigger at once: the active player's first, then the other's, and each player orders their own. Targets and modes are chosen as the trigger goes on the stack. Static abilities apply all the time, in the rules' layer order.

**Combat.** Legal attackers (not summoning-sick unless they have haste; vigilance doesn't tap) and legal blocks (flying, reach, menace and other restrictions). Damage follows first strike, double strike, trample, deathtouch and lifelink. The active player assigns an attacker's damage among its blockers.

**Combat resolves itself.** Players declare attackers, then blockers; a declaration with no legal choice is skipped, and the tap before it says so (principle 5); the engine does everything else:

- the first-strike damage step;
- combat damage, with deathtouch, trample and lifelink applied;
- creatures dying, triggers, life totals.

The one choice left is an attacker blocked by two or more creatures. Since the 2024 rules, its controller divides its damage among the blockers however they like. With trample, every blocker must get lethal damage before any goes to the player. Lethal means toughness minus damage already marked, or 1 from a deathtouch source.

- **Asked only when it matters.** With no trample and enough power to give every blocker lethal damage, every split gives the same result, so the engine does it without asking. Otherwise, the attacking player gets a prompt.
- **The prompt is pre-filled.** Lethal damage goes to the blockers with the least lethal needed first, so the most blockers die, and the rest goes to the last blocker, or to the player with trample. A stepper sits under each blocker on the board, plus one for the player when there's trample. The total stays equal to the attacker's power; one tap on Confirm accepts it.
- **Once per damage step.** With first strike in combat, the split is asked in each damage step for the attackers dealing damage then.
- **Blocking several attackers.** No card in the pool lets one creature do it, so the defending player never splits damage.

**State-based actions,** checked whenever a player would get priority:

- A player loses at 0 life, or on drawing from an empty library.
- A creature with 0 toughness dies. One with lethal damage, or any damage from a deathtouch source, is destroyed, so it dies unless it's indestructible.
- The legend rule applies.
- +1/+1 and −1/−1 counters on the same permanent cancel in pairs.
- An Aura with an illegal object is put into the graveyard.
- Tokens that left the battlefield cease to exist.

**Replacement and prevention effects** change an event as it happens. If two apply, the affected player or object's controller chooses the order.

**Game end.** Win, loss and draw are declared by the engine, with the reason.

## Card pool and set mechanics

The pool is 343 different cards in 76 twenty-card packets, plus 11 tokens, from the user's v2 deck export of 9 November 2026. It has no commanders and no decks larger than 20 cards: every list is a Beginner Box deck or a Jumpstart packet.

|                     | Count                                                                                                                                                                                                                     |
|---------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Packets             | 10 Beginner Box ("Avatar BB"), 66 Jumpstart ("Avatar JS"), each 20 cards                                                                                                                                                  |
| Different cards     | 343: 5 basic lands, 338 others                                                                                                                                                                                            |
| By set              | Avatar: The Last Airbender 191, Avatar Eternal 140, 12 reprints from other sets (the five Thriving lands, Brainstorm, Frantic Search, Lightning Strike, Valorous Stance, Run Amok, Duelist's Heritage, Cathartic Reunion) |
| By type (non-basic) | 190 creatures (86 legendary cards in all), 55 instants, 36 sorceries, 34 enchantments (4 sagas, 8 Auras), 18 artifacts (9 Equipment, 4 Vehicles), 8 lands                                                                 |
| Tokens              | Ally, Soldier, Spirit, Clue, Food, Ballistic Boulder, Copy, Human Soldier and a few more                                                                                                                                  |
| Rulings             | 337 cards have a rulings entry, 170 with text                                                                                                                                                                             |
| Images              | 1,062 files, 80 MB (small and large)                                                                                                                                                                                      |

**The set's mechanics,** by how many cards use each:

| Mechanic                | Cards                               | What the engine needs                                                                                                                                 |
|-------------------------|-------------------------------------|-------------------------------------------------------------------------------------------------------------------------------------------------------|
| Allies (creature type)  | 79                                  | Type checks and counts ("for each Ally you control", affinity for Allies)                                                                             |
| Lessons (spell subtype) | 42, and 23 cards that refer to them | Counting Lesson cards in a graveyard                                                                                                                  |
| Earthbend N             | 21                                  | A land becomes a 0/0 creature with haste and N +1/+1 counters; when it dies or is exiled it returns tapped (type change, counters, a delayed trigger) |
| Firebending N           | 20                                  | An attack trigger that adds {R} which lasts until end of combat instead of emptying between steps                                                     |
| Waterbend {N}           | 17                                  | A cost you may help pay by tapping your artifacts and creatures, {1} each (like convoke)                                                              |
| Airbend                 | 9                                   | Exile a permanent; while exiled, its owner may cast it for {2} instead of its mana cost                                                               |
| Food, Clue              | 28                                  | Predefined tokens with sacrifice abilities                                                                                                            |
| Exhaust                 | 6                                   | An activated ability usable once                                                                                                                      |
| Stun counters           | several                             | Replacement: a stunned permanent stays tapped instead of untapping, losing one stun counter                                                           |

**Other rules the pool needs:**

- **Common keywords:** flying, vigilance, reach, menace, defender, first and double strike, trample, deathtouch, lifelink, haste, flash, hexproof, ward, prowess.
- **Keyword abilities:** cycling (including landcycling and typecycling), kicker, flashback, storm, affinity.
- **Library and graveyard actions:** scry, surveil, mill.
- **Permanents:** sagas, Equipment, Auras and Vehicles with crew.
- **Costs:** hybrid mana and X costs.
- **Choices:** modal spells, dividing counters.
- **Effects:** counterspells.
- **Counter kinds:** experience, quest and lore counters.
- **Memory:** "this turn" facts (29 cards).

**Rules the pool never touches, which the engine can leave out:** planeswalkers, battles, double-faced cards, control-changing effects, extra turns or combats, damage prevention, poison, Phyrexian mana, switching power and toughness. Each was checked by searching the whole pool for it. Two near misses the engine must still model: an owner who isn't the controller (Fire Nation Salvagers puts the opponent's card onto your battlefield; Fire Lord Ozai and Hama cast the opponent's cards), and layer dependencies (613.8), which Honest Work needs (below).

**Hard cards.** The M0 scan ([docs/card-scan.md](./card-scan.md)) read every ability line in the pool and lists 38 cards whose rules go beyond the effect vocabulary, sized as 2 large (a week or more), 9 medium (a few days) and 27 small (a day or less). The large and medium ones:

- **Koh, the Face Stealer** (L): has every activated and triggered ability of the last chosen card exiled with it.
- **Honest Work** (L): loses all abilities and becomes a 1/1 Citizen named Humble Merchant with a mana ability, which touches layers 3, 4, 6 and 7 at once. On a creature whose ability grants others theirs (Aang, Air Nomad; Smellerbee), the removal must apply first: a real 613.8 dependency.
- **Copies on the stack:** Firebender Ascension (copy a triggered ability), Jeong Jeong (copy the next Lesson), Storm of Memories (storm, and a free cast from the graveyard).
- **Bolt Bend:** changes the target of a spell or ability.
- **Casting from elsewhere:** Hakoda (look at and cast from the top of the library), Hama (cast the opponent's exiled card by waterbending), Fire Lord Ozai (play the opponent's exiled card; combat-long mana).
- **Princess Yue:** returns as a land named Moon, if she was a nonland creature.
- **Animal Attendant:** mana that remembers what it was spent on.

The small ones include the token copies (Joo Dee, Ran and Shaw), free casts (Descendants' Path, Yue, the Moon Spirit; Zuko, Exiled Prince), choices that belong to the other player (Combustion Man, Wan Shi Tong, Destined Confrontation), the private reveal of Dai Li Indoctrination, and Solid Ground's replacement.

## Auto-tallied numbers

No number is typed in v3: the engine computes each one, and a tap on any number shows where it came from.

| Number                                                                                                                                                                                                                                                                                                                                                                   | Shown on                                                                                                                                                          | Comes from                                                                                                                                                                                                             |
| ---------------------|-------------------------------------------------------------------------------------------------------------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Power and toughness                                                                                                                                                                                                                                                                                                                                                      | A badge on each creature, green when above the printed value, red when below                                                                                      | The printed value, then every effect in layer order: setting effects, +1/+1 and −1/−1 counters, "until end of turn" changes (the v2 "This turn" line, now automatic), static abilities such as anthems, then switching |
| Damage marked                                                                                                                                                                                                                                                                                                                                                            | A small red mark beside the toughness                                                                                                                             | Damage dealt this turn; it wears off in cleanup                                                                                                                                                                        |
| Counters                                                                                                                                                                                                                                                                                                                                                                 | The card's badges, as in v2                                                                                                                                       | Placed and removed only by card effects and the rules                                                                                                                                                                  |
| Life                                                                                                                                                                                                                                                                                                                                                                     | Each player's stats box                                                                                                                                           | Damage, life loss and life gain, with lifelink                                                                                                                                                                         |
| Poison                                                                                                                                                                                                                                                                                                                                                                   | The stats box, when above 0                                                                                                                                       | Poison counters given by effects                                                                                                                                                                                       |
| Mana pool                                                                                                                                                                                                                                                                                                                                                                | The lands strip's open pips, then mana not yet spent ringed in gold: a solid ring empties after the step, a dashed ring (firebending's) lasts until end of combat | Mana added and not yet spent; it empties between steps                                                                                                                                                                 |
| A card's cost                                                                                                                                                                                                                                                                                                                                                            | The card in hand, when it differs from the printed cost                                                                                                           | The printed cost plus kicker and other additional costs, increases and reductions                                                                                                                                      |
| Conditions                                                                                                                                                                                                                                                                                                                                                               | A small check on the card when a condition it states holds (for example "three or more Lesson cards in your graveyard")                                           | Counted from the game state                                                                                                                                                                                            |

Example breakdown, shown on a tap: "Sokka 4/6 = 2/4 printed + 1/1 counter + 1/1 from Iroh until end of turn".

## Board layout

The battlefields get the full width of the screen. Nothing is dropped on a pile any more, so the graveyards, exiles and libraries shrink to icons. Lands, which nobody taps by hand, shrink to a thin strip. Both orientations are supported: portrait is specified first, and landscape, for tablets and phones turned sideways, after the table (see Landscape). From the top of a phone held upright:

| Band                   | What it shows                                                                                                                                                                                                                                                                                                                                                                  |
|------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Opponent's stats bar   | Name in the player's colour, life, hand size (on your own bar, a tap hides or shows your hand), and any counters the player has, each by its symbol (★ 3 for experience counters); then icons: Library (count), Grave (count, and Lessons as "L1"), Exile (count). A crowded bar (a long name, "passes this turn", target rings) scrolls sideways, so the icons stay reachable |
| Opponent's lands strip | One chip per land name ("Mountain ×3"), a pip per land in its colour (a Thriving land's split between its two once chosen), dimmed when tapped; at the right, the mana still open ("open R R B")                                                                                                                                                                               |
| Opponent's battlefield | Their creatures and other non-land permanents, full width, each with its power/toughness badge                                                                                                                                                                                                                                                                                 |
| Centre band            | With an empty stack: "Turn 3 · Lawrence · Combat: blockers declared", in the active player's colour. With something on the stack: the turn shrinks to the left ("T3 · Lawrence · Blockers") and the band grows to a row of small cards, top item first ("Stack 1 · Fists of Flame · Lawrence · target Sokka"); it scrolls sideways, and a tap opens an item's full view        |
| Your battlefield       | As the opponent's                                                                                                                                                                                                                                                                                                                                                              |
| Your lands strip       | As the opponent's                                                                                                                                                                                                                                                                                                                                                              |
| Your stats bar         | As the opponent's                                                                                                                                                                                                                                                                                                                                                              |
| Your hand              | Folded away while blinded, during a hand-off, or while empty; castable cards glow gold, the rest are dimmed                                                                                                                                                                                                                                                                    |
| Footer                 | The priority and prompt bar: what passing does ("Pass: combat damage"), Pass, and during a hand-off the hand-off bar with the menu, Undo, » (pass ahead), Pass and Look (an eye). Every footer has the menu (☰), the hand-off bar and the game's end included                                                                                                                  |

**Landscape.** On a screen wider than tall and at least 700 px wide (an iPad held sideways, or a large phone), the board keeps the same parts but takes the left of the screen, and a side column takes the right:

- **The board, on the left.** The opponent's half, your half and your hand, top to bottom, as in portrait. Each half puts its stats bar and lands strip on one line, so the battlefields get the height, and cards grow to fill it (up to about 240 px tall on an iPad). The hand's cards are bigger too, and overlap only when they don't fit.
- **The side column, on the right** (about a quarter of the width): the log at the top, docked and always open, newest last, with the lines since the last Look marked (against Claude, the chat box under it); then the centre band (the turn line, the stack as a list, top item first, each item with its controller, targets and ability text, or a step being played back), just above the prompt so its buttons are near the thumb; then the prompt; then the footer, its words on one line and its buttons under them. The band is still the drop zone while a card is dragged, and it grows to a large target.
- **The full view** puts the picture on the left and the text, actions and rulings on the right. Sheets are centred, no wider than a phone's.
- **Setup** lists the packets in columns across the width, with the game name beside Start.

Turning the device switches layouts at once, mid-game. A tablet held upright keeps the portrait layout, with bigger cards.

**The device's own bars.** Installed on an iPhone or iPad, the app runs under iOS's status bar and above its home indicator. Every screen keeps clear of both, using the space the device reports for them, so nothing is covered in either orientation; where nothing overlaps (most Android phones), that space is zero.

**The pile icons** open their sheet on a tap, as v2's pile viewers do. When the player the board faces can cast or play a card in a pile now, its icon glows and says so in a word ("Exile 1 · cast", "Grave 3 · cast"): an airbended card, a flashback card, a card Hama exiled. When an effect targets a card in one of them, its sheet opens by itself with the legal choices outlined.

**The pile sheets** are tall, nearly the whole screen, and show the pile's cards as the battlefield shows its cards: the same tiles, newest first, wrapping onto as many lines as they need (a sheet has the height a battlefield row lacks, so nothing scrolls sideways), with identical cards in heaps. A tap does what a tap on a card in hand does: it says how to read or cast the card ("Hold Zhao, Ruthless Admiral to see it and cast it."). A long press opens the full view, and a sideways swipe there steps through the pile. A card the person may cast or play from the pile now glows as a card in hand does. The full view says how the card is still part of the game, from the engine's links (any card's, either player's, since all of them were said out loud):

- **Castable from here:** why and for how much, and when if not always ("Airbended: Lawrence may cast it for {2}"; "Hama: Claude may cast it by waterbend {3}, during Claude's turns, while Claude controls Hama"; "Flashback: for {4}{R}"). For the player who may cast it now, the full view's Cast (or a swipe up) casts it, as from a hand; Cast is greyed with the reason when it can't be cast at this moment.
- **Held by a permanent:** "Exiled with Koh, the Face Stealer (Claude's)".
- **Coming back:** "Returns to the battlefield at the beginning of the next end step".

**Cards in a prompt.** A question about cards that are neither on the battlefield nor in the chooser's hand (a search of the library, the top cards Master Piandao shows, a scry or a surveil, a revealed hand, cards to cast for free) lists them in the prompt panel as the same tiles. Cards from more than one zone (Tale of Momo searches the library and the graveyard) are listed by zone, each under "From your library" or "From your graveyard", so a graveyard copy doesn't hide in a heap of the same card from the library. The panel has a fixed height, as a battlefield row does, so a long list scrolls sideways with a count at each edge, glowing gold when a card that can be picked is past it. A tap picks or unpicks a card, as when picking targets; one that can't be picked is dimmed, and a tap on it says why. A long press opens the full view, where a sideways swipe steps through the listed cards. When the choice is of whose abilities to gain (Koh's "Choose a creature card exiled with Koh"), the prompt shows under the cards what each would give, its activated and triggered abilities word for word, or that it has none, so nothing to gain.

**Gained abilities.** The full view of a permanent lists the activated and triggered abilities it has that aren't printed on it, under where they came from: "Has the abilities of Fire Navy Trebuchet" (Koh), with the card linked where it lies exiled, or "Gained from Trusty Boomerang". An ability that would choose from cards exiled with its permanent when none are (Koh's "Pay 1 life: Choose a creature card exiled with Koh") stays offered, since the rules allow it, with a note under it: "Nothing is exiled with it yet: you would pay for nothing". A Koh that left and came back is a new object, so cards exiled with the Koh before don't count.

**Chosen colours.** The full view of a land on the battlefield whose colour was chosen as it entered (the Thriving lands) says, under its type line, what it taps for, with its split dot, and the colour chosen: “Taps for black or blue (blue chosen as it entered)”. The log names the colour in words: “Lawrence chooses blue for Thriving Moor”. The full view of a permanent whose text counts its controller's counters (Toph, Earthbending Master's experience counters) says how many that player has: “Lawrence has 3 experience counters”.

**Lands as creatures.** An earthbent land is a creature, so while it is one it sits on the battlefield row with a power/toughness badge, and leaves its strip; it returns to the strip when it's a land again.

**Crowded battlefields.** Cards on a battlefield row keep their size however many there are: they fill the row's height, as on an empty board. A row with more than fits scrolls sideways (a sideways drag; a tap still acts on a card). At each edge with cards past it, a count shows how many ("‹ +2", "+3 ›"), and a tap on it scrolls that way. The count glows gold when one of the cards past that edge can be picked now (an attacker, a blocker, a target), so a legal choice is never out of sight unannounced.

**Heaps.** In a battlefield row, a pile sheet or a prompt's cards, identical cards show as one card, a **heap**, with a "×N" badge at its top right and two card edges behind it. Four Joo Dee tokens with nothing on them are one "Joo Dee ×4". Heaps are v2's, with v3's rules:

- **Identical** means the same card under the same controller in the same state: tapped or not, summoning sick or not, damage, counters, power and toughness now, the abilities it has now, and what restricts it. A card with attachments, a card in combat, and a card that other cards were exiled with never joins a heap, so what it carries stays visible.
- **The board's marks split them too.** A card the board marks on its own stays out of a heap: one picked for the question being answered, one being paid with, one a stack item targets, one blocking or blocked, one pulsing in a playback. So does a card that glows or is outlined when its twins don't.
- **One card at a time.** A tap on a heap acts on one of its cards: when picking attackers, blockers or targets it picks one, which then leaves the heap with its own mark (attacking with three of five Allies is three taps); otherwise it does what a tap on that card does. A long press shows one card. There is no way to act on a whole heap at once.
- **Heaps form and dissolve on their own.** They are only how the row is drawn: when cards become identical again (the untap step, for example) they heap again. Nothing about a heap is saved, logged or undone, and Claude still sees every card on its own. The badge pulses when its count changes.
- **Lands keep their strip.** The lands strip already counts lands by name ("Forest ×4"); heaps are for the battlefield rows, the pile sheets and the prompts' cards. A permanent a prompt lists heaps as on the battlefield, so an earthbent land never shares a heap with plain ones; off the battlefield, identical means the same card with the same links; the cards of a scry or a surveil never heap, since each one's place matters.

**Which way the board faces.** The players sit side by side, and the bottom half always belongs to the player who must act, so the bottom half, the footer and the acting player always share one colour. At a hand-off the board turns to the next player at once, blinded (no hand shows on either side); Look shows her hand; after a one-tap Pass the board turns, still blinded, to whoever acts next. During a playback the board faces the player whose turn it is, whoever passed, so every effect of a turn is seen the same way up; when the playback ends it faces whoever acts next. Each turn is a quick crossfade, since it happens at every hand-off and back, so it never looks like the cards jumped.

**The Hand chip.** Tapping your own Hand count folds your hand away or brings it back, for when the other player glances over. The opponent's Hand chip shows the count only and does nothing on a tap, because only the app decides whose hand may be seen. During a hand-off, tapping the Hand chip of the player about to act does the same as the footer's Look.

**The stack row.** With an empty stack the centre band is one thin line (about 28 px). When something goes on the stack it grows, with an animation, to one row of small cards (about 85 px), taking the height from the two battlefields so nothing else moves. The row is a side scroller: the top item, which resolves next, sits at the left end, slightly larger, with its controller and targets, under a small "resolves first" label; older items trail to the right, smaller. "Stack 3" counts every item, so it is clear when some are off screen. A tap on any item opens its full view.

**Showing targets.** A stack item names its targets in words ("Lawrence · target Sokka"), and the board shows them too:

- **Target rings.** Everything a stack item targets carries a small numbered ring, ◎1, the number being that item's place on the stack (1 is the top), in the colour of the spell's controller. The ring sits on a permanent; on a player's stats bar when the target is the player; on a pile icon when the target is a card in that pile; or on another stack item, as for a counterspell like Sokka's Haiku. With several items on the stack, each ring says which spell it belongs to.
- **One arrow at a time.** An arrow runs from a stack item to its targets: the top item's by default, since that is what players respond to, or the item last tapped in the stack row. Arrows for every item would cross once there are three.
- **A lost target shows at once.** When a target leaves or stops being legal (a creature that blinks comes back as a new object, CR 400.7), its ring goes, and the stack item reads "target gone: does nothing". An item whose every target is gone will be removed without effect when it would resolve.

**Showing blocks.** A line joins each blocker to the attacker it blocks, in the blocking player's colour: while blocks are being declared, as each pair is made, and from then until combat damage has been played back. Several blockers on one attacker meet at it. A blocker removed before damage (a spell, first strike) loses its line; the others keep theirs. While an attacker's damage is divided, only its lines show, the attacker and its blockers scroll into view in their rows, and the prompt says what each blocker needs to die ("needs 3"). The label on the blocker ("→ Zuko, Avatar Hunter") stays, for when one card of the pair is scrolled out of view.

**Auras and Equipment on the battlefield.** An Aura or Equipment sits just to the left of the permanent it is attached to, a third of it showing and the rest tucked behind, with a small gold chain on the seam, so the pair reads as one unit. It stays with what it's attached to even when the controllers differ, so Watery Grasp or Swampsnare Trap sits on the opponent's side, with a border in its own controller's colour. The full view of either card shows the pair as thumbnails under the picture (tap one to switch), names the other as a link ("Attached: Path to Redemption", "Enchanting: Fire Sages"), and sideways swipes step through the attached cards in the row. The pool has 8 Auras.

**One gesture rule for every scroller.** In the hand row and the stack row alike, a sideways drag scrolls the row, and a drag up or down lifts a card out of it.

**The band as a drop zone.** While you drag a castable card, the centre band lights up as "Cast", so there is an obvious place to aim. It is not the only place: a drop on empty battlefield space casts as well, a drop on a legal target targets it, and Undo takes back a slip.

**Ordering simultaneous triggers.** When several of one player's abilities trigger at the same moment, that player chooses the order they go on the stack (CR 603.3b); the last one put on resolves first. For example, with Avatar Enthusiasts and Haru, Hidden Talent in play, a third Ally entering triggers both. When the order can't matter (identical copies, or triggers that don't touch what the others read or target), the app sets it and asks nothing; when in doubt, it asks:

1. The triggers appear at the left end of the stack row at once, in a pre-filled order, highlighted as pending.
2. Only the highlighted cards can be moved: lift one with a drag up or down, then slide it sideways to its place. A sideways drag elsewhere still scrolls.
3. The footer names who is deciding ("Claire: order your triggers") and offers **Accept order**. Nobody gets priority until it is tapped, so no one can respond halfway through.
4. When both players' abilities trigger together, the active player orders theirs first, and they go lower in the stack; then the other player orders theirs, on top (CR 603.3b). Only the deciding player's cards are highlighted. Triggers are public, so this needs no blind hand-off.

**What it gains over v2:** the Command cells and the side columns are gone, and the lands rows drop from about 83 px to 30 px each. On a phone held upright, the battlefields span the full 390 px width instead of about two thirds of it, and each is about 270 px tall with the hand showing.

Mockup (390×844, the real cards from the export). Left: Lawrence has priority after blocks and is dragging Sokka's Sword Training, so the thin band lights up as Cast. Middle: the hand-off to Claire with three items on the stack, Cloudshift on top, all three targeting Sokka (rings ◎1–◎3, the arrow for the top item), and Lawrence's hand folded away. Right: Jet, Freedom Fighter has just entered; Haru's, Jet's and the Enthusiasts' triggers wait to be ordered, with Jet's lifted. Here the order matters: if Haru's earthbend resolves first, the land is a creature by the time Jet counts.

![The v3 board, three moments: acting, a hand-off with target rings, ordering triggers](images/board-v3-mockup.jpg)

The frames one at a time: [acting](images/mockup-acting.jpg), [hand-off](images/mockup-handoff.jpg), [ordering triggers](images/mockup-ordering.jpg). Their source is in [mockup/](mockup/).

## Playing

The board and gestures stay v2's; what changes is that every gesture asks the engine first. A drag is an intent, the engine answers with the choices it needs, and only then does anything move.

| Gesture                                                 | v3 meaning                                                                                                                                                                                                                                                |
|---------------------------------------------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Drag a card from hand and drop it anywhere on the board | Cast it, or play it if it's a land; while you drag, the lands that would pay light up. Not legal now: it snaps back with the reason ("Sorcery: only in your main phase with an empty stack")                                                              |
| Drag a card from hand and drop it on Choose lands       | Cast it with lands you choose: after the card's other questions, the payment panel opens (see Choosing lands)                                                                                                                                             |
| Tap a land or other mana source                         | Nothing: mana is paid automatically as you cast (see Rules). A long-press still shows the card                                                                                                                                                            |
| Long-press a card                                       | The full view, on any card anywhere (in play, attached, a lands chip, the stack, a hand, a pile, a prompt's list), whatever a tap means there; it lists what you can do with it now: Cast, abilities to activate. Illegal ones are greyed with the reason |
| Drag an ability line onto the stack                     | Activate it, as v2's drag to the Stack                                                                                                                                                                                                                    |
| Tap creatures in combat                                 | Declare attackers, then blockers: v2's combat mode, now the real declaration                                                                                                                                                                              |

**Casting a card.** Dragging a card out of your hand and dropping it means "cast it"; where it lands only matters for targets. The app then shows the card's real path, so players see the rule:

1. **To the stack.** The card settles at the left end of the stack row in the centre band, marked "waiting for Claire" while the other player can respond.
2. **Resolving.** Once both players pass, the card moves on by itself: a permanent to its controller's battlefield or lands row, an instant or sorcery to the graveyard. The app picks the row by the card's type, wherever it was dropped.
3. **Lands skip the stack.** Playing a land goes straight to the lands row and can't be responded to.

**Dropping on a target targets it.** Drop Lightning Strike on a creature or on a player's stats box, or an Aura on the creature it will enchant. If the drop lands on a legal target, that's the target and the target prompt is skipped. Dropped anywhere else, the app asks, with the legal targets outlined and named in the prompt; a permanent that has become more than its card is named with what it has become, as in the payment panel ("Forest · 7/7 creature"), so an earthbent land stands apart from the plain ones. Each also shows whether it is tapped: a land that isn't a creature by its pip, as on the lands strip, dimmed when tapped; anything else by the tap symbol, shown only when it is tapped.

**Then the app asks only what the card still needs:** a mode, X, kicker, targets the drop didn't choose. Then it goes on the stack, paid with lands and floating mana, with no confirm step: Undo takes back a miscast, and the hand-off bar offers Undo too, since the cast hands the next decision to the other player. The confirm step appears only when paying would tap a creature or an artifact (a waterbend cost) or turn mana into another colour, which are easy to miss and costly to notice late; it is the payment panel (see Choosing lands), and Cancel puts the card back with nothing changed.

**Choosing lands.** The app pays automatically (see Rules), but the player can always see the payment first and choose other lands:

- **While dragging.** As a castable card leaves the hand, the lands that would pay it light up in the lands strip and the others dim. The "open" pips at the strip's right end grow into a drop zone, **Choose lands**, as the centre band grows into "Cast". A drop anywhere else casts with the lit lands, as before; a drop on Choose lands asks what the card still needs (mode, X, targets) and then opens the payment panel. Choose lands is never a target, so no drop changes meaning: a spell that targets a land is still aimed by dropping it on that land.
- **The payment panel.** The cost is drawn as dots (see Mana as dots), each one filling as the lands chosen cover it. Under it, one row per kind of untapped source, one dot per source: filled will be tapped, hollow stays untapped; a tap switches it. Each dot has its land's colours (a Thriving land is split in two); a source that has become more than its kind (a creature, with counters, with something attached) has a row of its own, named for what it has become ("Forest · 3/3 creature · Path to Redemption"); a creature's dot has a ring, and while it is filled the row says it can't attack or block. Floating mana shows first, and the app's choice spends it before any land. The panel opens with the app's own choice filled in. A line says where the selection stands ("Pays", "Still needs" and the missing dots, or "One too many"), and Cast is enabled only when the selection pays exactly; Cancel puts the card back with nothing changed. The player never chooses a Thriving land's colour: the app works out which colour each land gives.
- **The confirm step is the payment panel.** When paying would tap a creature or an artifact, or a land the spell targets, the panel appears by itself, with the app's choice filled in. A payment that converts mana into another colour keeps a plain confirm: cost and sources, no dots to change.
- **The full view shows the payment.** Under Cast, the dots of the sources Cast would tap (ringed if one is a creature), and a second action, **Cast, choosing lands…**, which opens the panel. When Cast is greyed, the dots show what it would tap once allowed, and none when the cost can't be paid.
- **Only spells.** Abilities with a mana cost keep the automatic payment. Claude pays automatically too: its moves never choose lands.

**Mana as dots.** Wherever the app writes a cost (the payment panel, the full view's Cast options, "for {2} (instead of its mana cost {2}{W})", the pile links, prompts), it draws it as dots, never as letters: a coloured symbol is a dot in its colour, generic mana a grey circle with the number in it, a hybrid symbol a dot split between its two colours, and colourless {C} a grey diamond. Each dot carries its letter for screen readers and faintly inside it, so colour isn't the only way to read it. Claude's view keeps the text form, since Claude reads text.

**Without dragging.** Long-press a card in hand and use Cast in the full view; the same questions follow. Only a long press opens a card's full view, anywhere. A tap picks: an attacker, a blocker, a target; on a card that can't be picked it says briefly why ("Momo: it came under your control this turn"), and on a card in hand it says how to play it. While a question lets a card be picked, its full view has a button that picks it just as a tap on the board would, worded for the question (Put on the bottom, Target, Attack, Sacrifice); ✓ marks a picked card, and pressing again unpicks it. When the pick only marks the card (a Done or another pick follows), the view stays open, so a sideways swipe moves on to the next card; when the pick answers the question at once, as the board's tap would, the view closes. While playback shows what just happened, the prompt says what is being shown, and a tap on the board shows the next step, ending the playback after the last; the question follows. On the full view's picture, as in v2: a swipe up casts or plays the card (when that's legal now), a swipe down closes the view, and a sideways swipe steps to the previous or next card in the same hand, row, lands strip, pile or stack. The picture stays in place while the finger moves; only the card it shows changes. Held upright, the picture stays at the top of the view and gives way to the text: scrolling the text up shrinks the picture, down to a third of the screen, before the text passes under it, and scrolling back regrows it.

**Playback: what just happened.** One tap can do several things before the board settles: a spell resolves, a trigger resolves after it, combat damage is dealt. After each tap the app plays them back one at a time, starting paused on the first step: › shows the next step, » plays the rest by itself (a step every second and a half), and ✕ ends it. ✕ shows only where » doesn't, once the rest is playing or on the last step, so every effect is seen; a tap on the board shows the next step too, and after the last it ends the playback. A long press (or a tap) on the step's picture opens the spell or ability as it was on the stack, and any card on the board opens as it was at that step. A playback is a shared moment (principle 2): both hands are blinded, the board keeps facing the way it did, and the footer turns neutral gold ("Both: watch Explosive Shot"), with the menu and Undo. The prompt says what comes next ("then Claire looks to declare attackers"). When it ends, the board turns, still blinded, to the player who acts next, and the hand-off bar asks them to Look. The centre band shows the source's picture and the text that did it ("Iroh's ability: put a +1/+1 counter on target creature"), in its controller's colour, with what else happened ("Sokka dies"). A line says why when the numbers shown don't: whichever rule decides an outcome words its own reason, as "Forest dies (deathtouch from Pirate Peddlers)" or "Sokka dies (0 toughness)"; a creature dealt damage at least its toughness just dies, the damage line beside it saying why. Whatever it changed pulses on the board: a power/toughness change or a counter in green or red with a small label ("+1/+1 counter", "−2/−2"), a life total with "−3", a permanent that enters. Passes are never played back. Only public changes are shown, so a draw pulses nothing but the hand count. The changes come from comparing the board before and after each step, so every card works without its own animation.

**Legal moves are highlighted.** Whenever you have priority, everything you could do right now glows:

- **Cards in hand you can cast or play,** counting your untapped lands, other mana sources and any floating mana. Cost changes are already included.
- **Permanents with an ability you can activate,** and the ability lines in the full view.
- **Creatures that can attack or block,** during those steps.

A card that can't be cast shows no glow; the full view says why ("needs {R}{R}: one red source untapped", "no legal target"). While you drag a card, the sources its auto-payment would tap are outlined. Highlights show only to the player holding the device, and only for their own cards, so they never reveal the other player's options.

**Prompts.** When the engine needs a choice, a panel above the footer asks for it:

- **Targets:** legal ones are outlined on the board; tap to pick.
- **Modes and yes/no choices:** buttons.
- **X and dividing damage or counters:** steppers, like the This turn line.
- **Ordering:** triggers are ordered in the stack row (see Board layout); cards going to the bottom of a library are dragged into order in the prompt.

**Priority bar.** When a player has priority, the footer says what passing does ("Pass: Fists of Flame resolves", "Pass: go to combat") beside Pass, Pass until end of turn (»), Undo and the menu.

**Footer.** The free-form tools go: counter tags, the This turn steppers, Tokens, Untap all and Dice. Effects now make those changes. Pass turn goes: passing priority through the end step ends the turn. Point, the log, Undo and Redo, Blind and the menu stay.

**Help: how a turn works.** The game's menu (☰) and the home screen open a help page with the turn's phases and steps, and what the app does in each: which steps pass by themselves, where the response windows open, and what is asked. It's part of the app, so it works offline.

**Kept from v2:**

- The board's look: badges and marks (the layout is new, above). v2's role colours (you red, the opponent blue) become player colours, since on one shared device "you" changes hands: Player 1 is red and Player 2 blue for the whole game, and each player's half of the board, name, rings and arrows carry their colour wherever the board faces. The footer takes the colour of the player who must act, so a blue footer under a red board says the phone goes to the blue player.
- The full-screen card view, with its gestures and its scroll-to-shrink.
- Rulings.
- Card text with abilities.
- The log, in the menu; its ✕ or the menu closes it. Lines since a player last tapped Look are marked, which replaces v2's "while you were away" list, and each turn opens with a banner in its player's colour ("Turn 6 · Claire"), as in v2. A new turn also announces itself on the board: "Turn 6 · Claire" sweeps across in her colour for under two seconds, without stopping play. The game's end announces itself the same way, once the final playback has been watched: "Game over · Claire wins", with the reason, in the winner's colour (gold for a draw), for three seconds; it replaces a turn banner still on screen, and doesn't show again when a finished game is reopened.
- Long-press tips.
- Backups.
- The finished-games list.
- Offline use.

## Undo, log and replay

Undo steps back one decision at a time, any player's, as far back as the game goes. Since only legal moves exist, undo is how players recover from a mis-tap or a misread card.

- **What one step is:** one decision answered: a pass, a cast with all its choices, a declaration of attackers, an ordering. Everything the engine did automatically after it (triggers, damage, state-based actions) comes back with it.
- **Redo** brings back what Undo took, as in v2. The next decision clears it.
- **No rerolls.** Shuffles, coin flips and random picks come from a seeded random source, so undoing and redoing a shuffle gives the same order. Undo can't be used to fish for a better result.
- **Hidden information.** Undoing a draw or a look doesn't unsee the card. That's accepted in a friendly game, and the log records every undo.
- **Who may undo.** Whoever holds the device. An undo that crosses a hand-off (taking back the other player's decision) asks for confirmation: "Undo Claire's block?"

**Log.** Every decision and every automatic event is a line, numbered by turn as in v2, with public wording, so neither player's hidden cards are named. What one player alone has seen is a private line, beside the public one where there is one: the cards a scry, surveil or look at the library shows them and where each went, the cards they put on the bottom after a mulligan, the card a search found, and Claude's reminders. A player sees their own private lines as they see their hand (principle 2): against Claude, the person always; between two people, while they hold the device after Look. Once the game has ended everyone sees every line. Export and the game record always carry the private lines, so exporting during a game between two people shows them too: it is for after the game. The game record's log also carries system lines, for debugging and never shown on screen: each answer of Claude's the app refused and why, a reply cut off, a step-by-step rescue, a fall back to the safe default, an answer discarded by an undo, a failed call. Each line in the record's log says what kind it is (a game event, chat, a reminder, a system line) and sits where it happened.

**Replay.** A game is its deck lists, its random seed and its list of decisions; replaying them rebuilds the exact game. A game in progress saves after every decision. A call of a bot's cut off while the app was in the background is asked again, once, when the person comes back to the app, rather than stopping on a failure. Its address names it (#game=\<id\>), so a reload, or an accidental refresh, comes straight back to it, blinded; Back goes to the home screen, which lists the games in progress to resume and the finished games to look at again (the device keeps the last 10 games in all, those in progress included: past that, the oldest finished ones go; a game against a bot takes most of a megabyte, and the phone gives the app only a few), each with its name, players, turn or result, and when it was last played, and each can be deleted. A long press on a game's row downloads it as saved (its setup, every decision and Claude's side), without opening it, so even a game that fails to open can be sent for a look. Between the two lists, always (with no games, under the buttons), sits Momo: a small round crop of the art of Momo, Friendly Flier. At most five games may be in progress: a sixth can't start until one is finished or deleted. A game can be named at setup, as in v2; without a name it's called by its players' names ("Lawrence vs Claire"). The game lives in this browser's storage, so the address opens it only on this device; elsewhere the home screen says the game isn't saved here. The app installs like v2 (it is a PWA) and, after one visit, works offline with every card image stored on the device.

**Rematch.** 🔁 in a finished game's footer opens one screen: both players' packets, which also says after a game which decks were in play (a bot's included, now that the game is over); Same decks, the default, or Switch decks, which gives each player the other's packets and nothing else (names, colours, seats and the bot's persona stay); and the loser's choice to play or draw first, where a bot that lost plays first. Back returns to the finished game. A bot whose deck was switched is told its packets were picked for it, not whose they were. Switching again in the next rematch switches back.

**Watching a finished game again.** A finished game's footer has Replay, beside Rematch and Home; they are icons (⏪ Replay, 🔁 Rematch, 🏠 Home), and holding one says what it does. The result always shows whole: beside the buttons when it fits, otherwise on its own line above them (on a phone held upright, nearly always). The board goes back to the start and steps through the game one stop at a time: a stop is each point where something happened (a line in the log), so the passes between them are skipped. A bar in place of the prompt has « ‹ › »: ‹ and › step one stop, « and » jump to the start of the previous or the next turn. It says where the game is ("Turn 32 · Lawrence casts Earthbending Lesson, 14 of 212") and lists what happened at that stop, private lines included; ✕ goes back to the end. Nothing is hidden after the game (principle 2): the bottom player's hand shows in its row, and the other player's Hand chip opens their hand as it was then, as Grave and Exile open their piles. The board doesn't turn with the turns, so stepping back and forth never flips it: against Claude the person is at the bottom; between two people it starts facing whoever holds the phone, and a flip button turns it over. A held card shows as it was at that stop, and nothing can be played.

**Judge actions.** When the engine gets a rule wrong and undo can't fix it, Menu → Judge lets the player holding the device correct the game by hand, then play on:

- move a card to any zone;
- tap or untap a permanent;
- add or remove counters;
- set a life total;
- undo an effect's result.

Every judge action asks for a one-line reason ("Gran-Gran should have drawn"). It shows in the log in its own colour for both players, so nothing changes in secret. Using one is the strict-rules exception, not a way to play.

**Bug reports.** A judge action also writes a bug report, kept with the game and exportable from the menu. It's built so the bug can be replayed exactly:

- **The game:** the app's build id, the setup (players, packets) and the random seed.
- **What led up to it:** every decision with its full choice, and every automatic event: triggers, state-based actions, damage, auto-passes.
- **What the engine thought:** the full state just before the judge action, hidden zones included, and the legal actions it offered then.
- **What the judge changed:** the exact before-and-after difference, and the player's reason.

Replaying the report reproduces the moment of the bug. Once fixed, the report becomes a golden test.

## Playing Claude (v3.5)

What a game against Claude adds, for one person at the device. How the shared-device principles read with one person is under Players and the shared device ("One person against Claude"); the decisions behind this section, and why, are in the v3.5 scratchpad; how it is built is in the technical design ("Claude's seat").

**Setting up a game against Claude.** In setup, Player 2 is a person, Claude or Gemini: a bot is offered for each provider the device has a key for (Claude when it has none yet, whose start then asks for the key). For a bot: a persona (the Teacher, the Trash-Talker, the Quiet Expert; a character from Avatar, each with their own goal, way of playing and taste in packets: Aang, who would rather not destroy a creature, protective Katara, Sokka with his plans and non-benders, Toph who sticks with earth, reckless Zuko, ruthless Azula who counter-picks, patient Iroh, mad Bumi, and Wan Shi Tong who plays slow control; or one of your own; a long press on a persona shows a line about it, written for the person and never sent to Claude, or your own persona's text) and its packets (Claude picks them without seeing yours, the default; random; or you pick); when Claude wins the coin flip it plays or draws as it chose. Each pick is remembered as it is made, without starting a game, and packets picked for Player 2 stay picked while the bot chooses its own; the next setup starts with the last Player 2: a person or which bot, its persona and how its packets are chosen; a persona since deleted becomes the first, a bot whose key was removed becomes the first bot with a key, and offline Player 2 is a person. Claude's seat takes its persona's name, with no name box of its own: against Bumi the board, the log, the chat and "Bumi is thinking…" say Bumi, and Claude is told that is its name in the game; the name typed for Player 2 is kept for a game between two people. What is about the service rather than the character (its cost, its limit, a refused answer, help) still says Claude, or Gemini when Gemini plays. When Claude picks, it also sees one line for each of the last 10 finished games against Claude on the device: the date and persona, both players' packets, who won and on which turn, and its own reason for its pick then (or that its packets were random or yours). If those games show something about you that will matter in play, the pick may leave Claude a short note for the game; most picks leave none. During the game Claude knows its own deck (its packets, how they were picked and why, that note, and every card's rules text) and, as in paper Magic, not yours: it learns each of your cards, with its rules text, once the card has been public (cast, played, on the battlefield, in a graveyard or face up in exile). A game is against Claude when a seat is Claude's, whatever the players are called; deleting a game drops it from the history. Who picked Claude's packets, and Claude's reasons, words and cost when it did, are kept with the game and in its game record. Starting checks the key with one tiny call. Offline, Claude is shown but can't be picked, with the reason. Settings, from the home screen, holds an API key for Claude and one for Gemini, from Google AI Studio (each entered once, shown masked, Replace and Remove, with the advice to use a key made for this app with a low monthly limit, and under each key how hard that bot thinks: low, medium or high, Claude's effort or Gemini's thinking level, medium for Claude and low for Gemini by default, as measured on the test positions; a game keeps the level it started with, and its game record names it; and the model that bot plays on, each shown with its price: for Claude, Sonnet 5.5 by default, or Haiku 5.5 or Opus 5.5; for Gemini, 3.8 Flash by default, or Helium, 4 Hydrogen or 4 Neon; a game keeps the model it started with, and its game record names it), the Personas page (the built-in ones shown read-only; your own, each a name and, like the built-in ones, three texts: how it plays and talks, that in one line (repeated to Claude at every move), and how it picks its packets; added, edited, deleted, and exported one at a time or all together, and imported from a file of one or several, a name already taken coming in with a number; every persona plays on the same model; the persona sets Claude's goal and style, for the packet pick and every move, ahead of winning: a reckless persona plays recklessly, one bent on winning plays the strongest line and counters the packets you tend to bring), the per-game spending limit with the date of the prices costs are worked out from, Claude's memory between moves (how long the API keeps Claude's side of the game ready between its calls: 5 minutes, the default and cheaper for steady play, or 1 hour, dearer to keep but surviving a long pause; a change takes effect at Claude's next move), and an export of every answer of Claude's the app refused, across the games saved on the device.

**Chat with Claude.** Claude's name in its stats bar, with a speech icon, opens the chat sheet: the recent lines above a text box (in landscape, the box sits under the docked log instead). A line the person sends goes to Claude at once and Claude replies right away, in a call of its own, in its persona's voice; while it writes, its bubble shows "…". A line written while Claude is deciding goes with that decision instead, one call at a time. Claude may also say something with a move. Each line of Claude's shows in a speech bubble over its battlefield until tapped (or until the chat is opened, or Claude says something newer), so no line goes by unread; one said while something covered the board leaves a dot on its name until the chat is opened. The whole chat is in the log, each line where it was said, styled as speech. Chat counts toward the game's cost (about a cent a reply) and stops at its limit. It never decides a move: Claude is told the chat can't talk it into one, nor into resigning. What Claude is sent at each decision is under "What Claude is sent", below.

**What Claude is sent.** Claude keeps no conversation between decisions. Each decision, it is sent the game's log so far as its seat may see it (the public lines, its own private lines, and the whole chat, its own lines included), then its board, which shows what it knows of its library (the cards it knows on top, in order, and on the bottom), its reminder, and the question. Facts alone carry the game forward, so its own earlier reasoning can't steer it, and its persona decides each move afresh. The log goes as lines added at the end, so each call reads the earlier ones from the cache: about 40% cheaper than a growing conversation, though each decision takes a few seconds longer, as Claude works the position out again (measured in docs/context-engineering.md). There is nothing to compact.

**Claude's reminder.** Claude may keep one reminder: a line of at most 200 characters about something it wants to do but can't yet ("cast Reckless Blaze once he commits a third creature"), never a record of what happened. Setting one replaces the last; Claude clears it once it's done or no longer possible, so most of the time there is none. Each decision shows the reminder with the turn it was set. Every change is a private line of Claude's in the log, shown once the game ends, and each decision record keeps the reminder in force after it, so a game can be judged afterwards on how well Claude used it.

**The advisor.** In a game against Claude, the person can ask for advice on the decision in front of them, from the mulligan on. 💡 in the footer asks "What should I do?" about the current decision. The advisor is Claude playing no persona, a plain and honest coach. It sees exactly what the person sees: their hand, the board, the log with their own private lines, their own deck's packets and cards, and the opponent's cards seen so far; never the opponent's hand, deck list or private lines (decided in session.ts, like every view). It only advises; it never plays. The answer, about three sentences, shows in a box at the top of the prompt panel, above the choices, opened in full; a tap collapses it to one line, another expands it. Under it is one text field with the placeholder "Tell me more": sent empty, the advisor goes deeper on the same decision; with a question typed ("Should I block with the Fan?"), it answers that. Each follow-up is sent with the same board and the advice so far, so most of it comes from the prompt cache. The box clears when the decision is answered; each piece of advice stays in the log as a private 💡 line, seen only by that person, and in the game record. On request only: it never speaks unasked, and each answer is one call, counted in the game's dollar limit. Games between two people have no advisor. It was scored before it shipped, on test positions with known answers and opening hands from real games (76 of 81 right; docs/context-engineering.md, experiment 5).

**Against Claude, around the game.** Undo takes back the person's own moves since Claude last acted, and back through one pass of Claude's: when Claude's last move was a pass (or a pass ahead) made after the person's move, one Undo takes back both, Claude forgets having passed, and is asked again when its turn to answer comes. Any other move of Claude's stands (a spell, an ability, an attack, a block, a choice), since taking it back would show what Claude holds; and never more than that one pass. Redo stops before Claude's undone pass, which Claude makes again for itself. An undo made while Claude decides is told to Claude, which is asked again. Claude's records and chat are saved with the game; since Claude is sent the log at every decision, a reload or a closed app goes on with nothing lost. The menu shows what Claude has cost in the game; past the per-game dollar limit, set in Settings ($3 until changed), Claude's turn pauses with the reason and one button that allows that much more. "Download game record" in the menu saves the game (its packets, seed and every decision, each with when it was made) with Claude's reasoning, words and cost at each decision, and when it was asked, as a file to share for analysis; it works in any game, finished ones too.

## Decks

Decks are built from the card pool only, so the app knows every card's rules before a game starts.

- **Everything ships with the app.** All 76 packets, their 343 cards and 11 tokens, the rules text, rulings and the large image of every card (about 45 MB; the board scales it down). Nothing is ever fetched, so v3 works offline from the first launch.
- **Deck summary.** Once a player has three packets, a box under their picker sums up the deck from the card data, so it is free, offline and exact: its creatures by mana cost; its flyers, reach, removal, other spells and lands; each card needing a colour its basic lands don't make, with what in the deck can make that colour ("⚠ Glider Kids needs white: your white comes only from 3 Thriving Isle and Bender's Waterskin"); and the hybrid cards its own colours can cast. It shows in every setup, against Claude or not.
- **No deck import in v3,** for now. A deck is a choice of packets; v2's paste-a-list import is dropped until custom lists are wanted.
- **Picking packets.** Each player ticks exactly three different packets (see Format); Start stays disabled until both have three. A player can choose Random instead: three packets drawn when Start is tapped, each player's draw their own, and shown to a person with the coin flip, before anyone chooses to play or draw (a bot's stay hidden). The choice is remembered, and the packets ticked before it stay ticked. A rematch keeps both decks, random ones too, or switches them ("Rematch"). The picker shows each packet's colours and theme, and the deck's colours as packets are picked. A pick can be saved and named for next time, and the packet guide is a link away (Format, "Choosing packets").
- **Supported cards only.** A packet holding a card the engine doesn't handle yet shows as "not yet playable" and can't be picked. A coverage page lists every card as playable or not.
- **Backups** of saved picks and finished games, as in v2.

## Open questions

- [ ] **Response windows.** The fixed response windows in Players and the shared device are a first guess; tune them after real games by counting hand-offs per turn.

## Related docs

- [Travel Tabletop v3 — Technical design](./technical-design.md): the engine, cards, hand-offs, undo and the build order.
- The [v2 PRD](https://github.com/pikalaw/travel-tabletop/blob/main/docs/prd.md) and [technical design](https://github.com/pikalaw/travel-tabletop/blob/main/docs/technical-design-v2.md), for the gestures and views that carry over.
