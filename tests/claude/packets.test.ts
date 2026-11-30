/** Claude's packet pick and play or draw (v3.5 M2 task 7, scratchpad D28 and D30). */
import { describe, expect, it } from 'vitest';
import { PICKABLE, packetProfile, pickPackets, pickQuestion } from '../../src/host/claude/packets';
import { persona, PERSONAS } from '../../src/host/claude/personas';
import type { Brain } from '../../src/host/claude/seat';
import { standIn } from '../../src/host/claude/standin';

const replying = (...inputs: Record<string, unknown>[]): Brain => async () => ({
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
    expect(pickQuestion().length / 4).toBeLessThan(4500); // D28: about 4k tokens for all of them
  });

  it('takes three different packets and play or draw', async () => {
    const pick = await pickPackets(persona('teacher'), replying({ reasoning: 'Fliers.', options: [1, 2, 3], option: 2 }), 1);
    expect(pick).toMatchObject({ packets: PICKABLE.slice(0, 3).map((p) => p.id), play: false, how: 'asked', calls: 1 });
  });

  it('retries a bad pick once, then picks at random, the same for a seed', async () => {
    const bad = { reasoning: 'Oops.', options: [1, 1, 2], option: 1 };
    const retried = await pickPackets(persona('teacher'), replying(bad, { reasoning: 'Fixed.', options: [4, 5, 6], option: 1 }), 1);
    expect(retried).toMatchObject({ how: 'retried', calls: 2, play: true, refusals: [expect.stringMatching(/3 different packet numbers/)] });
    // Valid packets without "option" are kept, playing first.
    const noOrder = await pickPackets(persona('teacher'), replying({ reasoning: 'Fliers; play first.', options: [1, 2, 3] }), 1);
    expect(noOrder).toMatchObject({ how: 'asked', play: true, packets: PICKABLE.slice(0, 3).map((p) => p.id) });
    const a = await pickPackets(persona('teacher'), replying(bad, bad), 7);
    const b = await pickPackets(persona('teacher'), replying(bad, bad), 7);
    expect(a.how).toBe('fallback');
    expect(new Set(a.packets).size).toBe(3);
    expect(a.packets).toEqual(b.packets);
  });

  it('the stand-in picks too, and there are three personas, all on Sonnet 5.5', async () => {
    const pick = await pickPackets(persona('expert'), standIn({ seed: 3 }), 3);
    expect(pick.how).toBe('asked');
    expect(new Set(pick.packets).size).toBe(3);
    expect(PERSONAS.map((p) => [p.id, p.model])).toEqual([['teacher', 'claude-sonnet-5-5'], ['trash-talker', 'claude-sonnet-5-5'], ['expert', 'claude-sonnet-5-5']]);
  });
});
