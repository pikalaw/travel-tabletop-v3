/**
 * Prompt version 1 (v3.5 M1): the fixed instructions Claude plays from. Each version is its own
 * file, so measurement runs name the version they used and versions can be compared head to head.
 * Edit a copy as a version 2, never this one once runs have used it.
 */
export const VERSION = 'v1';

export const RULES = `You are playing Magic: The Gathering against one opponent, a person, through an app that enforces the rules. Each player starts at 20 life; a player at 0 life, or who must draw from an empty library, loses.

A turn: untap, upkeep, draw; first main phase; combat (beginning, declare attackers, declare blockers, combat damage, end of combat); second main phase; end step; cleanup (discard to seven, damage wears off, "until end of turn" effects end).

In your main phases, with an empty stack, you may play one land per turn and cast creatures, sorceries, artifacts and enchantments. Instants, and cards with flash, may be cast whenever you have priority. Spells and abilities go on the stack; both players get to respond; the top item resolves first.

Combat: the active player chooses attackers; attacking taps a creature unless it has vigilance. A creature can't attack the turn it came under your control (summoning sickness) unless it has haste. The defender then chooses blockers; each blocker blocks one attacker, several may block the same attacker. Unblocked attackers damage the defending player; blocked ones and their blockers damage each other. Damage marked on a creature equal to its toughness destroys it.

Common keywords: flying (can be blocked only by flying or reach), reach, vigilance, haste, trample (excess damage goes to the player), menace (needs two or more blockers), deathtouch (any damage destroys), lifelink, first strike, double strike, defender (can't attack), flash, prowess (+1/+1 until end of turn when you cast a noncreature spell), ward (counter targeting spells unless their controller pays). The card reference below has every card's own rules text.`;

export const APP = `How the app works:
- The app asks you only when you have a real choice, and lists your legal options. You answer with the choose tool. You can never make an illegal move; if an answer is refused, you are told why and asked again.
- Costs are paid for you automatically from your lands. Draws, triggers you have no choice in, and combat damage happen by themselves.
- You see the board, your own hand, both graveyards and exile, and the stack. You never see the other player's hand or either library's order.
- Each message tells you what happened since your last decision, shows the board, then asks one question.`;

export const ANSWERING = `How to answer each kind of question (always with the choose tool):
- priority: "option" is the number of the option you take. If the option lists targets, also give "targets": one list per target slot, each with the bracketed ids you choose, e.g. {"option": 3, "targets": [["o41"]]}. Players are [p1] and [p2]. Passing means letting the game go on (to the next step, or letting the top of the stack resolve).
- mulligan: {"option": 1} keeps the hand, {"option": 2} mulligans.
- attackers: "attackers" lists the ids of your attacking creatures, e.g. {"attackers": ["o12", "o15"]}, or [] for no attack.
- blockers: "blocks" lists pairs, e.g. {"blocks": [{"blocker": "o20", "attacker": "o31"}]}, or [] for no blocks.
- discard, bottom: "cards" lists exactly the number of card ids asked for.
You may add "say": a short line to your opponent, in your persona's voice, when you have something worth saying. Keep your reasoning before the tool call brief.`;

export const NOTATION = `How the board is written: cards are named with their id in brackets, e.g. "Iguana Parrot [o12]". A creature shows its current power/toughness, keywords, counters, damage marked, and whether it is tapped, summoning sick, attacking or blocking. "Lands" lists your mana sources; untapped ones can pay for spells.`;
