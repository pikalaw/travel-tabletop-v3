/**
 * The prompt panel: the question the engine is asking (a decision), or the next thing a cast or
 * activation in progress needs (an intent). Effects ask through a few general decisions (pick,
 * arrange, may, pay or else, choose a colour), so a new mechanic needs no new prompt here.
 */
import { Fragment, type ComponentChildren } from 'preact';
import { useState, type Dispatch, type StateUpdater } from 'preact/hooks';
import { abilityTexts, activatedOf, blockCandidates, characteristics, coverage, insteadCost, manaSources, spellCost, spellPayment, triggerTargetOptions, type ManaSource } from '../engine/engine';
import type { Choice, Color, Decision, GameState, ManaSymbol, ObjectId, PlayerId, Target } from '../engine/types';
import { other } from '../engine/types';
import { toChoice, type Intent, type Need } from '../host/steps';
import { damageNeeds, formatCost, nameOf, permanentWords, playerName, sourceRow, tapMark } from './model';
import { CardList } from './Sheets';
import { Dot, Generic, ManaText, Symbol, TapSymbol } from './Mana';

const COLOUR_NAMES: Record<Color, string> = { W: 'White', U: 'Blue', B: 'Black', R: 'Red', G: 'Green' };

/** The answer being built for the engine's decision, much of it chosen on the board. */
export interface Answering {
  chosen: ObjectId[];
  toggleChosen: (id: ObjectId, max: number) => void;
  atk: Set<ObjectId>;
  blocks: Map<ObjectId, ObjectId>;
  armed: ObjectId | null;
  split: Record<string, number>;
  setSplit: Dispatch<StateUpdater<Record<string, number>>>;
  order: number[];
  picking: Target[];
  /** A trigger's target slots already chosen. */
  slots: Target[][];
  onPick: (t: Target) => void;
  /** A brief note on the board, for a tap on a listed card that can't be picked. */
  say: (text: string) => void;
}

/** What each card would give, for a choice of whose abilities to gain (Koh): its activated and triggered abilities, word for word. */
function AbilitiesOf({ s, ids }: { s: GameState; ids: ObjectId[] }) {
  return (
    <div class="abilities-of" data-testid="abilities-of">
      {ids.map((id) => {
        const texts = abilityTexts(s, s.objects[id]!.card);
        return (
          <p key={id} class="small" data-testid={`abilities-of-${nameOf(s, id)}`}>
            <b>{nameOf(s, id)}</b>: {texts.length ? texts.map((t, i) => <Fragment key={i}>{i > 0 && ' · '}<ManaText text={t} /></Fragment>) : <span class="dim">no activated or triggered abilities, so nothing to gain</span>}
          </p>
        );
      })}
    </div>
  );
}

/** The cards a question lists in its prompt (PRD, "Cards in a prompt"), or none. */
export function listedCards(d: Decision): ObjectId[] {
  switch (d.kind) {
    case 'arrange': return d.cards;
    case 'pick': return d.from;
    case 'choose': return d.max === undefined ? d.cards ?? [] : [];
    case 'castFree': return d.options;
    default: return [];
  }
}

/** Words for what the acting player must decide, for the hand-off bar. */
export function asking(s: GameState): string {
  const d = s.decision;
  if (!d) return '';
  switch (d.kind) {
    case 'priority': {
      const last = [...s.events].reverse().find((e) => e.text)?.text ?? 'your move'; // public lines only
      // Principle 5: the defender learns before the tap that nothing can block.
      return s.step === 'attackers' && !s.zones.stack.length && !blockCandidates(s).length ? `${last}, nothing can block` : last;
    }
    case 'mulligan': return 'keep or mulligan';
    case 'bottom': return `put ${d.count} card${d.count > 1 ? 's' : ''} on the bottom`;
    case 'attackers': return 'declare attackers';
    case 'blockers': return 'declare blockers';
    case 'damage': return `divide ${nameOf(s, d.attacker)}'s damage`;
    case 'discard': return `discard ${d.count}`;
    case 'legend': return `keep one ${d.name}`;
    case 'triggerOrder': return 'order your triggers';
    case 'triggerTargets': return 'choose targets for a trigger';
    case 'may': return 'a "may" choice';
    case 'chooseColor': return `choose a colour for ${nameOf(s, d.object)}`;
    case 'arrange': return d.to === 'bottom' ? 'scry' : 'surveil';
    case 'payOrElse': return `pay ${payWords(d)}?`;
    case 'pick': case 'choose': case 'distribute': return d.text.toLowerCase();
    case 'castFree': return 'cast a spell for free?';
  }
}

