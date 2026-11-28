/**
 * The effect vocabulary (technical design, "Cards"): a card's abilities as plain data that the
 * engine interprets. Scripts in src/cards/scripts build these values; the engine never runs card
 * code, so a game's setup, abilities included, stays serializable and replays exactly.
 *
 * The vocabulary starts with what the generic rules need (M2) and grows one tested building block
 * at a time as cards need them (M4). A card that needs something new adds it here, never a one-off.
 */
import type { Effect } from './effects';
import type { Color, Step } from './types';

// ----- Which objects and players --------------------------------------------------------------

/** Players, relative to an ability's controller. */
export type PlayerRef = 'you' | 'opponent' | 'each' | { target: number } | { controllerOf: ObjectRef };

/** A filter over objects. Every field present must hold. */
export interface Filter {
  types?: string[];          // any of these card types
  allTypes?: string[];       // every one of these ("land creature")
  token?: boolean;           // a token, or (false) a nontoken
  subtypes?: string[];       // any of these subtypes
  notSubtypes?: string[];
  supertypes?: string[];
  notSupertypes?: string[];
  notTypes?: string[];
  controller?: 'you' | 'opponent';
  other?: boolean;           // not the ability's source
  self?: boolean;            // the ability's source itself ("if ~ is tapped")
  attached?: boolean;        // what the source Aura or Equipment is attached to ("enchanted creature")
  tapped?: boolean;
  /** Exiled with the ability's source ("target card exiled with Nyla"). */
  exiledWithSource?: boolean;
  /** Was dealt damage this turn (damage stays marked until cleanup). */
  damaged?: boolean;
  attacking?: boolean;
  blocking?: boolean;
  keyword?: string;
  notKeyword?: string;
  colors?: Color[];          // any of these colours
  /** Has a counter of this kind ("*": any counter). */
  withCounter?: string;
  noCounters?: boolean;
  /** Any of these filters (for "attacking or blocking creature"); combined with the fields above. */
  anyOf?: Filter[];
  /** Controlled by the player chosen for the n-th target spec ("creatures target player controls"). */
  controlledByTarget?: number;      // has at least one counter of this kind
  /** Shares a creature type with an object matching this filter ("a creature you control"). */
  sharesCreatureTypeWith?: Filter;
  power?: Compare;
  /** Power less than the ability's source's (mentor: "with lesser power"). */
  powerBelowSource?: boolean;
  toughness?: Compare;
  manaValue?: Compare;
  /** On the stack: a spell or ability with exactly one target (Bolt Bend); abilities count too. */
  singleTarget?: boolean;
  /** Default battlefield. */
  zone?: 'battlefield' | 'graveyard' | 'hand' | 'stack' | 'exile' | 'library';
}
export interface Compare { op: '<=' | '>=' | '=='; n: number }

/** The objects an effect acts on. */
export type ObjectRef =
  | 'self'
  | { target: number }               // the n-th target spec's chosen objects
  | { all: Filter }
  | 'triggerObject'                  // the object the trigger's event is about
  | 'attachedTo'                     // what this Aura or Equipment is attached to
  | 'created'                        // the token this effect list created last ("put a counter on it")
  | 'affected'                       // in a static effect's amount: the object it's being applied to ("each of its creature types")
  | 'chosen'                         // the objects this resolution's last choice picked ("sacrifice a land")
  | 'thisCard'                       // the source card in its new zone after it left the battlefield ("return this card")
  | 'triggerCard'                    // the trigger's object in its new zone after it left the battlefield ("you may exile it")
  | 'sacrificedForCost'              // what the resolving spell's cost sacrificed, as it last existed ("the sacrificed creature's power")
  | 'eventSource'                    // the spell or ability a trigger's event came from (ward: "that spell")
  | 'grantor'                        // the permanent that granted this ability ("return Trusty Boomerang to its owner's hand")
  | { ids: string[] }                // these objects, fixed when an effect made them ("return those cards")
  | { topOf: 'you' | 'opponent' };   // the top card of a library ("the top card of each opponent's library")

// ----- Numbers ---------------------------------------------------------------------------------

