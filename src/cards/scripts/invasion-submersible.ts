import { card } from '../script';

// Invasion Submersible: When this Vehicle enters, return up to one other target nonland permanent to its owner's hand. / Exhaust — Waterbend {3}: This Vehicle becomes an artifact creature. Put three +1/+1 counters on it. (While paying a waterbend cost, you can tap your artifacts and creatures to help. Each one pays for {1}. Activate each exhaust ability only once.)
export default card({
  oracleId: '97369152-3b85-4cf1-aeb9-b3a8f1c37611',
  name: "Invasion Submersible",
  triggered: [{ when: { enters: {} }, self: true, targets: [{ objects: { notTypes: ['Land'], other: true }, upTo: true }], effects: [{ bounce: { target: 0 } }], text: "When this Vehicle enters, return up to one other target nonland permanent to its owner's hand." }],
  activated: [{
    cost: { waterbend: 3 }, exhaust: true,
    effects: [{ continuous: { addTypes: ['Creature'] }, on: 'self', duration: 'permanent' }, { addCounters: '+1/+1', n: 3, on: 'self' }],
    text: 'Exhaust — Waterbend {3}: This Vehicle becomes an artifact creature. Put three +1/+1 counters on it.',
  }],
});
