import { card } from '../script';

// Kyoshi Island Plaza: When Kyoshi Island Plaza enters, search your library for up to X basic land cards, where X is the number of Shrines you control. Put those cards onto the battlefield tapped, then shuffle. / Whenever another Shrine you control enters, search your library for a basic land card, put it onto the battlefield tapped, then shuffle.
export default card({
  oracleId: 'c0cdc333-6c5a-401c-9810-220d2027f2fe',
  name: "Kyoshi Island Plaza",
  triggered: [
    { when: { enters: {} }, self: true, effects: [{ search: { types: ['Land'], supertypes: ['Basic'] }, n: { count: { subtypes: ['Shrine'], controller: 'you' } }, to: 'battlefield', tapped: true }], text: 'When Kyoshi Island Plaza enters, search your library for up to X basic land cards, where X is the number of Shrines you control. Put those cards onto the battlefield tapped, then shuffle.' },
    { when: { enters: { subtypes: ['Shrine'], controller: 'you', other: true } }, effects: [{ search: { types: ['Land'], supertypes: ['Basic'] }, to: 'battlefield', tapped: true }], text: 'Whenever another Shrine you control enters, search your library for a basic land card, put it onto the battlefield tapped, then shuffle.' },
  ],
});