const payWords = (d: Extract<Decision, { kind: 'payOrElse' }>) => [d.cost, d.waterbend ? `waterbend {${d.waterbend}}` : ''].filter(Boolean).join(' and ');

/**
 * A choice in a prompt in words: a player by name, a permanent with what it has become beyond its card
 * ("Mountain · 2/2 creature", so an earthbent land stands apart from the plain ones), any other card by name.
 */
const targetName = (s: GameState, t: Target) => (t === 'p1' || t === 'p2' ? playerName(s, t) : s.objects[t]?.zone === 'battlefield' ? permanentWords(s, t) : nameOf(s, t));

/**
 * The buttons of a choice in a prompt (a spell's or a trigger's targets, a sacrifice, discard or tap
 * cost): one for each option, named by targetName, with its controller's name when that isn't the
 * chooser ("Momo (Bumi)"), lit when picked. The one place a choice button is drawn.
 */
function ChoiceButtons({ s, chooser, options, picked, onPick, testid, children }: {
  s: GameState; chooser: PlayerId; options: readonly Target[]; picked: readonly Target[];
  onPick: (t: Target) => void; testid: string; children?: ComponentChildren;
}) {
  const label = (t: Target) => {
    const theirs = t !== 'p1' && t !== 'p2' && s.objects[t] && s.objects[t]!.controller !== chooser ? ` (${playerName(s, s.objects[t]!.controller)})` : '';
    return `${targetName(s, t)}${theirs}`;
  };
  // Whether it is tapped: a land's pip, dimmed when tapped, as on the lands strip; anything else the tap symbol.
  const mark = (t: Target) => {
    const m = t === 'p1' || t === 'p2' ? null : tapMark(s, t);
    if (!m) return null;
    return m.kind === 'pip' ? <span class={`pip ${m.color} ${m.tapped ? 'off' : ''}`} role="img" aria-label={m.tapped ? 'tapped' : 'untapped'} /> : <TapSymbol />;
  };
  return (
    <div class="chips-row">
      {options.map((t) => (
        <button key={t} class={`btn chipbtn ${picked.includes(t) ? 'on' : ''}`} onClick={() => onPick(t)}
          data-testid={`${testid}-${t === 'p1' || t === 'p2' ? t : nameOf(s, t)}`}>{mark(t)}{label(t)}</button>
      ))}
      {children}
    </div>
  );
}

