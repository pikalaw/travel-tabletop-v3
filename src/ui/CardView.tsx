/**
 * The full card view (PRD, "Long-press a card"): the large image, its text and current values, and
 * what the player holding the device can do with it now: Cast or Play, each ability, greyed with
 * the reason when it isn't legal. Rulings below.
 */
import { Fragment, type ComponentChild } from 'preact';
import { pool } from '../cards/pool';
import { activatedOf, cardLinks, characteristics, emptyChoiceNote, gainedAbilities, manaSources, spellPayment, whyNot, type ManaSource } from '../engine/engine';
import type { GameState, ObjectId, PlayerId } from '../engine/types';
import { imageOf, linkLines, nameOf, playerCountersFor, playerName, ptBreakdown, restrictionWords } from './model';
import { Dot, ManaText, NAMES } from './Mana';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { useSwipe } from './swipe';

/**
 * Held upright, the picture stays at the top and gives way to the text (as in v2): scrolling the text
 * up shrinks the picture, down to a third of the view, before the text passes under it; scrolling
 * back regrows it. The picture keeps its place in the flow (height + gap = its full size), so the
 * text follows the finger one to one; the scroll position is only read, so a fling keeps its momentum.
 */
function useShrinkingPicture() {
  const ref = useRef<HTMLDivElement>(null);
  const fit = () => {
    const el = ref.current;
    if (!el) return;
    if (!matchMedia('(orientation: portrait)').matches) { for (const v of ['--pic-h', '--pic-gap', '--text-min']) el.style.removeProperty(v); return; }
    const full = Math.min(innerWidth * 0.72, 320) * 88 / 63, least = Math.min(full, el.clientHeight / 3);
    const h = Math.max(least, full - el.scrollTop);
    el.style.setProperty('--pic-h', `${h}px`);
    el.style.setProperty('--pic-gap', `${full - h}px`);
    // Short text still scrolls far enough to shrink the picture all the way: the text gets the room it frees.
    el.style.setProperty('--text-min', `${el.clientHeight - least - 40}px`);
  };
  useLayoutEffect(() => {
    fit();
    addEventListener('resize', fit);
    return () => removeEventListener('resize', fit);
  }, []);
  return { ref, onScroll: fit };
}

/** What a choose button's tap did: only marked the card ('chosen'), or moved the question on ('answered'). */
export type Picked = 'chosen' | 'answered';

/**
 * A choose button: the board tap's own pick, offered in the full view while a question lets this card
 * be chosen. Its label says what choosing does here ("Put on the bottom", "Target"); the tap reports
 * what it did, and the view closes when that moved the question on, so it follows the board exactly.
 */
export interface Choose { label: string; on: boolean; pick: () => Picked }

export type CardAction = { kind: 'cast' } | { kind: 'castChoosing' } | { kind: 'play' } | { kind: 'activate'; ability: number };

/**
 * The abilities a permanent has that aren't printed on it (PRD, "The card view"): those borrowed from a
 * card ("Has the abilities of Fire Navy Trebuchet", Koh), then those another permanent grants (Trusty Boomerang).
 */
function Gained({ s, id, link }: { s: GameState; id: ObjectId; link: (to: ObjectId) => ComponentChild }) {
  const gained = gainedAbilities(s, id);
  if (!gained.length) return null;
  const borrowed = [...new Set(gained.flatMap((g) => (g.borrowed ? [g.borrowed] : [])))];
  const grantors = [...new Set(gained.flatMap((g) => (g.grantor ? [g.grantor] : [])))];
  // The borrowed card, linked where it lies exiled with this permanent; else named.
  const cardLink = (card: string) => {
    const exiled = Object.values(s.objects).find((x) => x.zone.endsWith('.exile') && x.card === card && x.exiledWith === id)?.id;
    return exiled ? link(exiled) : <b>{s.setup.cards[card]!.name}</b>;
  };
  return (
    <div class="gained" data-testid="gained">
      {borrowed.map((card) => (
        <Fragment key={card}>
          <p class="dim linked">Has the abilities of {cardLink(card)}</p>
          {gained.filter((g) => g.borrowed === card).map((g, i) => <p key={i} class="oracle gained-text"><ManaText text={g.text} /></p>)}
        </Fragment>
      ))}
      {grantors.map((from) => (
        <Fragment key={from}>
          <p class="dim linked">Gained from {s.objects[from] ? link(from) : 'a permanent that has left'}</p>
          {gained.filter((g) => g.grantor === from).map((g, i) => <p key={i} class="oracle gained-text"><ManaText text={g.text} /></p>)}
        </Fragment>
      ))}
    </div>
  );
}

