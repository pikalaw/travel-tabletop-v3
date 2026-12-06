/** The advisor (PRD, "The advisor"): a seat on the person's side, with the advisor's prompt. */
import { describe, expect, it } from 'vitest';
import { advise, advisorPersona, newAdvisor } from '../../src/host/claude/advisor';
import { standIn } from '../../src/host/claude/standin';
import type { Brain } from '../../src/host/claude/seat';
import { MULLIGANS } from '../../scripts/positions';

describe('the advisor', () => {
  it("advises from the person's seat: its prompt in the persona's place, the person's own deck only", async () => {
    const { s } = MULLIGANS[0]!.build();
    const me = MULLIGANS[0]!.claude;
    const bodies: Parameters<Brain>[0][] = [];
    const inner = standIn({ seed: 1 });
    const seat = newAdvisor(s, me);
    const r = await advise(seat, s, (body) => { bodies.push(body); return inner(body); });
    expect(['keep', 'mulligan']).toContain(r.move.kind);
    const system = JSON.stringify(bodies[0]!.system);
    expect(system).toContain(advisorPersona().play.slice(0, 60));
    expect(system).toContain(`Your name in this game is ${s.setup.players[me].name} [${me}]`);
    expect(system).toContain("Your opponent's deck is hidden from you");
    expect(seat.records).toHaveLength(1);
  });

  it("each of Lawrence's opening hands stands at his mulligan decision", () => {
    expect(MULLIGANS.length).toBeGreaterThanOrEqual(10);
    for (const p of MULLIGANS) {
      const { s } = p.build();
      expect(s.decision).toMatchObject({ kind: 'mulligan', player: p.claude });
    }
  });
});
