# Deck log

*First entry 28 December 2026, app 3.21.0.*

**Question.** Which decks of three packets are worth playing, going by real games?

**Answer so far.** Warriors + Alliance (1) + Insurgent (2) is the champion: it won on turn 17, where
Aang + Warriors + Insurgent (1) needed until turn 33 against the same opposing deck.

**How sure.** Not very: one recorded game per deck. Verdicts are Lawrence's and partly in fun. "On
paper" marks a deck judged from its cards, without a game.

## Standings

| Deck | Verdict | Record | Basis |
|---|---|---|---|
| [Warriors + Alliance (1) + Insurgent (2)](#warriors--alliance-1--insurgent-2) | 🏆 Winner | 1–0, turn 17 | Played |
| [Aang + Warriors + Insurgent (1)](#aang--warriors--insurgent-1) | 😆 Loser (it won its game, but slowly) | 1–0, turn 33 | Played |
| [Nightmares + Siege Engines + Bounty Hunter (1)](#other-losers) | 😆 Loser | Not recorded | Played |
| [Warriors + Alliance (1) + Aang](#other-losers) | 😆 Loser | None | On paper |
| [Warriors + Hei Bai (1) + Allies (BB)](#other-losers) | 😆 Loser | None | Simulation |
| [Kyoshi + Toph + Earthbending (1)](#kyoshi--toph--earthbending-1) | ⏳ Testing (resilient, but outdrawn in a long game) | 2–2 | Played |
| [Kyoshi + Toph + Earthbending (2)](#kyoshi--toph--earthbending-2) | 📉 Losing (Lawrence's call: 2–0 against Lessons, 0–3 against an Allies deck with flyers and lifelink) | 2–3 | Played |
| [Toph + Earthbending (1) + Earth Kingdom (2)](#toph--earthbending-1--earth-kingdom-2) | 🗑️ Scratched (Lawrence's call) | 0–1, turn 25 | Played |

Turns count both players', so turn 17 is Lawrence's ninth. The opponent in both recorded games was The
Quiet Expert (Claude Haiku 5.5, prompt v13) with Lessons (1) + Learning (2) + Shrines; Lawrence went
first in both, and The Quiet Expert resigned both.

## Warriors + Alliance (1) + Insurgent (2)

🏆 **Winner.** White. 23 creatures, 13 of them Warriors, 5 with flying.

**Plan.** Cheap creatures early, then one big evasive attack.

**Pros, seen in play**

- **Fast.** The Duke on turn 3, Toucan-Puffin on turn 5, and damage every turn of Lawrence's from
  turn 5 to turn 15 (18 in all).
- **Flyers and evasion did the work.** Toucan-Puffin dealt 8. The Duke dealt 6.
- **Team Avatar finishes.** On turn 17, Sokka attacked alone with Mechanical Glider: 2/4 plus five
  creatures is a 7/9 flyer, against 7 life and no flyer or reach.
- **Spare Sokkas are useful.** The first died on turn 11; the second replaced him on turn 13.
- **Momo is removal with a body.** He killed Katara, Seeking Revenge on arrival.

**Cons**

- **Three Sokkas** (seen on paper): only one can stay on the battlefield, so extras wait in hand.
- **Small creatures die to removal** (seen): Barrels of Blasting Jelly killed Kyoshi Warrior Guard, and
  Whirlwind Technique cost a turn of recasting.
- **The Suki plan is untested.** The deck was picked for its Warriors and two Sukis. Neither Suki was
  cast, and no Warrior but Sokka did much.
- **The opponent started slowly**, with no creature until turn 8, so the speed is flattered.

## Aang + Warriors + Insurgent (1)

😆 **Loser**, only next to the champion: it won. White. 23 creatures, 9 of them Warriors, 7 with
flying. The fastest army in the [army growth](./army-growth.md) simulation.

**Pros, seen in play**

- **Aang, Airbending Master** dealt 8 damage and is the token engine.
- **Suki, Kyoshi Captain broke the board open** on turn 29: double strike doubled Kyoshi Warrior
  Guard's damage, and the attack left The Quiet Expert without its best blockers.

**Cons, seen in play**

- **Slow to win**: turn 33. Removal and blockers kept the army small until the late turns.
- **Leans on Suki.** Barrels of Blasting Jelly killed her on turn 30, and the Warriors shrank.
- **Suki's double strike is for Warriors only.** On turn 23 it was paid for with only Toucan-Puffin, a
  Bird, attacking, and did nothing.
- **Momo and Appa are in it twice** (on paper), and both are legends.

## Kyoshi + Toph + Earthbending (1)

⏳ **Testing.** Green, with a few green-white cards. 25 lands, 20 creatures, none with flying.

**Plan.** Ramp to Avatar Kyoshi, Earthbender (8 mana, 6/6). Each combat she makes a land a creature
with eight +1/+1 counters, untapped and with haste. Badgermole gives such lands trample.

**Pros, on paper**

- **One Avatar Kyoshi threatens to end the game in a few turns**, and has hexproof on Lawrence's turn.
- **A land that dies comes back**, tapped, so attacking with lands doesn't cost mana.
- **Ramp**: Raucous Audience, Explore, Cycle of Renewal, Earthbender Ascension, Tectonic Split.

**Cons, on paper**

- **Slow**, and there is only one Avatar Kyoshi, so many games won't show her.
- **Weak to flyers**: three creatures with reach.
- **Tectonic Split fights Kyoshi Warrior Exemplars**: it sacrifices half the lands, and they need eight.

**Without the Kyoshi packet.** Dropping Avatar Kyoshi means dropping her whole packet: Cracked Earth
Technique, Allies at Last, Suki, Kyoshi Warrior, Elephant-Mandrill, Raucous Audience, Cycle of
Renewal, Kyoshi Battle Fan, Tectonic Split, and a copy each of Kyoshi Warrior Exemplars, Earth Kingdom
Soldier and Rocky Rebuke. In the [army growth](./army-growth.md) simulation, 200 games each
([data](./data/deck-log/kyoshi-swaps.txt)), every green packet tried in its place builds faster:

| In place of Kyoshi | Turn 4 | Turn 6 | Turn 8 | Turn 10 |
|---|---|---|---|---|
| Kyoshi (as played) | 1.16 | 3.03 | 4.64 | 6.04 |
| Earthbending (BB) | 1.35 | 3.35 | 5.08 | 6.45 |
| Earth Rumble (1) | 1.38 | 3.42 | 5.09 | 6.43 |
| Earth Kingdom (2) | 1.32 | 3.42 | 5.07 | 6.42 |
| Earth Kingdom (1) | 1.31 | 3.31 | 4.96 | 6.28 |
| Earthbending (2) | 1.24 | 3.27 | 4.93 | 6.18 |

The turn-8 standard error is about ±0.10, so the top three beat Kyoshi by about four of those. Of
them, Earthbending (BB) keeps the deck's plan best: eight earthbend effects, Rocky Rebuke and Earth
Rumble to fight with land creatures, and Badgermole to give them trample. It loses Cracked Earth
Technique and Allies at Last, and adds a second Toph, the Blind Bandit (a legend). Untested in a game.

**Seen in play** (four games: lost on turns 21 and 20, won on turns 17 and 22)

- **Avatar Kyoshi never showed**, as feared: not among the 18 cards drawn.
- **Flooded from the opening hand.** The kept hand was six lands and Kyoshi Warrior Exemplars (a 7-card
  hand has six or more lands about 1.7% of the time with 25 lands); 10 of the 18 cards seen were lands.
  The draws after the keep were normal, 4 lands in 11, so a mulligan would have helped most.
- **The removal worked**: Allies at Last killed Walltop Sentries, and Cracked Earth Technique killed
  Platypus-Bear.
- **Kyoshi Warrior Exemplars and land creatures did the damage**: 8 and 5 of 15.
- **Won the second game with land creatures**: earthbent Forests dealt 14 of the 16 damage, and
  Lawrence took only 2 all game (21 life to The Quiet Expert's 9 when it resigned).
- **Fight spells made the land creatures removal too**: Rocky Rebuke, cast from an earthbent Forest,
  killed Walltop Sentries; another, from Suki, killed Uncle Iroh; Allies at Last finished the game.
- **Avatar Kyoshi hasn't shown in three games.** The deck won two of them without her.
- **It rebuilds.** In the third game Lawrence was down to 3 life on turn 14 and stayed at 2 from turn 18,
  after Toph, Earthbending Master and Elephant-Mandrill were answered. Cracked Earth Technique and
  Rebellious Captives rebuilt the board, and The Quiet Expert resigned at 12 life on turn 22, facing
  four attackers with no creature of its own.
- **Cracked Earth Technique was cast in the first three games**, the Kyoshi packet's most-used card.
- **Outdrawn in the fourth game.** The Quiet Expert drew about 10 extra cards (Gran-Gran 3, The Spirit
  Oasis 4, Whirlwind Technique 2, Katara 1) and saw 29 cards to Lawrence's 16. Lawrence attacked only
  once, dealing 2; Whirlwind Technique bounced Hippo-Cows and the Exemplars, and two Saber-Tooth
  Moose-Lions (7/7, reach) arrived on turns 18 and 20. Lawrence resigned at 5 life to 23.
- **Lost the first game to bigger ground creatures, not flyers.** Uncle Iroh dealt 11, Aang, A Lot to Learn 10 and
  Saber-Tooth Moose-Lion 7; Glider Kids only 3. Whirlwind Technique and Boomerang Basics sent back
  the Exemplars and a land creature.

## Kyoshi + Toph + Earthbending (2)

📉 **Losing** (Lawrence's call, after going 0–3 against Aang Tutorial + Allies + Attacking). Green:
the Kyoshi deck with Earthbending (2) in place of Earthbending (1).

**Seen in play** (five games: won on turns 22 and 13 against Lessons (1) + Learning (2) + Shrines;
lost on turns 13, 16 and 28 against Aang Tutorial (BB) + Allies (BB) + Attacking (BB))

- **Dominant**: The Quiet Expert (down to six cards after a mulligan) never got ahead on board after
  turn 12, and resigned at 7 life to
  Lawrence's 15.
- **Land creatures again did the damage**: earthbent Forests dealt 14 of 17, starting with Cracked
  Earth Technique on turn 8; Earth Kingdom Soldier dealt 3.
- **Rocky Rebuke from a big Forest killed a Saber-Tooth Moose-Lion** (7/7) on the last turn.
- **Avatar Kyoshi still didn't show**, and wasn't needed.
- **One Forest won the second game alone, on turn 13.** Solid Ground earthbent it with four counters
  (three plus one) on turn 7; Tale of Katara and Toph then gave it two more each time it attacked
  (one plus Solid Ground's one), and Earthbending Lesson five more: 13 counters in all. It dealt all
  14 damage, and fought Aang, A Lot to Learn and Uncle Iroh to death with two Rocky Rebukes.
- **Solid Ground and Tale of Katara and Toph together** make each attack grow a land creature by two.
- **Lost on turn 13 to a fast white deck** (Aang Tutorial + Allies + Attacking, The Quiet Expert on
  Gemini Helium), on the draw. Stuck on three lands for two turns with a hand of four-drops (Toph,
  Earth Kingdom General, Kyoshi Warrior Exemplars, Earth Kingdom Soldier), while Avatar Enthusiasts
  grew to 5/5 from Ally triggers and Glider Kids flew over. Cycle of Renewal, which would have made a
  fourth land, stayed in hand all game. Its only reach, Saber-Tooth Moose-Lion, was cycled for a land.
  Path to Redemption took the last blocker. Lawrence dealt no damage.
- **Lost again to the same deck, resigning on turn 16**, on the play. Flooded: 8 of the first 15
  cards were lands, and Explore and Tectonic Split only made mana. Elephant-Mandrill (reach) attacked
  into open mana and traded with a flashed-in Fire Nation Ambushers; Appa came down the next turn and
  gave Suki flying on every attack, so Earth Kingdom Soldier could never block her. Heartless Act
  killed Saber-Tooth Moose-Lion, the other reach, the turn it came down.
- **The matchup against that deck looks bad** (two games, and the card counts): it has six flyers
  and Appa, against this deck's four cards that can block a flyer; it's faster (16 cards of mana
  value 2 or less, against 11); and its removal (Heartless Act, Path to Redemption, Airbending
  Lesson) took the blockers that mattered.
- **A third loss to it, resigning on turn 28**, on the draw. This time the deck did its job on
  offence: Toph and two earthbent Forests attacked on turns 17 and 19 and dealt 22 damage in all.
  But lifelink (Aang, the Last Airbender, Katara, Cat-Gator, Aardvark Sloth) gained The Quiet Expert
  28 life, so it never fell below 14. Appa's flying and Katara's lifelink kept hitting for 6 a turn
  while Lawrence fell to 1; the board then stalled until Path to Redemption exiled Toph and a
  seven-creature attack ended it.

## Toph + Earthbending (1) + Earth Kingdom (2)

🗑️ **Scratched**, Lawrence's call, after one game. Green. Earth Kingdom (2) in place of Kyoshi, picked
because the [simulation](./data/deck-log/kyoshi-swaps.txt) said it builds faster.

**Seen in play** (one game, against Sokka: Claude Haiku 5.5, the same Lessons (1) + Learning (2) +
Shrines deck)

- **It did build faster in the middle game**: 5 to 8 creatures from turn 12 to turn 18, against
  Sokka's 3 to 5.
- **It never attacked**: no attack in Lawrence's 12 turns, so it dealt no damage, while Sokka gained
  14 life (to 34).
- **Then Sokka out-built it**: Crescent Island Temple made three Monks, Cracked Earth Technique made
  two land creatures, and Sokka saw 41 cards to Lawrence's 20. From turn 22 Sokka had 9 to 10
  creatures to Lawrence's 3 to 7, attacked on turns 23 and 25, and Lawrence resigned.
- **The simulation's limit, shown**: it measures how fast a deck builds against an opponent that
  does nothing; it can't show a game decided by attacking, removal and card draw.

## Other losers

- **Nightmares + Siege Engines + Bounty Hunter (1)**, black: Lawrence's sacrifice deck. In real games
  The Quiet Expert's removal kept its board small. It also builds slowly: 3.9 creatures by turn 8 in
  the simulation. No game file is recorded here.
- **Warriors + Alliance (1) + Aang**, white: never played. It keeps Aang, with 11 Warriors and two
  Sokkas, and was passed over for the champion.
- **Warriors + Hei Bai (1) + Allies (BB)**, white: never played. The slowest white deck in the
  simulation, at 4.7 creatures by turn 8.

## Games

| Date | Deck | Opponent's deck | Result | Damage dealt | Game id |
|---|---|---|---|---|---|
| 2026-12-29 | Kyoshi + Toph + Earthbending (2) | Aang Tutorial (BB) + Allies (BB) + Attacking (BB) | Resigned, turn 28 | 22: Toph 10, Forests 8, Rebellious Captives 3, Ally 1 | `1gjk8pt1st` |
| 2026-12-29 | Kyoshi + Toph + Earthbending (2) | Aang Tutorial (BB) + Allies (BB) + Attacking (BB) | Resigned, turn 16 | 4: Earth Kingdom Soldier 4 | `93vmak87o7` |
| 2026-12-29 | Kyoshi + Toph + Earthbending (2) | Aang Tutorial (BB) + Allies (BB) + Attacking (BB) | Lost, turn 13 | 0 | `lt9tz2sjg4` |
| 2026-12-29 | Kyoshi + Toph + Earthbending (2) | Lessons (1) + Learning (2) + Shrines | Won, turn 13 | 14: Forest 14 | `aigbcvd3r0` |
| 2026-12-29 | Kyoshi + Toph + Earthbending (2) | Lessons (1) + Learning (2) + Shrines | Won, turn 22 | 17: Forest 14, Earth Kingdom Soldier 3 | `pk9c354rt8` |
| 2026-12-29 | Toph + Earthbending (1) + Earth Kingdom (2) | Lessons (1) + Learning (2) + Shrines (Sokka) | Lost, turn 25 | 0 | `3j8esbto9e` |
| 2026-12-28 | Kyoshi + Toph + Earthbending (1) | Lessons (1) + Learning (2) + Shrines | Lost, turn 20 | 2: Rebellious Captives 2 | `1y6r9eyu02` |
| 2026-12-28 | Kyoshi + Toph + Earthbending (1) | Lessons (1) + Learning (2) + Shrines | Won, turn 22 | 18: Forest 9, Elephant-Mandrill 5, Rebellious Captives 4 | `7tt4wum8gu` |
| 2026-12-28 | Kyoshi + Toph + Earthbending (1) | Lessons (1) + Learning (2) + Shrines | Won, turn 17 | 16: Forest 14, Raucous Audience 2 | `1w3hxtz11q` |
| 2026-12-28 | Kyoshi + Toph + Earthbending (1) | Lessons (1) + Learning (2) + Shrines | Lost, turn 21 | 15: Kyoshi Warrior Exemplars 8, Forest 5, Raucous Audience 2 | `1ru4g9gob9` |
| 2026-12-28 | Aang + Warriors + Insurgent (1) | Lessons (1) + Learning (2) + Shrines | Won, turn 33 | 24: Kyoshi Warrior Guard 8, Aang 8, Toucan-Puffin 4, Kyoshi Warriors 3, Ally 1 | `qb0kv744y9` |
| 2026-12-28 | Warriors + Alliance (1) + Insurgent (2) | Lessons (1) + Learning (2) + Shrines | Won, turn 17 | 18: Toucan-Puffin 8, The Duke 6, Ally 3, Momo 1 | `t25x1h1ngy` |

Tallied from the logs of the downloaded game files, which aren't in the repo.

## Adding a game

Add a row to Games, update the deck's record in Standings, and move a pro or con from "on paper" to
"seen in play" once a game shows it.
