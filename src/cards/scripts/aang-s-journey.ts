import { card } from '../script';

// Aang's Journey: Kicker {2} (You may pay an additional {2} as you cast this spell.) / Search your library for a basic land card. If this spell was kicked, instead search your library for a basic land card and a Shrine card. Reveal those cards, put them into your hand, then shuffle. / You gain 2 life.
export default card({
  oracleId: 'ddf461b9-a205-4dc7-a9c3-c047b1ff709f',
  name: "Aang's Journey",
  spell: {
    costOptions: [{ cost: {}, text: 'Not kicked' }, { cost: { mana: '{2}' }, text: 'Kicker {2}' }],
    effects: [
      { search: { types: ['Land'], supertypes: ['Basic'] }, to: 'hand' },
      { if: { costPaid: 1 }, then: [{ search: { subtypes: ['Shrine'] }, to: 'hand' }] },
      { gainLife: 'you', n: 2 },
    ],
  },
});
