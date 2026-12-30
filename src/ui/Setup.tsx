/**
 * Game setup (PRD, "Format" and "Picking packets"): each player names themselves and ticks exactly
 * three different packets; a seeded coin flip picks who chooses to play or draw. Player 2 may be
 * Claude (v3.5): a persona, and packets Claude picks (blind, D28), random, or picked for it; when
 * Claude wins the flip it plays or draws as it said.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { packetPlayable } from '../cards/coverage';
import { deckSummary } from '../cards/deck-summary';
import { pool } from '../cards/pool';
import type { Packet } from '../cards/types';
import { nextInt, seedRng } from '../engine/engine';
import type { PlayerId } from '../engine/types';
import { other } from '../engine/types';
import { colorsOf, colorVars, hardToTell, PALETTE } from './colors';
import { installLongPress } from './longpress';
import { PacketView } from './PacketView';
import { checkKey, failureText, PROVIDER_NAMES } from '../host/ai/failures';
import type { ProviderId } from '../host/ai/brain';
import { isBot, seatsOf, type BotSeat } from '../host/seats';
import { packetName, pickPackets, randomDecks, type PickNote } from '../host/ai/packets';
import { allPersonas, PERSONAS, persona as personaById, type Persona } from '../host/ai/personas';
import { deviceBrain, KEY_ITEMS, providersWithKey, STANDIN_ITEM, thinkingSetting } from '../host/ai/device';
import { lastSetup, type LastOpponent, newGameId, pastGamesAgainstClaude, rememberSetup, titleOf, type GameSpec } from './saved';

const COLOR_ORDER = ['W', 'U', 'B', 'R', 'G'];

export function packetColors(p: Packet): string[] {
  const seen = new Set(p.cards.flatMap((id) => pool.cards[id]!.colors));
  return COLOR_ORDER.filter((c) => seen.has(c));
}

const Pips = ({ colors }: { colors: string[] }) => <span class="pips">{colors.map((c) => <span key={c} class={`pip ${c}`} />)}</span>;

type PacketWay = 'claude' | 'random' | 'you';
interface Opponent { bot: boolean; persona: string; packets: PacketWay; provider: ProviderId }

/**
 * The bot's seat as the game saves it: its provider, persona, and the model, prompt version and
 * thinking level it plays on (the game record's "who played"), the level from Settings.
 */
function botSeat(o: Opponent): BotSeat {
  const thinking = thinkingSetting(localStorage, o.provider);
  const brain = deviceBrain(localStorage, o.provider, thinking);
  const persona = personaById(o.persona, localStorage);
  return { kind: o.provider, persona: o.persona, ...(brain ? { model: brain.modelFor(persona), prompt: brain.version } : {}), thinking };
}

const PACKET_WAYS: PacketWay[] = ['claude', 'random', 'you'];

/**
 * Player 2's seat as last set up, each part kept only while it still works here: a persona since
 * deleted is the first, a bot whose key was removed is the first bot with a key, and offline it's a person.
 */
function lastOpponent(saved?: LastOpponent): Opponent {
  const providers = (() => { try { return providersWithKey(localStorage); } catch { return []; } })();
  const provider = providers.find((p) => p === saved?.provider) ?? providers[0] ?? 'claude';
  const persona = allPersonas(localStorage).some((p) => p.id === saved?.persona) ? saved!.persona : PERSONAS[0]!.id;
  const packets = PACKET_WAYS.find((w) => w === saved?.packets) ?? 'claude';
  return { bot: !!saved?.bot && navigator.onLine, provider, persona, packets };
}

