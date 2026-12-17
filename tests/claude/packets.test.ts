/** Claude's packet pick and play or draw (v3.5 M2 task 7, scratchpad D28 and D30). */
import { describe, expect, it } from 'vitest';
import * as v9 from '../../src/host/ai/claude/prompts/v9';
import * as v10 from '../../src/host/ai/claude/prompts/v10';
import * as v11 from '../../src/host/ai/claude/prompts/v11';
import { HISTORY_GAMES, historyLine, PICKABLE, packetProfile, pickPackets, pickQuestion, type PastGame } from '../../src/host/ai/packets';
import { persona, PERSONAS } from '../../src/host/ai/personas';
import { standIn } from '../../src/host/ai/claude/standin';
import { claudeBrain, type Call } from '../../src/host/ai/claude/brain';
import { PROMPT } from '../../src/host/ai/claude/prompt';
import { asBrain } from './brains';

const replying = (...inputs: Record<string, unknown>[]): Call => async () => ({
  content: [{ type: 'tool_use', id: `toolu_${inputs.length}`, name: 'choose', input: inputs.shift() ?? {} }],
  usage: { input_tokens: 1, output_tokens: 1 }, stopReason: 'tool_use', ms: 1, cost: 0, attempts: 1,
});

describe("Claude's packets", () => {
  it('profiles every playable packet in about 50 tokens', () => {
    expect(PICKABLE.length).toBeGreaterThan(20);
    for (const p of PICKABLE) {
      const line = packetProfile(p);
      expect(line.length, p.id).toBeLessThan(320);
      expect(line).toMatch(/\[[WUBRG]+\]: \d+ creatures, \d+ other spells, \d+ lands; average mana value/);
    }
    expect(pickQuestion([], v9.PICK).length / 4).toBeLessThan(4500); // D28: about 4k tokens for all of them (to v9)
  });

  it('v10 shows each packet as the packet guide does: its colours from its lands, its counts and its description', () => {
    const q = pickQuestion([], v10.PICK);
    expect(q).toContain('Gliding (1) [W]: 8 creatures (5 flying, 0 reach), 1 removal, 3 tempo');
    expect(q).toContain('Siege Engines [B]:'); // v9's profile showed it as [WB], from a hybrid card
    expect(q.length / 4).toBeLessThan(8000);
  });

  it('takes three different packets and play or draw', async () => {
    const pick = await pickPackets(persona('teacher'), asBrain(replying({ reasoning: 'Fliers.', options: [1, 2, 3], option: 2 })), 1);
    expect(pick).toMatchObject({ packets: PICKABLE.slice(0, 3).map((p) => p.id), play: false, how: 'asked', calls: 1 });
  });

  it('keeps a note to its play when the pick sets one with the remind tool (v11), and none otherwise', async () => {
    const noting: Call = async () => ({
      content: [
        { type: 'tool_use', id: 'toolu_1', name: 'choose', input: { reasoning: 'Reach against his fliers.', options: [1, 2, 3], option: 1 } },
        { type: 'tool_use', id: 'toolu_2', name: 'remind', input: { text: `  He rarely blocks early: race him. ${'x'.repeat(300)}` } },
      ],
      usage: { input_tokens: 1, output_tokens: 1 }, stopReason: 'tool_use', ms: 1, cost: 0, attempts: 1,
    });
    const pick = await pickPackets(persona('toph'), claudeBrain({ call: noting, pick: v11.PICK }), 1, []);
    expect(pick.note?.startsWith('He rarely blocks early: race him.')).toBe(true);
    expect(pick.note).toHaveLength(200);
    expect((await pickPackets(persona('toph'), asBrain(replying({ reasoning: 'Earth.', options: [1, 2, 3] })), 1)).note).toBeUndefined();
    // Only v11's history asks for it, and only for what matters in play.
    expect(v11.PICK.history).toContain('remind tool');
    expect(v10.PICK.history).not.toContain('remind tool');
  });

  it('retries a bad pick once, then picks at random, the same for a seed', async () => {
    const bad = { reasoning: 'Oops.', options: [1, 1, 2], option: 1 };
    const retried = await pickPackets(persona('teacher'), asBrain(replying(bad, { reasoning: 'Fixed.', options: [4, 5, 6], option: 1 })), 1);
    expect(retried).toMatchObject({ how: 'retried', calls: 2, play: true, refusals: [expect.stringMatching(/3 different packet numbers/)] });
    // Valid packets without "option" are kept, playing first.
    const noOrder = await pickPackets(persona('teacher'), asBrain(replying({ reasoning: 'Fliers; play first.', options: [1, 2, 3] })), 1);
    expect(noOrder).toMatchObject({ how: 'asked', play: true, packets: PICKABLE.slice(0, 3).map((p) => p.id) });
    const a = await pickPackets(persona('teacher'), asBrain(replying(bad, bad)), 7);
    const b = await pickPackets(persona('teacher'), asBrain(replying(bad, bad)), 7);
    expect(a.how).toBe('fallback');
    expect(new Set(a.packets).size).toBe(3);
    expect(a.packets).toEqual(b.packets);
  });

  it('the stand-in picks too, and there are twelve personas, all on Sonnet 5.5', async () => {
    const pick = await pickPackets(persona('expert'), asBrain(standIn({ seed: 3 })), 3);
    expect(pick.how).toBe('asked');
    expect(new Set(pick.packets).size).toBe(3);
    expect(PERSONAS.map((p) => p.id)).toEqual(['teacher', 'trash-talker', 'expert', 'aang', 'katara', 'sokka', 'toph', 'zuko', 'azula', 'iroh', 'bumi', 'wan-shi-tong']);
    expect(PERSONAS.every((p) => p.brain.provider === 'claude' && p.brain.model === 'claude-sonnet-5-5')).toBe(true);
  });

  const past = (k: number, over: Partial<PastGame> = {}): PastGame => ({
    at: Date.UTC(2026, 11, 1 + k), claude: 'p2', persona: 'The Teacher', names: { p1: 'Lawrence', p2: 'Claude' },
    packets: { p1: PICKABLE.slice(0, 3).map((p) => p.id), p2: PICKABLE.slice(3, 6).map((p) => p.id) },
    pick: { by: 'claude', play: true, how: 'asked', reasoning: `Reason ${k}.`, calls: 1, ms: 1, cost: 0 },
    result: { winner: 'p2', reason: 'life' }, turn: 10 + k, ...over,
  });

  it('writes a past game in a line: both decks, the reason, the result', () => {
    const name = (i: number) => PICKABLE[i]!.name.replace(/^Avatar (BB|JS): /, '');
    expect(historyLine(past(1))).toBe(`2026-12-02, as The Teacher: Lawrence played ${name(0)}, ${name(1)}, ${name(2)}; you played ${name(3)}, ${name(4)}, ${name(5)}; your reason: "Reason 1."; you won on turn 11.`);
    expect(historyLine(past(1, { pick: { by: 'person' }, result: { winner: 'p1', reason: 'life' } }))).toMatch(/\(picked for you\); Lawrence won on turn 11\.$/);
    expect(historyLine(past(1, { pick: { by: 'random' }, result: { winner: null, reason: 'draw' } }))).toMatch(/\(random\); a draw on turn 11\.$/);
    const { pick: _pick, ...unpicked } = past(1);
    expect(historyLine(unpicked)).not.toMatch(/reason|picked|random/); // games from before picks were kept
    expect(historyLine(past(1, { claude: 'p1', names: { p1: 'Claude', p2: 'Lawrence' }, packets: { p1: [PICKABLE[3]!.id], p2: [PICKABLE[0]!.id] } }))).toMatch(new RegExp(`Lawrence played ${name(0)}; you played ${name(3)};.*Lawrence won`));
  });

  it('shows the most recent games first, at most ten, and none without history', async () => {
    expect(pickQuestion([], PROMPT.PICK)).not.toMatch(/recent games/);
    const q = pickQuestion(Array.from({ length: 12 }, (_, k) => past(k)), PROMPT.PICK);
    const reasons = [...q.matchAll(/your reason: "Reason (\d+)\."/g)].map((m) => Number(m[1]));
    expect(reasons).toEqual([11, 10, 9, 8, 7, 6, 5, 4, 3, 2].slice(0, HISTORY_GAMES));
    expect(q.indexOf('recent games')).toBeLessThan(q.indexOf('Question (packets)'));
    let sent = '';
    const seen: Call = async (body) => { sent = JSON.stringify(body.messages); return replying({ reasoning: 'Something different.', options: [7, 8, 9] })(body); };
    await pickPackets(persona('teacher'), asBrain(seen), 1, [past(1)]);
    expect(sent).toContain('Reason 1.');
  });

  it("names in each character's taste only packets that exist", () => {
    const names = new Set(PICKABLE.map((p) => p.name.replace(/^Avatar (BB|JS): /, '').replace(/ \(\d\)$/, '')));
    for (const p of PERSONAS.slice(3)) {
      const taste = /the ([A-Z][^.:]*?) packets/.exec(p.pick)?.[1];
      expect(taste, p.id).toBeTruthy();
      for (const n of taste!.split(/, | and /).map((x) => x.trim())) expect(names.has(n), `${p.id}: ${n}`).toBe(true);
    }
  });
});