export type Amount =
  | number
  | { count: Filter }
  /** Counters of a kind ("*": every kind) on objects, or on one as it last existed if it left (608.2h). */
  | { counters: string; on: ObjectRef }
  | { powerOf: ObjectRef }
  | { manaValueOf: ObjectRef }
  | 'x'
  /** "The amount of excess damage dealt this way" (120.4a), by this resolution's last damage. */
  | 'excessDamage'
  /** "That much": the amount the trigger's event was about (counters put). */
  | 'eventAmount'
  /** Counters of a kind on the ability's controller (experience). */
  | { playerCounters: string }
  /** How many creature types an object has, up to `max` (after type-changing effects). */
  | { creatureTypesOf: ObjectRef; max?: number }
  /** Half, rounded up ("half the lands you control, rounded up"). */
  | { half: Amount }
  /** `n` when the condition holds, else 0 ("costs {2} less if a creature left the battlefield …"). */
  | { when: Condition; n: number }
  /** What happened this turn: players who discarded a card, permanents the controller sacrificed. */
  | { thisTurn: 'playersWhoDiscarded' | 'youSacrificed' | 'cardsYouDrew' }
  /** Storm (702.40): the spells cast this turn before the source spell. */
  | 'spellsCastBefore'
  | { times: Amount; by: number }
  | { plus: Amount; and: number };

// ----- Conditions ------------------------------------------------------------------------------

export type Condition =
  | { atLeast: Amount; n: number }
  | { xAtLeast: number }
  /** The object chosen for a target spec matches a filter ("if it has power 4 or greater"). */
  | { target: number; is: Filter }
  /** What happened this turn (raid, "if an opponent lost life this turn"). */
  | { thisTurn: 'youAttacked' | 'opponentLostLife' | 'aLandEnteredForYou' | 'aCreatureLeftForYou' }
  /** The source permanent was cast, not put onto the battlefield otherwise ("if you cast them"). */
  | 'sourceWasCast'
  /** The source attacked this turn ("if this creature didn't attack this turn"). */
  | 'sourceAttackedThisTurn'
  /** The objects chosen for a target spec share a creature type ("two target creatures … that share a creature type"). */
  | { targetsShareCreatureType: number }
  /** One amount compared with another ("if its power is less than or equal to the sacrificed creature's power"). */
  | { compare: Amount; op: '<=' | '>=' | '=='; with: Amount }
  /** "If you've drawn two or more cards this turn". */
  | { drawnThisTurn: number }
  /** From the beginning of combat to the end of combat. */
  | 'duringCombat'
  /** A card this resolution discarded matches ("when you discard a nonland card this way"). */
  | { discarded: Filter }
  /** A card this resolution's last choice or mill acted on matches ("if a Lesson card is milled this way"). */
  | { chosen: Filter }
  /** The source permanent was cast with this additional-cost option ("unless her additional cost was paid"). */
  | { costPaid: number }
  | { not: Condition }
  | { any: Condition[] }
  | { all: Condition[] }
  | 'yourTurn'
  /** The trigger's object became tapped for the first time this turn. */
  | 'firstTapThisTurn'
  | { exists: Filter };

// ----- Durations -------------------------------------------------------------------------------

export type Duration = 'endOfTurn' | 'endOfCombat' | 'permanent';

// ----- Effects ---------------------------------------------------------------------------------

/** What spells and abilities do: one module per mechanic, in ./effects. */
export type { Effect } from './effects';

/** What may be targeted: a filter over objects, or players. */
export type TargetSpec =
  | { objects: Filter; count?: number | 'x'; upTo?: boolean }
  | { players: 'any' | 'opponent' }
  | { any: true };          // "any target": a creature, a player (no planeswalkers or battles in the pool)

// ----- Abilities --------------------------------------------------------------------------------

export interface Cost {
  mana?: string;             // e.g. "{2}{R}"
  /** Discard this card (cycling, from the hand). */
  discardSelf?: boolean;
  /** Waterbend {N} (701.67): generic mana you may pay in part by tapping your untapped artifacts and creatures, one each. 'x': the X chosen. */
  waterbend?: number | 'x';
  tap?: boolean;
  sacrificeSelf?: boolean;
  payLife?: number;
  /** "Tap an untapped creature you control" (not {T}: summoning sickness doesn't matter). */
  tapAnother?: Filter;
  /** "Sacrifice an artifact or creature": the payer chooses `sacrificeCount` (default one) matching this filter. */
  sacrifice?: Filter;
  sacrificeCount?: Amount;
  /** "Discard a card": the payer chooses which. */
  discard?: number;
  /** "Remove a counter from The Duke": one counter of any kind from the source. */
  removeCounter?: boolean;
  /** Crew N (702.122): tap untapped creatures you control with total power N or more. */
  crew?: number;
  /** "Tap two untapped Foods you control" (a mana ability's cost): how many, matching what. */
  tapMany?: { n: number; filter: Filter };
}

/** One mode of a modal spell (700.2): its own targets and effects, target indices local to it. */
export interface Mode { targets?: TargetSpec[]; effects: Effect[]; text: string }