/** The engine's question. */
export function DecisionPrompt({ s, d, a, send }: { s: GameState; d: Decision; a: Answering; send: (c: Choice) => void }) {
  // A tap on a listed card that can't be picked says so; holding any card opens it (longpress.ts).
  const why = (id: ObjectId) => a.say('options' in d && Array.isArray(d.options) && d.options.length ? `${nameOf(s, id)} can't be chosen now. Hold a card to see it.` : `Hold ${nameOf(s, id)} to see it.`);
  switch (d.kind) {
    case 'mulligan': return (
      <div class="prompt">
        <p>{s.players[d.player].mulligans ? `Mulligan ${s.players[d.player].mulligans}: ` : ''}Keep this hand?</p>
        <div class="row"><button class="btn" onClick={() => send({ kind: 'mulligan' })} data-tip="Shuffle and draw seven again; then put one card on the bottom for each mulligan (London mulligan)." data-testid="mulligan">Mulligan</button><button class="btn primary" onClick={() => send({ kind: 'keep' })} data-tip="Keep this hand." data-testid="keep">Keep</button></div>
      </div>
    );
    case 'bottom': case 'discard': return (
      <div class="prompt">
        <p>{d.kind === 'bottom' ? `Choose ${d.count} card${d.count > 1 ? 's' : ''} to put on the bottom` : `Choose ${d.count} card${d.count > 1 ? 's' : ''} to discard`} ({a.chosen.length}/{d.count})</p>
        <div class="row"><button class="btn primary" disabled={a.chosen.length !== d.count} onClick={() => send({ kind: d.kind, cards: a.chosen })} data-testid="done">Done</button></div>
      </div>
    );
    case 'attackers': return (
      <div class="prompt">
        <p>Tap creatures to attack {playerName(s, other(d.player))}.</p>
        <div class="row"><button class="btn primary" onClick={() => send({ kind: 'attack', attackers: [...a.atk] })} data-tip="Attack with the creatures you tapped on; with none, skip combat." data-testid="attack">{a.atk.size ? `Attack with ${a.atk.size}` : 'No attack'}</button></div>
      </div>
    );
    case 'blockers': return (
      <div class="prompt">
        <p>{a.armed ? `${nameOf(s, a.armed)} blocks: tap the attacker` : 'Tap a creature to block with, then the attacker.'}</p>
        <div class="row"><button class="btn primary" onClick={() => send({ kind: 'block', blocks: [...a.blocks].map(([blocker, attacker]) => ({ blocker, attacker })) })} data-tip="Declare these blocks; with none, take the damage." data-testid="block">{a.blocks.size ? `Block with ${a.blocks.size}` : 'No blocks'}</button></div>
      </div>
    );
    case 'damage': {
      const keys = [...d.blockers, ...(d.trample ? ['player'] : [])];
      const total = keys.reduce((n, k) => n + (a.split[k] ?? 0), 0);
      const needs = damageNeeds(s);
      return (
        <div class="prompt">
          <p>Divide {nameOf(s, d.attacker)}'s {d.power} damage ({total}/{d.power})</p>
          {keys.map((k) => (
            <div key={k} class="row stepper">
              <span>{k === 'player' ? playerName(s, other(d.player)) : nameOf(s, k)}{k in needs && <span class="dim" data-testid="needs"> needs {needs[k]}</span>}</span>
              <button class="btn" onClick={() => a.setSplit((v) => ({ ...v, [k]: Math.max(0, (v[k] ?? 0) - 1) }))}>−</button>
              <b>{a.split[k] ?? 0}</b>
              <button class="btn" onClick={() => a.setSplit((v) => ({ ...v, [k]: (v[k] ?? 0) + 1 }))}>+</button>
            </div>
          ))}
          <div class="row"><button class="btn primary" onClick={() => send({ kind: 'damage', assign: a.split as Record<ObjectId | 'player', number> })}>Done</button></div>
        </div>
      );
    }
    case 'legend': return (
      <div class="prompt">
        <p>Legend rule: choose the {d.name} to keep.</p>
        <div class="row"><button class="btn primary" disabled={!a.chosen.length} onClick={() => send({ kind: 'legend', keep: a.chosen[0]! })} data-testid="keep-legend">Keep</button></div>
      </div>
    );
    case 'triggerOrder': return (
      <div class="prompt">
        <p>{playerName(s, d.player)}: order your triggers. The one on the left resolves first.</p>
        <div class="row"><button class="btn primary" onClick={() => send({ kind: 'order', triggers: [...a.order].reverse() })} data-tip="Put the triggers on the stack in this order: the left one resolves first." data-testid="accept-order">Accept order</button></div>
      </div>
    );
    case 'triggerTargets': {
      const t = s.pendingTriggers[d.trigger]!;
      const opts = triggerTargetOptions(s);
      const spec = opts[a.slots.length];
      const count = typeof spec?.count === 'number' ? spec.count : 1;
      const which = count > 1 ? `${spec?.upTo ? 'up to ' : ''}${count} targets (${a.picking.length}/${count})` : 'a target';
      return (
        <div class="prompt">
          <p><b>{t.sourceName}</b>: {t.ability.text}</p>
          <p class="dim">Choose {which}{opts.length > 1 ? `, ${a.slots.length + 1} of ${opts.length}` : ''}.</p>
          <ChoiceButtons s={s} chooser={d.player} options={spec?.legal ?? []} picked={a.picking} onPick={a.onPick} testid="target">
            {spec?.upTo && (a.picking.length
              ? <button class="btn primary" onClick={() => a.onPick('')} data-testid="targets-done">Done</button>
              : <button class="btn" onClick={() => a.onPick('')} data-testid="no-target">No target</button>)}
          </ChoiceButtons>
        </div>
      );
    }
    case 'may': return (
      <div class="prompt">
        <p>You may <ManaText text={d.text} />.</p>
        <div class="row"><button class="btn" onClick={() => send({ kind: 'no' })} data-testid="no">No</button><button class="btn primary" onClick={() => send({ kind: 'yes' })} data-testid="yes">Yes</button></div>
      </div>
    );
    case 'payOrElse': return (
      <div class="prompt">
        <p>Pay <ManaText text={payWords(d)} />? <ManaText text={d.reward ? `If you do, ${d.reward}.` : `If you don't, ${d.otherwise}.`} /></p>
        <div class="row"><button class="btn" onClick={() => send({ kind: 'no' })} data-testid="no">Don't pay</button><button class="btn primary" onClick={() => send({ kind: 'yes' })} data-testid="yes">Pay</button></div>
      </div>
    );
    case 'chooseColor': return (
      <div class="prompt">
        <p>Choose a colour for {nameOf(s, d.object)}</p>
        <div class="row">{d.options.map((c: Color) => <button key={c} class={`btn pipbtn ${c}`} onClick={() => send({ kind: 'color', color: c })} aria-label={COLOUR_NAMES[c]}><Dot kinds={[c]} /> {COLOUR_NAMES[c]}</button>)}</div>
      </div>
    );
    case 'arrange': return (
      <div class="prompt">
        <p>{d.to === 'bottom' ? 'Scry' : 'Surveil'} {d.cards.length}: tap a card to put it {d.to === 'bottom' ? 'on the bottom' : 'into your graveyard'}.</p>
        <CardList s={s} ids={d.cards} selectable={new Set(d.cards)} selected={new Set(a.chosen)} onPick={(id) => a.toggleChosen(id, d.cards.length)} onWhy={why} ordered />
        <div class="row"><button class="btn primary" onClick={() => send({ kind: 'arrange', top: d.cards.filter((c) => !a.chosen.includes(c)), away: a.chosen })} data-testid="done">Done</button></div>
      </div>
    );
    case 'pick': {
      const n = a.chosen.length;
      // "Total power 4 or less": the power chosen so far, against the limit.
      const power = d.maxPower === undefined ? 0 : a.chosen.reduce((k, id) => k + (s.objects[id] ? characteristics(s, s.objects[id]!).power : 0), 0);
      const fits = n >= d.min && n <= d.max && (d.maxPower === undefined || power <= d.maxPower);
      // Cards in the chooser's own hand are picked there; anything else is listed here.
      const inHand = d.from.every((id) => s.objects[id]?.zone === `${d.player}.hand`);
      return (
        <div class={`prompt ${d.from.length > 4 && !inHand ? 'tall' : ''}`}>
          <p><ManaText text={d.text} />{d.maxPower !== undefined ? ` (power ${power}/${d.maxPower})` : d.max > 1 ? ` (${n}/${d.max})` : ''}</p>
          {!inHand && byZone(s, d.from).map(([zone, ids]) => (
            <Fragment key={zone}>
              {zone && <p class="dim" data-testid="pick-zone">From your {zone}</p>}
              <CardList s={s} ids={ids} selectable={new Set(d.options)} selected={new Set(a.chosen)} onPick={(id) => a.toggleChosen(id, d.max)} onWhy={why} />
            </Fragment>
          ))}
          {d.showsAbilities && <AbilitiesOf s={s} ids={d.from} />}
          <div class="row">
            {d.orNone && <button class="btn" onClick={() => send({ kind: 'pick', cards: [] })} data-testid="no">{d.none ?? 'None'}</button>}
            <button class="btn primary" disabled={!fits || (d.orNone && n === 0)} onClick={() => send({ kind: 'pick', cards: a.chosen })} data-testid="done">{n || d.orNone ? d.done ?? 'Done' : d.none ?? 'None'}</button>
          </div>
        </div>
      );
    }
    case 'choose': if (d.max !== undefined) {
      const on = a.chosen.map(Number);
      return (
        <div class="prompt">
          <p><ManaText text={d.text} /></p>
          {d.options.map((o, i) => <button key={i} class={`btn opt ${on.includes(i) ? 'on' : ''}`} onClick={() => a.toggleChosen(String(i), d.max!)} data-testid={`option-${i}`}><ManaText text={o} /></button>)}
          <div class="row"><button class="btn primary" onClick={() => send({ kind: 'options', indices: on })} data-testid="done">{on.length ? 'Done' : 'None'}</button></div>
        </div>
      );
    } else return (
      <div class="prompt">
        <p><ManaText text={d.text} /></p>
        {d.cards && <CardList s={s} ids={d.cards} selectable={new Set()} selected={new Set()} onPick={() => undefined} onWhy={why} />}
        <div class="menu">{d.options.map((o, i) => <button key={i} class={`btn ${i === 0 ? 'primary' : ''}`} onClick={() => send({ kind: 'option', index: i })} data-testid={`option-${i}`}>{o}</button>)}</div>
      </div>
    );
    case 'distribute': {
      const given = d.options.reduce((n, id) => n + (a.split[id] ?? 0), 0);
      return (
        <div class="prompt">
          <p><ManaText text={d.text} /> ({given}/{d.total})</p>
          {d.options.map((id) => (
            <div key={id} class="row stepper">
              <span>{targetName(s, id)}</span>
              <button class="btn" onClick={() => a.setSplit((v) => ({ ...v, [id]: Math.max(0, (v[id] ?? 0) - 1) }))}>−</button>
              <b>{a.split[id] ?? 0}</b>
              <button class="btn" disabled={given >= d.total} onClick={() => a.setSplit((v) => ({ ...v, [id]: (v[id] ?? 0) + 1 }))} data-testid={`more-${nameOf(s, id)}`}>+</button>
            </div>
          ))}
          <div class="row"><button class="btn primary" disabled={given !== d.total} onClick={() => send({ kind: 'distribute', amounts: a.split })} data-testid="done">Done</button></div>
        </div>
      );
    }
    case 'castFree': return (
      <div class="prompt">
        <p>You may cast one of these without paying its mana cost. Tap a card to cast it.</p>
        <CardList s={s} ids={d.options} selectable={new Set(d.options)} selected={new Set()} onPick={(id) => a.onPick(id)} onWhy={why} />
        <div class="row"><button class="btn" onClick={() => send({ kind: 'no' })} data-testid="cast-nothing">Cast nothing</button></div>
      </div>
    );
    case 'priority': return null;
  }
}

