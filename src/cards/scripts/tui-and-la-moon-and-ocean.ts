import { card } from '../script';

// Tui and La, Moon and Ocean: Whenever Tui and La become tapped, draw a card. / Whenever Tui and La become untapped, put a +1/+1 counter on them.
export default card({
  oracleId: '781c9391-0322-40ad-8050-07151e2e6fc7',
  name: "Tui and La, Moon and Ocean",
  triggered: [
    { when: { becomesTapped: {} }, self: true, effects: [{ draw: 'you', n: 1 }], text: 'Whenever Tui and La become tapped, draw a card.' },
    { when: { becomesUntapped: {} }, self: true, effects: [{ addCounters: '+1/+1', n: 1, on: 'self' }], text: 'Whenever Tui and La become untapped, put a +1/+1 counter on them.' },
  ],
});