export interface SpellAbility {
  targets?: TargetSpec[];
  effects: Effect[];
  /** An Aura spell (303.4a): what it can enchant, which is its target. */
  enchant?: Filter;
  /** A modal spell: how many modes to choose (`max` with `min` 1 is "one or both"), and the modes. */
  modes?: { min: number; max: number; options: Mode[] };
  /** An additional cost to cast it (601.2f), such as "waterbend {5}". */
  additionalCost?: Cost;
  /** "As an additional cost, pay {4} or sacrifice an artifact or creature": the caster chooses one (601.2b). */
  costOptions?: { cost: Cost; text: string }[];
  /** "This spell costs {1} less to cast for each …" (601.2f): generic reduced, never below zero. */
  reduceBy?: Amount;
  /** Flashback (702.34): cast from the graveyard for this cost, then exiled. */
  flashback?: string;
  /** "This spell costs {1} less to cast if it targets a creature with flying": by how much, when a chosen target matches. */
  reduceIfTargets?: { filter: Filter; by: number };
  /** "You may cast this spell as though it had flash if …" */
  flashIf?: Condition;
}

export interface ActivatedAbility {
  cost: Cost;
  targets?: TargetSpec[];
  effects: Effect[];
  /** "Activate only as a sorcery", "only once each turn", "only during your turn". */
  timing?: 'sorcery' | 'yourTurn';
  oncePerTurn?: boolean;
  /** A mana ability (605): no targets, makes mana, doesn't use the stack. */
  mana?: boolean;
  /** Exhaust (702.177): activate each only once. */
  exhaust?: boolean;
  /** Mana with a rider (Animal Attendant): spent on a spell matching `spentOn`, that permanent enters with an extra counter. */
  rider?: { spentOn: Filter; counter: string };
  /** "Spend this mana only to cast a Lesson or Shrine spell": a mana ability whose mana pays only for spells matching this. */
  spendOnly?: Filter;
  /** Where the card must be to activate it; default the battlefield (cycling: the hand). */
  zone?: 'hand' | 'graveyard';
  text: string;
}

export type TriggerEvent =
  | { enters: Filter }                         // "When ~ enters" is { enters: {}, self }
  | { dies: Filter }
  /** Leaves the battlefield; `to`: only to these zones ("when it dies or is exiled"). */
  | { leaves: Filter; to?: ('graveyard' | 'exile' | 'hand' | 'library')[] }
  | { attacks: Filter }
  | { cast: Filter; by: 'you' | 'opponent' | 'any' }
  | { step: Step; whose: 'yours' | 'any' }
  | { becomesTapped: Filter }
  | { becomesUntapped: Filter }
  | { dealsCombatDamageToPlayer: Filter }
  /** "Whenever you draw your second card each turn". */
  | { drawsNth: number }
  /** A permanent put into a graveyard from the battlefield, creature or not. */
  | { toGraveyard: Filter }
  /** "Whenever you put one or more +1/+1 counters on a creature": counters of `kind` put by an effect `you` control. */
  | { countersPut: Filter; kind: string }
  /** "Becomes the target of a spell or ability an opponent controls" (ward, Monk Gyatso). */
  | { becomesTarget: Filter; by: 'you' | 'opponent' | 'any' }
  /** "Whenever one or more cards are put into a library from anywhere". */
  | { toLibrary: true }
  /** A reflexive trigger's (603.12): it never matches an event; its effect puts it on the stack. */
  | { reflexive: true }
  /** "Whenever you sacrifice a Food / another permanent": by the ability's controller. */
  | { sacrificed: Filter }
  /** "Whenever an opponent discards a card" (one trigger each), "… mills one or more cards" (one each mill). */
  | { discards: 'opponent' | 'you' }
  | { mills: 'opponent' | 'you' }
  /** "Whenever one or more creatures you control leave the battlefield without dying". */
  | { leavesWithoutDying: Filter }
  /** "Whenever a creature you control attacking causes a triggered ability of that creature to trigger" (Firebender Ascension). */
  | { attackTriggers: Filter }
  /** A Saga's chapter ability: the `chapter` it is (714.2b). */
  | { lore: true };

export interface TriggeredAbility {
  when: TriggerEvent;
  /** The event must be about this object ("When ~ enters", "Whenever ~ attacks"). */
  self?: boolean;
  /** Part of the trigger event, checked only as it triggers ("Whenever ~ and at least one other creature attack"). */
  onlyIf?: Condition;
  /** A Saga's chapter (714.2): triggers as its lore counters reach this number. */
  chapter?: number;
  /** "This ability triggers only once each turn." */
  oncePerTurn?: boolean;
  /** "Whenever one or more …": one trigger for all the events that happen at once (one combat damage step, one declaration). */
  oneOrMore?: boolean;
  /** An intervening "if" clause (603.4): checked when it triggers and again on resolution. */
  if?: Condition;
  targets?: TargetSpec[];
  effects: Effect[];
  text: string;
}

