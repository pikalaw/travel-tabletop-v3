/**
 * Mana as dots (PRD, "Mana as dots"): a coloured symbol is a dot in its colour, generic mana a grey
 * circle with its number, a hybrid symbol a dot split between its colours, colourless {C} a grey
 * diamond. Each carries its letter, faintly inside and for screen readers, so colour isn't the only
 * way to read it. Sources use the same dots: a Thriving land is split, a creature has a ring.
 */
import type { ComponentChildren } from 'preact';
import type { ManaSymbol } from '../engine/types';

/** Each kind of mana's name: "white", "colourless". */
export const NAMES: Record<string, string> = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green', C: 'colourless' };
const COLOURS: Record<string, string> = { W: '#f4ecd2', U: '#8fc3ea', B: '#b9aab0', R: '#f0937a', G: '#8fcf98', C: '#c9c3bd' };

/** One dot of one or two kinds of mana (W U B R G C), filled or hollow. */
export function Dot({ kinds, filled = true, ring = false, label, onClick, testid }: {
  kinds: readonly string[]; filled?: boolean; ring?: boolean; label?: string; onClick?: () => void; testid?: string;
}) {
  const [a, b] = [kinds[0] ?? 'C', kinds[1]];
  const background = b ? `linear-gradient(135deg, ${COLOURS[a]} 50%, ${COLOURS[b]} 50%)` : COLOURS[a];
  const letters = kinds.join('/');
  const cls = `mdot ${filled ? 'on' : 'off'} ${ring ? 'ring' : ''} ${a === 'C' && !b ? 'diamond' : ''} ${onClick ? 'tap' : ''}`;
  const aria = label ?? kinds.map((k) => NAMES[k]).join(' or ');
  const body = <span class="mletter">{letters.length <= 3 ? letters : ''}</span>;
  return onClick
    ? <button type="button" class={cls} style={{ background }} aria-label={aria} aria-pressed={filled} onClick={onClick} data-testid={testid}>{body}</button>
    : <span class={cls} style={{ background }} role="img" aria-label={aria} data-testid={testid}>{body}</span>;
}

/** A land's pip on the lands strip and in a choice: its colour, or its two colours split (a Thriving land). */
export function Pip({ kinds, off = false, label }: { kinds: readonly string[]; off?: boolean; label?: string }) {
  const [a, b] = [kinds[0] ?? 'C', kinds[1]];
  const style = b ? { background: `linear-gradient(135deg, ${COLOURS[a]} 50%, ${COLOURS[b]} 50%)` } : undefined;
  return <span class={`pip ${a} ${off ? 'off' : ''}`} style={style} {...(label ? { role: 'img', 'aria-label': label } : {})} />;
}

/** Generic mana: a grey circle with its number. */
export function Generic({ n, filled = true }: { n: number | string; filled?: boolean }) {
  return <span class={`mdot generic ${filled ? 'on' : 'off'}`} role="img" aria-label={`${n} generic`}>{n}</span>;
}

/** One symbol of a cost. */
export function Symbol({ sym, filled = true }: { sym: ManaSymbol; filled?: boolean }) {
  switch (sym.kind) {
    case 'color': return <Dot kinds={[sym.color]} filled={filled} />;
    case 'hybrid': return <Dot kinds={sym.colors} filled={filled} />;
    case 'colorless': return <Dot kinds={['C']} filled={filled} />;
    case 'generic': return <Generic n={sym.amount} filled={filled} />;
    case 'x': return <Generic n="X" filled={filled} />;
  }
}

/** A whole cost as dots. */
export function Cost({ cost }: { cost: readonly ManaSymbol[] }) {
  return <span class="mcost">{cost.map((sym, i) => <Symbol key={i} sym={sym} />)}</span>;
}

/** One `{…}` mana symbol as the parser reads it, or null for anything else ({T}, {E}). */
function symbolOf(text: string): ManaSymbol | null {
  if (/^\d+$/.test(text)) return { kind: 'generic', amount: Number(text) };
  if (text === 'X') return { kind: 'x' };
  if (text === 'C') return { kind: 'colorless' };
  if (/^[WUBRG]$/.test(text)) return { kind: 'color', color: text as 'W' };
  const m = /^([WUBRG])\/([WUBRG])$/.exec(text);
  return m ? { kind: 'hybrid', colors: [m[1] as 'W', m[2] as 'U'] } : null;
}

/** Text with its mana symbols drawn as dots: "for {2} (instead of its mana cost {2}{W})". Other braces stay as text. */
export function ManaText({ text }: { text: string }): ComponentChildren {
  const parts = text.split(/(\{[^}]+\})/);
  if (parts.length === 1) return text;
  return <>{parts.map((part, i) => {
    const m = /^\{([^}]+)\}$/.exec(part);
    const sym = m ? symbolOf(m[1]!) : null;
    return sym ? <Symbol key={i} sym={sym} /> : part;
  })}</>;
}

/** The tap symbol {T}, drawn in the dots' style: a grey circle with an arrow turning right and down. */
export function TapSymbol({ label = 'tapped' }: { label?: string }) {
  return (
    <svg class="tapsym" viewBox="0 0 16 16" role="img" aria-label={label} data-testid="tapped">
      <circle cx="8" cy="8" r="8" fill={COLOURS.C} />
      <path d="M4.6 12V7.6a3.4 3.4 0 0 1 6.8 0" fill="none" stroke="#1b1b1b" stroke-width="1.9" />
      <path d="M9.2 7.2h4.4L11.4 10.6z" fill="#1b1b1b" />
    </svg>
  );
}
