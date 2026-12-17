/**
 * The game screen: the board for whoever holds the device, the prompt panel for the question the
 * engine or a cast in progress is asking, and the footer (PRD, "Playing"). Every gesture is an
 * intent; only an answer the engine accepts changes the game.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { attackCandidates, blockCandidates, characteristics, legalActions, paymentPreview, proposedSplit, triggerTargetOptions, whyCantAttack, whyCantBlock, whyNot } from '../engine/engine';
import type { Choice, ObjectId, PlayerId, Target } from '../engine/types';
import { other } from '../engine/types';
import { canRedo, canUndo, current } from '../host/controller';
import { acting, advisorFor, alone, askedHere, choose, chooseFor, facing, handingOff, handOffTo, look, newInHand, redoLast, replayHands, resignGame, showsPrivate, undoCrosses, undoLast, visibleHand, visibleLog, type Session } from '../host/session';
import { botPersona, isBot, providerOf, seatsOf } from '../host/seats';
import { driver, type Driver } from '../host/ai/driver';
import { askAdvisor, newAdvisorSave, threadOn } from '../host/ai/advisor';
import { canRewind, rewind } from '../host/ai/seat';
import { deviceBrain, perGameLimit } from '../host/ai/device';
import { failureText, PROVIDER_NAMES } from '../host/ai/failures';
import { BrainError } from '../host/ai/brain';
import { Board, type Marks } from './Board';
import { CardView, type CardAction, type Picked } from './CardView';
import { colorVars } from './colors';
import { nextNeed, toChoice, type Intent, type Need } from '../host/steps';
import { withDrop } from './flow';
import { Footer } from './Footer';
import { HelpSheet } from './Help';
import { LogPanel, turnPlayer } from './LogPanel';
import { installLongPress } from './longpress';
import { beats, cardImage, castableBy, nameOf, playerName, siblings, type Beat } from './model';
import { BEAT_MS, BeatBanner, type Controls } from './Playback';
import { asking, DecisionPrompt, IntentPrompt, listedCards, type Answering } from './Prompts';
import { PileList, Sheet } from './Sheets';
import { ReplayBar, stops } from './Replay';
import { ChatBox } from './Chat';
import { useLandscape } from './layout';
import { downloadRecord, loadClaude, saveClaude, sideSpent, type GameSpec } from './saved';
import { AdviceBox } from './Advice';

const EMPTY: Marks = { selectable: new Set(), selected: new Set(), glow: new Set(), paying: new Set(), blocks: new Map(), fresh: new Set(), pulse: new Map() };

/** How long the new-turn banner shows. */
const TURN_FLASH_MS = 1800;
/** How long the game-over banner shows. */
const END_FLASH_MS = 3000;