/**
 * What a creature can't do, or may do despite a rule (rule-modifying effects, 613.11: not layered).
 * Filters are about the other creature in the block, from the restricted creature's side.
 */
export type Restriction =
  | { cantAttack: true }
  /** Can't block attackers matching the filter ({}: can't block). */
  | { cantBlock: Filter }
  /** Can't be blocked by creatures matching the filter ({}: can't be blocked). */
  | { cantBeBlockedBy: Filter }
  | { maxBlockers: number }
  /** "Can't attack alone unless it has a +1/+1 counter": it may attack alone only while it matches the filter. */
  | { attacksAloneOnlyIf: Filter }
  /** "Doesn't untap during its controller's untap step" (502.3). */
  | { doesntUntap: true }
  /** "Can attack as though it didn't have defender". */
  | { attacksDespiteDefender: true };

/** A continuous effect a static ability (or a resolved spell) creates, by layer (613). */
export interface Continuous {
  affects: ObjectRef;
  /** 4: types added, or set (replacing card types and subtypes). */
  addTypes?: string[];
  addSubtypes?: string[];
  setTypes?: { types: string[]; subtypes: string[] };
  /** Creature types set, card types kept ("is a Citizen"). */
  setSubtypes?: string[];
  /** 3 (text): a new name. */
  setName?: string;
  /** What it can't do (or may do despite a rule): not a characteristic, so losing all abilities doesn't end one a spell created. */
  restricts?: Restriction[];
  /** 6: abilities added, or all removed. */
  addKeywords?: string[];
  removeAllAbilities?: boolean;
  /** 7a: a characteristic-defining ability setting power ("~'s power is equal to …"). */
  cdaPower?: Amount;
  /** 7b: base power and toughness set, or base power alone. */
  setBase?: [number, number];
  setBasePower?: number;
  /** 7c: power and toughness changed. */
  modify?: [Amount, Amount];
  /** Not a characteristic but a replacement with a duration: "if it would die this turn, exile it instead". */
  exileIfWouldDie?: boolean;
  /**
   * Abilities granted (613.1f): 'Enchanted creature has "Whenever this creature attacks, …"',
   * "Each land you control has '{T}: Add one mana of any color'". In them, "this creature" is the
   * object that has the ability, and `grantor` the permanent whose effect granted it.
   */
  grants?: { triggered?: TriggeredAbility[]; activated?: ActivatedAbility[] };
  /** "Has all activated and triggered abilities of" this card (Koh's last chosen card). */
  grantsOf?: string;
  /**
   * "Lesson spells you cast cost {1} less" (612, 601.2f): spells matching the filter, from wherever
   * they're cast; `firstEachTurn`: only the first such spell each turn ("the first … you cast").
   */
  reducesCost?: { spells: Filter; by: Amount; firstEachTurn?: boolean };
  /** Keywords lost ("lose hexproof and indestructible"), after those added (layer 6). */
  removeKeywords?: string[];
  /** "You may look at the top card of your library any time" (Hakoda): shown beside its owner's hand. */
  revealsLibraryTop?: boolean;
  /** "You may cast Ally spells from the top of your library" (Hakoda): spells matching the filter. */
  castFromLibraryTop?: Filter;
  /** "You may cast the first creature spell you cast each turn as though it had flash". */
  firstCreatureFlash?: boolean;
}

export interface StaticAbility { effect: Continuous; while?: Condition; text: string }

/** Replacement effects (614), applied as the event is about to happen. */
export type Replacement =
  | { entersTapped: true }                                   // this permanent
  | { entersChoosingColor: { except?: Color } }             // "As it enters, choose a color other than red"
  | { untapsEachUntapStep: true }                            // Bender's Waterskin: untaps in other players' untap steps too
  | { entersWithCounters: string; n: number }               // this permanent
  | { moreCounters: string; extra: number; on: Filter };    // Solid Ground

export interface StaticReplacement { replace: Replacement; text: string }

/** Everything a card does beyond its printed characteristics. */
export interface CardScript {
  oracleId: string;
  name: string;
  spell?: SpellAbility;
  statics?: StaticAbility[];
  replacements?: StaticReplacement[];
  triggered?: TriggeredAbility[];
  activated?: ActivatedAbility[];
}