/** Player 2: a person, or a bot (Claude or Gemini) with its persona and how its packets are chosen. */
function SeatChoice({ o, onChange }: { o: Opponent; onChange: (o: Opponent) => void }) {
  // A bot needs a connection: offline, it's shown but can't be picked, with the reason (D24).
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true), off = () => { setOnline(false); onChange({ ...o, bot: false }); };
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  });
  const personas = allPersonas(localStorage);
  // The bots this device has a key for; with none yet, Claude, whose start then points to Settings.
  const providers = (() => { try { const p = providersWithKey(localStorage); return p.length ? p : (['claude'] as ProviderId[]); } catch { return ['claude'] as ProviderId[]; } })();
  const ai = PROVIDER_NAMES[o.provider];
  return (
    <section class="seat-choice" data-testid="seat-choice">
      <div class="segmented" role="radiogroup" aria-label="Player 2">
        <button role="radio" aria-checked={!o.bot} class={`btn ${!o.bot ? 'on' : ''}`} onClick={() => onChange({ ...o, bot: false })} data-testid="seat-person">A person</button>
        {providers.map((p) => {
          const on = o.bot && o.provider === p;
          return <button key={p} role="radio" aria-checked={on} class={`btn ${on ? 'on' : ''}`} disabled={!online} onClick={() => onChange({ ...o, bot: true, provider: p })} data-testid={`seat-${p}`}>{PROVIDER_NAMES[p]}</button>;
        })}
      </div>
      {!online && <p class="dim small" data-testid="claude-offline">{providers.map((p) => PROVIDER_NAMES[p]).join(' and ')} {providers.length > 1 ? 'need' : 'needs'} an internet connection, and this device is offline.</p>}
      {o.bot && (
        <>
          <h3>Persona</h3>
          <div class="choice-list" role="radiogroup" aria-label="Persona">
            {personas.map((p) => (
              <button key={p.id} role="radio" aria-checked={o.persona === p.id} class={`btn ${o.persona === p.id ? 'on' : ''}`} onClick={() => onChange({ ...o, persona: p.id })} data-card={`persona:${p.id}`} data-testid={`persona-${p.id}`}>{p.name}</button>
            ))}
          </div>
          <p class="dim small">Long-press a persona to read about it.</p>
          <h3>{ai}'s packets</h3>
          <div class="choice-list" role="radiogroup" aria-label={`${ai}'s packets`}>
            {([['claude', `${ai} picks`], ['random', 'Random'], ['you', 'You pick']] as const).map(([way, label]) => (
              <button key={way} role="radio" aria-checked={o.packets === way} class={`btn ${o.packets === way ? 'on' : ''}`} onClick={() => onChange({ ...o, packets: way })} data-testid={`packets-${way}`}>{label}</button>
            ))}
          </div>
          <p class="dim small">{o.packets === 'claude' ? `${ai} picks three packets without seeing yours, when the game starts.` : o.packets === 'random' ? 'Three packets at random, when the game starts.' : `Tick three packets for ${ai} below.`}</p>
        </>
      )}
    </section>
  );
}

const COLOR_WORD: Record<string, string> = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' };

/** The deck summary (PRD, Decks): counted from the card data once three packets are picked. */
function DeckFacts({ packets, who }: { packets: string[]; who: PlayerId }) {
  const d = deckSummary(pool, packets);
  const [one, two, three, four, more] = d.curve;
  const colors = (x: string) => [...x].map((c) => COLOR_WORD[c]).join(' and ');
  return (
    <div class="deck-facts" data-testid={`deck-summary-${who}`}>
      <p><b>{d.creatures} creatures</b>, by cost: {one} one-drop{one === 1 ? '' : 's'}, {two} at 2, {three} at 3, {four} at 4, {more} at 5 or more</p>
      <p>Flyers {d.flyers} · Reach {d.reach} · Removal {d.removal} · Other spells {d.otherSpells} · Lands {d.lands}</p>
      {d.offColor.map((o) => (
        <p key={o.name} class="warn">⚠ {o.name} needs {colors(o.colors)}: {o.sources.length ? `your ${colors(o.colors)} comes only from ${o.sources.join(' and ')}` : `nothing in this deck makes ${colors(o.colors)}`}.</p>
      ))}
      {d.hybrid.length > 0 && <p class="dim">Hybrid, castable with your {colors(d.colors)} mana: {d.hybrid.join(', ')}.</p>}
    </div>
  );
}

