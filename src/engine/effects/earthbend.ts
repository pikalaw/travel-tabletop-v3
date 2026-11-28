import type { Amount, ObjectRef } from '../abilities';
import { EARTHBEND_RETURN } from '../triggers';
import { addCounters } from '../zones';
import type { Handler } from './kit';

/**
 * Earthbend N (701.65): the land becomes a 0/0 creature with haste that's still a land, gets N
 * +1/+1 counters, and "when it dies or is exiled, return it to the battlefield tapped under your
 * control": a delayed trigger watching the land.
 */
export interface Earthbend { earthbend: Amount; on: ObjectRef }

export const earthbend: Handler<Earthbend> = (e, r) => {
  for (const o of r.objs(e.on)) {
    r.addEffect({ addTypes: ['Creature'], setBase: [0, 0], addKeywords: ['haste'] }, [o.id], 'permanent');
    r.s.delayed.push({ ability: EARTHBEND_RETURN, controller: r.ctx.controller, source: o.id, sourceName: r.v(o).name, card: o.card, about: o.id });
    r.log(`${r.v(o).name} is earthbent`);
    addCounters(r.s, o.id, '+1/+1', r.n(e.earthbend), r.ctx.controller);
  }
};