/** What the cast or activation in progress needs next. */
export interface Casting {
  s: GameState;
  actor: PlayerId;
  intent: Intent;
  need: Need;
  setIntent: (i: Intent | null) => void;
  picking: Target[];
  setPicking: (t: Target[]) => void;
  pickTarget: (t: Target) => void;
  /** Picks an object for a cost that sacrifices or discards; the intent takes them once there are enough. */
  pickCost: (id: ObjectId) => void;
  modes: number[];
  setModes: Dispatch<StateUpdater<number[]>>;
  x: number;
  setX: Dispatch<StateUpdater<number>>;
  preview: { tapped: ObjectId[]; floating: number } | null;
  /** It goes straight on the stack: no confirm step. */
  plainPayment: boolean;
  send: (c: Choice) => void;
  confirm: Choice;
}

export function IntentPrompt(c: Casting) {
  const { s, intent, need, setIntent, picking } = c;
  const name = nameOf(s, intent.object);
  const cancel = <button class="btn" onClick={() => { setIntent(null); c.setPicking([]); }} data-tip="Put the card back. Nothing changes." data-testid="cancel">Cancel</button>;
  switch (need.kind) {
    case 'modes': {
      const pickMode = (i: number) => (need.max === 1 ? setIntent({ ...intent, modes: [i], targets: [] }) : c.setModes((m) => (m.includes(i) ? m.filter((y) => y !== i) : [...m, i])));
      return (
        <div class="prompt">
          <p><b>{name}</b>: choose {need.max === 1 ? 'one' : `${need.min === need.max ? need.min : `${need.min} to ${need.max}`}`}</p>
          {need.options.map((m, i) => <button key={i} class={`btn opt ${c.modes.includes(i) ? 'on' : ''}`} disabled={!m.ok} onClick={() => pickMode(i)} data-testid={`mode-${i}`}><ManaText text={m.text} /></button>)}
          <div class="row">{cancel}{need.max > 1 && <button class="btn primary" disabled={c.modes.length < need.min} onClick={() => setIntent({ ...intent, modes: [...c.modes].sort(), targets: [] })}>Done</button>}</div>
        </div>
      );
    }
    case 'cost': return (
      <div class="prompt">
        <p><b>{name}</b>: as an additional cost</p>
        {need.options.map((o, i) => <button key={i} class="btn opt" disabled={!o.ok} onClick={() => setIntent({ ...intent, cost: i })} data-testid={`cost-${i}`}><ManaText text={o.text} /></button>)}
        <div class="row">{cancel}</div>
      </div>
    );
    case 'sacrifice': case 'discard': return (
      <div class="prompt">
        <p><b>{name}</b>: choose {need.count > 1 ? `${need.count} ` : ''}to {need.kind}{need.count > 1 ? ` (${picking.length}/${need.count})` : ''}</p>
        <ChoiceButtons s={s} chooser={c.actor} options={need.options} picked={picking} onPick={c.pickCost} testid={need.kind} />
        <div class="row">{cancel}</div>
      </div>
    );
    case 'x': return (
      <div class="prompt">
        <p><b>{name}</b>: choose X</p>
        <div class="row stepper"><button class="btn" onClick={() => c.setX((v) => Math.max(0, v - 1))}>−</button><b data-testid="x-value">X = {c.x}</b><button class="btn" onClick={() => c.setX((v) => v + 1)}>+</button></div>
        <div class="row">{cancel}<button class="btn primary" onClick={() => setIntent({ ...intent, x: c.x })} data-tip="Use this value of X." data-testid="x-done">Done</button></div>
      </div>
    );
    case 'target': return (
      <div class="prompt">
        <p><b>{name}</b>: choose {need.text}{need.count > 1 ? ` (${picking.length}/${need.count})` : ''}</p>
        <ChoiceButtons s={s} chooser={c.actor} options={need.legal} picked={picking} onPick={c.pickTarget} testid="target" />
        <div class="row">{cancel}{need.upTo && <button class="btn primary" onClick={() => { setIntent({ ...intent, targets: [...intent.targets, picking] }); c.setPicking([]); }} data-testid="targets-done">Done</button>}</div>
      </div>
    );
    case 'tap': return (
      <div class="prompt">
        <p><b>{name}</b>: {need.power !== undefined ? `crew ${need.power}: tap creatures with total power ${need.power} or more` : 'tap an untapped creature you control'}</p>
        <ChoiceButtons s={s} chooser={c.actor} options={need.options} picked={picking} onPick={c.pickCost} testid="tap" />
        <div class="row">{cancel}</div>
      </div>
    );
    case 'confirm': {
      if (c.plainPayment && !intent.choosing) return null; // it goes straight on the stack
      // A spell's payment is the payment panel; an ability's, or one that converts mana, a plain confirm.
      if (intent.kind === 'cast' && !intent.free) {
        const suggested = spellPayment(s, c.actor, intent.object, intent.x ?? 0, intent.cost, intent.targets);
        if (suggested && !suggested.sources.some((id) => id.startsWith('via:'))) {
          return <PaymentPanel s={s} actor={c.actor} intent={intent} suggested={suggested.sources} cancel={cancel} send={c.send} />;
        }
      }
      const printed = s.setup.cards[s.objects[intent.object]!.card]!;
      const player = s.decision?.player ?? s.objects[intent.object]!.controller;
      const cost = intent.kind === 'cast' ? (insteadCost(s, player, intent.object) ?? formatCost(printed.manaCost, intent.x ?? 0))
        : activatedOf(s, intent.object)[intent.ability ?? 0]?.text.split(':')[0] ?? '';
      const { preview } = c;
      return (
        <div class="prompt">
          <p><b>{intent.kind === 'cast' ? `Cast ${name}` : `Activate ${name}`}</b>{intent.targets.flat().length > 0 && <span> · target {intent.targets.flat().map((t) => targetName(s, t)).join(', ')}</span>}</p>
          <p class="dim">Cost {cost ? <ManaText text={cost} /> : 'none'}{preview ? ` · taps ${preview.tapped.map((id) => nameOf(s, id)).join(', ') || 'nothing'}${preview.floating ? ` · ${preview.floating} floating` : ''}` : ' · not enough mana'}</p>
          <div class="row">
            {cancel}<button class="btn primary" onClick={() => c.send(c.confirm)} data-tip="Pay the cost with the outlined sources and put it on the stack." data-testid="confirm">{intent.kind === 'cast' ? 'Cast' : 'Activate'}</button>
          </div>
        </div>
      );
    }
  }
}