export function CardView({ s, id, actor, waiting, siblings, choose, onAction, onNavigate, onClose }: {
  s: GameState; id: ObjectId;
  /** The player who may act from this view now (holding the device with priority), or null. */
  actor: PlayerId | null;
  /** With no actor, the player holding the device and why they can't act yet: what they could do shows greyed with that reason. */
  waiting?: { player: PlayerId; why: string } | undefined;
  /** The cards a sideways swipe steps through, this one among them. */
  siblings: ObjectId[];
  /** While the question being answered lets this card be chosen: the button that chooses it. */
  choose?: Choose | undefined;
  onAction: (a: CardAction) => void; onNavigate: (id: ObjectId) => void; onClose: () => void;
}) {
  const o = s.objects[id];
  // Swipes on the picture (v2's full view): up casts or plays it, down closes, sideways steps to
  // the previous or next card. The text below scrolls as usual.
  const swipe = useSwipe({
    up: () => { const main = actions.find((a) => a.act.kind !== 'activate'); if (main && !main.why) onAction(main.act); },
    down: onClose,
    side: (step) => { const i = siblings.indexOf(id); const next = siblings[i + step]; if (i >= 0 && next) onNavigate(next); },
  });
  const picture = useShrinkingPicture();
  if (!o) return null;
  const card = pool.cards[o.card];
  const printed = s.setup.cards[o.card]!;
  const c = characteristics(s, o);
  const onStack = o.zone === 'stack';
  const ability = o.ability;
  const actions: { label: string; why: string | null; act: CardAction; note?: string | null }[] = [];
  const who = actor ?? waiting?.player ?? null;
  // Until the holder may act, everything they could do here is greyed with the reason (PRD, "The pile sheets").
  const greyed = (why: string | null) => (actor ? why : waiting!.why);
  if (who && !onStack) {
    // From a hand always; from anywhere else (a pile, a prompt's list) only when it can be cast from
    // there now, or a link says it may be (greyed with the reason until then).
    const land = c.types.includes('Land');
    const why = o.zone === 'battlefield' ? null : greyed(whyNot(s, who, land ? { kind: 'play', object: id } : { kind: 'cast', object: id }));
    const offered = o.zone.endsWith('.hand') || (actor && !why) || cardLinks(s, id).some((l) => l.kind === 'castable' && l.player === who);
    if (o.zone !== 'battlefield' && offered) {
      if (land) actions.push({ label: 'Play', why, act: { kind: 'play' } });
      else actions.push({ label: 'Cast', why, act: { kind: 'cast' } }, { label: 'Cast, choosing lands…', why, act: { kind: 'castChoosing' } });
    }
    activatedOf(s, id).forEach((a, i) => {
      if (a.mana) return; // mana is paid automatically
      if (a.zone ? !o.zone.endsWith(`.${a.zone}`) : o.zone !== 'battlefield') return; // where it works from
      // Allowed, but worth knowing: Koh's "Pay 1 life: Choose…" with nothing exiled with it chooses nothing.
      actions.push({ label: a.text, why: greyed(whyNot(s, who, { kind: 'activate', object: id, ability: i })), act: { kind: 'activate', ability: i }, note: emptyChoiceNote(s, id, i) });
    });
  }
  // A Thriving land's colour, chosen as it entered: the mana it taps for, its own colour and the chosen one.
  const made = o.zone === 'battlefield' && o.chosenColor
    ? [...new Set([...activatedOf(s, id).filter((a) => a.mana).flatMap((a) => a.effects.flatMap((e) => ('addMana' in e && e.orChosenColor ? e.addMana : []))), o.chosenColor])]
    : null;
  const rulings = card ? pool.rulings[card.oracleId] ?? [] : [];
  const abilityText = ability?.def.text;
  const attached = s.zones.battlefield.filter((a) => s.objects[a]!.attachedTo === id);
  // A card and what's attached to it, as the board groups them: the attachments, then the card.
  const hostId = o.attachedTo && s.objects[o.attachedTo]?.zone === 'battlefield' ? o.attachedTo : id;
  const group = o.zone === 'battlefield' ? [...s.zones.battlefield.filter((a) => s.objects[a]!.attachedTo === hostId), hostId] : [id];
  const link = (to: ObjectId) => (
    <button key={to} class="btn chipbtn linkbtn" onClick={() => onNavigate(to)} data-testid={`link-${nameOf(s, to)}`}>
      {nameOf(s, to)}{s.objects[to]!.controller !== o.controller ? ` (${s.setup.players[s.objects[to]!.controller].name}'s)` : ''}
    </button>
  );
  // What Cast would tap (PRD, "Choosing lands"): the app's own payment, as dots; a ringed dot is a creature.
  const suggested = who && actions.some((a) => a.act.kind === 'cast') ? spellPayment(s, who, id) : null;
  const sources = suggested ? manaSources(s, who!, { forSpell: id }) : [];
  const tapped = suggested?.sources.map((u) => sources.find((m) => m.id === u)).filter((m): m is ManaSource => !!m) ?? [];
  const taps = tapped.length > 0 && (
    <div class="taps" data-testid="taps">Taps {tapped.map((m) => <Dot key={m.id} kinds={m.makes} ring={!!m.creature} />)}</div>
  );
  return (
    <div class="sheet full" data-testid="card-view" onClick={onClose}>
      <div class="full-inner" ref={picture.ref} onScroll={picture.onScroll} onClick={(e) => e.stopPropagation()}>
        <div class="full-pic"><img class="full-img" src={imageOf(s, id)} alt={c.name} draggable={false} data-testid="full-img" {...swipe} /></div>
        {group.length > 1 && (
          <div class="thumbs" data-testid="thumbs">
            {group.map((g, i) => (
              <span key={g} class="thumb-wrap">
                {i > 0 && <span class="thumb-link">🔗</span>}
                <img class={`thumb ${g === id ? 'on' : ''}`} src={imageOf(s, g)} alt={nameOf(s, g)} onClick={() => onNavigate(g)} data-testid={`thumb-${nameOf(s, g)}`} />
              </span>
            ))}
          </div>
        )}
        {siblings.length > 1 && <p class="dim nav-hint">{siblings.indexOf(id) + 1} of {siblings.length} · swipe sideways for the {siblings.indexOf(id) > 0 ? 'previous or ' : ''}next</p>}
        <div class="full-text">
          <h2>{ability ? `${ability.sourceName}'s ability` : c.name}</h2>
          {abilityText && <p class="ability-text">{abilityText}</p>}
          {!ability && <p class="dim">{[...c.supertypes, ...c.types].join(' ')}{c.subtypes.length ? ` — ${c.subtypes.join(' ')}` : ''}</p>}
          {o.zone === 'battlefield' && playerCountersFor(s, id).map((c) => (
            <p key={c.kind} class="dim" data-testid="player-counters">
              {playerName(s, c.player)} has {c.n} {c.kind} counter{c.n === 1 ? '' : 's'}
            </p>
          ))}
          {made && (
            <p class="dim" data-testid="chosen-colour">
              <Dot kinds={made} /> Taps for {made.map((k) => NAMES[k]).join(' or ')} ({NAMES[o.chosenColor!]} chosen as it entered)
            </p>
          )}
          {c.types.includes('Creature') && (
            <p data-testid="pt-breakdown">
              <b>{o.zone === 'battlefield' ? ptBreakdown(s, id) : `${c.power}/${c.toughness}`}</b>
              {o.damage > 0 && <span class="dmg"> · {o.damage} damage marked</span>}
            </p>
          )}
          {Object.entries(o.counters).filter(([, n]) => n > 0).map(([k, n]) => <p key={k} class="dim">{n} {k} counter{n > 1 ? 's' : ''}</p>)}
          {c.abilitiesRemoved && <p class="dim">It has lost all abilities.</p>}
          {c.keywords.length > 0 && <p class="dim">{c.keywords.join(', ')}</p>}
          {c.restrictions.length > 0 && <p class="dim">{[...new Set(c.restrictions.map(restrictionWords))].join(', ')}</p>}
          {!ability && <p class="oracle"><ManaText text={printed.text} /></p>}
          {!ability && <Gained s={s} id={id} link={link} />}
          {o.zone !== 'battlefield' && linkLines(s, id).map((line) => <p key={line} class="pile-link" data-testid="pile-link"><ManaText text={line} /></p>)}
          {attached.length > 0 && <p class="dim linked">Attached: {attached.map(link)}</p>}
          {hostId !== id && <p class="dim linked">{c.subtypes.includes('Aura') ? 'Enchanting' : 'Attached to'}: {link(hostId)}</p>}
          {o.targets && o.targets.flat().length > 0 && <p class="dim">Targets: {o.targets.flat().map((t) => (t === 'p1' || t === 'p2' ? s.setup.players[t].name : s.objects[t] ? nameOf(s, t) : 'gone')).join(', ')}</p>}
          <div class="actions">
            {choose && (
              <button class={`btn ${choose.on ? 'on' : 'primary'}`} aria-pressed={choose.on} onClick={() => { if (choose.pick() === 'answered') onClose(); }} data-testid="action-choose">
                {choose.on ? `✓ ${choose.label}` : choose.label}
              </button>
            )}
            {actions.map((a, i) => (
              <button key={i} class={`btn ${a.why ? 'off' : a.act.kind === 'castChoosing' ? '' : 'primary'}`} disabled={!!a.why} onClick={() => onAction(a.act)} data-testid={`action-${a.act.kind}`}>
                <ManaText text={a.label} />{a.why && <span class="why"><ManaText text={a.why} /></span>}
                {!a.why && a.note && <span class="why note" data-testid="action-note">{a.note}</span>}
              </button>
            )).flatMap((b, i) => (actions[i]!.act.kind === 'cast' && taps ? [b, taps] : [b]))}
          </div>
          {rulings.length > 0 && (
            <details class="rulings">
              <summary>Rulings ({rulings.length})</summary>
              {rulings.map((r, i) => <p key={i}><span class="dim">{r.date}</span> {r.text}</p>)}
            </details>
          )}
          <button class="btn close" onClick={onClose} data-testid="close-view">Close</button>
        </div>
      </div>
    </div>
  );
}