export function GameScreen({ spec, session, colors, onChange, onExit, onRematch }: {
  spec: GameSpec; session: Session; colors: Record<PlayerId, string>; onChange: (x: Session) => void; onExit: () => void; onRematch: (chooser: PlayerId) => void;
}) {
  const s = current(session.game);
  const d = s.decision;
  // A decision for Claude's seat is Claude's to answer (principle 1): the person isn't asked.
  const seats = seatsOf(session.seats);
  // Who plays the AI seat (Claude unless the game says otherwise): its brain, its advisor and its error messages.
  const provider = providerOf(seats.p1) ?? providerOf(seats.p2) ?? 'claude';
  // The level the game started with (a seat saved before levels: the model's default); also its advisor's.
  const thinking = [seats.p1, seats.p2].flatMap((x) => (x.kind === 'human' ? [] : [x]))[0]?.thinking;
  const who = PROVIDER_NAMES[provider];
  const claude = alone(session) && d && isBot(seats, d.player) ? d.player : null;
  const againstClaude = (['p1', 'p2'] as const).some((p) => isBot(seats, p));
  // The person who acts at the device now: the holder when asked, or the person the device goes to.
  const here = askedHere(session);
  const actor = here ? acting(session) : handOffTo(session);
  const off = handingOff(session);
  const me = facing(session);
  const shown = visibleHand(session) === me;
  // The board faces whoever must act: during a hand-off it turns to them at once (blinded, no hand
  // showing), so the bottom half, the footer and the acting player are always the same colour.
  // During a playback (a shared moment) it faces the player whose turn it is (session.ts), and after
  // it, whoever acts next.
  const liveBottom = me;

  const [intent, setIntent] = useState<Intent | null>(null);
  const [picking, setPicking] = useState<Target[]>([]);
  // A trigger's target slots already chosen; `picking` holds the slot being chosen.
  const [slots, setSlots] = useState<Target[][]>([]);
  const [viewing, setViewing] = useState<ObjectId | null>(null);
  /** When the full view shows a card as it was in an earlier state (a step being played back): that state's index. */
  const [viewAt, setViewAt] = useState<number | null>(null);
  // While a step is played back, the board shows that step's state: a card opened then is shown as it was.
  const playedAt = useRef<number | null>(null);
  const view = (id: ObjectId, at: number | null = null) => { setToast(null); setViewAt(at ?? playedAt.current); setViewing(id); };
  const [pile, setPile] = useState<{ p: PlayerId; pile: 'graveyard' | 'exile' | 'hand' } | null>(null);
  const [menu, setMenu] = useState<'menu' | 'undo' | 'resign' | 'help' | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [folded, setFolded] = useState(false);
  // Answers being built for the engine's decision; reset whenever the decision changes.
  const [atk, setAtk] = useState<Set<ObjectId>>(new Set());
  const [blocks, setBlocks] = useState<Map<ObjectId, ObjectId>>(new Map());
  const [armed, setArmed] = useState<ObjectId | null>(null);
  const [chosen, setChosen] = useState<ObjectId[]>([]);
  const [order, setOrder] = useState<number[]>([]);
  const [split, setSplit] = useState<Record<string, number>>({});
  const [modes, setModes] = useState<number[]>([]);
  const [x, setX] = useState(0);
  const [logOpen, setLogOpen] = useState(false);
  // Landscape: the log is docked in the side column, with the prompt and the footer under it.
  const landscape = useLandscape();
  /** Where the log's "since you last acted" lines start, for the player who just looked. */
  const [since, setSince] = useState<number | null>(null);

  // ----- playback (PRD, "Playing"): after a tap, each spell or ability that resolved and each round
  // of combat damage is shown in turn, about a second each, with what it changed pulsing. A tap skips.
  // A long press on any card opens its full view (longpress.ts).
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => (root.current ? installLongPress(root.current, view) : undefined), []);

  const states = session.game.states;
  const seen = useRef(states.length);
  // Playback starts paused on its first step: › steps, » runs the rest, ✕ or the player's next move ends it.
  const [play, setPlay] = useState<{ beats: Beat[]; k: number; auto: boolean } | null>(null);
  // A layout effect, so the playback starts before the board is drawn: no frame shows the hand-off first.
  useLayoutEffect(() => {
    const before = seen.current;
    seen.current = states.length;
    if (states.length <= before) { setPlay(null); return; } // undo, or nothing new
    const bs = beats(states, before - 1, states.length - 1);
    setPlay(bs.length ? { beats: bs, k: 0, auto: false } : null);
  }, [states.length]);
  useEffect(() => {
    if (!play?.auto) return undefined;
    const t = setTimeout(() => setPlay((p) => (p && p.k + 1 < p.beats.length ? { ...p, k: p.k + 1 } : null)), BEAT_MS);
    return () => clearTimeout(t);
  }, [play]);
  // A new turn announces itself: "Turn 6 · Claire" sweeps across the board in her colour.
  const lastTurn = useRef(s.turn);
  const [turnFlash, setTurnFlash] = useState<number | null>(null);
  useEffect(() => {
    const before = lastTurn.current;
    lastTurn.current = s.turn;
    if (s.turn > before && s.turn > 0) {
      setTurnFlash(s.turn);
      const t = setTimeout(() => setTurnFlash(null), TURN_FLASH_MS);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [s.turn]);

  const beat = play?.beats[play.k];

  // ----- watching a finished game again (PRD, "Watching a finished game again"): the board steps
  // through the game's stops, facing one way throughout; both hands show (principle 2, replayHands).
  const [replay, setReplay] = useState<{ k: number; bottom: PlayerId } | null>(null);
  const stopList = useMemo(() => (replay ? stops(states) : []), [replay !== null, states.length]);
  const stop = replay ? stopList[Math.min(replay.k, stopList.length - 1)] : undefined;
  playedAt.current = stop ? stop.at : beat ? beat.at : null;

  // The game ending announces itself the same way ("Game over · Claire wins"), once both have
  // watched the final playback. Only when it ends here, not when a finished game is reopened.
  const ended = !!s.result;
  const wasEnded = useRef(ended);
  const [endFlash, setEndFlash] = useState(false);
  useEffect(() => {
    if (ended && !wasEnded.current) setEndFlash(true);
    if (!ended) setEndFlash(false); // undone
    wasEnded.current = ended;
  }, [ended]);
  const showEnd = endFlash && !beat;
  useEffect(() => {
    if (!showEnd) return undefined;
    const t = setTimeout(() => setEndFlash(false), END_FLASH_MS);
    return () => clearTimeout(t);
  }, [showEnd]);
  // New steps not yet picked up by the playback effect: hold the board's side until it starts.
  const pending = states.length > seen.current;
  const shownBottom = useRef(liveBottom);
  const bottom = beat ? facing(session, states[beat.at]!) : pending ? shownBottom.current : liveBottom;
  shownBottom.current = bottom;
  const controls: Controls = {
    next: () => setPlay((p) => (p && p.k + 1 < p.beats.length ? { ...p, k: p.k + 1 } : p)),
    auto: () => setPlay((p) => (p && p.k + 1 < p.beats.length ? { ...p, k: p.k + 1, auto: true } : p)),
    end: () => setPlay(null),
    // A tap on the board shows the next step, and only ends the playback after the last one, so no effect is missed.
    tap: () => setPlay((p) => (p && p.k + 1 < p.beats.length ? { ...p, k: p.k + 1 } : null)),
    running: !!play?.auto, last: !!play && play.k + 1 >= play.beats.length,
  };

  // ----- Claude's turn: its seat is asked once per decision, through the driver (host/ai/driver.ts),
  // after any playback; its move is applied only if the game is still where it was asked.
  const latest = useRef({ session, onChange });
  latest.current = { session, onChange };
  const claudeDriver = useRef<Driver | null>(null);
  // Claude's side of the game, saved with it (D19): its seats, and the dollars allowed past the limit (D25).
  const claudeSide = useRef(loadClaude(spec.id) ?? { seats: {}, allowed: 0 });
  const askedAt = useRef(-1);
  // A failure stops Claude's turn with a plain message until the person taps Retry: never a silent default.
  // Past the game's dollar limit, Claude's turn pauses the same way, and the button allows more (D25).
  const [failure, setFailure] = useState<{ text: string; allow?: number } | null>(null);
  const limit = perGameLimit(localStorage);
  // A call cut off while the app was in the background (the phone may drop its connection) is asked
  // again, once, when the person comes back, instead of stopping on a failure they didn't cause.
  const awayDuring = useRef(false);
  const retriedAt = useRef(-1);
  const [, askAgain] = useState(0);
  useEffect(() => {
    const away = () => { if (document.hidden) awayDuring.current = true; };
    document.addEventListener('visibilitychange', away);
    return () => document.removeEventListener('visibilitychange', away);
  }, []);
  useEffect(() => {
    if (!claude || beat || pending || failure) return;
    const at = session.game.states.length;
    if (askedAt.current === at) return;
    const side = claudeSide.current;
    const cost = sideSpent(side);
    if (cost >= limit + side.allowed) {
      setFailure({ text: `${who} has cost $${cost.toFixed(2)} in this game, past its $${(limit + side.allowed).toFixed(2)} limit.`, allow: limit });
      return;
    }
    askedAt.current = at;
    awayDuring.current = document.hidden;
    const drv = claudeAgent();
    if (!drv) { setFailure({ text: `${who} needs your API key: add it in Settings, on the home screen.` }); return; }
    drv.answer(session, claude).then((m) => {
      const now = latest.current.session;
      if (now.game.states.length !== at) {
        // The game moved on meanwhile (an undo): this answer is for a position that's gone, and Claude is told so (D18).
        const person = alone(now);
        drv.discard(claude, current(now.game), person ? playerName(current(now.game), person) : 'the other player');
        saveClaude(spec.id, side);
        return;
      }
      saveClaude(spec.id, side);
      heard();
      const next = chooseFor(now, claude, m);
      if ('refused' in next) setFailure({ text: `${who}'s move was refused: ${next.refused}` }); else latest.current.onChange(next);
    }).catch((e: unknown) => {
      saveClaude(spec.id, side);
      const cutOff = e instanceof BrainError && e.kind === 'network' && awayDuring.current && retriedAt.current !== at;
      if (!cutOff) { setFailure({ text: failureText(e, provider) }); return; }
      retriedAt.current = at;
      const again = () => { askedAt.current = -1; setFailure(null); askAgain((n) => n + 1); };
      if (!document.hidden) { again(); return; }
      setFailure({ text: `${who} lost the connection while the app was in the background: asking again when you're back.` });
      const back = () => { if (document.hidden) return; document.removeEventListener('visibilitychange', back); again(); };
      document.addEventListener('visibilitychange', back);
    });
  });
  /** Claude's driver, made on first use; null without a key. */
  function claudeAgent(): Driver | null {
    if (claudeDriver.current) return claudeDriver.current;
    const brain = deviceBrain(localStorage, provider, thinking);
    if (!brain) return null;
    return (claudeDriver.current = driver({ brain, seats: claudeSide.current.seats, decks: { packets: spec.packets, pick: spec.pick }, personaOf: (p) => botPersona(seats[p], localStorage) }));
  }

  // ----- the chat with Claude (M6): a bubble over its battlefield for each line it says, until tapped
  // (or the chat is opened, or a newer line replaces it); a dot on its name for a line said while something covered the board;
  // the whole chat in the log and in the chat sheet (a tap on its name), or under the docked log.
  const claudeSeat = (['p1', 'p2'] as const).find((p) => isBot(seats, p)) ?? null;
  const [chatOpen, setChatOpen] = useState(false);
  const [bubble, setBubble] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);
  const [unread, setUnread] = useState(false);
  const [chatNote, setChatNote] = useState<string | null>(null);
  const [, setChatTick] = useState(0);
  const chatLines = claudeSeat ? claudeSide.current.seats[claudeSeat]?.chat ?? [] : [];
  // Claude's reminders: private to Claude, so in the log only once the game has ended (showsPrivate).
  // ----- the advisor (PRD, "The advisor"): on request, about the person's decision in front of them,
  // in a box above the choices that goes once the decision is answered; each answer a private line.
  const adviser = !replay && !beat ? advisorFor(session, s) : null;
  const [adviceBusy, setAdviceBusy] = useState(false);
  const [adviceFolded, setAdviceFolded] = useState(false);
  const [adviceNote, setAdviceNote] = useState<string | null>(null);
  const [adviceAt, setAdviceAt] = useState<number | null>(null); // the state (seq) a note or a pending ask is about
  const advisorSide = claudeSide.current.advisor;
  const adviceOn = !!adviser && (threadOn(advisorSide, s) || adviceAt === s.seq);
  function askAdvice(question = '') {
    if (!adviser || adviceBusy) return;
    const side = claudeSide.current;
    setAdviceAt(s.seq);
    setAdviceFolded(false);
    if (sideSpent(side) >= limit + side.allowed) { setAdviceNote(`This game's $${(limit + side.allowed).toFixed(2)} limit is reached.`); return; }
    const brain = deviceBrain(localStorage, provider, thinking);
    if (!brain) { setAdviceNote('The advisor needs your API key: add it in Settings, on the home screen.'); return; }
    setAdviceNote(null);
    setAdviceBusy(true);
    const advisor = (side.advisor ??= newAdvisorSave(s, adviser, brain));
    askAdvisor(advisor, s, brain, question)
      .then((text) => { if (!text) setAdviceNote('The advisor said nothing: ask again.'); })
      .catch((e: unknown) => setAdviceNote(failureText(e, provider)))
      .finally(() => { saveClaude(spec.id, side); setAdviceBusy(false); setChatTick((n) => n + 1); });
  }
  const adviceText = threadOn(advisorSide, s) ? advisorSide!.lines.at(-1)?.text ?? '' : '';
  const adviceBox = adviceOn ? (
    <AdviceBox text={adviceText} busy={adviceBusy} note={adviceNote} folded={adviceFolded} onToggle={() => setAdviceFolded((f) => !f)} onAsk={askAdvice} />
  ) : null;
  // Advice is the person's private line: it shows as their private lines do.
  const advice = advisorSide && showsPrivate(session, s, advisorSide.seat.me) ? advisorSide.lines : [];
  const reminders = claudeSeat && showsPrivate(session, s, claudeSeat)
    ? (claudeSide.current.seats[claudeSeat]?.records ?? []).flatMap((r) => (r.reminder === undefined || r.undone ? [] : [{ at: r.reminder?.at ?? r.at ?? 0, turn: r.turn, text: r.reminder?.text ?? '' }]))
    : [];
  const bubbled = useRef(chatLines.length);
  // The chat sheet opens at its newest line, and stays there as lines come in.
  const chatList = useRef<HTMLOListElement>(null);
  useEffect(() => { chatList.current?.lastElementChild?.scrollIntoView({ block: 'end' }); }, [chatOpen, chatLines.length, composing]);
  const covered = useRef(false);
  covered.current = !!(menu || viewing || pile || logOpen);
  /** Shows what Claude said since the last look: its newest line in the bubble. */
  function heard() {
    setChatTick((n) => n + 1);
    const lines = claudeSeat ? claudeSide.current.seats[claudeSeat]?.chat ?? [] : [];
    const fresh = lines.slice(bubbled.current).filter((l) => l.from === claudeSeat);
    bubbled.current = lines.length;
    if (!fresh.length || chatOpenRef.current) return; // in the open chat sheet, the line is read there
    setBubble(fresh.at(-1)!.text);
    if (covered.current) setUnread(true);
  }
  const chatOpenRef = useRef(false);
  chatOpenRef.current = chatOpen;
  const openChat = () => { setChatOpen(true); setUnread(false); setBubble(null); };
  const talker = claudeSeat ? other(claudeSeat) : null;
  function sendChat(text: string) {
    if (!claudeSeat || !talker) return;
    const line = text.trim();
    if (!line) return;
    const side = claudeSide.current;
    if (sideSpent(side) >= limit + side.allowed) { setChatNote(`${who} has reached this game's $${(limit + side.allowed).toFixed(2)} limit: allow more from ${who}'s turn first.`); return; }
    const drv = claudeAgent();
    if (!drv) { setChatNote(`${who} needs your API key: add it in Settings, on the home screen.`); return; }
    setChatNote(null);
    setComposing(true);
    const reply = drv.chat(claudeSeat, talker, line, () => current(latest.current.session.game));
    bubbled.current = (side.seats[claudeSeat]?.chat ?? []).length; // the person's own line needs no bubble
    setChatTick((n) => n + 1);
    reply.then(() => { saveClaude(spec.id, side); heard(); })
      .catch((e: unknown) => { saveClaude(spec.id, side); setChatNote(failureText(e, provider)); setChatTick((n) => n + 1); })
      .finally(() => setComposing(false));
  }
  const chatBox = claudeSeat ? <ChatBox onSend={sendChat} note={chatNote} busy={composing} name={playerName(s, claudeSeat)} /> : null;
  const speech = claudeSeat ? { p: claudeSeat, text: bubble, composing, unread, onChat: openChat, onDismiss: () => setBubble(null) } : undefined;

  const retryClaude = () => {
    if (failure?.allow) { claudeSide.current.allowed += failure.allow; saveClaude(spec.id, claudeSide.current); }
    askedAt.current = -1; setFailure(null);
  };

  useEffect(() => {
    setAtk(new Set()); setBlocks(new Map()); setArmed(null); setChosen([]); setPicking([]); setSlots([]);
    setOrder(d?.kind === 'triggerOrder' ? d.triggers : []);
    setSplit(d?.kind === 'damage' ? proposedSplit(s, s.objects[d.attacker]!) : {});
    if (d?.kind === 'arrange') setChosen([]);
  }, [s.seq]);
  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(null), 3500); return () => clearTimeout(t); } return undefined; }, [toast]);

  const send = (c: Choice, opts: Parameters<typeof choose>[2] = {}) => {
    setPlay(null); // the player's move ends any playback
    const next = choose(session, c, opts);
    if ('refused' in next) { setToast(next.refused); return false; }
    setIntent(null); setPicking([]); setViewing(null);
    onChange(next);
    return true;
  };

  // ----- the cast or activation in progress
  const need: Need | null = intent && actor ? nextNeed(s, actor, intent) : null;
  const preview = intent && actor && need?.kind === 'confirm' ? paymentPreview(s, actor, toChoice(intent)) : null;
  // No confirm step when the payment only taps lands (and floating mana): Undo takes back a miscast.
  // It stays when the payment taps a creature or an artifact (waterbend), or a land the spell targets
  // (it does only when nothing else pays), or converts mana: easy to miss and costly to notice late.
  const aimed = new Set<string>(intent?.targets.flat() ?? []);
  const plainPayment = !!preview && !preview.converted && preview.tapped.every((id) => {
    const c = characteristics(s, s.objects[id]!);
    return c.types.includes('Land') && !c.types.includes('Creature') && !aimed.has(id);
  });
  // A free cast (an effect's "without paying its mana cost") has no payment to confirm either.
  const straightOn = (plainPayment && !intent?.choosing) || (!!intent?.free && need?.kind === 'confirm');
  useEffect(() => { if (intent && straightOn) send(toChoice(intent)); }, [intent, straightOn]);
  const startIntent = (i: Intent, drop: Target | null = null) => {
    if (!actor) return;
    setViewing(null); setModes([]); setX(0); setPicking([]);
    setIntent(withDrop(s, actor, i, drop));
  };
  const pickCost = (id: ObjectId): Picked => {
    if (!intent || (need?.kind !== 'sacrifice' && need?.kind !== 'discard' && need?.kind !== 'tap')) return 'chosen';
    const next = picking.includes(id) ? picking.filter((y) => y !== id) : [...picking, id];
    // Enough chosen: the count, or (crew) the total power; one creature to tap goes at once.
    const enough = need.kind === 'tap'
      ? need.power === undefined || next.reduce((n, y) => n + characteristics(s, s.objects[y]!).power, 0) >= need.power
      : next.length >= need.count;
    if (!enough) { setPicking(next); return 'chosen'; }
    setIntent({ ...intent, [need.kind === 'sacrifice' ? 'sacrificing' : need.kind === 'discard' ? 'discarding' : 'tapping']: next });
    setPicking([]);
    return 'answered';
  };
  const pickTarget = (t: Target): Picked => {
    if (!intent || need?.kind !== 'target') return 'chosen';
    const next = picking.includes(t) ? picking.filter((y) => y !== t) : [...picking, t];
    if (next.length >= need.count && !need.upTo) { setIntent({ ...intent, targets: [...intent.targets, next] }); setPicking([]); return 'answered'; }
    setPicking(next);
    return 'chosen';
  };

  // ----- legal moves glow for the player holding the device
  const priorityHere = here && d?.kind === 'priority' && !intent;
  const glow = useMemo(() => {
    const g = new Set<ObjectId>();
    if (!priorityHere) return g;
    for (const c of legalActions(s)) if (c.kind === 'cast' || c.kind === 'play' || c.kind === 'activate') g.add(c.object);
    return g;
  }, [s.seq, priorityHere]);

  // ----- what the board marks
  let marks: Marks = { ...EMPTY, glow, fresh: shown ? newInHand(session, me) : new Set() };
  if (here && need?.kind === 'target') marks = { ...marks, selectable: new Set(need.legal), selected: new Set(picking) };
  else if (here && (need?.kind === 'tap' || need?.kind === 'sacrifice' || need?.kind === 'discard')) marks = { ...marks, selectable: new Set(need.options), selected: new Set(picking) };
  else if (here && preview) marks = { ...marks, paying: new Set(preview.tapped) };
  else if (here && !intent && d) {
    switch (d.kind) {
      case 'attackers': marks = { ...marks, selectable: new Set(attackCandidates(s)), selected: new Set(atk) }; break;
      case 'blockers': {
        const cands = blockCandidates(s);
        const sel = armed ? new Set<Target>([armed, ...(cands.find((c) => c.blocker === armed)?.attackers ?? [])]) : new Set<Target>([...cands.map((c) => c.blocker)]);
        marks = { ...marks, selectable: sel, selected: new Set([...blocks.keys(), ...(armed ? [armed] : [])]), blocks };
        break;
      }
      case 'triggerTargets': {
        const spec = triggerTargetOptions(s)[slots.length];
        marks = { ...marks, selectable: new Set(spec?.legal ?? []), selected: new Set(picking) };
        break;
      }
      case 'bottom': case 'discard': marks = { ...marks, selectable: new Set(s.zones[`${d.player}.hand`]), selected: new Set(chosen) }; break;
      case 'pick': marks = { ...marks, selectable: new Set(d.options), selected: new Set(chosen) }; break;
      case 'castFree': marks = { ...marks, selectable: new Set(d.options) }; break;
      case 'legend': marks = { ...marks, selectable: new Set(d.objects), selected: new Set(chosen) }; break;
      default: break;
    }
  }

  // Playback shows only what changed, and nothing can be picked until it ends.
  const live = marks;
  if (beat) marks = { ...EMPTY, pulse: beat.pulses };

  /** Why a tapped card can't be chosen in the question being answered (it never opens the full view then). */
  const whyNotChosen = (id: ObjectId): string => {
    const o = s.objects[id];
    if (o && d?.kind === 'attackers') return `${nameOf(s, id)}: ${whyCantAttack(s, o) ?? "it can't attack now"}`;
    if (o && d?.kind === 'blockers') {
      if (o.attacking !== undefined) return armed ? `${nameOf(s, armed)} can't block ${nameOf(s, id)}` : `Tap one of your creatures first, then the attacker it blocks`;
      if (armed) return `Tap ${nameOf(s, armed)} again to choose another blocker`;
      return `${nameOf(s, id)}: ${whyCantBlock(s, o)}`;
    }
    return `${o ? nameOf(s, id) : 'That'} can't be chosen now. Hold a card to see it.`;
  };

  const toggleChosen = (id: ObjectId, max: number) => setChosen((c) => (c.includes(id) ? c.filter((y) => y !== id) : c.length < max ? [...c, id] : max === 1 ? [id] : c));

  /**
   * A tap that picks, on the board or with the full view's choose button: 'chosen' when it only marks
   * the pick (a Done or the next pick follows), 'answered' when it moved the question on.
   */
  /** Ends a trigger's target slot with these targets: the next slot, or the answer once every slot has its targets. */
  const finishSlot = (targets: Target[]): Picked => {
    const done = [...slots, targets];
    setPicking([]);
    if (done.length < triggerTargetOptions(s).length) { setSlots(done); return 'chosen'; }
    send({ kind: 'targets', targets: done });
    return 'answered';
  };
  const onPick = (t: Target): Picked => {
    if (!here) return 'chosen';
    if (intent && need?.kind === 'target') return pickTarget(t);
    if (intent && (need?.kind === 'tap' || need?.kind === 'sacrifice' || need?.kind === 'discard')) return pickCost(t);
    if (!d) return 'chosen';
    switch (d.kind) {
      case 'attackers': setAtk((a) => { const n = new Set(a); if (n.has(t)) n.delete(t); else n.add(t); return n; }); return 'chosen';
      case 'blockers': {
        if (armed === t) setArmed(null);
        else if (armed) { setBlocks((b) => new Map(b).set(armed, t)); setArmed(null); }
        else if (blocks.has(t)) setBlocks((b) => { const n = new Map(b); n.delete(t); return n; });
        else setArmed(t);
        return 'chosen';
      }
      case 'triggerTargets': {
        // A slot takes its count of targets ("each of up to two target creatures"); '' ends an "up to" slot with what's picked.
        const spec = triggerTargetOptions(s)[slots.length];
        const next = t === '' ? picking : picking.includes(t) ? picking.filter((y) => y !== t) : [...picking, t];
        const count = typeof spec?.count === 'number' ? spec.count : 1;
        if (t !== '' && next.length < count && next.length < (spec?.legal.length ?? 0)) { setPicking(next); return 'chosen'; }
        return finishSlot(next);
      }
      case 'bottom': case 'discard': toggleChosen(t, d.count); return 'chosen';
      case 'pick': toggleChosen(t, d.max); return 'chosen';
      case 'castFree': startIntent({ kind: 'cast', object: t, targets: [], free: true }); return 'answered';
      case 'legend': setChosen([t]); return 'chosen';
      default: return 'chosen';
    }
  };

  /** The full view's choose button: the board tap's own pick, worded for the question (PRD, "Long-press a card"). */
  const chooseLabel = (id: ObjectId): string => {
    if (intent && need) return need.kind === 'tap' ? 'Tap' : need.kind === 'sacrifice' ? 'Sacrifice' : need.kind === 'discard' ? 'Discard' : 'Target';
    switch (d?.kind) {
      case 'attackers': return 'Attack';
      case 'blockers': return armed && armed !== id ? 'Block this' : 'Block with this';
      case 'bottom': return 'Put on the bottom';
      case 'discard': return 'Discard';
      case 'castFree': return 'Cast';
      case 'legend': return 'Keep';
      case 'triggerTargets': return 'Target';
      default: return 'Choose';
    }
  };

  const handlers = {
    onCard: (id: ObjectId) => {
      if (beat) { controls.tap(); return; } // a tap during playback shows the next step; after the last, the next tap acts
      if (live.selectable.has(id)) onPick(id);
      else if (live.selectable.size) setToast(whyNotChosen(id)); // choosing: a tap picks, or says why it can't
      // Only a long press opens the full view (longpress.ts); a tap on a card in the hand says how to play it.
      else if (s.objects[id]?.zone.endsWith('.hand')) setToast('Drag a card up to play it, or hold it to see it.');
    },
    onPlayer: (p: PlayerId) => onPick(p),
    onPile: (p: PlayerId, which: 'graveyard' | 'exile') => setPile({ p, pile: which }),
    onHandChip: () => (beat ? controls.tap() : off && actor === me ? takeLook() : setFolded((f) => !f)),
    onDrop: (id: ObjectId, at: Target | null, choosing = false) => {
      if (!priorityHere || !actor) return;
      const o = s.objects[id]!;
      if (characteristics(s, o).types.includes('Land')) { send({ kind: 'play', object: id }); return; }
      const acts = legalActions(s);
      if (!acts.some((c) => c.kind === 'cast' && c.object === id)) { setToast(`${nameOf(s, id)}: ${whyNot(s, actor, { kind: 'cast', object: id }) ?? "it can't be cast now"}`); return; }
      startIntent({ kind: 'cast', object: id, targets: [], ...(choosing ? { choosing } : {}) }, at);
    },
    // While a card is dragged, the lands that would pay for it light up (PRD, "Choosing lands").
    payingFor: (id: ObjectId) => {
      if (!priorityHere || !actor || s.objects[id]?.zone !== `${actor}.hand`) return [];
      const pay = paymentPreview(s, actor, { kind: 'cast', object: id, targets: [] });
      return pay ? pay.tapped : [];
    },
  };

  // In a replay the board only shows: a held card opens as it was, the piles and the other hand open.
  const replayHandlers = {
    onCard: () => undefined, onPlayer: () => undefined, onHandChip: () => undefined, onDrop: () => undefined, payingFor: () => [],
    onPile: (p: PlayerId, which: 'graveyard' | 'exile') => setPile({ p, pile: which }),
    onTheirHand: (p: PlayerId) => { if (replayHands(session).includes(p)) setPile({ p, pile: 'hand' }); },
  };
  const startReplay = () => { setPlay(null); setViewing(null); setPile(null); setReplay({ k: 0, bottom }); };

  const onAction = (id: ObjectId, a: CardAction) => {
    if (a.kind === 'play') { send({ kind: 'play', object: id }); return; }
    if (a.kind === 'cast') startIntent({ kind: 'cast', object: id, targets: [] });
    else if (a.kind === 'castChoosing') startIntent({ kind: 'cast', object: id, targets: [], choosing: true });
    else startIntent({ kind: 'activate', object: id, ability: a.ability, targets: [] });
  };

  // ----- Look: the acting player takes the device; the log marks what happened since they last acted
  function takeLook() {
    if (!actor) return;
    setPlay(null);
    const g = session.game;
    let i = g.record.choices.length - 1;
    while (i >= 0 && (g.record.choices[i]!.auto || g.record.choices[i]!.player !== actor)) i--;
    setSince(i >= 0 ? g.states[i + 1]!.events.length : null);
    onChange(look(session));
  }

  // ----- undo, with confirmation when it takes back the other player's decision
  const manuals = session.game.record.choices.filter((c) => !c.auto);
  const lastManual = manuals.at(-1);
  // Against Claude, Undo takes back the person's moves since Claude last acted, and back through one
  // pass of Claude's made after the person's move: Claude's conversation goes back to before that pass
  // (D18). Not while Claude decides or replies, and never past any other move of Claude's.
  const person = alone(session);
  const claudeState = claudeSeat ? claudeSide.current.seats[claudeSeat] : undefined;
  const throughClaudePass = !!person && !!claudeSeat && !claude && !composing && lastManual?.player === claudeSeat
    && lastManual.choice.kind === 'pass' && manuals.at(-2)?.player === person && canRewind(claudeState);
  const undoable = canUndo(session.game) && (!(person && lastManual && lastManual.player !== person) || throughClaudePass);
  const doUndo = () => {
    setPlay(null); setIntent(null); setMenu(null);
    askedAt.current = -1; // a redo can come back to the same position: Claude is asked there again
    if (!throughClaudePass) { onChange(undoLast(session)); return; }
    const back = undoLast(undoLast(session));
    rewind(claudeState!, current(back.game));
    saveClaude(spec.id, claudeSide.current);
    onChange(back);
  };
  const askUndo = () => { if (undoCrosses(session) && !throughClaudePass) setMenu('undo'); else doUndo(); };
  // Redo stops before Claude's undone pass: Claude makes its move again for itself.
  const redoable = canRedo(session.game) && !(claudeSeat && session.game.redo.at(-1)?.player === claudeSeat);

  // ----- the prompt panel
  const answering: Answering = { chosen, toggleChosen, atk, blocks, armed, split, setSplit, order, picking, slots, onPick, say: setToast };
  // While playback shows what just happened, the prompt says so: the question waits until it ends.
  // A playback is shared (principle 2): both players watch, and it says who looks next.
  const lookTo = d?.kind === 'attackers' ? 'declare attackers' : d?.kind === 'blockers' ? 'declare blockers' : d?.kind === 'priority' ? 'act' : 'answer';
  const prompt = stop ? (
      <ReplayBar list={stopList} k={replay!.k} onGo={(k) => setReplay((x) => x && { ...x, k })}
        onFlip={alone(session) ? undefined : () => setReplay((x) => x && { ...x, bottom: other(x.bottom) })} onClose={() => { setReplay(null); setPile(null); }} />
    )
    : beat ? (
      <div class="prompt" data-testid="playback-prompt">
        <p>{beat.lines[0] ?? `${beat.title} resolves`}{play!.beats.length > 1 ? ` (${play!.k + 1} of ${play!.beats.length})` : ''}.</p>
        <p class="dim">{controls.last ? <>Tap ✕ above, or the board, to go on{actor ? `; then ${playerName(s, actor)} looks to ${lookTo}` : ''}.</> : 'Tap › above, or the board, for the next step.'}</p>
      </div>
    )
    : !here || !d ? null
    : intent && need && actor ? <IntentPrompt {...{ s, actor, intent, need, setIntent, picking, setPicking, pickTarget, pickCost, modes, setModes, x, setX, preview, plainPayment: straightOn, send, confirm: toChoice(intent) }} />
    : <DecisionPrompt s={s} d={d} a={answering} send={send} />;

  const orderBand = here && d?.kind === 'triggerOrder' ? (
    <div class="ordering">
      <div class="bandhead"><span>Order triggers · left resolves first</span></div>
      <div class="srow">
        {order.map((i, k) => {
          const t = s.pendingTriggers[i]!;
          const move = (by: number) => setOrder((o) => { const n = [...o]; const j = k + by; if (j < 0 || j >= n.length) return o; [n[k], n[j]] = [n[j]!, n[k]!]; return n; });
          return (
            <div key={i} class="sitem pending" data-testid={`trigger-${k}`}>
              <img src={cardImage(t.card)} alt="" />
              <span class="st"><b>{t.sourceName}</b><span>{t.ability.text}</span>
                <span class="row"><button class="btn tiny" onClick={() => move(-1)} disabled={k === 0}>◀</button><button class="btn tiny" onClick={() => move(1)} disabled={k === order.length - 1}>▶</button></span>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  ) : undefined;

  const viewActor = priorityHere ? actor : null;
  // The holder who can't act from the full view yet, and why: it shows what they could do, greyed.
  const waiting = viewActor || session.holder === 'both' || !d ? undefined
    : { player: session.holder, why: intent ? 'Finish the cast in progress first' : here ? `Answer first: ${asking(s)}` : `Wait for ${playerName(s, d.player)}` };
  // » passes until end of turn at once, out loud (PRD, "Passing ahead"): the common case, in one tap and no question.
  // To keep a window later in the turn, a player passes with › instead.
  const passAhead = () => send({ kind: 'pass' }, { ahead: 'turn', fromBar: off });
  const footer = (
    <Footer s={s} handoffTo={handOffTo(session)} thinking={claude && !beat ? claude : null} claudeFailure={claude ? failure?.text ?? null : null} onRetry={retryClaude} {...(failure?.allow ? { retryLabel: `Allow $${failure.allow.toFixed(2)} more` } : {})} {...(beat ? { watching: beat.title } : {})} casting={!!intent} canUndo={undoable} lastManual={lastManual}
      onMenu={() => setMenu('menu')} onUndo={askUndo} onPassAhead={passAhead} onPass={(fromBar) => send({ kind: 'pass' }, fromBar ? { fromBar } : {})}
      onLook={takeLook} onRematch={onRematch} onExit={onExit} {...(s.result && !replay ? { onReplay: startReplay } : {})}
      {...(adviser ? { advice: { onAsk: () => (threadOn(advisorSide, s) ? setAdviceFolded((f) => !f) : askAdvice()), open: adviceOn, busy: adviceBusy } } : {})} />
  );
  // The board's state: a replay's stop, a step being played back, or the game now.
  const shownState = stop ? states[stop.at]! : beat ? states[beat.at]! : s;
  const pileIds = pile ? shownState.zones[`${pile.p}.${pile.pile}`] : [];
  // The cards the question lists, for the player asked: a swipe in the full view steps through these
  // alone, never on through the rest of a library (PRD, "Cards in a prompt").
  const listed = here && d ? listedCards(d) : [];

  return (
    <div class="game" data-facing={replay?.bottom ?? bottom} data-turn={shownState.active} style={colorVars(colors)} ref={root}>
      <Board s={shownState} ahead={replay ? {} : session.game.ahead ?? {}} bottom={replay?.bottom ?? bottom}
        handShown={replay ? replayHands(session).includes(replay.bottom) : shown} handFolded={!replay && folded}
        marks={replay ? EMPTY : marks} h={replay ? replayHandlers : handlers} {...(speech && !replay ? { speech } : {})}
        {...(replay ? {} : beat ? { band: <BeatBanner s={s} beat={beat} n={play!.k + 1} of={play!.beats.length} c={controls} /> } : orderBand ? { band: orderBand } : {})}
        {...(landscape ? { sideTop: <LogPanel s={s} lines={visibleLog(session, s)} since={since} docked chat={chatLines} reminders={reminders} advice={advice} {...(chatBox ? { chatBox } : {})} />, side: <>{adviceBox}{prompt}{footer}</> } : {})} />
      {showEnd && s.result && (
        <div class={`turn-flash end ${s.result.winner ?? 'draw'}`} data-testid="end-flash" aria-live="polite">
          <span>Game over</span><b>{s.result.winner ? `${playerName(s, s.result.winner)} wins` : 'A draw'}</b><i>{s.result.reason}</i>
        </div>
      )}
      {!showEnd && turnFlash !== null && turnPlayer(s, turnFlash) && ( /* the game-over banner replaces it */
        <div class={`turn-flash ${turnPlayer(s, turnFlash)}`} data-testid="turn-flash" aria-live="polite">
          <span>Turn {turnFlash}</span><b>{playerName(s, turnPlayer(s, turnFlash)!)}</b>
        </div>
      )}
      {!landscape && adviceBox}
      {!landscape && prompt}
      {!landscape && footer}
      {toast && <div class="toast" data-testid="toast" onClick={() => setToast(null)}>{toast}</div>}
      {viewing && viewAt !== null && states[viewAt]?.objects[viewing] && (
        <CardView s={states[viewAt]!} id={viewing} actor={null} siblings={[viewing]} onAction={() => undefined} onNavigate={(id) => view(id, viewAt)} onClose={() => setViewing(null)} />
      )}
      {viewing && viewAt === null && s.objects[viewing] && <CardView s={s} id={viewing} actor={viewActor} waiting={waiting}
        {...(!beat && live.selectable.has(viewing) ? { choose: { label: chooseLabel(viewing), on: live.selected.has(viewing), pick: () => onPick(viewing) } } : {})} siblings={listed.includes(viewing) ? listed : siblings(s, viewing, shown ? me : null)} onAction={(a) => { setPile(null); onAction(viewing, a); }} onNavigate={(id) => view(id)} onClose={() => setViewing(null)} />}
      {pile && (
        <Sheet tall title={`${playerName(s, pile.p)}'s ${pile.pile}`} onClose={() => setPile(null)}>
          {pileIds.length ? <PileList s={shownState} ids={[...pileIds].reverse()} actor={viewActor} onTap={(id) => setToast(castableBy(s, id, viewActor) ? `Hold ${nameOf(s, id)} to see it and cast it.` : `Hold ${nameOf(s, id)} to see it.`)} /> : <p class="dim">Empty.</p>}
        </Sheet>
      )}
      {menu === 'menu' && (
        <Sheet title="Menu" onClose={() => setMenu(null)}>
          <div class="menu">
            {!landscape && <button class="btn" onClick={() => { setLogOpen((o) => !o); setMenu(null); }} data-testid="log-button">{logOpen ? 'Close the log' : 'Log'}</button>}
            <button class="btn" disabled={!redoable} onClick={() => { setMenu(null); onChange(redoLast(session)); }}>Redo</button>
            <button class="btn" onClick={() => setMenu('help')} data-testid="help-button">Help</button>
            {here && <button class="btn" onClick={() => { setFolded(true); setMenu(null); }}>Hide my hand</button>}
            {d && <button class="btn" onClick={() => setMenu('resign')} data-testid="resign">Resign</button>}
            {againstClaude && <p class="dim menu-cost" data-testid="claude-cost">Claude so far: ${sideSpent(claudeSide.current).toFixed(2)} of this game's ${(limit + claudeSide.current.allowed).toFixed(2)} limit</p>}
            <button class="btn" onClick={() => downloadRecord(spec, session, claudeSide.current)} data-testid="download-record">Download game record</button>
            <button class="btn" onClick={onExit} data-testid="quit">Leave game (it stays saved)</button>
          </div>
        </Sheet>
      )}
      {menu === 'help' && <HelpSheet onClose={() => setMenu(null)} />}
      {menu === 'resign' && (
        <Sheet title="Resign" onClose={() => setMenu(null)}>
          <p>Resign as <b>{playerName(s, me)}</b>? {playerName(s, other(me))} wins the game.</p>
          <div class="row">
            <button class="btn" onClick={() => setMenu(null)}>Cancel</button>
            <button class="btn primary" data-testid="confirm-resign" onClick={() => {
              const next = resignGame(session, me);
              setMenu(null);
              if ('refused' in next) setToast(next.refused); else onChange(next);
            }}>Resign</button>
          </div>
        </Sheet>
      )}
      {logOpen && !landscape && <LogPanel s={s} lines={visibleLog(session, s)} since={since} chat={chatLines} reminders={reminders} advice={advice} onClose={() => setLogOpen(false)} />}
      {chatOpen && claudeSeat && (
        <Sheet title={`Chat with ${playerName(s, claudeSeat)}`} onClose={() => setChatOpen(false)}>
          <ol class="chat-sheet" data-testid="chat-sheet" ref={chatList}>
            {!chatLines.length && <li class="dim">Nothing said yet. Say hello, or talk about the game: {playerName(s, claudeSeat)} answers in its persona's voice.</li>}
            {chatLines.slice(-30).map((l, i) => <li key={i} class={`chat-line ${l.from}`}><b>{playerName(s, l.from)}</b> {l.text}</li>)}
            {composing && <li class={`chat-line ${claudeSeat}`} data-testid="chat-composing"><b>{playerName(s, claudeSeat)}</b> …</li>}
          </ol>
          {chatBox}
        </Sheet>
      )}
      {menu === 'undo' && lastManual && (
        <Sheet title="Undo" onClose={() => setMenu(null)}>
          <p>Undo {playerName(s, lastManual.player)}'s {lastManual.choice.kind}?</p>
          <div class="row"><button class="btn" onClick={() => setMenu(null)}>Cancel</button><button class="btn primary" onClick={doUndo} data-testid="confirm-undo">Undo</button></div>
        </Sheet>
      )}
    </div>
  );
}