/** The source a payment unit comes from: "L3#1" and "wb:L3" are L3; floating mana has none. */
const objectOf = (id: string) => (id.startsWith('pool:') || id.startsWith('combat:') ? null : id.replace(/^wb:/, '').split('#')[0]!.replace(/^many:/, '').split('+')[0]!);

/**
 * The payment panel (PRD, "Choosing lands"): the cost as dots filling as the chosen sources cover
 * it, a row of dots per kind of source (filled will be tapped; a tap switches one), and Cast once the
 * selection pays exactly. Opens with the app's own choice.
 */
function PaymentPanel({ s, actor, intent, suggested, cancel, send }: { s: GameState; actor: PlayerId; intent: Intent; suggested: string[]; cancel: preact.JSX.Element; send: (c: Choice) => void }) {
  const [chosen, setChosen] = useState<string[]>(suggested);
  const { mana, waterbend } = spellCost(s, actor, intent.object, intent.x ?? 0, intent.cost, intent.targets);
  const cost: ManaSymbol[] = waterbend ? [...mana, { kind: 'generic', amount: waterbend }] : mana;
  const sources = manaSources(s, actor, { waterbend: waterbend > 0, forSpell: intent.object });
  const picked = sources.filter((m) => chosen.includes(m.id));
  const cover = coverage(cost, picked);
  const coloured: ManaSymbol[] = cost.filter((m) => m.kind !== 'generic' && m.kind !== 'x');
  const generic = cost.reduce((n, m) => n + (m.kind === 'generic' ? m.amount : 0), 0);
  const missing = coloured.filter((_, k) => !cover.symbols[k]);
  const pays = missing.length === 0 && cover.generic === generic && cover.extra === 0;
  // Rows: floating mana first, then one row per kind of source; a creature, or a source paying only a waterbend, on its own.
  const rows = new Map<string, { name: string; label: string; creature: boolean; waterbend: boolean; units: ManaSource[] }>();
  for (const m of sources) {
    const o = objectOf(m.id);
    const row0 = o ? sourceRow(s, o) : { key: 'floating', label: 'Floating', creature: false };
    const name = o ? nameOf(s, o) : 'Floating';
    const key = `${m.genericOnly ? `wb:${o}` : row0.key}|${m.makes.join('')}`;
    const row = rows.get(key) ?? { name, label: row0.label, creature: row0.creature, waterbend: !!m.genericOnly, units: [] };
    row.units.push(m);
    rows.set(key, row);
  }
  const toggle = (id: string) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  return (
    <div class="prompt" data-testid="payment">
      <p><b>Cast {nameOf(s, intent.object)}</b>{intent.targets.flat().length > 0 && <span> · target {intent.targets.flat().map((t) => targetName(s, t)).join(', ')}</span>}</p>
      <div class="pay-cost" data-testid="pay-cost">
        <span>Pay</span>
        {cost.map((m, i) => {
          const k = coloured.indexOf(m);
          return <Symbol key={i} sym={m} filled={m.kind === 'generic' ? cover.generic >= generic : k >= 0 && !!cover.symbols[k]} />;
        })}
        <span class={`pay-status ${pays ? 'ok' : ''}`} data-testid="pay-status">
          {pays ? 'Pays ✓' : missing.length || cover.generic < generic
            ? <>Still needs {missing.map((m, i) => <Symbol key={i} sym={m} filled />)}{cover.generic < generic && <Generic n={generic - cover.generic} />}</>
            : `${cover.extra} too many`}
        </span>
      </div>
      <div class="pay-rows">
        {[...rows.values()].map((row) => (
          <div key={row.units[0]!.id} class={`pay-row ${row.creature ? 'creature' : ''}`} data-testid={`pay-row-${row.name}`}>
            <span class="name">{row.label}{row.waterbend ? ' (waterbend)' : ''}</span>
            {row.units.map((m) => <Dot key={m.id} kinds={m.genericOnly ? ['C'] : m.makes} filled={chosen.includes(m.id)} ring={row.creature} onClick={() => toggle(m.id)} testid={`pay-dot-${row.name}`} />)}
            {row.creature && row.units.some((m) => chosen.includes(m.id)) && <span class="note">can't attack or block this turn</span>}
          </div>
        ))}
      </div>
      <div class="row">
        {cancel}<button class="btn primary" disabled={!pays} onClick={() => send({ ...toChoice(intent), payment: chosen } as Choice)} data-tip="Tap the chosen sources and put it on the stack." data-testid="confirm">Cast</button>
      </div>
    </div>
  );
}

/**
 * A pick's cards by the zone they're in, when they come from more than one (a search of library and
 * graveyard), each under its zone's name; else one list, unnamed. Kept apart so a graveyard copy
 * doesn't hide in the library's heap of the same card.
 */
function byZone(s: GameState, ids: ObjectId[]): [string, ObjectId[]][] {
  const zones = new Map<string, ObjectId[]>();
  for (const id of ids) { const z = (s.objects[id]?.zone ?? '').split('.').pop()!; zones.set(z, [...(zones.get(z) ?? []), id]); }
  return zones.size > 1 ? [...zones] : [['', ids]];
}
