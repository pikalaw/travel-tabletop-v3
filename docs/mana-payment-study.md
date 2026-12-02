# Mana payment: a study

Dec 2, 2026 · Lawrence Tsang and Claude

Which lands should pay for a spell? The app pays automatically, for both players and for Claude, so the question is the app's to answer. This doc records what we worked out: the rules, the mathematics, two algorithms, and a measured comparison. It ends with the decision: the game now pays with Algorithm A, the matroid greedy.

The code: `solvePayment` in `src/engine/mana.ts` (Algorithm A, as the game pays), `src/engine/mana-study.ts` (both algorithms, with operation counters), `tests/mana-study.test.ts` (both checked against brute force), `tests/mana-study-cases.ts` (the random cases) and `scripts/mana-study.ts` (the measurements; `npx vite-node scripts/mana-study.ts` reproduces the numbers below, the "Previous solver" rows at commit e0c1e7a).

Marked throughout: what is a rule or a published result, and what is our own derivation or judgement.

## The rules

- **Choosing lands is part of casting** (CR 601.2g–h). After announcing a spell and its targets, the player activates mana abilities (taps lands), then pays the total cost. Which lands to tap is chosen then.
- **A payment is final.** Mana spent is gone, and tapped lands stay tapped until their controller's next untap step. Nothing in the rules lets a player swap a tapped land for an untapped one later.
- **Floating mana** (106.4) may be made early, but the mana pool empties at the end of each step and phase.

So the skill is choosing lands now with later spells in mind. The app's Undo plays the part of a friendly opponent's "take it back".

## The problem as mathematics

**A payment is a bipartite matching** (standard). The cost's coloured symbols ({R}, a hybrid {B/W}, colourless {C}) are one side; each needs one unit of mana of a colour it allows. The mana sources are the other side: untapped lands (a land making two mana is two units) and floating mana. A symbol is joined to every source that can make one of its colours. The cost can be paid exactly when some matching covers every symbol and the sources left over number at least the generic part.

**Hall's condition with five colours** (our derivation). A symbol's possible sources depend only on its set of allowed colours, so Hall's condition needs checking only once per set U of colours: the symbols allowing only colours in U must be no more than the sources making a colour in U. With colourless as a sixth kind that is 63 conditions, plus one for the total (symbols plus generic against all sources): 64 counters. Each spell is a vector of 64 counts, a set of spells can be paid together exactly when the sum of their vectors stays within the sources' 64 capacities, and checking a set takes 64 additions and comparisons, with no matching.

### Questions we looked at

**Does the order of casting matter?** For one payment at a time chosen without knowing what comes next: yes. Lands G/R and G/W, spells {G} then {R}: paying {G} with G/R strands {R}. But when the set of spells is known, it does not (our derivation): call the set *jointly payable* when the combined matching problem has a solution. Then paying each spell with its share of one joint solution works in every order, and conversely the payments of any successful order together form a joint solution. Payable in some order, payable in every order and jointly payable are the same condition, as long as each payment is cut from a joint solution. Order still matters for reasons outside the matching: cost reductions ("the first … each turn"), mana that lasts only until end of combat, X spells, and effects that change the board.

