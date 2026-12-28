# Army growth

*28 December 2026, app 3.21.0.*

**Question.** Which deck of three packets puts the most creatures on the battlefield, fastest, even if
they're small?

**Answer.** Aang + Warriors + Insurgent (1), all white: about 1.8 creatures at the start of your
turn 4, 5.7 by turn 8 and 7.4 by turn 10, with nothing in its way. Two green-white decks tie it by
turn 8 (Aang + Warriors + Earth Kingdom (2), and Aang + Earth Kingdom (2) + Earth Rumble (1)), but
start slower.

**How sure.** Sure of how fast each deck *builds* an army: 200 games a deck, with a standard error of
about ±0.15 creatures at turn 8. Not tested: how that army fares against an opponent's removal and
blockers, which is what decides real games (see [What this doesn't show](#what-this-doesnt-show)).

## Method

[`scripts/army-growth.ts`](../scripts/army-growth.ts) plays each deck with a scripted builder against
an opponent that does nothing. No AI model plays, and every choice comes from the game's seed, so the
same command gives the same numbers.

- **The builder** mulligans a hand with fewer than 2 or more than 5 lands, once. Each turn it plays a
  land, then casts what adds the most bodies: a creature counts 1, and a card that makes creature
  tokens or earthbends counts 1 more; ties go to the costlier card. It never attacks.
- **Counted:** the builder's creatures at the start of its main phase on each of its turns, earthbent
  lands and tokens included, averaged over the games.
- **Two stages.** Every packet played three times over as a 60-card deck, 40 games each, to find the
  packets worth combining. Then the best one- and two-colour trios, 200 games each, with three decks
  for comparison.

```
npx vite-node scripts/army-growth.ts 40 <every packet id>          # data/army-growth/packets.txt
npx vite-node scripts/army-growth.ts 200 js-aang,js-warriors,js-insurgent-1 …   # data/army-growth/trios.txt
```

## Results

Creatures on the battlefield at the start of the builder's turn, from
[data/army-growth/trios.txt](./data/army-growth/trios.txt):

| Deck | Colours | Turn 4 | Turn 6 | Turn 8 | Turn 10 |
|---|---|---|---|---|---|
| **Aang + Warriors + Insurgent (1)** | W | **1.82** | 3.68 | 5.70 | 7.39 |
| Aang + Warriors + Earth Kingdom (2) | GW | 1.50 | 3.57 | 5.80 | 7.50 |
| Aang + Earth Kingdom (2) + Earth Rumble (1) | GW | 1.50 | 3.65 | 5.78 | 7.47 |
| Aang + Warriors + Earthbending (1) | GW | 1.46 | 3.46 | 5.63 | 7.42 |
| Aang + Warriors + Musicians | RW | 1.38 | 3.26 | 5.52 | 7.29 |
| Alliance (2) + Insurgent (1) + Warriors | W | 1.67 | 3.73 | 5.41 | 6.53 |
| Musicians + Earth Kingdom (2) + Earthbending (1) | RG | 1.34 | 3.35 | 5.40 | 6.80 |
| Earth Kingdom (2) + Earth Rumble (1) + Earthbending (1) | G | 1.60 | 3.67 | 5.30 | 6.43 |
| Earth Kingdom (2) + Earthbending (1) + Earthbending (2) | G | 1.48 | 3.58 | 5.21 | 6.36 |
| Musicians + Rebelling (1) + Firebending (2) | R | 1.44 | 3.33 | 5.21 | 6.83 |
| Earth Rumble (1) + Earthbending (1) + Earth Kingdom (1) | G | 1.61 | 3.47 | 5.15 | 6.40 |
| *Warriors + Hei Bai (1) + Allies (BB)* | W | 1.44 | 3.13 | 4.71 | 5.84 |
| *Nightmares + Siege Engines + Bounty Hunter (1)* | B | 1.45 | 2.69 | 3.89 | 4.81 |
| *Lessons (1) + Learning (2) + Shrines* | URG | 0.87 | 2.00 | 3.10 | 4.09 |

The three decks in italics are for comparison: a deck recommended from card lists before this test,
Lawrence's sacrifice deck, and The Quiet Expert's deck.

The best single packets, each played three times over ([data/army-growth/packets.txt](./data/army-growth/packets.txt)),
at turn 8: Aang 6.15, Earth Kingdom (2) 5.63, Warriors 5.60, Musicians 5.44, Earth Rumble (1) 5.35,
Insurgent (1) 5.33, Earthbending (1) 5.20. The slowest is Lessons (1), at 2.55.

## What it shows

- **Aang is the engine.** It's the best packet alone and in every top trio. Aang, Airbending Master
  makes an Ally each upkeep for every experience counter, and Invasion Reinforcements and Kyoshi
  Warriors put two bodies down for one card.
- **The top three trios are a tie at turn 8** (5.70, 5.80, 5.78, each ±0.15). The all-white deck gets
  there sooner (1.82 at turn 4, against 1.50) and has the simplest mana, so it's the pick.
- **Earthbending packets are fast alone but don't combine as well**: an all-green deck reaches 5.3 by
  turn 8, half a creature behind the Aang decks.
- **A deck chosen by reading card lists did badly.** Warriors + Hei Bai (1) + Allies (BB), picked
  for "the most bodies" before this test, is the slowest white deck here: a creature behind at turn 8.
  Counting cards that make bodies doesn't measure how soon they arrive.
- **The Quiet Expert's deck builds the slowest of all** (3.1 by turn 8), yet its board outgrew
  Lawrence's in real games: its removal kept his small. This test leaves that out.

## What this doesn't show

- **Interaction.** The opponent here never blocks, attacks or casts removal. Against The Quiet
  Expert's removal (Rocky Rebuke, Zuko's Exile, Boomerang Basics) small creatures die; an army that
  grows fast may still not win.
- **Winning.** Creatures on the battlefield, not damage dealt or games won.
- **Play skill.** The builder casts by a fixed rule; a person, or a better rule, could do better
  with any deck.
- **Legends played twice.** Momo and Appa are in both Aang and Insurgent (1); with two copies of a
  legend only one stays, which this test counts as it happens.

A test against a real opponent, with an AI seat on each side, would answer the first two. Gemini 3.8
Flash is the cheapest model this workspace can reach; a rough estimate is 30 to 50 cents a game.

## Open issue found by this test

A few games with Musicians, Rebelling (1) or Firebending (2) stopped when the engine offered a
spell as castable and then refused it for "Not enough mana" (4, 1 and 7 games of 200; seeds in
[trios.txt](./data/army-growth/trios.txt)). Those games aren't counted. Every one of those packets is red, but the cause isn't
investigated yet; a spell the engine offers should always be castable.

## History

- 2026-12-28: first run.