/** A person's packets when they were drawn at random, shown before anyone chooses to play or draw first. A bot's stay its own. */
export function RandomPackets({ spec }: { spec: Pick<GameSpec, 'names' | 'packets' | 'seats' | 'random'> }) {
  const people = (spec.random ?? []).filter((p) => !isBot(seatsOf(spec.seats), p));
  return <>{people.map((p) => <p key={p} data-testid={`random-packets-${p}`}><span class={`who ${p}`}>{spec.names[p]}</span>'s packets: {spec.packets[p].map(packetName).join(', ')}</p>)}</>;
}

function Picker({ who, name, picked, colors, otherName, random, onRandom, onName, onToggle, onColor }: {
  who: PlayerId; name: string; picked: string[]; colors: Record<PlayerId, string>; otherName: string;
  /** Absent for a seat that is Claude's: it takes its persona's name. */
  onName?: ((n: string) => void) | undefined;
  /** Whether this person's packets are drawn at random; no `onRandom` for a bot's seat, which has its own choice (SeatChoice). */
  random: boolean; onRandom?: ((random: boolean) => void) | undefined;
  onToggle: (id: string) => void; onColor: (id: string) => void;
}) {
  const theirs = colors[other(who)];
  const deckColors = [...new Set(picked.flatMap((id) => packetColors(pool.packets.find((p) => p.id === id)!)))];
  const groups: [string, Packet[]][] = [
    ['Beginner Box', pool.packets.filter((p) => p.product === 'Beginner Box')],
    ['Jumpstart', pool.packets.filter((p) => p.product === 'Jumpstart')],
  ];
  return (
    <section class={`picker ${who}`}>
      <label class="name-field">
        <span>Player {who === 'p1' ? 1 : 2}</span>
        {onName ? <input value={name} maxLength={16} onInput={(e) => onName((e.target as HTMLInputElement).value)} data-testid={`name-${who}`} />
          : <b data-testid={`name-${who}`}>{name}</b>}
      </label>
      <div class="swatches" role="radiogroup" aria-label="Colour">
        {PALETTE.map((c) => (
          <button key={c.id} role="radio" aria-checked={colors[who] === c.id} aria-label={c.id === theirs ? `${c.name}: ${otherName}'s` : c.name}
            class={`swatch ${colors[who] === c.id ? 'on' : ''}`} style={{ '--c': c.role }} disabled={c.id === theirs}
            onClick={() => onColor(c.id)} data-tip={c.id === theirs ? `${otherName} has ${c.name.toLowerCase()}` : `Play as ${c.name.toLowerCase()}`} data-testid={`color-${who}-${c.id}`}>
            {c.id === theirs ? (otherName.trim()[0] ?? '').toUpperCase() : ''}
          </button>
        ))}
      </div>
      {hardToTell(colors.p1, colors.p2) && <p class="color-note" data-testid="color-note">Red and green look alike to some colour-blind players.</p>}
      {onRandom && (
        <div class="choice-list" role="radiogroup" aria-label="Your packets">
          {([[false, 'You pick'], [true, 'Random']] as const).map(([way, label]) => (
            <button key={label} role="radio" aria-checked={random === way} class={`btn ${random === way ? 'on' : ''}`} onClick={() => onRandom(way)} data-testid={`${way ? 'random' : 'pick'}-${who}`}>{label}</button>
          ))}
        </div>
      )}
      {random ? <p class="dim small">Three packets at random, drawn when you tap Start.</p> : <>
      <p class="deck-line">Deck: {picked.length} of 3 packets · {picked.length * 20} cards <Pips colors={COLOR_ORDER.filter((c) => deckColors.includes(c))} /></p>
      {picked.length === 3 && <DeckFacts packets={picked} who={who} />}
      {/* The packet guide (PRD, "Choosing packets"): a page the app ships and keeps offline, built by scripts/packet-guide.ts. */}
      <p class="guide-link"><a href="./packets.html" target="_blank" rel="noopener" data-testid="packet-guide">Which packets? Read the guide ›</a></p>
      {groups.map(([title, packets]) => (
        <div key={title}>
          <h3>{title}</h3>
          <ul class="packets">
            {packets.map((p) => {
              const ok = packetPlayable(p);
              const on = picked.includes(p.id);
              // Not `disabled`: a packet that can't be picked can still be held to see its cards.
              const off = !ok || (!on && picked.length >= 3);
              return (
                <li key={p.id}>
                  <button class={`packet ${on ? 'on' : ''}`} aria-disabled={off} onClick={() => { if (!off) onToggle(p.id); }} data-card={p.id} data-testid={`packet-${who}-${p.id}`}>
                    <span class="packet-name">{p.name.replace(/^Avatar (BB|JS): /, '')}</span>
                    {ok ? <Pips colors={packetColors(p)} /> : <span class="dim">not yet playable</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      </>}
    </section>
  );
}

export function Setup({ onStart, onBack }: { onStart: (spec: GameSpec) => void; onBack: () => void }) {
  const last = lastSetup();
  // Long-press a packet to see its cards.
  const root = useRef<HTMLElement>(null);
  const [viewing, setViewing] = useState<Packet | null>(null);
  // Long-press a persona to read about it.
  const [about, setAbout] = useState<Persona | null>(null);
  useEffect(() => (root.current ? installLongPress(root.current, (id) => {
    const persona = /^persona:(.*)$/.exec(id)?.[1];
    if (persona) setAbout(personaById(persona, localStorage));
    else setViewing(pool.packets.find((p) => p.id === id) ?? null);
  }) : undefined), [root.current]);
  const [names, setNames] = useState<Record<PlayerId, string>>(last.names ?? { p1: 'Player 1', p2: 'Player 2' });
  const [packets, setPackets] = useState<Record<PlayerId, string[]>>(() => {
    const keep = (ids?: string[]) => (ids ?? []).filter((id) => { const p = pool.packets.find((x) => x.id === id); return p && packetPlayable(p); });
    return { p1: keep(last.packets?.p1), p2: keep(last.packets?.p2) };
  });
  const [colors, setColors] = useState<Record<PlayerId, string>>(() => colorsOf(last.colors));
  const [who, setWho] = useState<PlayerId>('p1');
  const [title, setTitle] = useState('');
  const [flip, setFlip] = useState<{ seed: number; winner: PlayerId; packets: Record<PlayerId, string[]>; pick?: PickNote } | null>(null);
  const [opponent, setOpponent] = useState<Opponent>(() => lastOpponent(last.opponent));
  // Whether each person's packets are random. The packets drawn, or chosen by a bot, go to the flip
  // alone: the ones you picked stay picked and remembered.
  const [random, setRandom] = useState<Record<PlayerId, boolean>>({ p1: !!last.random?.p1, p2: !!last.random?.p2 });
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const toggle = (p: PlayerId, id: string) => setPackets((x) => ({ ...x, [p]: x[p].includes(id) ? x[p].filter((y) => y !== id) : [...x[p], id] }));
  const botChooses = opponent.bot && opponent.packets !== 'you';
  // A seat that is Claude's takes its persona's name ("Bumi"); the name typed for that seat is kept
  // for a game between two people.
  const seatNames: Record<PlayerId, string> = opponent.bot ? { ...names, p2: personaById(opponent.persona, localStorage).name } : names;
  const isRandom = (p: PlayerId) => (p === 'p2' && opponent.bot ? opponent.packets === 'random' : random[p]);
  const randomPlayers = (['p1', 'p2'] as const).filter(isRandom);
  const ready = (['p1', 'p2'] as const).every((p) => isRandom(p) || (p === 'p2' && botChooses) || packets[p].length === 3);

  // Every pick is remembered as it's made, for the next setup. Offline, Player 2 is a person only for
  // now: the bot remembered stays remembered.
  useEffect(() => {
    const seat = opponent.bot || navigator.onLine ? opponent : { ...opponent, bot: !!lastSetup().opponent?.bot };
    rememberSetup({ names, packets, colors, opponent: seat, random });
  }, [names, packets, colors, opponent, random]);

  const flipCoin = () => {
    // ?seed=N fixes the game's randomness, to replay a reported game or for browser tests.
    const fixed = Number(new URLSearchParams(location.search).get('seed'));
    const seed = Number.isInteger(fixed) && fixed > 0 ? fixed : crypto.getRandomValues(new Uint32Array(1))[0]! >>> 1;
    const [n] = nextInt(seedRng(seed), 2);
    const winner: PlayerId = n === 0 ? 'p1' : 'p2';
    const drawn = { ...packets, ...randomDecks(seed, randomPlayers) };
    if (!opponent.bot) { setFlip({ seed, winner, packets: drawn }); return; }
    void againstClaude(seed, winner, drawn);
  };

  /** Before a game against Claude: the key works (D24), and Claude's packets are chosen. */
  const againstClaude = async (seed: number, winner: PlayerId, drawn: Record<PlayerId, string[]>) => {
    setProblem(null);
    const ai = PROVIDER_NAMES[opponent.provider];
    const brain = deviceBrain(localStorage, opponent.provider, thinkingSetting(localStorage, opponent.provider));
    const key = (() => { try { return localStorage.getItem(KEY_ITEMS[opponent.provider]); } catch { return null; } })();
    if (!brain) { setProblem(`${ai} needs your API key: add it in Settings, on the home screen.`); return; }
    const testing = (() => { try { return !!localStorage.getItem(STANDIN_ITEM); } catch { return false; } })();
    let note: PickNote, decks = drawn;
    try {
      if (opponent.packets === 'claude') {
        setBusy(`${ai} is choosing its packets…`);
        const { packets: picked, ...pick } = await pickPackets(personaById(opponent.persona, localStorage), brain, seed, pastGamesAgainstClaude());
        decks = { ...drawn, p2: picked };
        note = { by: 'claude', ...pick };
      } else {
        if (!testing && key) { setBusy('Checking the key…'); const bad = await checkKey(key, opponent.provider); if (bad) { setProblem(bad); setBusy(null); return; } }
        note = { by: opponent.packets === 'random' ? 'random' : 'person' };
      }
    } catch (e) {
      setProblem(failureText(e, opponent.provider)); setBusy(null); return;
    }
    setBusy(null);
    setFlip({ seed, winner, packets: decks, pick: note });
  };

  if (flip) {
    const seats = opponent.bot ? { seats: { p2: botSeat(opponent) }, ...(flip.pick ? { pick: flip.pick } : {}) } : {};
    const start = (first: PlayerId) => onStart({ id: newGameId(), names: seatNames, packets: flip.packets, colors, first, seed: flip.seed, random: randomPlayers, ...seats, ...(title.trim() ? { title: title.trim() } : {}) });
    const drawn = <RandomPackets spec={{ names: seatNames, packets: flip.packets, random: randomPlayers, ...seats }} />;
    if (opponent.bot && flip.winner === 'p2') {
      // Claude won the flip: it plays or draws as it said when it picked (playing first otherwise).
      const first: PlayerId = flip.pick?.by === 'claude' && !flip.pick.play ? 'p1' : 'p2';
      return (
        <main class="setup flip" style={colorVars(colors)}>
          <h2><span class="who p2">{seatNames.p2}</span> wins the coin flip</h2>
          {drawn}
          <p class="dim">{seatNames.p2} chooses to {first === 'p2' ? 'play first' : 'draw first'}.</p>
          {flip.pick?.by === 'claude' && flip.pick.say && <p class="say-line" data-testid="claude-say">"{flip.pick.say}"</p>}
          <div class="choices"><button class="btn primary" onClick={() => start(first)} data-testid="start-game">Start</button></div>
        </main>
      );
    }
    return (
      <main class="setup flip" style={colorVars(colors)}>
        <h2><span class={`who ${flip.winner}`}>{seatNames[flip.winner]}</span> wins the coin flip</h2>
        {drawn}
        <p class="dim">{seatNames[flip.winner]} chooses:</p>
        <div class="choices">
          <button class="btn primary" onClick={() => start(flip.winner)} data-testid="play-first">Play first</button>
          <button class="btn" onClick={() => start(other(flip.winner))} data-testid="draw-first">Draw first</button>
        </div>
        <p class="dim small">Whoever plays first skips the draw on turn 1.</p>
      </main>
    );
  }

  return (
    <main class="setup" style={colorVars(colors)} ref={root}>
      <header class="setup-head">
        <button class="btn" onClick={onBack}>Back</button>
        <div class="tabs">
          {(['p1', 'p2'] as const).map((p) => (
            <button key={p} class={`tab ${who === p ? 'on' : ''} ${p}`} onClick={() => setWho(p)} data-testid={`tab-${p}`}>
              <span class="who">{seatNames[p] || (p === 'p1' ? 'Player 1' : 'Player 2')}</span> · {isRandom(p) ? 'random' : `${packets[p].length}/3`}
            </button>
          ))}
        </div>
      </header>
      {who === 'p2' && <SeatChoice o={opponent} onChange={setOpponent} />}
      {(who === 'p1' || !botChooses) && <Picker who={who} name={seatNames[who]} picked={packets[who]} colors={colors} otherName={seatNames[other(who)] || (who === 'p1' ? 'Player 2' : 'Player 1')}
        random={isRandom(who)}
        {...(who === 'p2' && opponent.bot ? {} : { onName: (n: string) => setNames((x) => ({ ...x, [who]: n })), onRandom: (r: boolean) => setRandom((x) => ({ ...x, [who]: r })) })} onToggle={(id) => toggle(who, id)} onColor={(id) => setColors((x) => ({ ...x, [who]: id }))} />}
      {viewing && <PacketView packet={viewing} onClose={() => setViewing(null)} />}
      {about && (
        <div class="sheet" data-testid="persona-about" onClick={() => setAbout(null)}>
          <div class="persona-about">
            <h2>{about.name}</h2>
            <p>{about.about ?? about.play}</p>
            <p class="dim small">Tap to close.</p>
          </div>
        </div>
      )}
      <footer class="setup-foot">
        <label class="game-name">Game name <span class="dim small">(optional)</span>
          <input value={title} maxLength={60} placeholder={titleOf({ names: seatNames })} onInput={(e) => setTitle((e.target as HTMLInputElement).value)} data-testid="game-title" />
        </label>
        {busy && <p class="dim" data-testid="setup-busy"><span class="spinner" aria-hidden="true" /> {busy}</p>}
        {problem && <p class="warn" data-testid="setup-problem">{problem}</p>}
        <button class="btn primary" disabled={!ready || !!busy} onClick={flipCoin} data-testid="start">Start: flip a coin</button>
      </footer>
    </main>
  );
}