**The longest affordable prefix of a known sequence of spells** takes one pass, no binary search (standard matching theory and our 64 counters). Either grow the matching symbol by symbol (Berge's theorem: if no augmenting path starts at the new symbol, no larger matching exists, so the prefix ends there), which costs one matching in all; or keep the 64 counters and stop at the first spell that breaks a condition, which costs constant time per spell.

**If payments could be changed later** (not the rules; we asked what it would be). This is *online bipartite matching with replacements* (also *with recourse* or *with reassignments*), studied since Grove, Kao, Krishnan and Vitter (1995) for mobile phones switching base stations. Bernstein, Holm and Rotenberg (2018) showed that always taking the shortest augmenting path uses amortised O(log² n) replacements per arrival. Without replacements, as in Magic, it is the classic *online bipartite matching* of Karp, Vazirani and Vazirani (1990), where the greedy algorithm is optimal among deterministic ones and their randomised RANKING reaches the best possible 1 − 1/e. We set rematching aside: it breaks the rules, changes what the opponent (Claude included) already saw and acted on, and would complicate replay and undo.

**The largest affordable set of spells** (any order). A spell is all or nothing, so this is no longer a matroid problem. It is an *all-or-nothing group packing* (Adany et al., all-or-nothing generalised assignment: each group earns its profit only if all its items are packed; NP-hard already with a fixed number of bins), and through the 64 counters a *0-1 multidimensional knapsack* with unit profits and 64 fixed dimensions (NP-hard in general; pseudo-polynomial dynamic programmes exist for a fixed number of dimensions). At hand size neither hardness matters: a hand of 7 has 2⁶ = 64 subsets worth trying.

**The best payment for the spell being cast** (our derivation). Pay X so that the remaining lands support the largest set of the other hand spells. If paying X with P leaves a set R affordable, then P plus R's payments is a joint assignment for {X} ∪ R; conversely any joint assignment for {X} ∪ R gives a payment for X that leaves R affordable. So the best payment for X is X's share of the largest jointly payable set containing X. This is Algorithm B below.

**Lands are not all equal.** An earthbent land or a mana creature has a use outside the matching: tapped, it can't attack or block. We model that as a cost for tapping it. A two-colour land's flexibility needs no cost once the hand is in the model, since the matching itself uses the flexibility for the spells that need it; a flexibility cost is only a guess about future spells when the solver can't see them.

## What the app did before, and what we found

Before this study `solvePayment` sorted the sources (floating mana, then sources that aren't creatures, then sources making fewer colours, then the order they came into play) and ran Kuhn's augmenting paths over the symbols in that order, paying generic with the first unmatched sources.

- **Earthbent lands were tapped first** (Lawrence's game, Dec 1). The sort had no creature rule, and the earthbent lands had come into play first. Fixed in b475b76 by the "not a creature" key.
- **The ranking isn't always respected.** An augmenting path takes the first free source its search reaches, which deep in the search can be a creature, before a free plain land later in the top-level order. On the stress cases below it taps more creatures than necessary in 0.4% of payments; on cases from the card pool, never.
- **It is blind to the hand**, so it can spend the land the next spell needed.
- **The technical design described a min-cost flow** that keeps open the colours the hand needs. The code had never been that; the design now describes Algorithm A.

## Algorithm A: the matroid greedy

`greedyPayment` in `src/engine/mana-study.ts`.

The sets of sources that can be matched to the symbols are the independent sets of a transversal matroid M of rank r (the number of symbols). A valid payment is a set of exactly r + g sources (g generic) containing a basis of M; those sets are the bases of a matroid in their own right, an elongation of M, whose independent sets are the sets T with |T| − rank(T) ≤ g (standard matroid theory). So the greedy algorithm applies: go through the sources in preference order and keep each one with which the kept set stays independent, that is, its matching deficit stays within the g generic slots. By the Rado–Edmonds theorem this yields the best basis for the order: no valid payment is earlier in it, which in particular means no unnecessary creature.

- **Order of preference:** floating mana, then not a creature, then fewer colours, then the order they came into play.
- **Work:** one matching per source tried, at most about 15 sources of at most about 8 symbols: tens to a couple of hundred edge tests.
- **What it can't see:** the hand. "Fewer colours first" is its stand-in for keeping flexible lands for later.

## Algorithm B: the hand-aware solver

`handAwarePayment` in `src/engine/mana-study.ts`.

Every way to pay the spell X is scored by what it leaves for the rest of the hand, by these rules in order:

1. **The largest set of the other hand spells still affordable together** after paying X. Bigger is better.
2. **How many sets of that size are affordable.** More is better: whichever spell comes next is more likely to work.
3. **Creatures tapped.** Fewer is better.
4. **Ties:** the payment earliest in Algorithm A's order of preference.

The algorithm, exact by enumeration: list the sets of r + g sources that pay X (a 64-counter check each); for each, score the leftover sources against every subset of the other hand spells, building each subset's counters from a smaller subset's in 64 additions, and skipping supersets of subsets that don't fit. Payments that leave the same kinds of sources behind score alike, so each kind of leftover is scored once.

Because rule 4 is Algorithm A's order and Algorithm A returns the payment earliest in that order, **B returns exactly A's payment whenever A's payment scores best**, and a different payment only when A's scores worse.

- **What it can't see:** spells drawn later, lands played later this turn, mana from abilities, and cost changes the engine doesn't fold into a spell's cost. Rule 1 assumes more spells is better, which is not always the player's plan (saving mana for one big spell, or for an instant on the opponent's turn).

## Ideas set aside

- **Manual payment only.** Choosing lands is real skill, but the solver stays needed anyway (for "can this be cast?", the glow, "Not enough mana"), manual payment adds its own flow (selecting lands, Thriving colours, a visible pool, cancelling), Claude would need a new decision per spell, and every cast becomes several taps on a phone. Instead: a "Choose lands" override in the confirm step, Arena's approach (auto-tap on by default, with full control to override).
- **Rematching earlier payments** (see "If payments could be changed later").
- **A fixed cost for two-colour lands** (see "Lands are not all equal").

## The experiment

Three kinds of random case, each a board of sources, a spell X to pay and the rest of the hand:

- **pool**: from the card pool as played. Three random packets make a deck. 2–9 of its lands make the board: basics, Thriving lands (with the deck's second colour chosen), other lands as colourless; a basic is earthbent (a creature) one time in ten. 2–7 of its spells make the hand, the first being X.
- **late**: the same with 12–15 lands and a hand of 7, the largest boards a game reaches.
- **stress**: three colours, hybrid symbols, a third of the sources creatures, so that choices conflict often.

**Correctness** (`tests/mana-study.test.ts`), against brute force sharing none of the algorithms' shortcuts (every set of sources tried with a plain matching; every subset of the hand matched outright, no Hall counters):

- Algorithm A always returns a valid payment, none is earlier in its order, and it taps the fewest creatures possible: 800 cases.
- Algorithm B's score is exact, and no payment scores better: 300 cases.
- B never scores worse than A or the game's solver: 600 cases.
- The game's `solvePayment` returns exactly Algorithm A's payment: 4,000 cases.
- Two deliberate faults were tried to make sure the tests notice: dropping rule 2 from B, and dropping the creature rule from A's order. Both were caught.

**Measurements** (`scripts/mana-study.ts`). "Same score" means equally good by B's rules. Work is counted in operations: an edge test in a matching, or a Hall counter added or compared.

| Measure                                                    | pool          | late        | stress        |
|------------------------------------------------------------|---------------|-------------|---------------|
| Cases (payable)                                            | 20000 (16013) | 2000 (1992) | 20000 (16695) |
| A and B tap the same sources                               | 91.9%         | 94.2%       | 89.8%         |
| A leaves fewer hand spells affordable                      | 3.9%          | 1.6%        | 5.0%          |
| ... by more than one spell                                 | 2 cases       | 1 case      | 8 cases       |
| A keeps as many spells, but fewer sets open                | 4.2%          | 4.2%        | 5.2%          |
| B taps a creature A doesn't (to keep a spell affordable)   | 1.0%          | 0.1%        | 4.9%          |
| Previous solver taps more creatures than A                 | 0             | 0           | 0.4%          |
| Previous solver leaves fewer hand spells affordable than A | 0             | 0           | 0.2%          |

When A and B differ they always differ in score: B departs from A's payment only for a better one (see Algorithm B).

| Work per payment (operations) | Mean    | Median  | 95th percentile | Max       |
|-------------------------------|---------|---------|-----------------|-----------|
| A, pool                       | 9       | 5       | 32              | 176       |
| B, pool                       | 12,509  | 6,082   | 48,014          | 190,466   |
| A, late                       | 13      | 6       | 55              | 220       |
| B, late                       | 319,987 | 151,522 | 1,257,207       | 3,892,176 |
| A, stress                     | 21      | 15      | 58              | 170       |
| B, stress                     | 17,104  | 7,994   | 63,655          | 277,397   |

| Time per payment (Node, this machine) | A      | B (mean) | B (slowest) |
|---------------------------------------|--------|----------|-------------|
| pool                                  | 1.9 µs | 78 µs    | 2.3 ms      |
| late                                  | 3.3 µs | 2.3 ms   | 29 ms       |
| stress                                | 2.2 µs | 109 µs   | 2.3 ms      |

A phone is slower than this machine, perhaps several times (not measured).

### What the numbers say

- **A and B agree on about nine payments in ten.** Where they differ, B keeps one more spell affordable in 2–5% of payments, and almost never more than one. The rest of the difference is rule 2: the same number of spells, but more choice of which.
- **B sometimes taps a creature land to keep a spell affordable** (1% in pool cases). That is rule 1 ranking above rule 3: a choice of priorities, not a fault, and the one to look at hardest.
- **B costs about a thousand times A's work**, and grows steeply with the board: a late-game payment averages 2.3 ms here, worst 29 ms. A costs microseconds everywhere.
- **The previous solver was already as good as A on cases from the card pool**; its fault showed only in the stress cases.
- **B's cost can come down** without changing its answers, by enumerating payments by kind of source (most lands are copies of a few kinds) instead of by individual land. Not implemented or measured.

## Decision

Dec 2, 2026: **the game pays with Algorithm A**, the matroid greedy. `solvePayment` in `src/engine/mana.ts` is now that algorithm, and a test checks that it returns exactly the studied payment on 4,000 cases.

The reasons:

- **A and B agree on about nine payments in ten**, and where they differ, B keeps one more spell affordable in only 2–5% of payments.
- **B costs about a thousand times the work**, a few milliseconds per payment late in a game here and more on a phone, for every cast, by both players and by Claude.
- **B's rule 1 is an assumption about the player's plan** (more spells affordable is better) that the numbers can't confirm, and following it B sometimes taps a creature land to keep a spell affordable.
- **A is exact for its order and assumes nothing about the hand.** Where the player knows better, the planned "Choose lands" override in the confirm step lets them choose (not built yet).

The measurement tables above compare A with the solver before this decision ("Previous solver"); the script now compares A with the game's solver, which is A, so those rows read 0. To reproduce the earlier rows, run the script at commit e0c1e7a.

## References

- Comprehensive Rules 106.4 (mana pool), 601.2g–h (paying costs when casting).
- R. M. Karp, U. V. Vazirani, V. V. Vazirani, "An optimal algorithm for on-line bipartite matching", STOC 1990. <https://www.cs.berkeley.edu/~vazirani/pubs/online.pdf>
- E. F. Grove, M.-Y. Kao, P. Krishnan, J. S. Vitter, "Online perfect matching and mobile computing", WADS 1995. <https://dblp.org/rec/conf/wads/GroveKKV95>
- K. Chaudhuri, C. Daskalakis, R. D. Kleinberg, H. Lin, "Online bipartite perfect matching with augmentations", INFOCOM 2009. <https://people.csail.mit.edu/costis/matching.pdf>
- A. Bernstein, J. Holm, E. Rotenberg, "Online bipartite matching with amortized O(log² n) replacements", SODA 2018. <https://arxiv.org/abs/1707.06063>
- R. Adany et al., "All-or-nothing generalized assignment with application to scheduling advertising campaigns". <https://www.openu.ac.il/Personal_sites/moran-feldman/publications/TALG2016.pdf>
- Multidimensional knapsack: V. Boyer, D. El Baz, M. Elkihel, "Solution of multidimensional knapsack problem via cooperation of dynamic programming and branch and bound". <https://www.laas.fr/documents/155/EJIE.pdf>
- MTG Arena's auto-tap and full control: <https://draftsim.com/mtg-arena-settings/>
