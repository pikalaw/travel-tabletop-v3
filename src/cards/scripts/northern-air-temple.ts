import { card } from '../script';

// Northern Air Temple: When Northern Air Temple enters, each opponent loses X life and you gain X life, where X is the number of Shrines you control. / Whenever another Shrine you control enters, each opponent loses 1 life and you gain 1 life.
export default card({
  oracleId: '28a2ad5b-d637-4634-8d4b-889e1fc88319',
  name: "Northern Air Temple",
  triggered: [
    { when: { enters: {} }, self: true, effects: [{ loseLife: 'opponent', n: { count: { subtypes: ['Shrine'], controller: 'you' } } }, { gainLife: 'you', n: { count: { subtypes: ['Shrine'], controller: 'you' } } }], text: 'When Northern Air Temple enters, each opponent loses X life and you gain X life, where X is the number of Shrines you control.' },
    { when: { enters: { subtypes: ['Shrine'], controller: 'you', other: true } }, effects: [{ loseLife: 'opponent', n: 1 }, { gainLife: 'you', n: 1 }], text: 'Whenever another Shrine you control enters, each opponent loses 1 life and you gain 1 life.' },
  ],
});
