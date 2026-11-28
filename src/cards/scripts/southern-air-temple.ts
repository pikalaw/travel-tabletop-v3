import { card } from '../script';

// Southern Air Temple: When Southern Air Temple enters, put X +1/+1 counters on each creature you control, where X is the number of Shrines you control. / Whenever another Shrine you control enters, put a +1/+1 counter on each creature you control.
export default card({
  oracleId: '987c1144-69f6-4441-b0a4-d23f931df81f',
  name: "Southern Air Temple",
  triggered: [
    { when: { enters: {} }, self: true, effects: [{ addCounters: '+1/+1', n: { count: { subtypes: ['Shrine'], controller: 'you' } }, on: { all: { types: ['Creature'], controller: 'you' } } }], text: 'When Southern Air Temple enters, put X +1/+1 counters on each creature you control, where X is the number of Shrines you control.' },
    { when: { enters: { subtypes: ['Shrine'], controller: 'you', other: true } }, effects: [{ addCounters: '+1/+1', n: 1, on: { all: { types: ['Creature'], controller: 'you' } } }], text: 'Whenever another Shrine you control enters, put a +1/+1 counter on each creature you control.' },
  ],
});
