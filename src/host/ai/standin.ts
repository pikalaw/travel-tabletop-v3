/**
 * What a stand-in answers (v3.5 implementation plan, M1 task 5): a plausible answer to a question,
 * read from the question's text alone, which every provider sends in the same words (`questions.ts`).
 * Each provider's stand-in wraps it in its own reply format, so tests play whole games without an API.
 */

/** The text of the last line the opponent wrote, in the log the message carries ('Turn 3, chat, Claire: "text"'). */
export function lastChat(q: string): string {
  return [...q.matchAll(/, chat, [^:]+: "(.*)"$/gm)].at(-1)?.[1] ?? '';
}

const ids = (text: string) => [...text.matchAll(/\[((?:o\d+)|p[12])\]/g)].map((m) => m[1]!);

/** A plausible answer to the question text, from its kind and listed options. */
export function answerFor(q: string, rand: (n: number) => number, wrong: boolean): Record<string, unknown> {
  const kind = /Question \((\w+)\)/.exec(q)?.[1];
  const reasoning = 'stand-in';
  const after = q.slice(q.lastIndexOf('Question ('));
  if (wrong) return { reasoning, option: 999, attackers: ['o0'], blocks: [{ blocker: 'o0', attacker: 'o0' }], cards: [] };
  switch (kind) {
    case 'priority': case 'mulligan': case 'legend': case 'may': case 'payOrElse': case 'chooseColor': case 'castFree':
    case 'choose': {
      if (kind === 'choose' && /Choose up to \d+ of the options/.test(after)) return { reasoning, options: [] };
      // An option, and the lines under it: "X: 0 to N", target slots, what its cost takes.
      const options = [...after.matchAll(/^ {2}(\d+)\. .*(?:\n {5}.*)*/gm)].filter((m) => !/^ {2}\d+\. Resign/.test(m[0]));
      const pick = options[rand(options.length)]!;
      const out: Record<string, unknown> = { reasoning, option: Number(pick[1]) };
      const xMax = /\n {5}X: 0 to (\d+)/.exec(pick[0]);
      const x = xMax ? rand(Number(xMax[1]) + 1) : 0;
      if (xMax) out.x = x;
      const slots = [...pick[0].matchAll(/\n {5}target \d+, (.*?): (.*)/g)];
      if (slots.length) {
        out.targets = slots.map((m) => {
          if (/^up to/.test(m[1]!)) return [];
          const n = /^(\d+) /.exec(m[1]!);
          return ids(m[2]!).slice(0, n ? Number(n[1]) : 1);
        });
      }
      for (const m of pick[0].matchAll(/\n {5}(sacrifice|discard) (\d+): (.*)/g)) out[m[1]!] = ids(m[3]!).slice(0, Number(m[2]));
      for (const m of pick[0].matchAll(/\n {5}tap (?:(\d+) untapped creature|creatures with total power \d+ or more): (.*)/g)) out.tap = m[1] ? ids(m[2]!).slice(0, Number(m[1])) : ids(m[2]!);
      return out;
    }
    case 'attackers': return { reasoning, attackers: ids(after).filter(() => rand(2) === 0) };
    case 'blockers': {
      const used = new Set<string>();
      const blocks = [...after.matchAll(/^ {2}.*\[(o\d+)\] can block: (.*)$/gm)].flatMap((m) => {
        const a = ids(m[2]!)[0];
        if (!a || used.has(a) || rand(2)) return [];
        used.add(a);
        return [{ blocker: m[1]!, attacker: a }];
      });
      return { reasoning, blocks };
    }
    case 'discard': case 'bottom': {
      const count = Number(/exactly (\d+)/.exec(after)?.[1] ?? 1);
      return { reasoning, cards: ids(after.split('Your hand:')[1] ?? '').slice(0, count) };
    }
    case 'packets': {
      const n = [...after.matchAll(/^ {2}(\d+)\. /gm)].length;
      const picked = new Set<number>();
      while (picked.size < Math.min(3, n)) picked.add(rand(n) + 1);
      return { reasoning, options: [...picked], option: rand(2) + 1 };
    }
    case 'triggerOrder': return { reasoning, order: [...after.matchAll(/^ {2}(\d+)\. /gm)].map((m) => Number(m[1])) };
    case 'triggerTargets': return { reasoning, targets: [...after.matchAll(/^ {2}target \d+, (.*?): (.*)$/gm)].map((m) => (/^up to/.test(m[1]!) ? [] : ids(m[2]!).slice(0, Number(/^(\d+) /.exec(m[1]!)?.[1] ?? 1)))) };
    case 'arrange': return { reasoning, top: rand(2) ? ids(after.split('Cards:')[1] ?? '') : [] };
    case 'pick': {
      const n = /exactly (\d+)|Give "cards": (\d+) to/.exec(after);
      return { reasoning, cards: /or none|up to|total power/.test(after) ? [] : ids(after.split('Choose from:')[1]?.split('\n')[0] ?? '').slice(0, Number(n?.[1] ?? n?.[2] ?? 1)) };
    }
    case 'damage': {
      const split = /The app's split: (.*)/.exec(after)?.[1] ?? '';
      return { reasoning, amounts: [...split.matchAll(/(o\d+|player) (\d+)/g)].map((m) => ({ id: m[1]!, amount: Number(m[2]) })) };
    }
    case 'distribute': {
      const total = Number(/exactly (\d+) in all/.exec(after)?.[1] ?? 0);
      const first = ids(after.split('Among:')[1] ?? '')[0];
      return { reasoning, amounts: first ? [{ id: first, amount: total }] : [] };
    }
    default: return { reasoning, option: 1 };
  }
}
